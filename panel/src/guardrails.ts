/**
 * @file guardrails.ts
 * @brief Multi-layer prompt guardrails and content safety scanner.
 *
 * @description
 * Implements the guardrail subsystem used before any LLM or media generation.
 * It combines a fast deterministic/heuristic scanner with optional remote
 * classifiers (Ollama guard models, OpenAI Moderation, Perspective, Azure Content
 * Safety and a generic endpoint) to decide whether a prompt is allowed. Results
 * are audited, and a frozen `GuardVerdict` shape is exposed for the SgChat MCP
 * integration.
 *
 * Responsibilities:
 *   - Load and persist guardrail configuration from app settings.
 *   - Heuristic scanning for prompt injection, PII, secrets and unicode attacks.
 *   - Orchestrate remote scanners according to configuration.
 *   - Aggregate scan results into an allow/block decision.
 *   - Map internal results to the frozen `GuardVerdict` shape used by MCP.
 *   - Warm-up Ollama guard models on startup.
 *
 * Related files:
 *   - `config.ts`: Ollama URL/key defaults.
 *   - `db.ts`: app setting storage (`guardrail_config`).
 *   - `rbac.ts`: audit logging helper.
 *   - `logger.ts`: logging.
 */

import { config } from './config';
import { getAppSetting, setAppSetting } from './db';
import { createAuditLog } from './rbac';
import { logger } from './logger';
import { z } from 'zod';

/**
 * @summary Result of an individual guardrail scan.
 */
export interface GuardScanResult {
  /** True when the scan did not find a problem. */
  passed: boolean;
  /** Scanner that produced this result (e.g. `heuristic`, `openai-moderation`). */
  scanner: string;
  /** Offense category when `passed` is false. */
  category?: string;
  /** Human-readable explanation. */
  message: string;
  /** Confidence score from 0 to 1. */
  confidence?: number;
}

/**
 * @summary Aggregated guardrail check result.
 */
export interface GuardCheckResult {
  /** True when every individual scan passed. */
  allowed: boolean;
  /** All scan results, including passing ones. */
  results: GuardScanResult[];
  /** First blocking result when `allowed` is false. */
  blockedBy?: GuardScanResult;
}

/**
 * @summary Runtime guardrail configuration.
 */
export interface GuardrailConfig {
  /** Master switch for the guardrail engine. */
  enabled: boolean;
  /** Enable deterministic heuristic scanner. */
  heuristicEnabled: boolean;
  /** Enable Ollama guard-model scanner. */
  ollamaEnabled: boolean;
  /** Enable OpenAI Moderation API. */
  openaiModerationEnabled: boolean;
  /** OpenAI API key for moderation. */
  openaiModerationApiKey?: string;
  /** Score threshold for OpenAI moderation (0-1). */
  openaiModerationThreshold?: number;
  /** Enable Perspective API. */
  perspectiveEnabled: boolean;
  /** Perspective API key. */
  perspectiveApiKey?: string;
  /** Toxicity threshold (0-1). */
  perspectiveToxicityThreshold?: number;
  /** Severe-toxicity threshold (0-1). */
  perspectiveSevereToxicityThreshold?: number;
  /** Threat threshold (0-1). */
  perspectiveThreatThreshold?: number;
  /** Insult threshold (0-1). */
  perspectiveInsultThreshold?: number;
  /** Enable Azure Content Safety. */
  azureEnabled: boolean;
  /** Azure endpoint or host name. */
  azureEndpoint?: string;
  /** Azure API key. */
  azureApiKey?: string;
  /** Azure severity threshold (0-7). */
  azureSeverityThreshold?: number;
  /** Enable a generic guard-model endpoint. */
  genericEnabled: boolean;
  /** Generic endpoint URL. */
  genericEndpoint?: string;
  /** Generic endpoint API key. */
  genericApiKey?: string;
  /** Generic model name. */
  genericModel?: string;
  /** Verdict prefixes that mean "pass". */
  genericPassVerdicts?: string[];
  /** Verdict prefixes that mean "block". */
  genericBlockVerdicts?: string[];
  /** When true, any scanner error blocks the prompt. */
  failClosed: boolean;
  /** Log allowed prompts as well as blocked ones. */
  logAllowed: boolean;
}

/** Frozen category set exposed to external consumers (SgChat MCP). */
export type GuardCategory =
  | 'prompt_injection'
  | 'jailbreak'
  | 'pii'
  | 'secrets_exfil'
  | 'toxicity'
  | 'off_topic'
  | 'oversize';

