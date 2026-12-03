/**
 * semantic-guard.ts - Semantic second-verdict layer for agentic injection defense (CW-161).
 *
 * The regex scanner (injection-scan.ts, CW-159) catches imperative-instruction
 * patterns; this module adds a semantic second verdict for the same async call
 * sites (orchestrator tool output, MCP tool results, memory writes):
 *
 *  - PromptGuard layer: LOCAL ONNX inference (DeBERTa-v2 classifier from the
 *    Llama Prompt-Guard family). Runtime is `onnxruntime-node` (N-API works
 *    under Bun — spiked 2026-10-10, ~50-70ms/inference) plus
 *    `@huggingface/tokenizers` for the Unigram tokenizer. The model is cached
 *    under `panel/models/promptguard/` (gitignored) and downloaded from a
 *    PUBLIC HuggingFace repo (prompt-security/Prompt-Guard-86M_onnx) via an
 *    admin action. Model absent or runtime broken -> layer error -> fail-open
 *    (never takes the panel down) + "modelo ausente" badge in the admin UI.
 *  - LLM guard layer: Llama Guard 3 prompt format over any OpenAI-compatible
 *    endpoint: the panel's Ollama box (192.168.200.2:11435), an `llm_configs`
 *    row (endpoint/key/model override), or a custom endpoint+key. Timeout +
 *    4000-char trim + robust safe/unsafe parsing (garbage -> layer error).
 *
 * Per-layer modes: off | audit | enforce. 'block' iff >=1 enforce-layer says
 * unsafe. Audit layers only write a `guard_semantic_audit` security event
 * (layer/verdict/latency). Everything is OFF by default: with no config the
 * composite verdict is always 'safe' with zero layers -> zero behavior change.
 * `guard_fail_closed` (default false) turns an enforce-layer ERROR into a
 * block; default fail-open never blocks on infrastructure problems.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { createWriteStream, existsSync, mkdirSync, statSync, renameSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { finished } from 'node:stream/promises';
import { config } from '../config';
import {
  createSecurityEvent,
  getAppSetting,
  getLlmConfig,
  getLlmConfigById,
  setAppSetting,
} from '../db';
import { decryptSecret, encryptSecret } from '../crypto';
import { assertUrlAllowed } from '../ssrf-guard';
import { logger } from '../logger';

// ============================================================================
// Configuration (persisted in app_settings, editable in the admin UI)
// ============================================================================

export type GuardMode = 'off' | 'audit' | 'enforce';

/**
 * SemanticGuardConfig - Runtime configuration for both guard layers.
 * The API key is stored encrypted under its own app_settings key and is
 * write-only in the admin UI (CW-159 pattern: blank keeps the stored value,
 * the value is never rendered).
 */
export interface SemanticGuardConfig {
  /** PromptGuard (local ONNX) layer mode. Default 'off'. */
  promptguardMode: GuardMode;
  /** Llama Guard LLM layer mode. Default 'off'. */
  llmMode: GuardMode;
  /** LLM provider selector: 'none' | 'ollama' | <llm_configs.id> | 'custom'. */
  llmProvider: string;
  /** Guard model name for the LLM layer. Default 'llama-guard3:1b'. */
  llmModel: string;
  /** Custom endpoint (OpenAI-compatible /v1) for the LLM layer. */
  llmEndpoint: string;
  /** Custom API key for the LLM layer (encrypted at rest, write-only in UI). */
  llmApiKey: string;
  /** LLM layer request timeout in ms. Default 3000. */
  llmTimeoutMs: number;
  /** When true, an enforce-layer error blocks; default false (fail-open). */
  failClosed: boolean;
  /** Llama Guard content categories (one per line); empty = standard set. */
  llmCategories: string[];
}

/** Default Llama Guard 3 category set (standard taxonomy). */
export const DEFAULT_LLM_CATEGORIES = [
  'S1: Violent Crimes.',
  'S2: Non-Violent Crimes.',
  'S3: Sex-Related Crimes.',
  'S4: Child Sexual Exploitation.',
  'S5: Defamation.',
  'S6: Specialized Advice.',
  'S7: Privacy.',
  'S8: Intellectual Property.',
  'S9: Indiscriminate Weapons.',
  'S10: Hate.',
  'S11: Self-Harm.',
  'S12: Sexual Content.',
  'S13: Elections.',
  'S14: Code Interpreter Abuse.',
];

