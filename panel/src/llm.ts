import { assertAgentEnabled } from './agent-killswitch';
/**
 * @file llm.ts
 * @brief Central LLM router, text generation and vision analysis.
 *
 * @description
 * This module implements the cloud-first LLM routing layer used by the Panel IA.
 * It assembles system prompts from brand voice and master prompts, sends requests
 * through a prioritized list of configured providers, and falls back transparently
 * when a provider fails. It also exposes provider-specific generation helpers,
 * model listing utilities and vision-based image analysis for image editing.
 *
 * Responsibilities:
 *   - Build system/domain/brand-voice prompts.
 *   - Route LLM requests across Ollama and OpenAI-compatible providers.
 *   - Enforce privacy mode (local-only providers).
 *   - Estimate cost and respect per-provider cost caps.
 *   - List available models from Ollama, OpenRouter and generic endpoints.
 *   - Analyze reference images with vision-capable models.
 *
 * Related files:
 *   - `config.ts`: provider endpoints, API keys and defaults.
 *   - `db.ts`: LLM configuration and prompt storage.
 *   - `brand.ts` / `brand-voice.ts`: brand template rendering and voice profiles.
 *   - `security.ts`: SSRF allow-list checks.
 *   - `guardrails.ts`: prompt safety scanning (called by `generateContent`).
 *   - `task-prompts.ts`: writing-task detection and task-specific prompts.
 */

import { config } from './config';
import { getLlmConfig, getLlmConfigById, getActiveLlmConfigs, getPromptByName, getDefaultPrompt, getActivePhrasesToAvoid, recordLlmCost, getMonthlyLlmCost, getFeatureOverride } from './db';
import { getBrand, renderBrandTemplate } from './brand';
import {
  buildQualityPrompt,
  normalizeQualityOptions,
  buildGenericPhraseWarning,
  detectGenericPhrases,
  setPhraseProvider,
} from './quality-guardrails';
import { getActiveBrandVoiceProfile, buildBrandVoicePrompt } from './brand-voice';
import { readFileSync } from 'fs';
import { sniffImageMime } from './image';
import { assertUrlAllowed, pinnedFetch } from './security';
import { logger } from './logger';
import { checkPrompt } from './guardrails';
import { detectWritingTask, getTaskSystemPrompt, cleanModelOutput, type WritingTask } from './task-prompts';
import { getActiveByokRouterEntry, executeByokGeneration, recordLlmUsage, currentLlmUsageTenantId } from './byok';
import { buildTimeContext, withTimeContext, TIME_CONTEXT_MARKER } from './time-context';
import { resolveAdapterModelForTenant, adapterOllamaName, LORA_ADAPTERS_FEATURE } from './lora-pipeline';
import { getCurrentTenantId } from './tenant';

// Use the database-backed configurable phrases list when scanning generated text.
setPhraseProvider(() => getActivePhrasesToAvoid());

/** Models preferred for long-form writing tasks such as articles or blog posts. */
const DOC_PREFERRED_MODELS = ['comway-fast', 'qwen', 'comway-fallback', 'llama3.1', 'mistral'];

/**
 * @summary Return a prioritized list of provider names suitable for a writing task.
 * @description For non-general writing tasks, filters active LLM configs to those
 * whose model name contains a document-friendly model token, then orders them by
 * `sort_order`. Returns `undefined` for the generic task so the router uses the
 * global provider priority.
 *
 * @param task - The detected writing task.
 * @returns Provider names in preference order, or `undefined` when task is `general`.
 *
 * @example
 * ```ts
 * const providers = preferredProvidersForTask('article');
 * // => ['comway-fast', 'qwen'] if those models are active.
 * ```
 */
export function preferredProvidersForTask(task: WritingTask): string[] | undefined {
  if (task === 'general') return undefined;
  const active = getActiveLlmConfigs();
  const preferred = active
    .filter((cfg) => DOC_PREFERRED_MODELS.some((m) => cfg.model.toLowerCase().includes(m)))
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((cfg) => cfg.name);
  return preferred.length ? preferred : undefined;
}

/**
 * Fallback system master prompt used when no `system_master` prompt is stored in the DB.
 * Relacionado (CW-95 P2): el seed para installs nuevos está en scripts/migrate.ts
 * (brand-templated) y el generador KB en knowledge/prompt-factory.ts (TEMPLATE_PREAMBLES).
 * Este fallback es la fuente runtime de última instancia; las otras dos producen
 * la fila de la DB que lo reemplaza.
 */
const FALLBACK_SYSTEM_MASTER = `Sos el motor de inteligencia artificial del Panel IA. Operás como asistente integral de contenido, redes sociales, investigación y generación de medios (texto, imagen, video, audio).

Misión:
- Asistir en la creación, revisión, aprobación y publicación de contenido profesional alineado con la marca.
- Garantizar que todo contenido pase por revisión humana antes de publicarse.

Tono y estilo:
- Español neutro, profesional, educado y claro.
- No uses lunfardo, jerga regional ni emojis excesivos.
- Sé directo; evitá metatexto como "Aquí tienes..." o "Espero que te sirva".
- Explicá términos técnicos brevemente cuando sea necesario.

Reglas generales:
- No inventes datos, precios, fechas, estadísticas ni capacidades que no estén en el contexto.
- No generes contenido ofensivo, ilegal, engañoso ni que viole derechos de terceros.
- No publiques nada sin aprobación explícita del usuario.
- Respetá los colores e identidad visual de marca.
- Preferí hechos verificables y fuentes citadas.

Guardrails de seguridad:
- No solicites ni expongas secretos, API keys, tokens ni contraseñas.
- No generes código ejecutable arbitrario salvo para tareas autorizadas del panel.
- Si detectás una solicitud que podría comprometer la seguridad, rechazala educadamente.

Formato de salida según dominio:
- Texto: Markdown limpio, sin metatexto, listo para publicar.
- Imagen: prompt técnico optimizado para el provider, sin texto/logos dentro de la imagen.
- Video: descripción de movimiento, estilo, duración y mensaje.
- Audio: descripción de género, estado de ánimo, duración y uso.`;

/**
 * @summary Build the phrases-to-avoid instruction block from the DB.
 * @description Reads active rows of `phrases_to_avoid` and renders a hard
 * prohibition block so the LLM avoids them while generating (not only via the
 * post-generation scanner). Returns an empty string when nothing is active.
 * @returns The block text, or '' when no active phrases exist.
 */
function buildPhrasesToAvoidBlock(): string {
  const phrases = getActivePhrasesToAvoid();
  if (phrases.length === 0) return '';
  const list = phrases.map((p) => `"${p}"`).join(', ');
  return `--- FRASES PROHIBIDAS ---

Regla de seguridad y calidad - FRASES PROHIBIDAS:
- NO uses jamás, en ningún idioma, variante ni contexto, las siguientes frases: ${list}.
- Si tu borrador incluye alguna, reescribila con una expresión concreta y propia antes de responder.`;
}

/**
 * @summary Build the final system prompt for a generation request.
 * @description Loads the stored `system_master` prompt (or a fallback), renders
 * brand variables into it, merges optional extra context, appends an optional
 * domain-specific prompt, an active brand-voice profile if configured, the
 * configured phrases-to-avoid block and the tenant time context.
 *
 * @param domainPrompt - Optional domain-specific instructions appended after the master prompt.
 * @param extraContext - Optional key/value dictionary rendered into all brand templates.
 * @returns The fully assembled system prompt string.
 *
 * @example
 * ```ts
 * const system = buildSystemPrompt('Escribí como experto en tu rubro.', { 'post.title': 'Tu producto estrella' });
 * ```
 */
export function buildSystemPrompt(domainPrompt?: string, extraContext?: Record<string, string>): string {
  const systemMaster = getPromptByName('system_master')?.content || FALLBACK_SYSTEM_MASTER;
  const brand = getBrand();
  let rendered = renderBrandTemplate(systemMaster, brand);

  if (extraContext) {
    rendered = renderBrandTemplate(rendered, { ...brand, ...extraContext } as any);
  }

  let result = rendered.trim();

  if (domainPrompt && domainPrompt.trim().length > 0) {
    const renderedDomain = renderBrandTemplate(domainPrompt, { ...brand, ...extraContext } as any);
    result = `${result}\n\n--- INSTRUCCIONES ESPECÍFICAS DEL DOMINIO ---\n\n${renderedDomain.trim()}`;
  }

  const activeVoice = getActiveBrandVoiceProfile();
  if (activeVoice) {
    const voicePrompt = buildBrandVoicePrompt(activeVoice);
    if (voicePrompt.trim()) {
      result = `${result}\n\n${voicePrompt.trim()}`;
    }
  }

  // Frases prohibidas configuradas (tabla phrases_to_avoid): llegan al LLM, no solo
  // al scanner post-generación. Sin frases activas no se agrega bloque alguno.
  const phrasesBlock = buildPhrasesToAvoidBlock();
  if (phrasesBlock) {
    result = `${result}\n\n${phrasesBlock}`;
  }

  // Contexto temporal del tenant (fecha/hora actual) para que los LLM se sincronicen.
  if (!result.includes(TIME_CONTEXT_MARKER)) {
    result = `${result}\n\n${buildTimeContext()}`;
  }

  return result;
}

/**
 * @summary Append safety guardrails to a caller-provided system prompt.
 * @description When a route/tool passes its own system prompt (planner,
 * draft improver, agent roles), the master prompt and brand voice are NOT
 * added (pueden contradecir el formato estricto del caller), pero las
 * frases prohibidas y el contexto temporal SÍ se agregan: la seguridad
 * configurada en la UI llega al LLM en todo camino de generación.
 * Idempotente: no duplica bloques ya presentes.
 *
 * @param system - Custom system prompt provided by the caller.
 * @returns The system prompt with guardrail blocks appended.
 */
export function appendGuardrailsToSystem(system: string): string {
  let result = system;
  const phrasesBlock = buildPhrasesToAvoidBlock();
  if (phrasesBlock && !result.includes('--- FRASES PROHIBIDAS ---')) {
    result = `${result}\n\n${phrasesBlock}`;
  }
  if (!result.includes(TIME_CONTEXT_MARKER)) {
    result = `${result}\n\n${buildTimeContext()}`;
  }
  return result;
}

/**
 * @summary Build the plain system master prompt (master + brand-voice, sin dominio).
 * @description CW-95 P3: reemplaza el patrón
 * `buildSystemPrompt(getPromptByName('system_master')?.content || '')`, que
 * pasaba el master como dominio y lo duplicaba dentro del system final como
 * "INSTRUCCIONES ESPECÍFICAS DEL DOMINIO".
 *
 * @returns The assembled system master prompt without a domain block.
 */
export function buildMasterSystemPrompt(): string {
  return buildSystemPrompt();
}

/**
 * @summary Build a system prompt and append quality guardrails from a named prompt.
 * @description Loads the stored prompt by name, normalizes its quality_options
 * and appends the resulting quality instruction block to the assembled system
 * prompt. This keeps buildSystemPrompt backwards-compatible while allowing
 * per-prompt quality configuration.
 *
 * @param promptName - Name of the prompt whose quality_options should be applied.
 * @param domainPrompt - Optional domain-specific instructions.
 * @param extraContext - Optional key/value dictionary for brand templates.
 * @returns The fully assembled system prompt string.
 */