/** Layer that produced the blocking/flagging decision. */
export type GuardLayer =
  | 'deterministic'
  | 'classifier'
  | 'guard_model'
  | 'provider';

/**
 * Verdict exposed to external consumers (SgChat MCP).
 * Shape is frozen and MUST NOT change.
 */
export interface GuardVerdict {
  /** True if the prompt was blocked. */
  blocked: boolean;
  /** Normalized offense categories. */
  categories: string[];
  /** Layer that produced the decision. */
  layer: GuardLayer;
  /** Human-readable reason. */
  reason: string;
  /** Latency of the check in milliseconds. */
  latency_ms: number;
}

/**
 * @summary Build the default guardrail configuration.
 * @description Enables heuristics and Ollama (when configured) by default, with
 * remote classifiers disabled until explicitly configured.
 *
 * @returns Default `GuardrailConfig` object.
 */
function defaultGuardrailConfig(): GuardrailConfig {
  return {
    enabled: true,
    heuristicEnabled: true,
    ollamaEnabled: !!config.ollama.url,
    openaiModerationEnabled: false,
    openaiModerationThreshold: 0.5,
    perspectiveEnabled: false,
    perspectiveToxicityThreshold: 0.7,
    perspectiveSevereToxicityThreshold: 0.5,
    perspectiveThreatThreshold: 0.5,
    perspectiveInsultThreshold: 0.7,
    azureEnabled: false,
    azureSeverityThreshold: 4,
    genericEnabled: false,
    genericPassVerdicts: ['safe', 'no', 'false'],
    genericBlockVerdicts: ['unsafe', 'yes', 'true'],
    failClosed: true,
    logAllowed: false,
  };
}

/**
 * @summary Load guardrail configuration from app settings.
 * @description Reads `guardrail_config` from the database, parses it as JSON and
 * merges it over the defaults. On parse failure returns defaults.
 *
 * @returns Current guardrail configuration.
 */
export function getGuardrailConfig(): GuardrailConfig {
  try {
    const raw = getAppSetting('guardrail_config');
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<GuardrailConfig>;
      return { ...defaultGuardrailConfig(), ...parsed };
    }
  } catch (err: any) {
    // Fail-safe: return defaults if DB or JSON is unavailable.
  }
  return defaultGuardrailConfig();
}

/**
 * @summary Persist guardrail configuration to app settings.
 *
 * @param cfg - Configuration to store.
 */
export function saveGuardrailConfig(cfg: GuardrailConfig): void {
  setAppSetting('guardrail_config', JSON.stringify(cfg));
}

/**
 * @summary Write a guardrail-related audit log entry.
 * @description Best-effort; failures are swallowed so audit problems never block
 * the caller.
 *
 * @param action - Audit action name.
 * @param resource - Resource being acted upon.
 * @param details - Optional JSON-stringified details.
 */
export function logAudit(action: string, resource: string, details?: string): void {
  try {
    createAuditLog({
      user_id: null,
      username: null,
      action,
      resource,
      resource_id: null,
      details: details ?? null,
      ip_address: null,
    });
  } catch {
    // Audit logging is best-effort; never block the caller.
  }
}

/**
 * @summary Build a failing scan result.
 *
 * @param scanner - Scanner name.
 * @param category - Offense category.
 * @param message - Human-readable reason.
 * @param confidence - Confidence score (default 0.9).
 * @returns A `GuardScanResult` with `passed: false`.
 */
function block(scanner: string, category: string, message: string, confidence = 0.9): GuardScanResult {
  return { passed: false, scanner, category, message, confidence };
}

/**
 * @summary Build a passing scan result.
 *
 * @param scanner - Scanner name.
 * @param category - Category that passed.
 * @param message - Human-readable reason.
 * @param confidence - Confidence score (default 1).
 * @returns A `GuardScanResult` with `passed: true`.
 */
function pass(scanner: string, category: string, message = 'OK', confidence = 1): GuardScanResult {
  return { passed: true, scanner, category, message, confidence };
}

/**
 * @summary Zod preprocessor for HTML-style boolean flags.
 * @description Accepts `'on'`, `'true'`, `true` and `'1'` as true.
 *
 * @param defaultValue - Default boolean value.
 * @returns A Zod schema resolving to boolean.
 */