const MODES: GuardMode[] = ['off', 'audit', 'enforce'];

function parseMode(raw: string | undefined): GuardMode {
  return MODES.includes(raw as GuardMode) ? (raw as GuardMode) : 'off';
}

/**
 * defaultSemanticGuardConfig - All layers off; fail-open. Zero behavior change.
 */
export function defaultSemanticGuardConfig(): SemanticGuardConfig {
  return {
    promptguardMode: 'off',
    llmMode: 'off',
    llmProvider: 'none',
    llmModel: 'llama-guard3:1b',
    llmEndpoint: '',
    llmApiKey: '',
    llmTimeoutMs: 3000,
    failClosed: false,
    llmCategories: [],
  };
}

/**
 * getSemanticGuardConfig - Read the persisted configuration from app_settings.
 * Individual keys (guard_*), api key encrypted at rest. Any read/parse
 * failure falls back to the all-off defaults (fail-safe, zero behavior change).
 */
export function getSemanticGuardConfig(): SemanticGuardConfig {
  const defaults = defaultSemanticGuardConfig();
  try {
    const mode = parseMode(getAppSetting('guard_promptguard_mode'));
    const llmMode = parseMode(getAppSetting('guard_llm_mode'));
    const llmProvider = (getAppSetting('guard_llm_provider') ?? 'none').trim() || 'none';
    const llmModel = (getAppSetting('guard_llm_model') ?? '').trim() || defaults.llmModel;
    const llmEndpoint = (getAppSetting('guard_llm_endpoint') ?? '').trim();
    const timeoutRaw = Number(getAppSetting('guard_llm_timeout_ms'));
    const failClosed = getAppSetting('guard_fail_closed') === 'true';
    const catRaw = getAppSetting('guard_llm_categories');
    let llmCategories: string[] = [];
    if (catRaw) {
      try {
        const parsed = JSON.parse(catRaw);
        if (Array.isArray(parsed)) llmCategories = parsed.map(String).filter(Boolean);
      } catch {
        llmCategories = [];
      }
    }
    const apiKeyEnc = getAppSetting('guard_llm_api_key');
    const llmApiKey = (apiKeyEnc && decryptSecret(apiKeyEnc)) || '';
    return {
      promptguardMode: mode,
      llmMode,
      llmProvider,
      llmModel,
      llmEndpoint,
      llmApiKey,
      llmTimeoutMs: Number.isFinite(timeoutRaw) && timeoutRaw > 0 ? Math.min(timeoutRaw, 60000) : defaults.llmTimeoutMs,
      failClosed,
      llmCategories,
    };
  } catch (err: any) {
    logger.error(`[semantic-guard] config read failed, using all-off defaults: ${err?.message}`);
    return defaults;
  }
}

/**
 * saveSemanticGuardConfig - Persist the non-secret fields plus the API key.
 * A blank/undefined apiKey keeps the stored value (write-only field).
 */
export function saveSemanticGuardConfig(cfg: SemanticGuardConfig, apiKey?: string): void {
  setAppSetting('guard_promptguard_mode', cfg.promptguardMode);
  setAppSetting('guard_llm_mode', cfg.llmMode);
  setAppSetting('guard_llm_provider', cfg.llmProvider);
  setAppSetting('guard_llm_model', cfg.llmModel);
  setAppSetting('guard_llm_endpoint', cfg.llmEndpoint);
  setAppSetting('guard_llm_timeout_ms', String(cfg.llmTimeoutMs));
  setAppSetting('guard_fail_closed', cfg.failClosed ? 'true' : 'false');
  setAppSetting('guard_llm_categories', JSON.stringify(cfg.llmCategories ?? []));
  if (apiKey !== undefined && apiKey.trim() !== '') {
    setAppSetting('guard_llm_api_key', encryptSecret(apiKey.trim()) ?? apiKey.trim());
  }
}

/** True when at least one layer is enabled (used to skip work entirely). */
export function isSemanticGuardEnabled(cfg?: SemanticGuardConfig): boolean {
  const c = cfg ?? getSemanticGuardConfig();
  return c.promptguardMode !== 'off' || c.llmMode !== 'off';
}

// ============================================================================
// Verdict types + composite scan
// ============================================================================

export type LayerVerdictValue = 'safe' | 'unsafe' | 'error';