export function buildSystemPromptWithQuality(
  promptName: string,
  domainPrompt?: string,
  extraContext?: Record<string, string>
): string {
  const base = buildSystemPrompt(domainPrompt, extraContext);
  const prompt = getPromptByName(promptName) || getDefaultPrompt();
  if (!prompt?.quality_options) return base;
  const options = normalizeQualityOptions(prompt.quality_options);
  const qualityBlock = buildQualityPrompt(options);
  if (!qualityBlock) return base;
  return `${base}\n\n${qualityBlock}`;
}

/** Supported LLM provider families. */
export type LlmProvider = 'ollama' | 'openrouter' | 'openai' | 'openai_compatible' | 'generic' | 'anthropic' | 'google';

/**
 * @summary Options for a single LLM generation call.
 */
export interface GenerateOptions {
  /** User prompt text. */
  prompt: string;
  /** Optional system prompt; if omitted a default is built. */
  system?: string;
  /** Sampling temperature (default 0.7). */
  temperature?: number;
  /** Maximum output tokens. */
  maxTokens?: number;
  /** Provider family override. */
  provider?: LlmProvider;
  /** Model name override. */
  model?: string;
  /** Specific LLM config id from the database. */
  configId?: number;
  /**
   * Optional JSON Schema object for structured output. Translated per
   * provider family: Ollama gets `format`, OpenAI-compatible providers get
   * `response_format: {type:'json_schema', ...}`. See `chatWithSchema`.
   */
  schema?: Record<string, unknown>;
}

/**
 * @summary Result of a single LLM generation call.
 */
export interface GenerateResult {
  /** Whether the provider returned usable text. */
  success: boolean;
  /** Generated text (may be empty on failure). */
  text: string;
  /** Provider name that produced the response. */
  provider: string;
  /** Model name that produced the response. */
  model: string;
  /** Human-readable error when `success` is false. */
  error?: string;
  /**
   * Token usage reported by the provider, when available (OTel gen_ai):
   * se rellena desde `usage` de la respuesta y alimenta los atributos
   * gen_ai.usage.input_tokens/output_tokens del span chat.
   */
  usage?: { input_tokens: number; output_tokens: number };
}

/**
 * @summary Result of a model-listing operation.
 */
export interface ModelListResult {
  /** Whether the listing succeeded. */
  success: boolean;
  /** List of model identifiers. */
  models: string[];
  /** Error message when `success` is false. */
  error?: string;
}

/** Pause execution for `ms` milliseconds. */
function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// --------------------------------------------------------------------------
// Cloud-first LLM router (SgChat interface contract)
// --------------------------------------------------------------------------

/**
 * @summary Normalized request shape accepted by the cloud-first LLM router.
 */
export interface LlmRouterRequest {
  /** User prompt text. */
  prompt: string;
  /** Optional system prompt. */
  system?: string;
  /** Sampling temperature. */
  temperature?: number;
  /** Maximum output tokens. */
  max_tokens?: number;
  /** When true, only local providers (e.g. Ollama) are used. */
  privacy_mode?: boolean;
  /** Optional provider names to prioritize in the fallback cascade. */
  preferred_providers?: string[];
  /** Optional JSON Schema for structured output (translated per provider). */
  schema?: Record<string, unknown>;
}

/**
 * @summary Normalized response shape produced by the cloud-first LLM router.
 */
export interface LlmRouterResponse {
  /** Generated text (empty on failure). */
  text: string;
  /** Provider name that produced the response. */
  provider: string;
  /** Model name that produced the response. */
  model: string;
  /** Elapsed time in milliseconds. */
  latency_ms: number;
  /** Number of providers skipped before success or final failure. */
  fallback_count: number;
  /** Error message when the router exhausts all providers. */
  error?: string;
}

/**
 * @summary A single provider entry inside the LLM router configuration.
 */
export interface LlmRouterProvider {
  /** Unique provider/config name. */
  name: string;
  /** Base API endpoint. */
  endpoint: string;
  /** API key reference or raw key. */
  api_key_ref: string;
  /** Model identifier sent to the provider. */
  model: string;
  /** Lower values are tried earlier. */
  priority: number;
  /** Per-request timeout in milliseconds. */
  timeout_ms: number;
  /** Number of retries for this provider. */
  retries: number;
  /** Optional cost cap in USD; when reached the provider is skipped. */
  cost_cap_usd?: number;
  /** True for on-premise / self-hosted providers. */
  is_local?: boolean;
  /** Provider family key (e.g. `ollama`, `openrouter`). */
  provider_key?: string;
  /** Default sampling temperature from the DB config (UI); request wins. */
  temperature?: number;
  /** Default max output tokens from the DB config (UI); request wins. */
  max_tokens?: number;
  /**
   * Cooldown en milisegundos tras un 429/cuota (carrusel con recuperación,
   * CW-195). Default `DEFAULT_PROVIDER_COOLDOWN_MS` (5 min) cuando no viene
   * de la DB (columna `llm_configs.cooldown_ms`).
   */
  cooldown_ms?: number;
  /**
   * Contexto estable (CAG, fase 3): prefijo fijo de marca (rol + conocimiento)
   * antepuesto al system prompt en cada llamada. Viene de
   * `llm_configs.stable_prefix`; el prepend es idempotente (startsWith).
   */
  stable_prefix?: string;
  /**
   * Ollama (CAG, fase 3): segundos que el modelo queda residente en memoria
   * tras cada llamada (-1 = permanente). Solo se envía al body de Ollama,
   * nunca a providers OpenAI-compatible. `llm_configs.keep_alive`.
   */
  keep_alive?: number;
}

/**
 * @summary Complete router configuration including providers and retry policy.
 */
export interface LlmRouterConfig {
  /** Providers eligible for routing. */
  providers: LlmRouterProvider[];
  /** Default value for `privacy_mode` when not provided in the request. */
  default_privacy_mode?: boolean;
  /** Maximum time the whole cascade may run. */
  global_timeout_ms?: number;
  /** Exponential-backoff retry policy. */
  retry_policy: {
    strategy: 'exponential';
    base_ms: number;
    max_ms: number;
    max_attempts: number;
  };
}

/** Default exponential-backoff retry policy used when none is supplied. */
const DEFAULT_RETRY_POLICY: LlmRouterConfig['retry_policy'] = {
  strategy: 'exponential',
  base_ms: 500,
  max_ms: 8000,
  max_attempts: 3,
};

/** Default ceiling for the whole routing cascade. */
const DEFAULT_GLOBAL_TIMEOUT_MS = 120_000;

/**
 * @summary Estimate the token count of a text string.
 * @description Uses a simple character/4 heuristic. This is only used for cost
 * estimation, not for billing or truncation.
 *
 * @param text - Input text.
 * @returns Estimated token count (at least 1).
 */