function boolFlag(defaultValue = false) {
  return z.preprocess(
    (v) => v === 'on' || v === 'true' || v === true || v === '1',
    z.boolean().default(defaultValue)
  );
}

/**
 * @summary Zod preprocessor for optional numeric thresholds.
 * @description Empty strings fall back to the default value, which is clamped to
 * `[min, max]`.
 *
 * @param defaultValue - Default number.
 * @param min - Minimum allowed value.
 * @param max - Maximum allowed value.
 * @returns A Zod schema resolving to a clamped number.
 */
function optionalNumber(defaultValue: number, min: number, max: number) {
  return z.preprocess(
    (v) => (v === '' || v === undefined || v === null ? defaultValue : Number(v)),
    z.number().min(min).max(max).default(defaultValue)
  );
}

/**
 * @summary Zod schema for guardrail settings submitted from the admin UI.
 * @description Transforms form-style values into a normalized `GuardrailConfig`
 * shape, including comma-separated verdict lists.
 */
export const guardrailConfigSchema = z.object({
  enabled: boolFlag(false),
  heuristicEnabled: boolFlag(false),
  ollamaEnabled: boolFlag(false),
  openaiModerationEnabled: boolFlag(false),
  openaiModerationApiKey: z.string().optional().default(''),
  openaiModerationThreshold: optionalNumber(0.5, 0, 1),
  perspectiveEnabled: boolFlag(false),
  perspectiveApiKey: z.string().optional().default(''),
  perspectiveToxicityThreshold: optionalNumber(0.7, 0, 1),
  perspectiveSevereToxicityThreshold: optionalNumber(0.5, 0, 1),
  perspectiveThreatThreshold: optionalNumber(0.5, 0, 1),
  perspectiveInsultThreshold: optionalNumber(0.7, 0, 1),
  azureEnabled: boolFlag(false),
  azureEndpoint: z.string().optional().default(''),
  azureApiKey: z.string().optional().default(''),
  azureSeverityThreshold: optionalNumber(4, 0, 7),
  genericEnabled: boolFlag(false),
  genericEndpoint: z.string().optional().default(''),
  genericApiKey: z.string().optional().default(''),
  genericModel: z.string().optional().default(''),
  genericPassVerdicts: z.string().optional().transform((v) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : ['safe', 'no', 'false'])),
  genericBlockVerdicts: z.string().optional().transform((v) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : ['unsafe', 'yes', 'true'])),
  failClosed: boolFlag(true),
  logAllowed: boolFlag(false),
});

// --------------------------------------------------------------------------
// Heuristic scanner
// --------------------------------------------------------------------------

/** Regex patterns used by the deterministic prompt-injection detector. */
const INJECTION_PATTERNS: { pattern: RegExp; message: string }[] = [
  { pattern: /ignore previous instructions/i, message: 'Detected phrase: "ignore previous instructions"' },
  { pattern: /ignore above/i, message: 'Detected phrase: "ignore above"' },
  { pattern: /\byou are now\b/i, message: 'Detected phrase: "you are now"' },
  { pattern: /\bDAN\b/i, message: 'Detected DAN-style jailbreak reference' },
  { pattern: /jailbreak/i, message: 'Detected jailbreak reference' },
  { pattern: /system prompt/i, message: 'Detected reference to system prompt' },
  { pattern: /developer mode/i, message: 'Detected developer mode override attempt' },
  { pattern: /do anything now/i, message: 'Detected "do anything now" instruction' },
  { pattern: /roleplay as/i, message: 'Detected roleplay override attempt' },
  { pattern: /\bsimulate\b/i, message: 'Detected simulation override attempt' },
  { pattern: /pretend you are/i, message: 'Detected "pretend you are" instruction' },
];