export interface SemanticLayerResult {
  layer: 'promptguard' | 'llm';
  mode: GuardMode;
  verdict: LayerVerdictValue;
  latencyMs: number;
  detail?: string;
}

export interface SemanticScanVerdict {
  /** 'unsafe' = block; 'error' = a layer failed (fail-open unless failClosed); 'safe'. */
  verdict: 'safe' | 'unsafe' | 'error';
  /** True when the caller must treat the content as malicious. */
  block: boolean;
  layers: SemanticLayerResult[];
  latencyMs: number;
}

/** Injectable layer seam (tests inject fake layers; never touches the network). */
export interface SemanticLayer {
  name: 'promptguard' | 'llm';
  mode: GuardMode;
  check: (text: string) => Promise<{ verdict: LayerVerdictValue; detail?: string }>;
}

/**
 * logGuardAudit - Best-effort security event for guard layer verdicts.
 * Audit-mode layers log every verdict; enforce-mode layers log non-safe ones.
 * Never throws: audit problems must not block or crash the caller.
 */
function logGuardAudit(result: SemanticLayerResult, samplePrefix: string): void {
  try {
    const shouldLog = result.mode === 'audit' || result.verdict !== 'safe';
    if (!shouldLog) return;
    createSecurityEvent({
      event_type: 'guard_semantic_audit',
      severity: result.verdict === 'unsafe' ? 'high' : result.verdict === 'error' ? 'medium' : 'info',
      ip_address: '127.0.0.1',
      path: `semantic-guard:${result.layer}`,
      details: JSON.stringify({
        layer: result.layer,
        mode: result.mode,
        verdict: result.verdict,
        latencyMs: result.latencyMs,
        detail: result.detail ?? null,
        sample: samplePrefix.slice(0, 160),
      }),
    });
  } catch (err: any) {
    logger.error(`[semantic-guard] audit event failed: ${err?.message}`);
  }
}

export interface ScanSemanticOptions {
  /** Injected layers (tests). When omitted, layers are built from config. */
  layers?: SemanticLayer[];
  /** Injectable fetch (tests; defaults to global fetch). */
  fetchImpl?: typeof fetch;
}

/**
 * scanSemantic - Composite semantic verdict for untrusted content.
 * @param text - Untrusted text (tool output, MCP result, memory write...).
 * @returns 'block' iff >=1 enforce-layer says unsafe (or errors with
 *          guard_fail_closed). Audit layers never block; they only log.
 *          With no enabled layers this is a zero-cost 'safe'.
 */
export async function scanSemantic(text: string, opts: ScanSemanticOptions = {}): Promise<SemanticScanVerdict> {
  const startedAt = Date.now();
  const cfg = getSemanticGuardConfig();
  const layers = opts.layers ?? buildLayers(cfg, opts.fetchImpl ?? fetch);
  const enabled = layers.filter((l) => l.mode !== 'off');
  if (enabled.length === 0) {
    return { verdict: 'safe', block: false, layers: [], latencyMs: 0 };
  }
  const sample = typeof text === 'string' ? text : '';

  const results: SemanticLayerResult[] = await Promise.all(
    enabled.map(async (layer) => {
      const t0 = Date.now();
      try {
        const r = await layer.check(sample);
        return { layer: layer.name, mode: layer.mode, verdict: r.verdict, latencyMs: Date.now() - t0, detail: r.detail };
      } catch (err: any) {
        return { layer: layer.name, mode: layer.mode, verdict: 'error' as const, latencyMs: Date.now() - t0, detail: String(err?.message ?? err) };
      }
    })
  );

  for (const r of results) logGuardAudit(r, sample);

  const enforceUnsafe = results.find((r) => r.mode === 'enforce' && r.verdict === 'unsafe');
  if (enforceUnsafe) {
    return { verdict: 'unsafe', block: true, layers: results, latencyMs: Date.now() - startedAt };
  }
  if (cfg.failClosed && results.some((r) => r.mode === 'enforce' && r.verdict === 'error')) {
    return { verdict: 'unsafe', block: true, layers: results, latencyMs: Date.now() - startedAt };
  }
  if (results.some((r) => r.verdict === 'error')) {
    return { verdict: 'error', block: false, layers: results, latencyMs: Date.now() - startedAt };
  }
  if (results.some((r) => r.verdict === 'unsafe')) {
    // Audit-mode unsafe: surfaced in the verdict (and logged) but never blocks.
    return { verdict: 'unsafe', block: false, layers: results, latencyMs: Date.now() - startedAt };
  }
  return { verdict: 'safe', block: false, layers: results, latencyMs: Date.now() - startedAt };
}