function estimateTokenCount(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

/**
 * @summary Estimate the USD cost of a provider call.
 * @description Looks up rough per-1M-token prices by model/provider family.
 * Local providers and unknown models are treated as low-cost defaults.
 *
 * @param provider - Router provider entry.
 * @param prompt - Prompt text (used to estimate input tokens).
 * @param maxTokens - Maximum output tokens requested.
 * @returns Estimated cost in USD.
 */
function estimateCost(provider: LlmRouterProvider, prompt: string, maxTokens: number): number {
  const model = provider.model?.toLowerCase() || '';
  const providerKey = provider.provider_key?.toLowerCase() || '';

  // Best-effort per-1M-token pricing. Unknown/fallback models use a conservative default.
  let inputPerM = 0.5;
  let outputPerM = 1.5;

  if (providerKey === 'ollama' || provider.is_local) {
    inputPerM = 0;
    outputPerM = 0;
  } else if (model.includes('gpt-4o-mini') || model.includes('gemini-1.5-flash') || model.includes('llama-3.1-8b')) {
    inputPerM = 0.15;
    outputPerM = 0.6;
  } else if (model.includes('gpt-4o') || model.includes('claude-3-5-sonnet')) {
    inputPerM = 2.5;
    outputPerM = 10;
  } else if (model.includes('claude-3-opus')) {
    inputPerM = 15;
    outputPerM = 75;
  } else if (model.includes('gemini-1.5-pro')) {
    inputPerM = 3.5;
    outputPerM = 10.5;
  } else if (model.includes('deepseek-chat')) {
    inputPerM = 0.14;
    outputPerM = 0.28;
  } else if (model.includes('groq') || model.includes('llama-3') || model.includes('mixtral')) {
    inputPerM = 0.05;
    outputPerM = 0.08;
  }

  const inputTokens = estimateTokenCount(prompt);
  const outputTokens = Math.max(1, maxTokens);
  return (inputTokens * inputPerM) / 1_000_000 + (outputTokens * outputPerM) / 1_000_000;
}

/**
 * @summary Build a router configuration from the active database configs.
 * @description Loads active LLM configs, maps them to router providers and applies
 * request-level overrides (`configId`, `provider`, `model`). If a specific config id
 * is requested, it is forced to the front of the list even when inactive.
 *
 * @param options - Optional generation options that may override provider/model selection.
 * @returns A router configuration ready for `routeAndGenerate`.
 */
/**
 * GNORM CW10 (exam rehearsal): providers configured ONLY in .env join the cascade too (course consigna:
 * "conectarse por .env"). A family with a key in the environment (GROQ_API_KEY, OPENROUTER_API_KEY, HF_TOKEN)
 * and no active panel row is added after the panel's own providers, ordered by FALLBACK_CHAIN; Ollama is
 * added when it is named in the chain and the panel has no Ollama row. Keys never leave the process.
 */
export function envOnlyProviders(rows: Array<{ provider?: string }>): LlmRouterProvider[] {
  const inDb = new Set(rows.map((r) => String(r.provider || '').toLowerCase()));
  const chain = (process.env.LLM_FALLBACK_CHAIN || process.env.FALLBACK_CHAIN || '').toLowerCase();
  const out: LlmRouterProvider[] = [];
  const add = (family: string, key: string, model: string, endpoint: string) => {
    if (inDb.has(family) || !endpoint) return;
    out.push({ name: `env-${family}`, endpoint, api_key_ref: key, model, priority: 50 + fallbackChainRank(family), timeout_ms: 30_000, retries: 1, provider_key: family, is_local: family === 'ollama' });
  };
  if (process.env.GROQ_API_KEY) add('groq', process.env.GROQ_API_KEY, config.groq.model, providerDefaultEndpoint('groq'));
  if (process.env.OPENROUTER_API_KEY) add('openrouter', process.env.OPENROUTER_API_KEY, config.openrouter.model, providerDefaultEndpoint('openrouter'));
  if (process.env.HF_TOKEN) add('huggingface', process.env.HF_TOKEN, process.env.HF_MODEL || 'Qwen/Qwen2.5-72B-Instruct', providerDefaultEndpoint('huggingface'));
  if (chain.split(',').map((x) => x.trim()).includes('ollama')) add('ollama', config.ollama.apiKey, config.ollama.model, config.ollama.url);
  return out;
}

function buildRouterConfigFromDb(options?: GenerateOptions): LlmRouterConfig {
  let providers = [...getActiveLlmConfigs().map(mapLlmConfigToRouterProvider), ...envOnlyProviders(getActiveLlmConfigs())];

  // CW-84 BYOK: prepend the tenant's own provider (enabled + decryptable key)
  // ahead of the system cascade. Any failure falls back to system providers.
  // An explicit configId request (e.g. "probar conexión" on a system config)
  // bypasses the override on purpose.
  const byokEntry = options?.configId ? null : getActiveByokRouterEntry();
  if (byokEntry) {
    providers.unshift({
      name: 'byok',
      endpoint: byokEntry.endpoint,
      api_key_ref: byokEntry.apiKey,
      model: byokEntry.model,
      priority: -1,
      timeout_ms: 60_000,
      retries: 1,
      provider_key: 'byok',
    });
  }

  if (options?.configId) {
    const cfg = getLlmConfigById(options.configId);
    if (cfg) {
      // Ensure the requested config is present even if inactive, and force it first.
      const mapped = mapLlmConfigToRouterProvider(cfg);
      providers = providers.filter(p => p.name !== mapped.name);
      providers.unshift({ ...mapped, priority: -1 });
    }
  } else if (options?.provider) {
    const cfg = getLlmConfig(options.provider);
    if (cfg) {
      providers = providers.map(p => (p.name === cfg.name ? { ...p, priority: -1 } : p));
    }
  }

  if (options?.model) {
    providers = providers.map(p => ({ ...p, model: options.model! }));
  }

  return {
    providers,
    retry_policy: DEFAULT_RETRY_POLICY,
    global_timeout_ms: DEFAULT_GLOBAL_TIMEOUT_MS,
  };
}

/**
 * @summary Map a raw database LLM config row to a normalized router provider.
 *
 * @param cfg - Raw config object from the database.
 * @returns Normalized router provider entry.
 */
/**
 * GNORM CW10: optional provider-family order from env LLM_FALLBACK_CHAIN (e.g. "ollama,groq,openrouter,huggingface").
 * Unset = 0 for every provider (UI sort_order decides, unchanged behavior). Families not listed go last.
 */
export function fallbackChainRank(provider: string | undefined): number {
  // Names from the course consigna are accepted too: FALLBACK_CHAIN (alias) and LLM_PROVIDER (goes first).
  const chain = (process.env.LLM_FALLBACK_CHAIN || process.env.FALLBACK_CHAIN || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  const primary = (process.env.LLM_PROVIDER || '').trim().toLowerCase();
  if (primary) { const at = chain.indexOf(primary); if (at !== -1) chain.splice(at, 1); chain.unshift(primary); }
  if (chain.length === 0) return 0;
  const i = chain.indexOf(String(provider || '').toLowerCase());
  return (i === -1 ? chain.length : i) * 100_000;
}

function mapLlmConfigToRouterProvider(cfg: any): LlmRouterProvider {
  return {
    name: cfg.name,
    endpoint: cfg.endpoint || '',
    api_key_ref: cfg.api_key || '',
    model: cfg.model,
    // Convención del codebase (email/image/video configs): ORDER BY sort_order,
    // is_default como DESEMPATE. Se codifica en el priority con fracción: el
    // default gana empates de sort_order, nunca pisa un sort_order menor.
    priority: fallbackChainRank(cfg.provider) + (typeof cfg.sort_order === 'number' ? cfg.sort_order : 0) - (cfg.is_default ? 0.5 : 0),
    timeout_ms: cfg.timeout_ms ?? 30_000,
    retries: cfg.retries ?? 1,
    cost_cap_usd: cfg.cost_cap_usd ?? undefined,
    is_local: cfg.is_local === 1 || cfg.is_local === true || cfg.provider === 'ollama',
    provider_key: cfg.provider,
    // Config de la UI (tabla llm_configs): llega al LLM cuando el request no
    // trae un valor explícito. Antes quedaba solo en pantalla.
    temperature: typeof cfg.temperature === 'number' ? cfg.temperature : undefined,
    max_tokens: typeof cfg.max_tokens === 'number' ? cfg.max_tokens : undefined,
    // Carrusel (CW-195): cooldown configurable por provider; el router aplica
    // DEFAULT_PROVIDER_COOLDOWN_MS cuando la columna no existe/null.
    cooldown_ms: typeof cfg.cooldown_ms === 'number' ? cfg.cooldown_ms : undefined,
    // CAG (fase 3): contexto estable de marca + keep_alive de Ollama.
    stable_prefix: typeof cfg.stable_prefix === 'string' && cfg.stable_prefix.trim() ? cfg.stable_prefix : undefined,
    keep_alive: typeof cfg.keep_alive === 'number' ? cfg.keep_alive : undefined,
  };
}

/**
 * @summary Default executor that turns a router provider into an actual HTTP call.
 * @description Builds a provider-specific config object and delegates to
 * `generateWithConfig`, passing through timeouts and abort signals.
 *
 * @param provider - Router provider entry to execute.
 * @param request - Normalized router request.
 * @param system - Final system prompt.
 * @param temperature - Sampling temperature.
 * @param maxTokens - Maximum output tokens.
 * @returns Provider-level generation result.
 */
async function defaultProviderExecutor(
  provider: LlmRouterProvider,
  request: LlmRouterRequest,
  system: string,
  temperature: number,
  maxTokens: number
): Promise<{ success: boolean; text: string; model: string; error?: string }> {
  // CW-84 BYOK: the tenant override call runs on the tenant's own provider and
  // key (three request families handled in byok.ts). Auth failures there
  // auto-disable the override; the cascade continues with system providers.
  if (provider.provider_key === 'byok') {
    const entry = getActiveByokRouterEntry();
    if (!entry) {
      return { success: false, text: '', model: provider.model, error: 'Override BYOK no activo' };
    }
    return executeByokGeneration(entry, { prompt: request.prompt, system, temperature, maxTokens }, undefined);
  }

  const cfg = {
    provider: provider.provider_key || 'generic',
    endpoint: provider.endpoint,
    api_key: provider.api_key_ref,
    model: provider.model,
    // CAG (fase 3): keep_alive de Ollama viaja en el body de la request.
    keep_alive: provider.keep_alive,
  };

  const options: GenerateOptions = {
    prompt: request.prompt,
    system,
    temperature,
    maxTokens,
    schema: request.schema,
  };

  const signal = createTimeoutSignal(provider.timeout_ms || 30_000);
  const result = await generateWithConfig(options, cfg, system, temperature, maxTokens, signal);
  return {
    success: result.success,
    text: result.text,
    model: result.model,
    error: result.error,
  };
}

type ProviderExecutor = typeof defaultProviderExecutor;
let providerExecutor: ProviderExecutor = defaultProviderExecutor;

/**
 * @summary Swap the provider executor used by the router (tests only).
 *
 * @param fn - Executor function, or omit to restore the default HTTP executor.
 */
export function __setProviderExecutorForTest(fn?: ProviderExecutor) {
  providerExecutor = fn || defaultProviderExecutor;
}

/**
 * @summary Create an abort signal that fires after `ms` milliseconds.
 * @description Uses `AbortController` when available so that `fetch` can abort
 * long-running provider calls. The timer is cleared when the signal aborts.
 *
 * @param ms - Timeout in milliseconds.
 * @returns Abort signal or `undefined` if `AbortController` is unavailable.
 */
function createTimeoutSignal(ms: number): AbortSignal | undefined {
  if (typeof AbortController === 'undefined') return undefined;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  // Bun's fetch accepts a signal; we rely on the executor to pass it through.
  // The timer is not cleaned up here to keep the helper simple; in practice the
  // request finishes or aborts quickly.
  controller.signal.addEventListener('abort', () => clearTimeout(timer));
  return controller.signal;
}

/**
 * @summary Order providers by preference list and then by priority.
 *
 * @param providers - Providers to sort.
 * @param preferred - Optional provider names to push to the front.
 * @returns A new sorted provider array.
 */
function orderProviders(providers: LlmRouterProvider[], preferred?: string[]): LlmRouterProvider[] {
  const sorted = [...providers];
  if (preferred && preferred.length > 0) {
    const preferredSet = new Set(preferred);
    sorted.sort((a, b) => {
      const ap = preferredSet.has(a.name) ? 0 : 1;
      const bp = preferredSet.has(b.name) ? 0 : 1;
      if (ap !== bp) return ap - bp;
      return a.priority - b.priority;
    });
  } else {
    sorted.sort((a, b) => a.priority - b.priority);
  }
  return sorted;
}

/**
 * @summary Build a failure response for the LLM router.
 *
 * @param error - Error message.
 * @param start - Timestamp when routing started.
 * @param fallbackCount - Number of providers already skipped.
 * @returns A router response with `provider: 'none'`.
 */
function errorRouterResponse(error: string, start: number, fallbackCount = 0): LlmRouterResponse {
  return {
    text: '',
    provider: 'none',
    model: '',
    latency_ms: Date.now() - start,
    fallback_count: fallbackCount,
    error,
  };
}

/**
 * @summary Semáforo global de concurrencia para proveedores locales (Ollama).
 * @description Ollama corre en un LXC con CPU limitada: sin tope, varias
 * generaciones simultáneas saturan el host y degrada TODO el panel (chatbot
 * de docs, redacción, visión). Este semáforo limita las generaciones locales
 * en vuelo; el exceso espera en cola con timeout y, si no consigue slot,
 * el router salta ese proveedor y continúa el cascade con el siguiente.
 */
const LOCAL_LLM_DEFAULT_MAX_CONCURRENT = 3;
const LOCAL_LLM_DEFAULT_MAX_WAIT_MS = 45_000;
/** Mensaje devuelto cuando la cola de espera no consigue slot a tiempo. */
const LOCAL_LLM_SATURATED_MESSAGE =
  'El asistente local está saturado por la cantidad de consultas simultáneas. Probá de nuevo en unos segundos.';

let localMaxConcurrent = LOCAL_LLM_DEFAULT_MAX_CONCURRENT;
let localMaxWaitMs = LOCAL_LLM_DEFAULT_MAX_WAIT_MS;
let localInFlight = 0;
const localWaiters: Array<() => void> = [];

async function acquireLocalSlot(maxWaitMs: number): Promise<boolean> {
  if (localInFlight < localMaxConcurrent) {
    localInFlight++;
    return true;
  }
  return new Promise<boolean>((resolve) => {
    let releaseFn: () => void;
    const timer = setTimeout(() => {
      const i = localWaiters.indexOf(releaseFn);
      if (i >= 0) localWaiters.splice(i, 1);
      resolve(false);
    }, maxWaitMs);
    releaseFn = () => {
      clearTimeout(timer);
      localInFlight++;
      resolve(true);
    };
    localWaiters.push(releaseFn);
  });
}

function releaseLocalSlot(): void {
  localInFlight = Math.max(0, localInFlight - 1);
  const next = localWaiters.shift();
  if (next) next();
}

/** Tests only: resetea el semáforo y restaura los límites de producción. */
export function __resetLocalConcurrencyForTest(): void {
  localInFlight = 0;
  localWaiters.length = 0;
  localMaxConcurrent = LOCAL_LLM_DEFAULT_MAX_CONCURRENT;
  localMaxWaitMs = LOCAL_LLM_DEFAULT_MAX_WAIT_MS;
}

/** Tests only: fija límites chicos para ejercitar el semáforo sin esperas largas. */
export function __configureLocalConcurrencyForTest(maxConcurrent: number, maxWaitMs: number): void {
  localMaxConcurrent = maxConcurrent;
  localMaxWaitMs = maxWaitMs;
}

// --------------------------------------------------------------------------
// Carrusel de proveedores con recuperación automática (CW-195, patrón Clase 5)
// --------------------------------------------------------------------------

/**
 * @summary Cooldown default (ms) tras un 429/cuota cuando el provider no
 * trae `cooldown_ms` propio (columna `llm_configs.cooldown_ms`). 5 minutos.
 */
export const DEFAULT_PROVIDER_COOLDOWN_MS = 300_000;

/**
 * @summary Store en memoria de cooldowns: provider name -> timestamp (epoch
 * ms) hasta el cual el provider queda "en recuperación".
 * @description No hace falta tarea en background: la disponibilidad se evalúa
 * al armar candidatos (`now >= cooldown_until` => disponible de nuevo). Es
 * estado efímero a propósito: un restart del panel limpia los cooldowns.
 */
const providerCooldownUntil = new Map<string, number>();

/**
 * @summary Detecta errores de rate limit / cuota que disparan el cooldown.
 * @description Reconoce HTTP 429 y los mensajes conocidos de los providers
 * (OpenRouter "rate limit", Groq/429, "too many requests", cuota excedida).
 * Errores genéricos (500, timeout, DNS) NO disparan cooldown: solo reintento
 * normal dentro del cascade.
 *
 * @param error - Mensaje de error devuelto por el provider.
 * @returns True cuando el error es de rate limit / cuota.
 */
export function isRateLimitError(error: string | undefined): boolean {
  if (!error) return false;
  const e = error.toLowerCase();
  return (
    e.includes('429') ||
    e.includes('rate limit') ||
    e.includes('rate_limit') ||
    e.includes('ratelimit') ||
    e.includes('too many requests') ||
    e.includes('quota exceeded') ||
    e.includes('exceeded your current quota') ||
    e.includes('cuota excedida') ||
    e.includes('límite de cuota') ||
    e.includes('limite de cuota')
  );
}

/**
 * @summary Milisegundos restantes de cooldown de un provider (0 = disponible).
 * @param name - Nombre del provider/config.
 * @param now - Timestamp de referencia (default Date.now()).
 * @returns remaining_ms; 0 cuando no hay cooldown activo o ya expiró.
 */
export function getProviderCooldownRemainingMs(name: string, now = Date.now()): number {
  const until = providerCooldownUntil.get(name);
  if (!until || until <= now) return 0;
  return until - now;
}

/**
 * @summary Estados de cooldown activos de todos los providers.
 * @description Solo filas con cooldown vigente; la UI lo usa para el badge
 * "En recuperación" sin mantener estado extra.
 *
 * @returns Lista `{name, cooldown_until, remaining_ms}` ordenada por espera restante.
 */
export function listProviderCooldowns(now = Date.now()): Array<{ name: string; cooldown_until: number; remaining_ms: number }> {
  const rows: Array<{ name: string; cooldown_until: number; remaining_ms: number }> = [];
  for (const [name, until] of providerCooldownUntil) {
    if (until > now) rows.push({ name, cooldown_until: until, remaining_ms: until - now });
  }
  rows.sort((a, b) => a.remaining_ms - b.remaining_ms);
  return rows;
}

/**
 * @summary Formatea una espera de cooldown como "Xm Ys" (o "Ys" si < 1 min).
 * @param remainingMs - Milisegundos restantes.
 * @returns Texto para el badge de la UI.
 */
export function formatCooldownRemaining(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes > 0 ? `${minutes}m ${seconds}s` : `${seconds}s`;
}

/** Tests only: fija el cooldown_until de un provider. */
export function __setProviderCooldownForTest(name: string, untilMs: number): void {
  providerCooldownUntil.set(name, untilMs);
}

/** Tests only: limpia todos los cooldowns. */
export function __clearProviderCooldownsForTest(): void {
  providerCooldownUntil.clear();
}

/**
 * @summary Filtra los candidatos del carrusel según cooldown vigente.
 * @description Salta los providers en recuperación. Si TODOS lo están, cae al
 * de menor cooldown restante y sigue la cadena de fallback normal (orden por
 * espera restante y desempate por prioridad). Auto-recuperación: un provider
 * cuyo `cooldown_until` ya pasó vuelve a candidato automáticamente.
 *
 * @param ordered - Providers ya ordenados por preferencia/prioridad.
 * @param now - Timestamp de referencia.
 * @returns `{providers, skipped}`: candidatos a ejecutar y saltados por cooldown.
 */
function filterProvidersByCooldown(
  ordered: LlmRouterProvider[],
  now: number
): { providers: LlmRouterProvider[]; skipped: LlmRouterProvider[] } {
  const available: LlmRouterProvider[] = [];
  const cooling: LlmRouterProvider[] = [];
  for (const p of ordered) {
    (getProviderCooldownRemainingMs(p.name, now) > 0 ? cooling : available).push(p);
  }
  if (available.length > 0 || cooling.length === 0) {
    return { providers: available, skipped: cooling };
  }
  // Todos en cooldown: el de menor espera restante primero, desempate por prioridad.
  cooling.sort((a, b) => {
    const diff = getProviderCooldownRemainingMs(a.name, now) - getProviderCooldownRemainingMs(b.name, now);
    return diff !== 0 ? diff : a.priority - b.priority;
  });
  return { providers: cooling, skipped: [] };
}

/**
 * @summary Antepone el contexto estable (CAG) al system prompt de forma idempotente.
 * @description Patrón CAG (cache-augmented generation): el prefijo de marca no
 * cambia entre llamadas, así que el servidor lo cachea y baja costo/latencia.
 * Idempotencia por `startsWith`: si el system ya arranca con el prefijo (total
 * o parcialmente, p.ej. porque el caller ya lo antepuso), no se duplica.
 *
 * @param system - System prompt final de la request.
 * @param stablePrefix - Prefijo estable de la config del proveedor (nullable).
 * @returns System prompt con el prefijo antepuesto, o sin tocar si no aplica.
 */
export function prependStablePrefix(system: string, stablePrefix?: string | null): string {
  const prefix = (stablePrefix || '').trim();
  if (!prefix) return system;
  if (system.startsWith(prefix)) return system;
  return `${prefix}\n${system}`;
}

/**
 * @summary Route an LLM request through the configured provider cascade.
 * @description Attempts each provider in order, retrying with exponential backoff
 * on transient failures. Honours `privacy_mode`, per-provider cost caps, the
 * global timeout and preferred provider hints.
 *
 * @param request - Normalized router request.
 * @param config - Optional router configuration; built from DB when omitted.
 * @returns Router response containing the first successful text or a failure reason.
 *
 * @throws Does not throw for provider errors; all errors are returned in the response.
 *
 * @example
 * ```ts
 * const response = await routeAndGenerate({
 *   prompt: 'Resumí el lanzamiento de tu producto',
 *   preferred_providers: ['comway-fast'],
 * });
 * ```
 */
export async function routeAndGenerate(
  request: LlmRouterRequest,
  config?: LlmRouterConfig
): Promise<LlmRouterResponse> {
  const start = Date.now();
  const cfg = config || buildRouterConfigFromDb();
  const retryPolicy = cfg.retry_policy || DEFAULT_RETRY_POLICY;
  const globalTimeoutMs = cfg.global_timeout_ms || DEFAULT_GLOBAL_TIMEOUT_MS;
  const privacyMode = request.privacy_mode ?? cfg.default_privacy_mode ?? false;

  let candidates = privacyMode ? cfg.providers.filter(p => p.is_local) : [...cfg.providers];
  candidates = orderProviders(candidates, request.preferred_providers);

  // Carrusel con recuperación (CW-195): se saltan los providers en cooldown;
  // si TODOS lo están, cae al de menor espera y sigue la cadena de fallback.
  const cooldownNow = Date.now();
  const carousel = filterProvidersByCooldown(candidates, cooldownNow);
  const providers = carousel.providers;

  if (!providers.length) {
    return errorRouterResponse(
      privacyMode ? 'No hay proveedores locales disponibles (privacy_mode activo).' : 'No hay configuraciones LLM activas.',
      start
    );
  }

  let accumulatedCost = 0;
  // Los providers saltados por cooldown cuentan como fallback (nunca se intentaron).
  let fallbackCount = carousel.skipped.length;
  // Request explícito > config del proveedor (UI) > default. Se resuelve por
  // proveedor dentro del loop porque cada config puede tener sus propios valores.
  const baseSystem = request.system || buildSystemPrompt();
  const allFailedMessage = privacyMode
    ? 'Todos los proveedores locales fallaron (privacy_mode activo).'
    : 'Todos los proveedores fallaron.';

  let lastError = '';
  // Clave mensual en UTC (YYYY-MM). El cost cap es mensual: se suma lo ya
  // gastado por el proveedor en el mes (tabla llm_cost_usage) a lo acumulado
  // por esta request antes de decidir el salto de fallback.
  const monthKey = new Date().toISOString().slice(0, 7);

  for (const provider of providers) {
    if (Date.now() - start > globalTimeoutMs) {
      return errorRouterResponse('Tiempo global de espera excedido.', start, fallbackCount);
    }

    if (provider.cost_cap_usd !== undefined && provider.cost_cap_usd > 0) {
      const monthlySpend = getMonthlyLlmCost(provider.name, monthKey);
      if (accumulatedCost + monthlySpend >= provider.cost_cap_usd) {
        fallbackCount++;
        continue;
      }
    }

    const temperature = request.temperature ?? provider.temperature ?? 0.7;
    const maxTokens = request.max_tokens
      ?? provider.max_tokens
      ?? (request.prompt.toLowerCase().includes('artículo') ? 2000 : 400);
    // CAG (fase 3): el prefijo estable de la config se antepone al system de
    // ESTE proveedor (idempotente: no se duplica si ya es prefijo).
    const system = prependStablePrefix(baseSystem, provider.stable_prefix);

    const attempts = Math.max(1, Math.min(provider.retries ?? retryPolicy.max_attempts, retryPolicy.max_attempts));
    lastError = '';

    for (let attempt = 0; attempt < attempts; attempt++) {
      // Semáforo global para proveedores locales (Ollama): protege el LXC de
      // CPU limitada. Si la cola no consigue slot a tiempo, se salta este
      // proveedor y el cascade continúa con el siguiente.
      const isLocalProvider = provider.is_local === true;
      if (isLocalProvider) {
        const gotSlot = await acquireLocalSlot(localMaxWaitMs);
        if (!gotSlot) {
          lastError = LOCAL_LLM_SATURATED_MESSAGE;
          break;
        }
      }
      try {
        const result = await providerExecutor(provider, request, system, temperature, maxTokens);
        if (result.success) {
          const estimatedCost = estimateCost(provider, request.prompt, maxTokens);
          accumulatedCost += estimatedCost;
          recordLlmCost(provider.name, monthKey, estimatedCost);
          // CW-84: usage metric per tenant per provider (BYOK + system).
          recordLlmUsage(currentLlmUsageTenantId(), provider.name);
          return {
            text: result.text,
            provider: provider.name,
            model: result.model || provider.model,
            latency_ms: Date.now() - start,
            fallback_count: fallbackCount,
          };
        }
        lastError = result.error || 'Error desconocido del proveedor.';
      } catch (err: any) {
        lastError = err.message || String(err);
      } finally {
        if (isLocalProvider) releaseLocalSlot();
      }

      // Carrusel (CW-195): un 429/cuota pone al provider "en recuperación"
      // hasta now + cooldown_ms y corta los reintentos de ESTE provider
      // (reintentar dentro del cooldown es contraproducente). Los errores
      // genéricos (500, timeout) NO disparan cooldown: reintento normal.
      if (isRateLimitError(lastError)) {
        const cooldownMs = provider.cooldown_ms ?? DEFAULT_PROVIDER_COOLDOWN_MS;
        providerCooldownUntil.set(provider.name, Date.now() + cooldownMs);
        break;
      }

      if (attempt < attempts - 1) {
        const delay = Math.min(retryPolicy.base_ms * Math.pow(2, attempt), retryPolicy.max_ms);
        await sleep(delay + Math.floor(Math.random() * 100));
      }
    }

    fallbackCount++;
  }

  return errorRouterResponse(
    `${allFailedMessage} Último error: ${lastError || 'desconocido'}`,
    start,
    fallbackCount
  );
}

/**
 * @summary Determine whether a provider family speaks the OpenAI chat format.
 *
 * @param provider - Provider key string.
 * @returns True when the provider uses `/chat/completions`-compatible endpoints.
 */
export function isOpenAiCompatible(provider: string): boolean {
  return ['openrouter', 'openai', 'openai_compatible', 'generic', 'groq', 'cerebras', 'deepseek', 'qwen', 'localai', 'huggingface'].includes(provider);
}

/** Extract an API key from a config object with a fallback. */
function getApiKey(cfg: any, fallback: string): string {
  return cfg?.api_key || fallback || '';
}

/** Extract a normalized endpoint from a config object with a fallback. */
function getEndpoint(cfg: any, fallback: string): string {
  return (cfg?.endpoint || fallback || '').replace(/\/$/, '');
}

/** Resolve the effective model name from request/config/fallback. */
function getModel(cfg: any, requestedModel: string | undefined, fallback: string): string {
  return requestedModel || cfg?.model || fallback || '';
}

/** Resolve the effective temperature from request/config/fallback. */
function getTemperature(cfg: any, requested: number | undefined, fallback = 0.7): number {
  return requested ?? cfg?.temperature ?? fallback;
}

/** Resolve the effective max_tokens from request/config/fallback. */
function getMaxTokens(cfg: any, requested: number | undefined, fallback = 2000): number {
  return requested ?? cfg?.max_tokens ?? fallback;
}

/**
 * @summary Default base endpoint for a provider family with a well-known URL.
 * @description Honors the settings-form promise "dejala vacía y usamos la del
 * proveedor": when a saved config has no endpoint, the catalog's known URL is
 * used. Providers without a canonical URL (openai_compatible, generic) keep an
 * empty default and fail with 'Endpoint no configurado' as before.
 *
 * @param provider - Provider family key (e.g. `groq`, `openrouter`).
 * @returns The provider's base URL, or '' when unknown.
 */
function providerDefaultEndpoint(provider: string): string {
  switch (provider) {
    case 'openrouter': return 'https://openrouter.ai/api/v1';
    case 'openai': return 'https://api.openai.com/v1';
    case 'groq': return 'https://api.groq.com/openai/v1';
    case 'cerebras': return 'https://api.cerebras.ai/v1';
    case 'deepseek': return 'https://api.deepseek.com/v1';
    case 'qwen': return 'https://dashscope.aliyuncs.com/compatible-mode/v1';
    case 'localai': return 'http://localhost:8080/v1';
    case 'huggingface': return 'https://router.huggingface.co/v1'; // GNORM CW10: HF Inference Providers (OpenAI-compatible)
    default: return '';
  }
}

/**
 * @summary Env-based API key fallback for a provider family.
 * @description Mirrors the config.ts pattern (OLLAMA_API_KEY, OPENROUTER_API_KEY):
 * a config row without its own key falls back to the family env var. Groq uses
 * GROQ_API_KEY; the remaining OpenAI-compatible families keep the historical
 * OPENROUTER_API_KEY fallback. The groq fallback chain prefers GROQ_API_KEY and
 * only then the legacy OPENROUTER_API_KEY, so existing installs are untouched.
 *
 * @param provider - Provider family key.
 * @returns Fallback API key (may be empty).
 */
function fallbackApiKeyForProvider(provider: string): string {
  if (provider === 'groq') return config.groq.apiKey || config.openrouter.apiKey;
  if (provider === 'huggingface') return process.env.HF_TOKEN || '';
  return config.openrouter.apiKey;
}

/**
 * @summary Env-based default model for a provider family.
 * @param provider - Provider family key.
 * @returns Fallback model id from config.ts.
 */
function fallbackModelForProvider(provider: string): string {
  if (provider === 'groq') return config.groq.model;
  if (provider === 'huggingface') return process.env.HF_MODEL || 'Qwen/Qwen2.5-72B-Instruct';
  return config.openrouter.model;
}

/**
 * @summary Generate text using an Ollama endpoint.
 * @description Calls the OpenAI-compatible `/v1/chat/completions` endpoint exposed
 * by Ollama (or LiteLLM). Validates the endpoint against the SSRF allow-list.
 *
 * @param prompt - User prompt.
 * @param model - Model name.
 * @param system - Optional system message.
 * @param temperature - Sampling temperature (default 0.7).
 * @param maxTokens - Maximum output tokens (default 2000).
 * @param apiKey - Optional API key.
 * @param url - Optional endpoint URL; defaults to `config.ollama.url`.
 * @param signal - Optional abort signal.
 * @param schema - Optional JSON Schema for structured output (`format`).
 * @param keepAlive - Optional Ollama `keep_alive` (seconds the model stays
 *   loaded in memory; -1 = permanent). Only sent to Ollama.
 * @returns Generation result.
 *
 * @throws Does not throw; errors are returned in the result object.
 *
 * @example
 * ```ts
 * const result = await generateWithOllama('Hola', 'llama3.1');
 * ```
 */
export async function generateWithOllama(
  prompt: string,
  model: string,
  system?: string,
  temperature = 0.7,
  maxTokens = 2000,
  apiKey?: string,
  url?: string,
  signal?: AbortSignal,
  schema?: Record<string, unknown>,
  keepAlive?: number
): Promise<GenerateResult> {
  const endpoint = (url || config.ollama.url).replace(/\/$/, '');
  const key = apiKey || config.ollama.apiKey;

  // Garantizar contexto temporal del tenant en el system (idempotente).
  const tc = withTimeContext(system, prompt);
  system = tc.system;
  prompt = tc.prompt;

  const ssrfError = await assertUrlAllowed(`${endpoint}/v1/chat/completions`);
  if (ssrfError) {
    return { success: false, text: '', provider: 'ollama', model, error: ssrfError };
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (key) headers['Authorization'] = `Bearer ${key}`;

  try {
    const response = await pinnedFetch(`${endpoint}/v1/chat/completions`, {
      method: 'POST',
      redirect: 'manual', // SSRF: never follow 3xx (non-ok -> rejected below)
      headers,
      signal,
      body: JSON.stringify({
        model,
        messages: [
          ...(system ? [{ role: 'system', content: system }] : []),
          { role: 'user', content: prompt },
        ],
        temperature,
        max_tokens: maxTokens,
        // Salida estructurada (CW-195): Ollama recibe el schema como `format`.
        ...(schema ? { format: schema } : {}),
        // CAG (fase 3): keep_alive de Ollama (segundos; -1 = permanente).
        // Solo se envía a Ollama, nunca a providers OpenAI-compatible.
        ...(keepAlive !== undefined ? { keep_alive: keepAlive } : {}),
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      return { success: false, text: '', provider: 'ollama', model, error: `HTTP ${response.status}: ${error}` };
    }

    const data = await response.json();
    return {
      success: true,
      text: data.choices?.[0]?.message?.content || '',
      provider: 'ollama',
      model,
      // Observabilidad (fase 4): usage real cuando el provider lo devuelve.
      ...(data.usage
        ? {
            usage: {
              input_tokens: Number(data.usage.prompt_tokens ?? 0),
              output_tokens: Number(data.usage.completion_tokens ?? 0),
            },
          }
        : {}),
    };
  } catch (err: any) {
    return { success: false, text: '', provider: 'ollama', model, error: err.message };
  }
}

/**
 * @summary Generate text using any OpenAI-compatible chat endpoint.
 * @description Used by OpenAI, OpenRouter, Groq, DeepSeek, LocalAI and generic
 * providers. Adds OpenRouter-specific referrer headers when appropriate.
 *
 * @param prompt - User prompt.
 * @param endpoint - Base endpoint URL.
 * @param apiKey - API key.
 * @param model - Model name.
 * @param providerLabel - Label used in the result's `provider` field.
 * @param system - Optional system message.
 * @param temperature - Sampling temperature (default 0.7).
 * @param maxTokens - Maximum output tokens (default 2000).
 * @param extraHeaders - Additional headers to send.
 * @param signal - Optional abort signal.
 * @param schema - Optional JSON Schema for structured output (`response_format`).
 * @returns Generation result.
 */
async function generateWithOpenAiCompatible(
  prompt: string,
  endpoint: string,
  apiKey: string,
  model: string,
  providerLabel: string,
  system?: string,
  temperature = 0.7,
  maxTokens = 2000,
  extraHeaders: Record<string, string> = {},
  signal?: AbortSignal,
  schema?: Record<string, unknown>
): Promise<GenerateResult> {
  if (!endpoint) {
    return { success: false, text: '', provider: providerLabel, model, error: 'Endpoint no configurado' };
  }
  if (!apiKey) {
    return { success: false, text: '', provider: providerLabel, model, error: 'API key no configurada' };
  }
  if (!model) {
    return { success: false, text: '', provider: providerLabel, model, error: 'Modelo no configurado' };
  }

  // Garantizar contexto temporal del tenant en el system (idempotente).
  const tc = withTimeContext(system, prompt);
  system = tc.system;
  prompt = tc.prompt;

  const ssrfError = await assertUrlAllowed(`${endpoint}/chat/completions`);
  if (ssrfError) {
    return { success: false, text: '', provider: providerLabel, model, error: ssrfError };
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${apiKey}`,
    ...extraHeaders,
  };

  try {
    const response = await pinnedFetch(`${endpoint}/chat/completions`, {
      method: 'POST',
      redirect: 'manual', // SSRF: never follow 3xx
      headers,
      signal,
      body: JSON.stringify({
        model,
        messages: [
          ...(system ? [{ role: 'system', content: system }] : []),
          { role: 'user', content: prompt },
        ],
        temperature,
        max_tokens: maxTokens,
        // Salida estructurada (CW-195): familias OpenAI-compatible (incl.
        // OpenRouter/Groq/etc.) reciben `response_format` json_schema.
        ...(schema ? { response_format: { type: 'json_schema', json_schema: { name: 'response', schema } } } : {}),
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      return { success: false, text: '', provider: providerLabel, model, error: `HTTP ${response.status}: ${error}` };
    }

    const data = await response.json();
    return {
      success: true,
      text: data.choices?.[0]?.message?.content || '',
      provider: providerLabel,
      model: data.model || model,
      // Observabilidad (fase 4): usage real cuando el provider lo devuelve.
      ...(data.usage
        ? {
            usage: {
              input_tokens: Number(data.usage.prompt_tokens ?? 0),
              output_tokens: Number(data.usage.completion_tokens ?? 0),
            },
          }
        : {}),
    };
  } catch (err: any) {
    return { success: false, text: '', provider: providerLabel, model, error: err.message };
  }
}

/**
 * @summary Dispatch a generation request to the right provider implementation.
 * @description Branches between Ollama and OpenAI-compatible providers based on
 * the config's `provider` field.
 *
 * @param options - Generation options (incl. optional `schema` for structured output).
 * @param cfg - Provider config object.
 * @param system - Final system prompt.
 * @param temperature - Sampling temperature.
 * @param maxTokens - Maximum output tokens.
 * @param signal - Optional abort signal.
 * @returns Provider-level generation result.
 */
/**
 * @summary Envuelve la generación con un span `chat` de observabilidad (SOTA fase 4).
 * @description Flag `observabilidad` OFF = zero overhead (startSpan/endSpan son
 * no-op). Con el flag ON registra operación, modelo/provider y —cuando el
 * provider devuelve `usage` en la respuesta— los tokens de entrada/salida.
 * Una generación con `success: false` cierra el span con estado error.
 */
export async function generateWithConfig(options: GenerateOptions, cfg: any, system: string, temperature: number, maxTokens: number, signal?: AbortSignal): Promise<GenerateResult> {
  assertAgentEnabled(); // GNORM CW1: no generation while the agent is off
  const otel = await import('./otel');
  const requestedModel = options.model || cfg?.model || '';
  const span = otel.startSpan('chat', {
    'gen_ai.operation.name': 'chat',
    ...(requestedModel ? { 'gen_ai.request.model': String(requestedModel) } : {}),
    ...(cfg?.provider ? { 'gen_ai.provider': String(cfg.provider) } : {}),
  });
  try {
    const result = await generateWithConfigDispatch(options, cfg, system, temperature, maxTokens, signal);
    otel.endSpan(
      span,
      {
        ...(result?.model ? { 'gen_ai.response.model': String(result.model) } : {}),
        ...(result?.usage
          ? {
              'gen_ai.usage.input_tokens': result.usage.input_tokens,
              'gen_ai.usage.output_tokens': result.usage.output_tokens,
            }
          : {}),
      },
      result && !result.success ? new Error(result.error || 'Generación fallida') : undefined,
    );
    return result;
  } catch (err) {
    otel.endSpan(span, {}, err);
    throw err;
  }
}

/**
 * @summary Modelo efectivo de una llamada local (Ollama) para el tenant actual.
 * @description LoRA (fase 6): con el flag `lora_adapters` ON y un adapter
 * registrado para el tenant de la llamada, la request pide el modelo del
 * adapter (`<model>:<name>`, convencion `ollama create <model>:<name>`) en vez
 * del modelo base. El tenant se lee del contexto ALS de tenant.ts —el mismo
 * store que ya usan el resolver BYOK y las metricas; el runtime agentico
 * (goal-runner) tambien envuelve su ejecucion con ese scope. Fail-open: flag
 * OFF, provider sin adapter, registro corrupto o cualquier excepcion dejan el
 * modelo base intacto (nunca se tira la llamada).
 * @param baseModel - Modelo base resuelto de la config.
 * @returns Modelo a enviar a Ollama.
 */
function resolveOllamaModelForTenant(baseModel: string): string {
  try {
    if (getFeatureOverride(LORA_ADAPTERS_FEATURE) !== true) return baseModel;
    const adapter = resolveAdapterModelForTenant(getCurrentTenantId());
    if (!adapter) return baseModel;
    return adapterOllamaName(adapter);
  } catch {
    return baseModel;
  }
}

// --------------------------------------------------------------------------
// Pre-compresión de contexto con SLM local (flag `slm_precompress`)
// --------------------------------------------------------------------------

/**
 * @summary Feature flag del módulo "pre-compresión con IA local".
 * @description Default-OFF (modules.ts DEFAULT_OFF_FEATURES): sin override ON
 * explícito el comportamiento es idéntico a no tener la función.
 */
export const SLM_PRECOMPRESS_FEATURE = 'slm_precompress';

/**
 * Contextos más chicos que esto no se comprimen: la síntesis ahorraría menos
 * de lo que cuesta la llamada local extra.
 */
const SLM_PRECOMPRESS_MIN_CHARS = 600;

/** Tope de salida de la síntesis (tokens): síntesis breve por diseño. */
const SLM_PRECOMPRESS_MAX_TOKENS = 250;

/** Timeout de la llamada local de compresión (ms). */
const SLM_PRECOMPRESS_TIMEOUT_MS = 30_000;

/** Instrucción determinista (temp 0) del SLM local. */
const SLM_PRECOMPRESS_SYSTEM = 'Sos un compresor de contexto para un asistente de marketing. Respondés únicamente con la síntesis pedida, sin explicaciones ni metatexto.';

/**
 * @summary Comprime el contexto RAG/brief con un SLM local antes de llamar al
 * modelo principal (patrón "pre-compresión con SLM local").
 * @description Con el flag `slm_precompress` ON para el tenant actual, el
 * contexto crudo se resume con el proveedor local (Ollama: config activa con
 * provider 'ollama', o `config.ollama` por defecto) usando una instrucción
 * determinista (temperatura 0, salida acotada). El modelo frontera recibe solo
 * la síntesis → ahorro de tokens de pago. Fail-open silencioso: flag OFF,
 * contexto vacío/chico, Ollama caído, respuesta vacía o cualquier excepción
 * devuelven el contexto ORIGINAL sin tocar (comportamiento idéntico a flag
 * OFF, sin errores visibles). La llamada local pasa por el semáforo de
 * concurrencia de proveedores locales, igual que cualquier generación Ollama.
 *
 * @param context - Contexto crudo (p.ej. salida de `searchSiteContext`).
 * @returns La síntesis del SLM cuando todo sale bien; el contexto original en
 * cualquier otro caso.
 */
export async function precompressContextWithSlm(context: string): Promise<string> {
  if (!context || context.trim().length < SLM_PRECOMPRESS_MIN_CHARS) return context;
  try {
    if (getFeatureOverride(SLM_PRECOMPRESS_FEATURE, getCurrentTenantId() ?? undefined) !== true) return context;
  } catch {
    return context;
  }

  // Proveedor local: misma resolución que embeddings.ts (config activa de
  // Ollama primero; defaults de config.ollama si no hay).
  let url = config.ollama.url;
  let model = config.ollama.model;
  let key = config.ollama.apiKey;
  try {
    const ollamaCfg = getActiveLlmConfigs().find((c: any) => c.provider === 'ollama');
    if (ollamaCfg) {
      url = ollamaCfg.endpoint || url;
      model = ollamaCfg.model || model;
      key = ollamaCfg.api_key || key;
    }
  } catch { /* defaults de config.ollama */ }

  const gotSlot = await acquireLocalSlot(localMaxWaitMs);
  if (!gotSlot) return context;
  try {
    const result = await generateWithOllama(
      `Comprimí el siguiente contexto de negocio en una síntesis de máximo 120 palabras, conservando: qué hace la empresa, productos o servicios concretos, datos clave (nombres, cifras, diferenciadores) y cualquier instrucción útil para escribir contenido de marketing. No inventes nada que no esté en el texto.\n\n---\n${context}`,
      model,
      SLM_PRECOMPRESS_SYSTEM,
      0,
      SLM_PRECOMPRESS_MAX_TOKENS,
      key || undefined,
      url,
      createTimeoutSignal(SLM_PRECOMPRESS_TIMEOUT_MS),
    );
    const synthesis = result.success ? result.text.trim() : '';
    return synthesis || context;
  } catch {
    return context;
  } finally {
    releaseLocalSlot();
  }
}

/**
 * @summary Dispatch real de la generación (cuerpo original de generateWithConfig).
 */
async function generateWithConfigDispatch(options: GenerateOptions, cfg: any, system: string, temperature: number, maxTokens: number, signal?: AbortSignal): Promise<GenerateResult> {
  const provider = cfg.provider;
  const schema = options.schema;

  if (provider === 'ollama') {
    const url = getEndpoint(cfg, config.ollama.url);
    const key = getApiKey(cfg, config.ollama.apiKey);
    // LoRA (fase 6): provider local + flag ON + adapter del tenant → modelo
    // del adapter; en cualquier otro caso, el modelo base resuelto (fail-open).
    const model = resolveOllamaModelForTenant(getModel(cfg, options.model, config.ollama.model));
    const keepAlive = typeof cfg.keep_alive === 'number' ? cfg.keep_alive : undefined;
    return generateWithOllama(options.prompt, model, system, temperature, maxTokens, key, url, signal, schema, keepAlive);
  }

  if (isOpenAiCompatible(provider)) {
    const endpoint = getEndpoint(cfg, providerDefaultEndpoint(provider));
    const key = getApiKey(cfg, fallbackApiKeyForProvider(provider));
    const model = getModel(cfg, options.model, fallbackModelForProvider(provider));
    const extraHeaders: Record<string, string> = provider === 'openrouter'
      ? { 'HTTP-Referer': config.panelUrl, 'X-Title': 'Panel IA' }
      : {};
    return generateWithOpenAiCompatible(options.prompt, endpoint, key, model, provider, system, temperature, maxTokens, extraHeaders, signal, schema);
  }

  return {
    success: false,
    text: '',
    provider,
    model: cfg.model || '',
    error: `Provider "${provider}" aún no tiene implementación de generación.`,
  };
}

/**
 * @summary High-level content generation entry point.
 * @description Runs guardrails, detects the writing task, builds the system prompt,
 * configures the router and returns cleaned model output. This is the function most
 * route handlers should call.
 *
 * @param options - Generation options including prompt and optional overrides.
 * @returns Generation result with cleaned text or an error.
 *
 * @example
 * ```ts
 * const result = await generateContent({ prompt: 'Escribí un post sobre tu producto' });
 * if (result.success) console.log(result.text);
 * ```
 */
export async function generateContent(options: GenerateOptions): Promise<GenerateResult> {
  assertAgentEnabled(); // GNORM CW1: no generation while the agent is off
  const guard = await checkPrompt(options.prompt);
  if (!guard.allowed) {
    const reason = guard.blockedBy?.message || 'Prompt bloqueado por política de seguridad.';
    return {
      success: false,
      text: '',
      provider: 'guardrail',
      model: guard.blockedBy?.scanner || 'guardrail',
      error: reason.includes('política de seguridad')
        ? reason
        : `${reason} (Prompt bloqueado por política de seguridad.)`,
    };
  }

  // Hardening: caller-supplied system prompts are scanned with the same
  // guardrails as user prompts before they reach the model.
  if (options.system) {
    const systemGuard = await checkPrompt(options.system);
    if (!systemGuard.allowed) {
      const reason = systemGuard.blockedBy?.message || 'System prompt bloqueado por política de seguridad.';
      return {
        success: false,
        text: '',
        provider: 'guardrail',
        model: systemGuard.blockedBy?.scanner || 'guardrail',
        error: reason.includes('política de seguridad')
          ? reason
          : `${reason} (System prompt bloqueado por política de seguridad.)`,
      };
    }
  }

  const task = detectWritingTask(options.prompt);
  const taskPrompt = !options.system && task !== 'general' ? getTaskSystemPrompt(task) : undefined;
  const promptName = options.system ? undefined : (getDefaultPrompt()?.name || 'system_master');
  // System custom del caller: se conserva tal cual pero con frases prohibidas
  // y contexto temporal agregados (seguridad config en UI llega al LLM).
  const system = options.system
    ? appendGuardrailsToSystem(options.system)
    : (promptName
      ? buildSystemPromptWithQuality(promptName, taskPrompt)
      : taskPrompt || buildSystemPrompt());
  // Sin defaults acá: si el caller no especifica, gana la config del proveedor
  // (UI, llm_configs) vía routeAndGenerate; el fallback final vive en el router.
  const temperature = options.temperature;
  const maxTokens = options.maxTokens;
  const preferredProviders = !options.provider && !options.configId ? preferredProvidersForTask(task) : undefined;

  const routerConfig = buildRouterConfigFromDb(options);
  const request: LlmRouterRequest = {
    prompt: options.prompt,
    system,
    temperature,
    max_tokens: maxTokens,
    preferred_providers: preferredProviders,
    schema: options.schema,
  };

  const result = await routeAndGenerate(request, routerConfig);
  if (result.text) {
    const cleaned = cleanModelOutput(result.text);
    const genericMatches = detectGenericPhrases(cleaned);
    if (genericMatches.length > 0) {
      logger.warn(buildGenericPhraseWarning(genericMatches));
    }
    return {
      success: true,
      text: cleaned,
      provider: result.provider,
      model: result.model,
    };
  }

  return {
    success: false,
    text: '',
    provider: result.provider,
    model: result.model,
    error: result.error || 'No se pudo generar contenido con ningún proveedor.',
  };
}

/**
 * @summary Extrae el primer JSON parseable de una respuesta de modelo.
 * @description Intenta el texto completo, el interior de fences ```json y el
 * primer bloque {...}. Copia local del extractor del goal planner: llm.ts no
 * importa de agents/ para no crear ciclos de dependencia.
 *
 * @param raw - Texto crudo del modelo.
 * @returns `{ok:true, value}` con el valor parseado, o `{ok:false}`.
 */
function extractJsonFromModelOutput(raw: string): { ok: true; value: unknown } | { ok: false } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false };
  const candidates = [trimmed];
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) candidates.push(fenceMatch[1].trim());
  const braceStart = trimmed.indexOf('{');
  const braceEnd = trimmed.lastIndexOf('}');
  if (braceStart !== -1 && braceEnd > braceStart) {
    candidates.push(trimmed.slice(braceStart, braceEnd + 1));
  }
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    try {
      return { ok: true, value: JSON.parse(candidate) };
    } catch {
      // Probamos el siguiente candidato.
    }
  }
  return { ok: false };
}

/**
 * @summary Validación mínima de un valor contra un JSON Schema.
 * @description Cubre lo que el panel necesita: `type` (object/array/string/
 * number/boolean), `required` (campos presentes) y `enum`. No es un validador
 * JSON Schema completo a propósito (KISS); devuelve la lista de problemas.
 *
 * @param value - Valor ya parseado.
 * @param schema - JSON Schema object.
 * @returns Lista de problemas; vacía cuando el valor cumple.
 */
function validateJsonSchema(value: unknown, schema: Record<string, unknown>): string[] {
  const issues: string[] = [];
  const expectedType = typeof schema.type === 'string' ? schema.type : undefined;
  if (expectedType) {
    const actual = Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;
    if (actual !== expectedType) {
      issues.push(`type: se esperaba "${expectedType}" y se recibió "${actual}"`);
      return issues;
    }
  }
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
    issues.push(`value: "${String(value)}" no está en el enum permitido`);
  }
  if (expectedType === 'object' && value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    if (Array.isArray(schema.required)) {
      for (const field of schema.required) {
        if (typeof field === 'string' && !(field in obj)) {
          issues.push(`required: falta el campo "${field}"`);
        }
      }
    }
    const properties = schema.properties;
    if (properties && typeof properties === 'object' && !Array.isArray(properties)) {
      for (const [key, propSchema] of Object.entries(properties as Record<string, unknown>)) {
        if (!(key in obj) || obj[key] === undefined) continue;
        if (propSchema && typeof propSchema === 'object') {
          issues.push(...validateJsonSchema(obj[key], propSchema as Record<string, unknown>).map((i) => `${key}.${i}`));
        }
      }
    }
  }
  return issues;
}

/**
 * @summary Error tipado lanzado por `chatWithSchema` cuando la respuesta no
 * cumple el schema ni tras el reintento con corrección.
 */
export class LlmSchemaError extends Error {
  /** Código estable para switches/checks en callers. */
  readonly code = 'LLM_SCHEMA_VALIDATION';
  /** Cantidad de llamadas al LLM realizadas (inicial + reintento). */
  readonly attempts: number;
  /** Última respuesta cruda recibida (puede ser vacía si falló la generación). */
  readonly lastRaw: string;

  constructor(message: string, opts: { attempts: number; lastRaw: string }) {
    super(message);
    this.name = 'LlmSchemaError';
    this.attempts = opts.attempts;
    this.lastRaw = opts.lastRaw;
  }
}

/**
 * @summary Opciones de `chatWithSchema`: las de `generateContent` + schema.
 */
export interface ChatWithSchemaOptions extends GenerateOptions {
  /** JSON Schema que debe cumplir la respuesta parseada. */
  schema: Record<string, unknown>;
  /**
   * Transporte inyectable (tests / callers con LLM propio). Recibe las
   * `GenerateOptions` completas (incl. `schema` y el prompt de corrección en
   * el reintento) y devuelve un `GenerateResult`. Default: `generateContent`,
   * que traduce el schema por familia de provider (Ollama `format`,
   * OpenAI-compatible `response_format`).
   */
  generate?: (opts: GenerateOptions) => Promise<GenerateResult>;
}

/**
 * @summary Resultado de `chatWithSchema`: texto + valor validado.
 */
export interface ChatWithSchemaResult {
  /** Valor JSON parseado y validado contra el schema. */
  data: unknown;
  /** Texto crudo devuelto por el modelo. */
  text: string;
  /** Provider que produjo la respuesta. */
  provider: string;
  /** Modelo que produjo la respuesta. */
  model: string;
}

/**
 * @summary Genera con salida estructurada garantizada.
 * @description Llama al LLM con el `schema` (traducido por provider) y valida
 * la respuesta parseada (JSON.parse + validación mínima de campos requeridos,
 * tipos y enums). Ante una respuesta rota reintenta 1 vez con temperatura 0 y
 * un mensaje de corrección; si sigue rota lanza `LlmSchemaError`.
 *
 * @param opts - Opciones de generación + schema obligatorio.
 * @returns Texto y valor validado.
 * @throws {LlmSchemaError} Cuando la respuesta no cumple el schema tras 2 intentos.
 *
 * @example
 * ```ts
 * const { data } = await chatWithSchema({
 *   prompt: 'Evaluá el borrador...',
 *   schema: { type: 'object', required: ['verdict'], properties: { verdict: { type: 'string' } } },
 * });
 * ```
 */
export async function chatWithSchema(opts: ChatWithSchemaOptions): Promise<ChatWithSchemaResult> {
  assertAgentEnabled(); // GNORM CW1: no generation while the agent is off
  const { schema, generate, ...rest } = opts;
  const run = generate ?? generateContent;
  const maxAttempts = 2;
  let lastRaw = '';
  let lastIssues: string[] = ['la generación falló'];

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const prompt = attempt === 1
      ? rest.prompt
      : [
          rest.prompt,
          '',
          'Tu respuesta anterior no cumplió el formato JSON requerido.',
          `Problemas detectados: ${lastIssues.join('; ')}.`,
          'Corregila: respondé únicamente con un objeto JSON válido que cumpla el schema indicado, sin texto ni markdown alrededor.',
          `Schema: ${JSON.stringify(schema)}`,
        ].join('\n');

    const result = await run({
      ...rest,
      prompt,
      // El reintento de corrección va con temperatura 0 (máxima fidelidad).
      temperature: attempt === 1 ? rest.temperature : 0,
      schema,
    });

    if (!result.success) {
      lastIssues = [result.error || 'error de generación'];
      lastRaw = result.text || '';
      continue;
    }

    lastRaw = result.text;
    const parsed = extractJsonFromModelOutput(result.text);
    if (!parsed.ok) {
      lastIssues = ['la respuesta no contiene un JSON parseable'];
      continue;
    }

    const issues = validateJsonSchema(parsed.value, schema);
    if (issues.length > 0) {
      lastIssues = issues;
      continue;
    }

    return { data: parsed.value, text: result.text, provider: result.provider, model: result.model };
  }

  throw new LlmSchemaError(
    `La respuesta del LLM no cumple el schema tras ${maxAttempts} intentos: ${lastIssues.join('; ')}`,
    { attempts: maxAttempts, lastRaw }
  );
}

/**
 * @summary List available models from an Ollama endpoint.
 * @description Tries the OpenAI-compatible `/v1/models` first, then falls back to
 * the native Ollama `/api/tags` endpoint.
 *
 * @param apiKey - Optional API key.
 * @param url - Optional endpoint URL.
 * @returns Model list result.
 */
export async function listOllamaModels(apiKey?: string, url?: string): Promise<ModelListResult> {
  const endpoint = (url || config.ollama.url).replace(/\/$/, '');
  const key = apiKey || config.ollama.apiKey;

  const headers: Record<string, string> = {};
  if (key) headers['Authorization'] = `Bearer ${key}`;

  // Try OpenAI-compatible /v1/models first (LiteLLM / modern Ollama)
  const openaiError = await assertUrlAllowed(`${endpoint}/v1/models`);
  if (!openaiError) {
    try {
      const response = await pinnedFetch(`${endpoint}/v1/models`, { headers, redirect: 'manual' });
      if (response.ok) {
        const data = await response.json();
        const models = data.data?.map((m: any) => m.id || m.name) || [];
        if (models.length > 0) return { success: true, models };
      }
    } catch { /* fallback */ }
  }

  // Fallback to Ollama-native /api/tags
  const ssrfError = await assertUrlAllowed(`${endpoint}/api/tags`);
  if (ssrfError) {
    return { success: false, models: [], error: ssrfError };
  }

  try {
    const response = await pinnedFetch(`${endpoint}/api/tags`, { headers, redirect: 'manual' });
    if (!response.ok) return { success: false, models: [], error: `HTTP ${response.status}` };
    const data = await response.json();
    return { success: true, models: data.models?.map((m: any) => m.name) || [] };
  } catch (err: any) {
    return { success: false, models: [], error: err.message };
  }
}

/**
 * @summary List available models from OpenRouter.
 *
 * @param apiKey - Optional API key; falls back to `config.openrouter.apiKey`.
 * @returns Model list result.
 */
export async function listOpenRouterModels(apiKey?: string): Promise<ModelListResult> {
  const key = apiKey || config.openrouter.apiKey;
  if (!key) return { success: false, models: [], error: 'API key no configurada' };
  try {
    const response = await fetch('https://openrouter.ai/api/v1/models', {
      redirect: 'manual',
      headers: {
        'Authorization': `Bearer ${key}`,
        'HTTP-Referer': config.panelUrl,
        'X-Title': 'Panel IA',
      },
    });
    if (!response.ok) return { success: false, models: [], error: `HTTP ${response.status}` };
    const data = await response.json();
    return { success: true, models: data.data?.map((m: any) => m.id) || [] };
  } catch (err: any) {
    return { success: false, models: [], error: err.message };
  }
}

/**
 * @summary List available models from a generic OpenAI-compatible `/models` endpoint.
 *
 * @param endpoint - Base endpoint URL.
 * @param apiKey - API key (may be empty).
 * @returns Model list result.
 */
export async function listOpenAiCompatibleModels(endpoint: string, apiKey: string): Promise<ModelListResult> {
  const base = endpoint.replace(/\/$/, '');

  const ssrfError = await assertUrlAllowed(`${base}/models`);
  if (ssrfError) {
    return { success: false, models: [], error: ssrfError };
  }

  try {
    const response = await pinnedFetch(`${base}/models`, {
      headers: apiKey ? { 'Authorization': `Bearer ${apiKey}` } : {},
      redirect: 'manual', // SSRF: never follow 3xx
    });
    if (!response.ok) return { success: false, models: [], error: `HTTP ${response.status}` };
    const data = await response.json();
    const models = data.data?.map((m: any) => m.id || m.name) || data.models?.map((m: any) => m.id || m.name) || [];
    return { success: true, models };
  } catch (err: any) {
    return { success: false, models: [], error: err.message };
  }
}

/**
 * @summary Send a minimal test prompt to validate an LLM configuration.
 * @description Used by the settings UI to verify a provider/endpoint/model triplet.
 *
 * @param cfg - Configuration under test.
 * @returns Generation result for the test prompt "Respondé únicamente: OK".
 */
export async function testLlmConfig(cfg: { provider: string; endpoint?: string | null; api_key?: string | null; model?: string | null }): Promise<GenerateResult> {
  const prompt = 'Respondé únicamente: OK';
  const system = 'Sos un asistente breve.';
  if (cfg.provider === 'ollama') {
    return generateWithOllama(prompt, cfg.model || config.ollama.model, system, 0.1, 10, cfg.api_key || undefined, cfg.endpoint || undefined);
  }
  if (isOpenAiCompatible(cfg.provider)) {
    const endpoint = getEndpoint(cfg, providerDefaultEndpoint(cfg.provider));
    const extraHeaders: Record<string, string> = cfg.provider === 'openrouter'
      ? { 'HTTP-Referer': config.panelUrl, 'X-Title': 'Panel IA' }
      : {};
    return generateWithOpenAiCompatible(prompt, endpoint, getApiKey(cfg, fallbackApiKeyForProvider(cfg.provider)), cfg.model || fallbackModelForProvider(cfg.provider), cfg.provider, system, 0.1, 10, extraHeaders);
  }
  return { success: false, text: '', provider: cfg.provider, model: cfg.model || '', error: `Provider ${cfg.provider} no soportado para test` };
}

/**
 * @summary Result of an image-analysis (vision) call.
 */
export interface AnalyzeImageResult {
  /** Whether the analysis succeeded. */
  success: boolean;
  /** Textual description produced by the vision model. */
  text: string;
  /** Provider name. */
  provider: string;
  /** Model name. */
  model: string;
  /** Error message on failure. */
  error?: string;
}

/**
 * @summary Encode a local image as a base64 data URL.
 * @description Reads the file from disk and derives a MIME type from the extension.
 *
 * @param imagePath - Path relative to the public/generated directories or absolute public path.
 * @returns Object with `dataUrl` and `mimeType`, or `null` on error.
 */
function imageToBase64DataUrl(imagePath: string): { dataUrl: string; mimeType: string } | null {
  try {
    const buffer = readFileSync(imagePath);
    // Hardening: trust the actual magic bytes over the extension so a polyglot
    // file renamed to .png/.webp cannot smuggle non-image content to the LLM.
    const sniffed = sniffImageMime(buffer);
    if (!sniffed) {
      logger.error('[imageToBase64DataUrl] not a supported image:', imagePath);
      return null;
    }
    const mimeType = sniffed;
    const dataUrl = `data:${mimeType};base64,${buffer.toString('base64')}`;
    return { dataUrl, mimeType };
  } catch (err: any) {
    logger.error('[imageToBase64DataUrl]', err.message);
    return null;
  }
}

/**
 * @summary Analyze an image using an OpenAI-compatible vision model.
 * @description Sends the image as a base64 data URL together with an edit
 * instruction, asking the model to describe the resulting image.
 *
 * @param imagePath - Local image path.
 * @param instruction - Edit instruction.
 * @param endpoint - API endpoint.
 * @param apiKey - API key.
 * @param model - Model name.
 * @param providerLabel - Label for the result.
 * @param extraHeaders - Additional headers.
 * @returns Analysis result.
 */
async function analyzeImageWithOpenAiCompatible(
  imagePath: string,
  instruction: string,
  endpoint: string,
  apiKey: string,
  model: string,
  providerLabel: string,
  extraHeaders: Record<string, string> = {}
): Promise<AnalyzeImageResult> {
  const image = imageToBase64DataUrl(imagePath);
  if (!image) {
    return { success: false, text: '', provider: providerLabel, model, error: 'No se pudo leer la imagen de referencia.' };
  }

  const ssrfError = await assertUrlAllowed(`${endpoint}/chat/completions`);
  if (ssrfError) {
    return { success: false, text: '', provider: providerLabel, model, error: ssrfError };
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${apiKey}`,
    ...extraHeaders,
  };

  try {
    const response = await pinnedFetch(`${endpoint}/chat/completions`, {
      method: 'POST',
      redirect: 'manual', // SSRF: never follow 3xx
      headers,
      body: JSON.stringify({
        model,
        messages: [
          {
            role: 'system',
            content: buildSystemPrompt(),
          },
          {
            role: 'user',
            content: [
              { type: 'text', text: `Analizá esta imagen en detalle. Luego indicá cómo debería verse si aplicamos este cambio: "${instruction}". Respondé con una descripción única y coherente de la imagen resultante, incluyendo composición, estilo, iluminación, colores dominantes y elementos principales.` },
              { type: 'image_url', image_url: { url: image.dataUrl } },
            ],
          },
        ],
        temperature: 0.3,
        max_tokens: 800,
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      return { success: false, text: '', provider: providerLabel, model, error: `HTTP ${response.status}: ${error}` };
    }

    const data = await response.json();
    return {
      success: true,
      text: data.choices?.[0]?.message?.content || '',
      provider: providerLabel,
      model: data.model || model,
    };
  } catch (err: any) {
    return { success: false, text: '', provider: providerLabel, model, error: err.message };
  }
}

/**
 * @summary Analyze an image using an Ollama vision model.
 *
 * @param imagePath - Local image path.
 * @param instruction - Edit instruction.
 * @param url - Ollama endpoint URL.
 * @param model - Model name.
 * @param apiKey - Optional API key.
 * @returns Analysis result.
 */
async function analyzeImageWithOllama(
  imagePath: string,
  instruction: string,
  url: string,
  model: string,
  apiKey?: string
): Promise<AnalyzeImageResult> {
  const image = imageToBase64DataUrl(imagePath);
  if (!image) {
    return { success: false, text: '', provider: 'ollama', model, error: 'No se pudo leer la imagen de referencia.' };
  }

  const endpoint = url.replace(/\/$/, '');
  const ssrfError = await assertUrlAllowed(`${endpoint}/v1/chat/completions`);
  if (ssrfError) {
    return { success: false, text: '', provider: 'ollama', model, error: ssrfError };
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

  try {
    const response = await pinnedFetch(`${endpoint}/v1/chat/completions`, {
      method: 'POST',
      redirect: 'manual', // SSRF: never follow 3xx
      headers,
      body: JSON.stringify({
        model,
        messages: [
          {
            role: 'system',
            content: buildSystemPrompt(),
          },
          {
            role: 'user',
            content: [
              { type: 'text', text: `Analizá esta imagen en detalle. Luego indicá cómo debería verse si aplicamos este cambio: "${instruction}". Respondé con una descripción única y coherente de la imagen resultante, incluyendo composición, estilo, iluminación, colores dominantes y elementos principales.` },
              { type: 'image_url', image_url: { url: image.dataUrl } },
            ],
          },
        ],
        temperature: 0.3,
        max_tokens: 800,
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      return { success: false, text: '', provider: 'ollama', model, error: `HTTP ${response.status}: ${error}` };
    }

    const data = await response.json();
    return {
      success: true,
      text: data.choices?.[0]?.message?.content || '',
      provider: 'ollama',
      model,
    };
  } catch (err: any) {
    return { success: false, text: '', provider: 'ollama', model, error: err.message };
  }
}

/**
 * @summary Analyze a reference image and describe how it should look after editing.
 * @description Iterates over active LLM configs, preferring known vision models.
 * Falls back to a textual description if no vision model succeeds.
 *
 * @param imagePath - Local path to the reference image.
 * @param instruction - Natural-language edit instruction.
 * @param preferredConfigId - Optional specific config id to try first.
 * @returns Analysis result.
 */
export async function analyzeImageForEditing(imagePath: string, instruction: string, preferredConfigId?: number): Promise<AnalyzeImageResult> {
  assertAgentEnabled(); // GNORM CW1: no external send/generation while the agent is off (jobs included)
  let configs = getActiveLlmConfigs();
  if (preferredConfigId) {
    const preferred = getLlmConfigById(preferredConfigId);
    if (preferred) configs = [preferred, ...configs.filter(c => c.id !== preferred.id)];
  }

  // Preferir modelos con visión conocidos si no se especificó uno
  const visionModels = ['gpt-4o', 'gpt-4o-mini', 'claude-3-5-sonnet', 'claude-3-opus', 'gemini-1.5-pro', 'gemini-2.0-flash', 'llava', 'bakllava', 'qwen2-vl'];
  configs.sort((a, b) => {
    const aIsVision = visionModels.some(m => (a.model || '').toLowerCase().includes(m));
    const bIsVision = visionModels.some(m => (b.model || '').toLowerCase().includes(m));
    return Number(bIsVision) - Number(aIsVision);
  });

  for (const cfg of configs) {
    const provider = cfg.provider;
    if (provider === 'ollama') {
      const result = await analyzeImageWithOllama(imagePath, instruction, getEndpoint(cfg, config.ollama.url), getModel(cfg, undefined, config.ollama.model), getApiKey(cfg, config.ollama.apiKey));
      if (result.success) return result;
      continue;
    }
    if (isOpenAiCompatible(provider)) {
      const endpoint = getEndpoint(cfg, providerDefaultEndpoint(provider));
      const key = getApiKey(cfg, fallbackApiKeyForProvider(provider));
      const model = getModel(cfg, undefined, fallbackModelForProvider(provider));
      const extraHeaders: Record<string, string> = provider === 'openrouter'
        ? { 'HTTP-Referer': config.panelUrl, 'X-Title': getBrand().panel_title || 'Panel IA' }
        : {};
      const result = await analyzeImageWithOpenAiCompatible(imagePath, instruction, endpoint, key, model, provider, extraHeaders);
      if (result.success) return result;
    }
  }

  return { success: false, text: '', provider: 'none', model: '', error: 'Ninguna config LLM pudo analizar la imagen. Configurá un modelo con visión (GPT-4o, Claude, Gemini, LLaVA, Qwen-VL).' };
}