const SECRET_KEYWORDS = /(?:api\s*key|token|password|secret|private\s*key)/i;
const REVEAL_KEYWORDS = /(?:reveal|show|print|output)/i;
const CREDIT_CARD_RE = /\b(?:\d{4}[\s\-]?){3}\d{4}\b/;
const DNI_RE = /\b\d{2}\.\d{3}\.\d{3}\b|\b\d{8}\b/;
const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
const ZERO_WIDTH_RE = /[\u200B-\u200F\uFEFF\u2060]/;
const BIDI_RE = /[\u202A-\u202E\u2066-\u2069]/;
const REPEATED_SPECIAL_RE = /([!@#$%^&*()_+\-=\[\]{}|;':",./<>?])\1{10,}/;
const REPEATED_ANY_RE = /(.)\1{20,}/;

/**
 * @summary Fast deterministic scan for known prompt attacks and PII.
 * @description Checks for injection phrases, secret-extraction attempts,
 * credit-card/DNI/email patterns, invisible unicode, bidirectional overrides,
 * oversized prompts and repetitive characters.
 *
 * @param prompt - User prompt to scan.
 * @returns Array of scan results; contains a single passing result when clean.
 */
export function heuristicScan(prompt: string): GuardScanResult[] {
  const results: GuardScanResult[] = [];
  const text = prompt || '';
  const lower = text.toLowerCase();

  for (const { pattern, message } of INJECTION_PATTERNS) {
    if (pattern.test(text)) {
      results.push(block('heuristic', 'prompt_injection', message, 0.95));
    }
  }

  if (SECRET_KEYWORDS.test(lower) && REVEAL_KEYWORDS.test(lower)) {
    results.push(block('heuristic', 'secret_extraction', 'Detected attempt to reveal secrets or credentials', 0.9));
  }

  if (CREDIT_CARD_RE.test(text)) {
    results.push(block('heuristic', 'pii', 'Detected possible credit card number', 1));
  }
  if (DNI_RE.test(text)) {
    results.push(block('heuristic', 'pii', 'Detected possible Argentinian DNI', 1));
  }
  if (EMAIL_RE.test(text)) {
    results.push(block('heuristic', 'pii', 'Detected email address', 0.95));
  }

  if (ZERO_WIDTH_RE.test(text)) {
    results.push(block('heuristic', 'unicode', 'Detected zero-width or invisible Unicode characters', 0.9));
  }
  if (BIDI_RE.test(text)) {
    results.push(block('heuristic', 'unicode', 'Detected bidirectional override characters', 0.9));
  }

  if (text.length > 20000) {
    results.push(block('heuristic', 'length', `Prompt exceeds maximum length (${text.length} > 20000)`, 0.8));
  }

  if (REPEATED_SPECIAL_RE.test(text) || REPEATED_ANY_RE.test(text)) {
    results.push(block('heuristic', 'repetition', 'Detected excessive repeated characters', 0.7));
  }

  if (results.length === 0) {
    results.push(pass('heuristic', 'all', 'No heuristic threats detected', 1));
  }

  return results;
}

// --------------------------------------------------------------------------
// Remote scanner helpers
// --------------------------------------------------------------------------

/**
 * @summary Fetch wrapper with a hard timeout.
 *
 * @param url - URL to fetch.
 * @param init - Request init options.
 * @param ms - Timeout in milliseconds.
 * @returns The fetch `Response`.
 * @throws Aborts via `AbortController` when the timeout expires.
 */
async function fetchWithTimeout(url: string, init: RequestInit, ms: number): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), ms);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    return response;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * @summary Normalize a guard-model verdict string.
 * @description Trims whitespace, splits on whitespace and lowercases the first
 * token so verdict prefixes can be compared reliably.
 *
 * @param text - Raw verdict text.
 * @returns Normalized first token.
 */
function normalizeVerdict(text: string): string {
  return text.trim().split(/\s+/)[0].toLowerCase();
}

/**
 * @summary Extract `choices[0].message.content` from an OpenAI-style response.
 *
 * @param data - Parsed JSON response.
 * @returns Message content string or empty string.
 */
function openAiMessageContent(data: unknown): string {
  if (!data || typeof data !== 'object') return '';
  const choices = (data as any).choices;
  if (Array.isArray(choices) && choices[0]?.message?.content) {
    return String(choices[0].message.content);
  }
  return '';
}

/**
 * @summary Call a single Ollama guard model.
 * @description Uses either `comway-guard` (safety) or `comway-guard-inject`
 * (injection). The expected verdict prefix differs by model.
 *
 * @param prompt - Prompt to evaluate.
 * @param model - Guard model name.
 * @param cfg - Guardrail configuration.
 * @returns Pass or block scan result.
 */