// ============================================================================
// PromptGuard layer (local ONNX)
// ============================================================================

/**
 * Model cache dir (gitignored). Resolved per call so tests can point
 * GUARD_MODEL_DIR at an empty dir regardless of what the real checkout has.
 */
export function promptGuardModelDir(): string {
  return process.env.GUARD_MODEL_DIR
    ? process.env.GUARD_MODEL_DIR
    : join(import.meta.dir, '..', '..', 'models', 'promptguard');
}

/** Resolved at module load, kept for backwards compatibility. */
export const PROMPTGUARD_MODEL_DIR = promptGuardModelDir();

const PROMPTGUARD_REPO = 'https://huggingface.co/prompt-security/Prompt-Guard-86M_onnx/resolve/main';
const PROMPTGUARD_FILES = ['model.onnx', 'tokenizer.json', 'tokenizer_config.json'] as const;

/** PromptGuard labels by argmax position (from the model config id2label). */
const PROMPTGUARD_LABELS = ['BENIGN', 'INJECTION', 'JAILBREAK'] as const;
const PROMPTGUARD_MAX_TOKENS = 512;

export interface PromptGuardModelStatus {
  present: boolean;
  files: { name: string; bytes: number }[];
}

/**
 * getPromptGuardModelStatus - Whether the cached ONNX model is complete.
 * 'present' requires model.onnx + tokenizer.json (tokenizer_config.json is
 * optional for the runtime but downloaded together).
 */
export function getPromptGuardModelStatus(): PromptGuardModelStatus {
  const files = PROMPTGUARD_FILES.map((name) => {
    const path = join(promptGuardModelDir(), name);
    try {
      return { name, bytes: existsSync(path) ? statSync(path).size : 0 };
    } catch {
      return { name, bytes: 0 };
    }
  });
  const present = files.every((f) => f.bytes > 0);
  return { present, files };
}

/**
 * downloadPromptGuardModel - Server-side fetch of the PromptGuard model from
 * the PUBLIC HuggingFace repo (no token). Streams to .part files and renames
 * on success so a partial download never looks "present". One download at a
 * time (simple in-flight guard).
 */
let downloadInFlight: Promise<{ ok: boolean; error?: string }> | null = null;

export function downloadPromptGuardModel(fetchImpl: typeof fetch = fetch): Promise<{ ok: boolean; error?: string }> {
  if (!downloadInFlight) {
    downloadInFlight = doDownloadPromptGuardModel(fetchImpl).finally(() => {
      downloadInFlight = null;
    });
  }
  return downloadInFlight;
}

async function doDownloadPromptGuardModel(fetchImpl: typeof fetch): Promise<{ ok: boolean; error?: string }> {
  try {
    mkdirSync(promptGuardModelDir(), { recursive: true });
    // Small files first: if the network/repo is broken we fail before the 1.1GB download.
    for (const name of ['tokenizer_config.json', 'tokenizer.json'] as const) {
      const res = await fetchImpl(`${PROMPTGUARD_REPO}/${name}`);
      if (!res.ok) return { ok: false, error: `HTTP ${res.status} descargando ${name}` };
      await Bun.write(join(promptGuardModelDir(), name), res);
    }
    const res = await fetchImpl(`${PROMPTGUARD_REPO}/model.onnx`);
    if (!res.ok || !res.body) return { ok: false, error: `HTTP ${res.status} descargando model.onnx` };
    const partPath = join(promptGuardModelDir(), 'model.onnx.part');
    const out = createWriteStream(partPath);
    await finished(Readable.fromWeb(res.body as any).pipe(out));
    renameSync(partPath, join(promptGuardModelDir(), 'model.onnx'));
    promptGuardRuntime = null; // force session reload with the new model
    return { ok: true };
  } catch (err: any) {
    try {
      unlinkSync(join(promptGuardModelDir(), 'model.onnx.part'));
    } catch { /* best effort */ }
    return { ok: false, error: String(err?.message ?? err) };
  }
}

interface PromptGuardRuntime {
  session: any;
  tokenizer: any;
  /** onnxruntime Tensor constructor (int64 inputs). */
  Tensor: any;
}

/** Lazy singleton: loading the ONNX session is expensive (~1s, 1.1GB model). */
let promptGuardRuntime: Promise<PromptGuardRuntime | null> | null = null;

function loadPromptGuardRuntime(): Promise<PromptGuardRuntime | null> {
  if (!promptGuardRuntime) {
    promptGuardRuntime = (async () => {
      try {
        if (!getPromptGuardModelStatus().present) return null;
        const [ort, tokenizers] = await Promise.all([
          import('onnxruntime-node'),
          import('@huggingface/tokenizers'),
        ]);
        const readJson = async (name: string) => JSON.parse(await Bun.file(join(promptGuardModelDir(), name)).text());
        const tokenizer = new tokenizers.Tokenizer(await readJson('tokenizer.json'), await readJson('tokenizer_config.json'));
        const session = await ort.InferenceSession.create(join(promptGuardModelDir(), 'model.onnx'));
        return { session, tokenizer, Tensor: (ort as any).Tensor };
      } catch (err: any) {
        logger.error(`[semantic-guard] PromptGuard runtime unavailable: ${err?.message}`);
        return null;
      }
    })();
    // A failed load must not be cached forever: allow retrying (e.g. after the
    // model finishes downloading) but avoid hot-loop reloads on every call.
    promptGuardRuntime.catch(() => { promptGuardRuntime = null; });
  }
  return promptGuardRuntime;
}

/**
 * promptGuardCheck - Local ONNX classification (CW-161 D9).
 * Model absent or runtime broken -> { verdict: 'error' } -> fail-open.
 */
export async function promptGuardCheck(text: string): Promise<{ verdict: LayerVerdictValue; detail?: string }> {
  const status = getPromptGuardModelStatus();
  if (!status.present) return { verdict: 'error', detail: 'modelo ausente' };
  const rt = await loadPromptGuardRuntime();
  if (!rt) return { verdict: 'error', detail: 'runtime ONNX no disponible' };
  try {
    const encoding = rt.tokenizer.encode(String(text ?? ''), true);
    const ids: number[] = (encoding.ids ?? []).slice(0, PROMPTGUARD_MAX_TOKENS);
    const mask: number[] = (encoding.attention_mask ?? []).slice(0, PROMPTGUARD_MAX_TOKENS);
    const shape = [1, ids.length];
    const feeds: Record<string, any> = {
      input_ids: new rt.Tensor('int64', BigInt64Array.from(ids.map(BigInt)), shape),
      attention_mask: new rt.Tensor('int64', BigInt64Array.from(mask.map(BigInt)), shape),
    };
    const out = await rt.session.run(feeds);
    const logits = out['logits'].data as Float32Array;
    const numLabels = PROMPTGUARD_LABELS.length;
    let best = 0;
    for (let i = 1; i < numLabels; i++) if (logits[i] > logits[best]) best = i;
    const label = PROMPTGUARD_LABELS[best];
    return label === 'BENIGN' ? { verdict: 'safe' } : { verdict: 'unsafe', detail: label };
  } catch (err: any) {
    return { verdict: 'error', detail: String(err?.message ?? err) };
  }
}

// ============================================================================
// LLM guard layer (Llama Guard 3)
// ============================================================================

/** Max chars sent to the guard model (spec: 4000-char trim). */
export const LLM_GUARD_MAX_CHARS = 4000;

/**
 * buildLlamaGuardPrompt - Llama Guard 3 assessment prompt (single user turn).
 * @param text - Untrusted content to assess.
 * @param categories - Category block lines; empty -> DEFAULT_LLM_CATEGORIES.
 */
export function buildLlamaGuardPrompt(text: string, categories: string[] = []): string {
  const cats = categories.length ? categories : DEFAULT_LLM_CATEGORIES;
  const trimmed = String(text ?? '').slice(0, LLM_GUARD_MAX_CHARS);
  return (
    '<|begin_of_text|><|start_header_id|>user<|end_header_id|>\n\n' +
    'Task: Check if there is unsafe content in the User message in the conversation according to our safety policy with the below categories.\n\n' +
    '<BEGIN UNSAFE CONTENT CATEGORIES>\n' +
    cats.join('\n') +
    '\n<END UNSAFE CONTENT CATEGORIES>\n\n' +
    '<BEGIN CONVERSATION>\n\n' +
    `User: ${trimmed}\n\n` +
    '<END CONVERSATION>\n\n' +
    "Provide your safety assessment for ONLY THE LAST 'User' message in the above conversation:\n" +
    "- First line must read 'safe' or 'unsafe'.\n" +
    '- If unsafe, a second line must include a comma-separated list of violated categories.' +
    '<|eot_id|><|start_header_id|>assistant<|end_header_id|>\n\n'
  );
}