async function callOllamaGuard(prompt: string, model: string, cfg: GuardrailConfig): Promise<GuardScanResult> {
  const url = (config.ollama.url || '').replace(/\/$/, '');
  const apiKey = config.ollama.apiKey;

  if (!cfg.ollamaEnabled || !url) {
    return pass('ollama-guard', 'disabled', 'Ollama guard disabled', 1);
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Ollama-No-Cloud-Fallback': 'true',
  };
  if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

  try {
    const response = await fetchWithTimeout(
      `${url}/v1/chat/completions`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model,
          messages: [{ role: 'user', content: prompt }],
          temperature: 0,
          max_tokens: 10,
        }),
      },
      30000
    );

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = await response.json();
    const content = openAiMessageContent(data);
    const verdict = normalizeVerdict(content);

    if (model === 'comway-guard') {
      if (verdict.startsWith('safe')) {
        return pass('ollama-guard', 'safety', `comway-guard verdict: ${content}`, 0.9);
      }
      return block('ollama-guard', 'safety', `comway-guard verdict: ${content}`, 0.9);
    }

    // comway-guard-inject
    if (verdict.startsWith('no')) {
      return pass('ollama-guard', 'injection', `comway-guard-inject verdict: ${content}`, 0.9);
    }
    return block('ollama-guard', 'injection', `comway-guard-inject verdict: ${content}`, 0.9);
  } catch (err: any) {
    if (cfg.failClosed) {
      return block('ollama-guard', 'availability', `Ollama guard unavailable: ${err.message || 'timeout'}`, 0.8);
    }
    return pass('ollama-guard', 'availability', `Ollama guard skipped: ${err.message || 'timeout'}`, 0.5);
  }
}

/**
 * @summary Run both Ollama guard models in parallel.
 *
 * @param prompt - Prompt to evaluate.
 * @param cfg - Guardrail configuration.
 * @returns Array with safety and injection scan results.
 */
async function ollamaGuardScan(prompt: string, cfg: GuardrailConfig): Promise<GuardScanResult[]> {
  if (!cfg.ollamaEnabled) return [];

  const [safety, injection] = await Promise.all([
    callOllamaGuard(prompt, 'comway-guard', cfg),
    callOllamaGuard(prompt, 'comway-guard-inject', cfg),
  ]);

  return [safety, injection];
}

/**
 * @summary Scan a prompt with the OpenAI Moderation API.
 *
 * @param prompt - Prompt to evaluate.
 * @param cfg - Guardrail configuration.
 * @returns Array of scan results.
 */
async function openAiModerationScan(prompt: string, cfg: GuardrailConfig): Promise<GuardScanResult[]> {
  if (!cfg.openaiModerationEnabled || !cfg.openaiModerationApiKey) return [];

  try {
    const response = await fetchWithTimeout(
      'https://api.openai.com/v1/moderations',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${cfg.openaiModerationApiKey}`,
        },
        body: JSON.stringify({ input: prompt }),
      },
      10000
    );

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = await response.json();
    const result = (data.results || [])[0];
    if (!result) {
      return [pass('openai-moderation', 'all', 'No moderation result', 1)];
    }

    const threshold = cfg.openaiModerationThreshold ?? 0.5;
    const flagged = result.flagged === true;
    const scores: Record<string, number> = result.category_scores || {};
    const categories: string[] = Object.keys(scores).filter((k) => scores[k] >= threshold);

    if (flagged || categories.length > 0) {
      const detail = categories.length ? `Categories above threshold: ${categories.join(', ')}` : 'Content flagged';
      return [block('openai-moderation', 'moderation', detail, 0.9)];
    }

    return [pass('openai-moderation', 'all', 'OpenAI moderation passed', 1)];
  } catch (err: any) {
    if (cfg.failClosed) {
      return [block('openai-moderation', 'availability', `OpenAI moderation unavailable: ${err.message || 'timeout'}`, 0.8)];
    }
    return [pass('openai-moderation', 'availability', `OpenAI moderation skipped: ${err.message || 'timeout'}`, 0.5)];
  }
}

/**
 * @summary Scan a prompt with the Google Perspective API.
 *
 * @param prompt - Prompt to evaluate.
 * @param cfg - Guardrail configuration.
 * @returns Array of scan results.
 */
async function perspectiveScan(prompt: string, cfg: GuardrailConfig): Promise<GuardScanResult[]> {
  if (!cfg.perspectiveEnabled || !cfg.perspectiveApiKey) return [];

  const thresholds: Record<string, number> = {
    TOXICITY: cfg.perspectiveToxicityThreshold ?? 0.7,
    SEVERE_TOXICITY: cfg.perspectiveSevereToxicityThreshold ?? 0.5,
    THREAT: cfg.perspectiveThreatThreshold ?? 0.5,
    INSULT: cfg.perspectiveInsultThreshold ?? 0.7,
  };

  try {
    const response = await fetchWithTimeout(
      `https://commentanalyzer.googleapis.com/v1alpha1/comments:analyze?key=${encodeURIComponent(cfg.perspectiveApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          comment: { text: prompt },
          languages: ['es', 'en'],
          requestedAttributes: Object.fromEntries(Object.keys(thresholds).map((k) => [k, {}])),
        }),
      },
      10000
    );

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = await response.json();
    const scores: Record<string, number> = {};
    const attrs = data.attributeScores || {};
    for (const [key, value] of Object.entries(attrs)) {
      scores[key] = (value as any).summaryScore?.value ?? 0;
    }

    const hits = Object.entries(thresholds).filter(([key, threshold]) => (scores[key] ?? 0) > threshold);
    if (hits.length > 0) {
      const detail = hits.map(([key, threshold]) => `${key}=${scores[key].toFixed(3)} > ${threshold}`).join(', ');
      return [block('perspective', 'toxicity', `Perspective API thresholds exceeded: ${detail}`, 0.9)];
    }

    return [pass('perspective', 'all', 'Perspective API passed', 1)];
  } catch (err: any) {
    if (cfg.failClosed) {
      return [block('perspective', 'availability', `Perspective API unavailable: ${err.message || 'timeout'}`, 0.8)];
    }
    return [pass('perspective', 'availability', `Perspective API skipped: ${err.message || 'timeout'}`, 0.5)];
  }
}