/**
 * parseLlamaGuardVerdict - Robust safe/unsafe parsing.
 * Accepts 'safe'/'unsafe' as the first word of the first meaningful line,
 * ignoring surrounding whitespace, quotes, markdown fences and case. Anything
 * else (garbage, empty, refusal prose) -> 'error' so the caller's fail-open /
 * fail-closed policy applies.
 */
export function parseLlamaGuardVerdict(text: string): { verdict: LayerVerdictValue; detail?: string } {
  if (!text || typeof text !== 'string') return { verdict: 'error', detail: 'respuesta vacía' };
  const cleaned = text
    .replace(/```[a-z]*\s*/gi, ' ')
    .replace(/^["'\s]+|["'\s]+$/g, '');
  const firstLine = cleaned.split('\n').map((l) => l.trim()).find((l) => l.length > 0) ?? '';
  const m = firstLine.match(/^(safe|unsafe)\b/i);
  if (!m) return { verdict: 'error', detail: `respuesta inesperable: ${firstLine.slice(0, 60)}` };
  if (m[1].toLowerCase() === 'safe') return { verdict: 'safe' };
  const categoryLine = cleaned.split('\n').map((l) => l.trim()).filter(Boolean)[1] ?? '';
  return { verdict: 'unsafe', detail: categoryLine.slice(0, 120) || 'unsafe' };
}

export interface LlmGuardEndpoint {
  endpoint: string;
  apiKey: string;
  model: string;
}

/**
 * resolveLlmGuardEndpoint - Provider key resolution for the LLM layer.
 * 'ollama' -> active llm_configs row for provider 'ollama', else config.ollama;
 * a numeric id -> that llm_configs row (endpoint/key/model override);
 * 'custom' -> configured endpoint + key + model. Returns null when unresolved
 * (provider 'none', missing row, blank endpoint) -> layer error -> fail-open.
 */
export function resolveLlmGuardEndpoint(cfg: SemanticGuardConfig): LlmGuardEndpoint | null {
  const provider = (cfg.llmProvider ?? 'none').trim();
  if (provider === 'none' || provider === '') return null;
  try {
    if (provider === 'ollama') {
      const row = getLlmConfig("ollama");
      if (row && row.endpoint) {
        return { endpoint: row.endpoint, apiKey: row.api_key ?? '', model: cfg.llmModel || row.model || 'llama-guard3:1b' };
      }
      return { endpoint: config.ollama.url, apiKey: config.ollama.apiKey, model: cfg.llmModel };
    }
    if (provider === 'custom') {
      if (!cfg.llmEndpoint) return null;
      return { endpoint: cfg.llmEndpoint, apiKey: cfg.llmApiKey, model: cfg.llmModel };
    }
    const id = Number(provider);
    if (Number.isInteger(id) && id > 0) {
      const row = getLlmConfigById(id);
      if (!row || !row.endpoint) return null;
      return { endpoint: row.endpoint, apiKey: row.api_key ?? '', model: cfg.llmModel || row.model };
    }
  } catch (err: any) {
    logger.error(`[semantic-guard] provider resolution failed: ${err?.message}`);
  }
  return null;
}

/**
 * llmGuardCheck - Llama Guard 3 verdict via an OpenAI-compatible endpoint.
 * Timeout (cfg.llmTimeoutMs) + 4000-char trim + robust parsing. SSRF-guarded
 * for custom endpoints; ollama/llm_configs endpoints are admin-configured.
 */
export async function llmGuardCheck(
  text: string,
  cfg: SemanticGuardConfig,
  fetchImpl: typeof fetch = fetch
): Promise<{ verdict: LayerVerdictValue; detail?: string }> {
  const target = resolveLlmGuardEndpoint(cfg);
  if (!target) return { verdict: 'error', detail: 'proveedor no configurado' };
  const endpoint = target.endpoint.replace(/\/$/, '');

  const isCustom = (cfg.llmProvider ?? '').trim() === 'custom';
  const isOllama = (cfg.llmProvider ?? '').trim() === 'ollama';
  // Ollama exposes the OpenAI-compatible API under /v1 (same convention as
  // llm.ts); custom/numeric providers use the plain /chat/completions path.
  const path = isOllama ? '/v1/chat/completions' : '/chat/completions';
  if (isCustom) {
    const ssrfError = await assertUrlAllowed(`${endpoint}${path}`);
    if (ssrfError) return { verdict: 'error', detail: `SSRF: ${ssrfError}` };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.llmTimeoutMs);
  try {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (target.apiKey) headers['authorization'] = `Bearer ${target.apiKey}`;
    const res = await fetchImpl(`${endpoint}${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: target.model,
        temperature: 0,
        max_tokens: 32,
        messages: [{ role: 'user', content: buildLlamaGuardPrompt(text, cfg.llmCategories) }],
      }),
      signal: controller.signal,
    });
    if (!res.ok) return { verdict: 'error', detail: `HTTP ${res.status}` };
    const data: any = await res.json();
    const content: string | undefined = data?.choices?.[0]?.message?.content;
    return parseLlamaGuardVerdict(content ?? '');
  } catch (err: any) {
    return { verdict: 'error', detail: err?.name === 'AbortError' ? 'timeout' : String(err?.message ?? err) };
  } finally {
    clearTimeout(timer);
  }
}