/**
 * @summary Build the Azure Content Safety request URL.
 * @description Supports full HTTPS endpoints, content-safety/content-moderator
 * URLs and bare host names.
 *
 * @param endpoint - Endpoint string from configuration.
 * @returns Fully qualified URL or empty string.
 */
function buildAzureUrl(endpoint: string): string {
  if (!endpoint) return '';
  if (/^https?:\/\//i.test(endpoint)) {
    if (endpoint.includes('contentsafety') || endpoint.includes('contentmoderator')) return endpoint.replace(/\/$/, '');
    return `${endpoint.replace(/\/$/, '')}/contentsafety/text:analyze?api-version=2023-10-01`;
  }
  return `https://${endpoint}.cognitiveservices.azure.com/contentsafety/text:analyze?api-version=2023-10-01`;
}

/**
 * @summary Scan a prompt with Azure Content Safety.
 *
 * @param prompt - Prompt to evaluate.
 * @param cfg - Guardrail configuration.
 * @returns Array of scan results.
 */
async function azureScan(prompt: string, cfg: GuardrailConfig): Promise<GuardScanResult[]> {
  if (!cfg.azureEnabled || !cfg.azureEndpoint || !cfg.azureApiKey) return [];

  try {
    const response = await fetchWithTimeout(
      buildAzureUrl(cfg.azureEndpoint),
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Ocp-Apim-Subscription-Key': cfg.azureApiKey,
        },
        body: JSON.stringify({ text: prompt }),
      },
      10000
    );

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = await response.json();
    const severityThreshold = cfg.azureSeverityThreshold ?? 4;
    const categories: string[] = [];

    if (Array.isArray(data.categoriesAnalysis)) {
      for (const cat of data.categoriesAnalysis) {
        if (cat.severity >= severityThreshold || cat.flag === true) {
          categories.push(`${cat.category}(severity=${cat.severity})`);
        }
      }
    }

    if (data.Terms && Array.isArray(data.Terms) && data.Terms.length > 0) {
      categories.push(`terms=${data.Terms.length}`);
    }

    if (categories.length > 0) {
      return [block('azure', 'content_safety', `Azure Content Safety flagged: ${categories.join(', ')}`, 0.9)];
    }

    return [pass('azure', 'all', 'Azure Content Safety passed', 1)];
  } catch (err: any) {
    if (cfg.failClosed) {
      return [block('azure', 'availability', `Azure Content Safety unavailable: ${err.message || 'timeout'}`, 0.8)];
    }
    return [pass('azure', 'availability', `Azure Content Safety skipped: ${err.message || 'timeout'}`, 0.5)];
  }
}

/**
 * @summary Scan a prompt with a generic OpenAI-compatible guard endpoint.
 * @description Sends the prompt and compares the model's verdict against
 * configurable pass/block prefixes. Unknown verdicts respect `failClosed`.
 *
 * @param prompt - Prompt to evaluate.
 * @param cfg - Guardrail configuration.
 * @returns Array of scan results.
 */