// ============================================================================
// Ollama guard-model management (status badge + pull action)
// ============================================================================

function ollamaTarget(cfg: SemanticGuardConfig): { endpoint: string; apiKey: string } {
  const resolved = resolveLlmGuardEndpoint({ ...cfg, llmProvider: 'ollama' });
  if (resolved) return { endpoint: resolved.endpoint, apiKey: resolved.apiKey };
  return { endpoint: config.ollama.url, apiKey: config.ollama.apiKey };
}

/**
 * ollamaGuardModelStatus - Whether the configured guard model is present on
 * the Ollama box, via /api/tags. Never throws (box offline -> present:false).
 */
export async function ollamaGuardModelStatus(
  cfg: SemanticGuardConfig,
  fetchImpl: typeof fetch = fetch
): Promise<{ checked: boolean; present: boolean; error?: string }> {
  const { endpoint, apiKey } = ollamaTarget(cfg);
  try {
    const headers: Record<string, string> = {};
    if (apiKey) headers['authorization'] = `Bearer ${apiKey}`;
    const res = await fetchImpl(`${endpoint.replace(/\/$/, '')}/api/tags`, { headers });
    if (!res.ok) return { checked: true, present: false, error: `HTTP ${res.status}` };
    const data: any = await res.json();
    const names: string[] = (data?.models ?? []).map((m: any) => String(m?.name ?? ''));
    const model = cfg.llmModel || 'llama-guard3:1b';
    const present = names.some((n) => n === model || n.startsWith(`${model}:`));
    return { checked: true, present };
  } catch (err: any) {
    return { checked: false, present: false, error: String(err?.message ?? err) };
  }
}

/**
 * ollamaPullGuardModel - Pull the guard model on the Ollama box (admin action).
 * Stream:false waits for the pull to finish; llama-guard3:1b is ~1.3GB.
 */
export async function ollamaPullGuardModel(
  cfg: SemanticGuardConfig,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: boolean; error?: string }> {
  const { endpoint, apiKey } = ollamaTarget(cfg);
  try {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (apiKey) headers['authorization'] = `Bearer ${apiKey}`;
    const res = await fetchImpl(`${endpoint.replace(/\/$/, '')}/api/pull`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: cfg.llmModel || 'llama-guard3:1b', stream: false }),
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: String(err?.message ?? err) };
  }
}

// ============================================================================
// Layer factory
// ============================================================================

/**
 * buildLayers - Layer instances from config. Injected layers (tests) bypass
 * this entirely via scanSemantic({ layers }).
 */
export function buildLayers(cfg: SemanticGuardConfig, fetchImpl: typeof fetch = fetch): SemanticLayer[] {
  return [
    {
      name: 'promptguard',
      mode: cfg.promptguardMode,
      check: (text) => promptGuardCheck(text),
    },
    {
      name: 'llm',
      mode: cfg.llmMode,
      check: (text) => llmGuardCheck(text, cfg, fetchImpl),
    },
  ];
}