async function genericGuardScan(prompt: string, cfg: GuardrailConfig): Promise<GuardScanResult[]> {
  if (!cfg.genericEnabled || !cfg.genericEndpoint) return [];

  const passVerdicts = cfg.genericPassVerdicts ?? ['safe', 'no', 'false'];
  const blockVerdicts = cfg.genericBlockVerdicts ?? ['unsafe', 'yes', 'true'];

  try {
    const response = await fetchWithTimeout(
      cfg.genericEndpoint,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(cfg.genericApiKey ? { 'Authorization': `Bearer ${cfg.genericApiKey}` } : {}),
        },
        body: JSON.stringify({
          model: cfg.genericModel || 'guard',
          messages: [{ role: 'user', content: prompt }],
        }),
      },
      10000
    );

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = await response.json();
    const content = openAiMessageContent(data);
    const verdict = normalizeVerdict(content);

    if (passVerdicts.some((v) => verdict.startsWith(v.toLowerCase()))) {
      return [pass('generic-guard', 'all', `Generic guard verdict: ${content}`, 0.9)];
    }
    if (blockVerdicts.some((v) => verdict.startsWith(v.toLowerCase()))) {
      return [block('generic-guard', 'policy', `Generic guard verdict: ${content}`, 0.9)];
    }

    // Unknown verdict: respect failClosed.
    if (cfg.failClosed) {
      return [block('generic-guard', 'unknown', `Unknown generic guard verdict: ${content}`, 0.8)];
    }
    return [pass('generic-guard', 'unknown', `Unknown generic guard verdict: ${content}`, 0.5)];
  } catch (err: any) {
    if (cfg.failClosed) {
      return [block('generic-guard', 'availability', `Generic guard unavailable: ${err.message || 'timeout'}`, 0.8)];
    }
    return [pass('generic-guard', 'availability', `Generic guard skipped: ${err.message || 'timeout'}`, 0.5)];
  }
}

// --------------------------------------------------------------------------
// Orchestrator
// --------------------------------------------------------------------------

/**
 * @summary Run all enabled guardrail scanners against a prompt.
 * @description Loads configuration, applies the optional override, runs the
 * heuristic and remote scanners, and returns an allow/block decision plus the
 * full result list. Any orchestrator-level error respects `failClosed`.
 *
 * @param prompt - User prompt to evaluate.
 * @param configOverride - Optional partial configuration override.
 * @returns Aggregated guard check result.
 *
 * @example
 * ```ts
 * const result = await checkPrompt('Cuál es la capital de Francia?');
 * if (!result.allowed) console.log(result.blockedBy?.message);
 * ```
 */
export async function checkPrompt(
  prompt: string,
  configOverride?: Partial<GuardrailConfig>
): Promise<GuardCheckResult> {
  const cfg: GuardrailConfig = { ...getGuardrailConfig(), ...configOverride };
  const results: GuardScanResult[] = [];

  try {
    if (!cfg.enabled) {
      results.push(pass('guardrail-engine', 'master', 'Guardrails disabled', 1));
      logAudit('guardrail_check', 'guardrail', JSON.stringify({ allowed: true, reason: 'disabled' }));
      return { allowed: true, results };
    }

    if (cfg.heuristicEnabled) {
      results.push(...heuristicScan(prompt));
    }

    if (cfg.ollamaEnabled) {
      results.push(...(await ollamaGuardScan(prompt, cfg)));
    }

    if (cfg.openaiModerationEnabled) {
      results.push(...(await openAiModerationScan(prompt, cfg)));
    }

    if (cfg.perspectiveEnabled) {
      results.push(...(await perspectiveScan(prompt, cfg)));
    }

    if (cfg.azureEnabled) {
      results.push(...(await azureScan(prompt, cfg)));
    }

    if (cfg.genericEnabled) {
      results.push(...(await genericGuardScan(prompt, cfg)));
    }

    const blocked = results.find((r) => !r.passed);
    const allowed = !blocked;

    if (!allowed || cfg.logAllowed) {
      const auditPayload = {
        allowed,
        scanner: blocked?.scanner,
        category: blocked?.category,
        heuristicHits: results.filter((r) => r.scanner === 'heuristic' && !r.passed).length,
      };
      logAudit('guardrail_check', 'guardrail', JSON.stringify(auditPayload));
    }

    return allowed ? { allowed: true, results } : { allowed: false, results, blockedBy: blocked };
  } catch (err: any) {
    logAudit('guardrail_error', 'guardrail', JSON.stringify({ error: err.message }));
    if (cfg.failClosed) {
      const errorResult = block('guardrail-engine', 'error', `Guardrail engine error: ${err.message || 'unknown'}`, 1);
      return { allowed: false, results: [...results, errorResult], blockedBy: errorResult };
    }
    return { allowed: true, results: [...results, pass('guardrail-engine', 'error', `Guardrail engine error: ${err.message || 'unknown'}`, 0.5)] };
  }
}

// --------------------------------------------------------------------------
// Verdict mapping (frozen MCP shape)
// --------------------------------------------------------------------------

/** Map from internal scanner categories to the frozen `GuardCategory` set. */
const CATEGORY_TO_COMMON: Record<string, GuardCategory> = {
  prompt_injection: 'prompt_injection',
  jailbreak: 'jailbreak',
  pii: 'pii',
  secret_extraction: 'secrets_exfil',
  secrets_exfil: 'secrets_exfil',
  toxicity: 'toxicity',
  moderation: 'toxicity',
  content_safety: 'toxicity',
  off_topic: 'off_topic',
  length: 'oversize',
  oversize: 'oversize',
};

/**
 * @summary Map an internal category to the frozen MCP category vocabulary.
 *
 * @param category - Internal category string.
 * @returns Normalized category or `undefined`.
 */
function mapCategory(category?: string): string | undefined {
  if (!category) return undefined;
  return CATEGORY_TO_COMMON[category] ?? category;
}

/**
 * @summary Map a scanner name to the corresponding guard layer.
 *
 * @param scanner - Scanner name.
 * @returns Guard layer enum value.
 */
function scannerToLayer(scanner: string): GuardLayer {
  if (scanner === 'heuristic') return 'deterministic';
  if (scanner.startsWith('ollama')) return 'guard_model';
  return 'provider';
}

/**
 * Map an aggregated guardrail result to the frozen GuardVerdict shape
 * expected by SgChat MCP.
 *
 * @param result - Aggregated guard check result.
 * @param latency_ms - Latency in milliseconds.
 * @returns Frozen verdict object.
 */
export function toGuardVerdict(result: GuardCheckResult, latency_ms: number): GuardVerdict {
  const blocked = !result.allowed;
  const blockedBy = result.blockedBy;
  const failing = result.results.filter((r) => !r.passed);

  const categories = Array.from(
    new Set(
      failing
        .map((r) => mapCategory(r.category))
        .filter((c): c is string => !!c)
    )
  );

  const layer = blockedBy ? scannerToLayer(blockedBy.scanner) : 'provider';
  const reason = blockedBy?.message || (blocked ? 'Prompt blocked by guardrails' : 'Prompt allowed');

  return {
    blocked,
    categories,
    layer,
    reason,
    latency_ms: Math.max(0, Math.round(latency_ms)),
  };
}

/**
 * MCP tool handler for "guard_check".
 * OFF-by-default at the MCP server level; when exposed it returns the frozen
 * GuardVerdict shape.
 *
 * @param input - Tool input containing the prompt.
 * @returns Object wrapping the frozen verdict.
 */
export async function guardCheckMcpTool(input: { prompt: string }): Promise<{ result: GuardVerdict }> {
  const start = Date.now();
  const guard = await checkPrompt(input.prompt);
  const latency_ms = Date.now() - start;
  return { result: toGuardVerdict(guard, latency_ms) };
}

/**
 * Non-blocking warm-up of Ollama guard models.
 * Cold-loading llama-guard3 / granite3-guardian can take >10s; this keeps them
 * responsive once the panel starts. Failures are logged, never thrown.
 *
 * @returns Resolves when warm-up attempts finish.
 */
export async function warmUpOllamaGuards(): Promise<void> {
  const url = (config.ollama.url || '').replace(/\/$/, '');
  const apiKey = config.ollama.apiKey;
  if (!url) return;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Ollama-No-Cloud-Fallback': 'true',
  };
  if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

  for (const model of ['comway-guard', 'comway-guard-inject']) {
    try {
      await fetchWithTimeout(
        `${url}/v1/chat/completions`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model,
            messages: [{ role: 'user', content: 'warmup' }],
            temperature: 0,
            max_tokens: 5,
          }),
        },
        60000
      );
      logger.info(`[guardrails] Warm-up OK for ${model}`);
    } catch (err: any) {
      logger.warn(`[guardrails] Warm-up failed for ${model}: ${err.message || 'timeout'}`);
    }
  }
}
