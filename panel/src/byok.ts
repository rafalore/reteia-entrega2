/**
 * byok.ts - BYOK (bring your own key): LLM provider override per tenant (CW-84).
 *
 * Lets a tenant plug in its own LLM provider (OpenRouter, OpenAI, Anthropic,
 * Gemini, Ollama or any OpenAI-compatible endpoint) so the panel's AI calls run
 * on the tenant's key and model. The API key is stored encrypted (AES-256-GCM
 * via crypto.ts, same vault pattern as ai-writers) and is never returned in
 * full by the panel: views only get a masked preview.
 *
 * Resolution contract (see llm.ts):
 *   - The tenant override is prepended to the router cascade (priority -1)
 *     only when it is enabled AND holds a decryptable key.
 *   - Any provider failure (401/403 included) falls back transparently to the
 *     system providers; the cascade never crashes.
 *   - On 401/403 the override is auto-disabled and an event is recorded
 *     (byok_events) so the tenant sees why its provider stopped being used.
 *   - Without override (or outside a tenant request), the system default
 *     provider list is used untouched.
 *
 * Usage metrics: llm_provider_usage counts successful calls per tenant per
 * provider (system providers included; recorded by the router on success).
 *
 * Related files:
 *   - `llm.ts`: router cascade, hooks `getActiveByokRouterProvider()` and the
 *     `byok` provider executor.
 *   - `tenant.ts`: AsyncLocalStorage tenant scope (`getCurrentTenantId`).
 *   - `wizards/byok.ts` + index.ts routes: configuration wizard (CW-84).
 *   - `crypto.ts`: encryptSecret/decryptSecret vault primitives.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Database } from 'bun:sqlite';
import { db } from './db';
import { encryptSecret, decryptSecret } from './crypto';
import { assertUrlAllowed, pinnedFetch } from './security';
import { getCurrentTenantId, DEFAULT_TENANT_ID } from './tenant';
import { logger } from './logger';
import { withTimeContext } from './time-context';

/**
 * @summary Supported BYOK provider families.
 */
export type ByokProvider =
  | 'openrouter'
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'ollama'
  | 'custom';

/**
 * @summary Static catalog with per-provider defaults and help metadata.
 */
export interface ByokProviderDef {
  id: ByokProvider;
  label: string;
  /** Default base URL shown in the wizard; user can override it. */
  defaultBaseUrl: string;
  /** Recommended cheap default model (task: economic models by default). */
  defaultModel: string;
  /** Whether an API key is mandatory for this provider. */
  keyRequired: boolean;
  /** Official page where the user can obtain an API key. */
  docsUrl: string;
  /** Short Spanish hint shown in the wizard. */
  hint: string;
}

export const BYOK_PROVIDERS: ByokProviderDef[] = [
  {
    id: 'openrouter',
    label: 'OpenRouter',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'google/gemini-2.0-flash-exp:free',
    keyRequired: true,
    docsUrl: 'https://openrouter.ai/keys',
    hint: 'Una sola key para modelos de OpenAI, Anthropic, Google, Meta y más. Tiene modelos gratuitos.',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    keyRequired: true,
    docsUrl: 'https://platform.openai.com/api-keys',
    hint: 'Requiere crédito prepago. gpt-4o-mini es el modelo económico recomendado.',
  },
  {
    id: 'anthropic',
    label: 'Anthropic (Claude)',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-3-5-haiku-latest',
    keyRequired: true,
    docsUrl: 'https://console.anthropic.com/settings/keys',
    hint: 'Usa la API nativa /v1/messages. claude-3-5-haiku es la opción económica.',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.0-flash',
    keyRequired: true,
    docsUrl: 'https://aistudio.google.com/app/apikey',
    hint: 'API key gratuita en Google AI Studio. gemini-2.0-flash es rápido y barato.',
  },
  {
    id: 'ollama',
    label: 'Ollama (local)',
    defaultBaseUrl: 'http://localhost:11434/v1',
    defaultModel: 'llama3.1',
    keyRequired: false,
    docsUrl: 'https://ollama.com/download',
    hint: 'Modelos propios sin costo por token. Debe ser accesible desde el servidor del panel.',
  },
  {
    id: 'custom',
    label: 'Otro compatible con OpenAI',
    defaultBaseUrl: '',
    defaultModel: '',
    keyRequired: true,
    docsUrl: '',
    hint: 'Cualquier endpoint compatible con /chat/completions (Groq, DeepSeek, vLLM, LocalAI...). Indicá la URL completa, incluida la versión (ej. .../v1).',
  },
];

export const BYOK_PROVIDER_IDS = BYOK_PROVIDERS.map((p) => p.id);

export function isByokProvider(value: unknown): value is ByokProvider {
  return typeof value === 'string' && (BYOK_PROVIDER_IDS as string[]).includes(value);
}

export function byokProviderDef(id: ByokProvider): ByokProviderDef {
  return BYOK_PROVIDERS.find((p) => p.id === id)!;
}

/**
 * @summary Mask sentinel: forms show this instead of the stored key, and a
 * submitted value equal to it means "keep the previous key" (ai-writers pattern).
 */
export const BYOK_KEY_MASK = '••••••••';

/**
 * @summary Masked preview of a secret: last 4 chars only, never the full key.
 *
 * @param secret - Plaintext secret (already decrypted in-memory).
 * @returns Masked string like `••••••••a1b2`, or null when no key is set.
 */
export function maskSecretPreview(secret: string | null | undefined): string | null {
  if (!secret) return null;
  const tail = secret.slice(-4);
  return `${BYOK_KEY_MASK}${tail}`;
}

/**
 * @summary Normalized tenant_llm_overrides row.
 */
export interface ByokConfig {
  tenantId: string;
  provider: ByokProvider;
  apiKeyEncrypted: string;
  baseUrl: string;
  modelDefault: string;
  enabled: boolean;
  verifiedAt: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ByokConfigRow {
  tenant_id: string;
  provider: string;
  api_key_encrypted: string;
  base_url: string;
  model_default: string;
  enabled: number;
  verified_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

function rowToConfig(row: ByokConfigRow): ByokConfig {
  return {
    tenantId: row.tenant_id,
    provider: row.provider as ByokProvider,
    apiKeyEncrypted: row.api_key_encrypted,
    baseUrl: row.base_url,
    modelDefault: row.model_default,
    enabled: row.enabled === 1,
    verifiedAt: row.verified_at,
    lastError: row.last_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * @summary Load the BYOK override of one tenant (undefined when not configured).
 *
 * The row is keyed by tenant_id, so isolation is structural: a tenant can only
 * ever read its own row. Routes always call this with the request tenant.
 */
export function getByokConfig(tenantId: string, database: Database = db): ByokConfig | undefined {
  const row = database
    .prepare('SELECT * FROM tenant_llm_overrides WHERE tenant_id = ?')
    .get(tenantId) as ByokConfigRow | undefined;
  return row ? rowToConfig(row) : undefined;
}

/**
 * @summary Public (safe) view of the config: key never leaves decrypted, only a
 * masked preview with the last 4 characters.
 */
export interface ByokPublicConfig {
  provider: ByokProvider;
  baseUrl: string;
  modelDefault: string;
  enabled: boolean;
  verifiedAt: string | null;
  lastError: string | null;
  updatedAt: string;
  hasKey: boolean;
  keyPreview: string | null;
}

export function getByokPublicConfig(tenantId: string, database: Database = db): ByokPublicConfig | undefined {
  const cfg = getByokConfig(tenantId, database);
  if (!cfg) return undefined;
  const decrypted = decryptSecret(cfg.apiKeyEncrypted);
  return {
    provider: cfg.provider,
    baseUrl: cfg.baseUrl,
    modelDefault: cfg.modelDefault,
    enabled: cfg.enabled,
    verifiedAt: cfg.verifiedAt,
    lastError: cfg.lastError,
    updatedAt: cfg.updatedAt,
    hasKey: !!decrypted,
    keyPreview: maskSecretPreview(decrypted),
  };
}

/**
 * @summary Input for saveByokConfig.
 */
export interface ByokSaveInput {
  provider: ByokProvider;
  /**
   * undefined = keep the previously stored key;
   * null = clear the key;
   * non-empty string = encrypt and store as the new key.
   * The mask sentinel BYOK_KEY_MASK is treated as "keep" for form round-trips.
   */
  apiKey?: string | null;
  baseUrl: string;
  modelDefault: string;
  enabled: boolean;
}

/**
 * @summary Create or update the BYOK override of a tenant (upsert).
 *
 * @returns Spanish validation error, or null when the config was saved.
 */
export function saveByokConfig(tenantId: string, input: ByokSaveInput, database: Database = db): string | null {
  if (!isByokProvider(input.provider)) {
    return 'Proveedor no válido. Elegí uno de la lista del asistente de configuración.';
  }
  const def = byokProviderDef(input.provider);
  const baseUrl = (input.baseUrl || '').trim().replace(/\/+$/, '');
  const model = (input.modelDefault || '').trim();
  if (!baseUrl) {
    return `El endpoint base es obligatorio. Para ${def.label} usá algo como ${def.defaultBaseUrl || 'la URL completa de tu servidor'}.`;
  }
  try {
    const parsed = new URL(baseUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return 'La URL del endpoint debe empezar con http:// o https://.';
    }
  } catch {
    return 'La URL del endpoint no es válida. Copiala completa, incluido el https://.';
  }
  if (!model) {
    return 'El modelo es obligatorio. Si no sabés cuál usar, poné el recomendado por defecto del proveedor.';
  }

  const existing = getByokConfig(tenantId, database);
  let encrypted = existing?.apiKeyEncrypted ?? '';
  if (input.apiKey !== undefined) {
    if (input.apiKey === null || input.apiKey === '') {
      encrypted = '';
    } else if (input.apiKey !== BYOK_KEY_MASK) {
      encrypted = encryptSecret(input.apiKey) ?? '';
    }
  }
  const keyIsSet = !!decryptSecret(encrypted);
  if (def.keyRequired && !keyIsSet && input.enabled) {
    return `Falta la API key de ${def.label}. Pegala en el paso "Credenciales" antes de activar el proveedor.`;
  }

  database
    .prepare(
      `INSERT INTO tenant_llm_overrides (tenant_id, provider, api_key_encrypted, base_url, model_default, enabled, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(tenant_id) DO UPDATE SET
         provider = excluded.provider,
         api_key_encrypted = excluded.api_key_encrypted,
         base_url = excluded.base_url,
         model_default = excluded.model_default,
         enabled = excluded.enabled,
         updated_at = excluded.updated_at`
    )
    .run(tenantId, input.provider, encrypted, baseUrl, model, input.enabled ? 1 : 0);
  return null;
}

/**
 * @summary Enable/disable the override without touching credentials.
 */
export function setByokEnabled(tenantId: string, enabled: boolean, database: Database = db): void {
  database
    .prepare("UPDATE tenant_llm_overrides SET enabled = ?, updated_at = datetime('now') WHERE tenant_id = ?")
    .run(enabled ? 1 : 0, tenantId);
}

/**
 * @summary Record the result of a connection verification.
 */
export function markByokVerification(
  tenantId: string,
  result: { ok: boolean; error?: string },
  database: Database = db
): void {
  database
    .prepare(
      `UPDATE tenant_llm_overrides SET
         verified_at = CASE WHEN ? THEN datetime('now') ELSE verified_at END,
         last_error = ?,
         updated_at = datetime('now')
       WHERE tenant_id = ?`
    )
    .run(result.ok ? 1 : 0, result.ok ? null : (result.error ?? 'Error desconocido'), tenantId);
}

/**
 * @summary Delete the BYOK override of a tenant (back to system provider).
 */
export function clearByokConfig(tenantId: string, database: Database = db): void {
  database.prepare('DELETE FROM tenant_llm_overrides WHERE tenant_id = ?').run(tenantId);
}

// --------------------------------------------------------------------------
// Events (auto-disable on 401/403, verifications, toggles)
// --------------------------------------------------------------------------

/**
 * @summary Append a BYOK event to the tenant's audit trail (byok_events).
 *
 * Never include key material in `detail`.
 */
export function recordByokEvent(
  tenantId: string,
  event: 'enabled' | 'disabled' | 'auth_failed' | 'verified' | 'verification_failed' | 'cleared',
  detail: string,
  database: Database = db
): void {
  database
    .prepare("INSERT INTO byok_events (tenant_id, event, detail, created_at) VALUES (?, ?, ?, datetime('now'))")
    .run(tenantId, event, detail.slice(0, 500));
}

/**
 * @summary Recent BYOK events of one tenant (newest first), for the status UI.
 */
export function listByokEvents(tenantId: string, limit = 10, database: Database = db): { event: string; detail: string; createdAt: string }[] {
  const rows = database
    .prepare('SELECT event, detail, created_at FROM byok_events WHERE tenant_id = ? ORDER BY created_at DESC, id DESC LIMIT ?')
    .all(tenantId, limit) as { event: string; detail: string; created_at: string }[];
  return rows.map((r) => ({ event: r.event, detail: r.detail, createdAt: r.created_at }));
}

// --------------------------------------------------------------------------
// Usage metrics (llm_provider_usage)
// --------------------------------------------------------------------------

/**
 * @summary Increment the successful-call counter for a tenant/provider pair.
 */
export function recordLlmUsage(tenantId: string, provider: string, database: Database = db): void {
  database
    .prepare(
      `INSERT INTO llm_provider_usage (tenant_id, provider, calls, updated_at)
       VALUES (?, ?, 1, datetime('now'))
       ON CONFLICT(tenant_id, provider) DO UPDATE SET
         calls = calls + 1,
         updated_at = excluded.updated_at`
    )
    .run(tenantId, provider);
}

/**
 * @summary Usage counters of one tenant (all providers), calls descending.
 */
export function getLlmUsage(tenantId: string, database: Database = db): { provider: string; calls: number }[] {
  const rows = database
    .prepare('SELECT provider, calls FROM llm_provider_usage WHERE tenant_id = ? ORDER BY calls DESC')
    .all(tenantId) as { provider: string; calls: number }[];
  return rows;
}

// --------------------------------------------------------------------------
// Provider calls (OpenAI-compatible / Anthropic / Gemini native formats)
// --------------------------------------------------------------------------

/**
 * @summary Spanish, actionable error for a provider HTTP status.
 */
export function byokHttpError(provider: ByokProvider, status: number): string {
  switch (status) {
    case 401:
      return `La API key fue rechazada (401). Verificá que sea la key correcta de ${byokProviderDef(provider).label} y que no esté revocada; si la rotaste, pegá la nueva en la configuración BYOK.`;
    case 403:
      return `El proveedor denegó el acceso (403). Verificá que tu cuenta tenga permiso para este modelo y crédito/saldo disponible.`;
    case 404:
      return `El endpoint no existe (404). Revisá la URL base (debe incluir la versión, ej. .../v1) y el nombre del modelo.`;
    case 408:
    case 504:
      return `El proveedor no respondió a tiempo (${status}). Reintentá en unos segundos; si persiste, revisá la conectividad del servidor del panel con el endpoint.`;
    case 429:
      return `Límite de peticiones excedido (429). Esperá unos segundos y reintentá; si se repite, revisá los límites de tu plan.`;
    default:
      if (status >= 500) {
        return `Error del proveedor (HTTP ${status}). Es un problema de su lado; reintentá en unos minutos.`;
      }
      return `Respuesta inesperada del proveedor (HTTP ${status}). Revisá endpoint, modelo y API key.`;
  }
}

export interface ByokCallInput {
  provider: ByokProvider;
  apiKey: string;
  baseUrl: string;
  model: string;
}

export interface ByokCallResult {
  ok: boolean;
  text: string;
  model: string;
  /** HTTP status when the server answered (used for 401/403 handling). */
  status?: number;
  error?: string;
}

/**
 * @summary Normalize an OpenAI-compatible base URL for the chat endpoint.
 */
function chatCompletionsUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
}

/**
 * @summary Single provider call supporting the three request families.
 *
 * Shared by the real ping (wizard) and the runtime generation executor. The
 * API key is sent in headers only and never appears in errors or logs.
 *
 * @throws Does not throw; errors are returned in the result with Spanish causes.
 */
export async function callByokProvider(
  input: ByokCallInput,
  request: { prompt: string; system?: string; temperature?: number; maxTokens: number },
  timeoutMs = 15_000
): Promise<ByokCallResult> {
  const base = (input.baseUrl || '').replace(/\/+$/, '');
  if (!base) {
    return { ok: false, text: '', model: input.model, error: 'Falta la URL base del proveedor. Configurala en el paso "Credenciales".' };
  }
  if (input.provider !== 'ollama' && !input.apiKey) {
    return { ok: false, text: '', model: input.model, error: `Falta la API key de ${byokProviderDef(input.provider).label}. Pegala en el paso "Credenciales".` };
  }
  if (!input.model) {
    return { ok: false, text: '', model: '', error: 'Falta el modelo. Indicá uno en el paso "Credenciales".' };
  }

  // Garantizar contexto temporal del tenant en el system (idempotente).
  const tc = withTimeContext(request.system, request.prompt);
  request = { ...request, system: tc.system, prompt: tc.prompt };

  // Temperatura efectiva resuelta por el router; si no viene, el proveedor usa su default.
  const temperature = typeof request.temperature === 'number' && isFinite(request.temperature) ? request.temperature : undefined;

  let url: string;
  let headers: Record<string, string>;
  let body: Record<string, unknown>;

  if (input.provider === 'anthropic') {
    url = `${base}/messages`;
    headers = {
      'Content-Type': 'application/json',
      'x-api-key': input.apiKey,
      'anthropic-version': '2023-06-01',
    };
    body = {
      model: input.model,
      max_tokens: Math.max(1, request.maxTokens),
      ...(temperature !== undefined ? { temperature } : {}),
      messages: [
        ...(request.system ? [{ role: 'user', content: request.system }] : []),
        { role: 'user', content: request.prompt },
      ],
    };
  } else if (input.provider === 'gemini') {
    url = `${base}/models/${encodeURIComponent(input.model)}:generateContent`;
    headers = { 'Content-Type': 'application/json', 'x-goog-api-key': input.apiKey };
    body = {
      contents: [{ parts: [{ text: request.system ? `${request.system}\n\n${request.prompt}` : request.prompt }] }],
      generationConfig: {
        maxOutputTokens: Math.max(1, request.maxTokens),
        ...(temperature !== undefined ? { temperature } : {}),
      },
    };
  } else {
    // openrouter, openai, custom and ollama all expose the OpenAI chat format.
    url = chatCompletionsUrl(base);
    headers = { 'Content-Type': 'application/json' };
    if (input.apiKey) headers['Authorization'] = `Bearer ${input.apiKey}`;
    if (input.provider === 'openrouter') {
      headers['HTTP-Referer'] = 'https://reteia.com';
      headers['X-Title'] = 'Reteia Panel (BYOK)';
    }
    body = {
      model: input.model,
      messages: [
        ...(request.system ? [{ role: 'system', content: request.system }] : []),
        { role: 'user', content: request.prompt },
      ],
      max_tokens: Math.max(1, request.maxTokens),
      ...(temperature !== undefined ? { temperature } : {}),
    };
  }

  const ssrfError = await assertUrlAllowed(url);
  if (ssrfError) {
    return { ok: false, text: '', model: input.model, error: `${ssrfError} Si usás un endpoint de tu red local, configurá SSRF_ALLOW_PRIVATE_HOSTS=<host> en el servidor (ALLOW_PRIVATE_IPS solo fuera de producción).` };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await pinnedFetch(url, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      // Consume the body without reflecting it (it may echo request metadata).
      await response.text().catch(() => '');
      return { ok: false, text: '', model: input.model, status: response.status, error: byokHttpError(input.provider, response.status) };
    }
    const data: any = await response.json();
    const text =
      input.provider === 'anthropic'
        ? (data?.content?.[0]?.text ?? '')
        : input.provider === 'gemini'
          ? (data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '')
          : (data?.choices?.[0]?.message?.content ?? '');
    return { ok: true, text: String(text ?? ''), model: data?.model || input.model };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return { ok: false, text: '', model: input.model, error: `El proveedor no respondió en ${Math.round(timeoutMs / 1000)} segundos. Revisá que el endpoint sea alcanzable desde el servidor del panel y reintentá.` };
    }
    return { ok: false, text: '', model: input.model, error: `No se pudo conectar con el proveedor: ${err?.message || String(err)}. Revisá la URL base y la conectividad del servidor.` };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * @summary Real connection test: one minimal call to the configured model.
 *
 * @returns ok=true when the provider answered with usable text.
 */
export async function pingByokProvider(input: ByokCallInput, timeoutMs = 15_000): Promise<{ ok: boolean; model?: string; error?: string }> {
  const result = await callByokProvider(
    input,
    { prompt: 'Respondé únicamente con la palabra: ok', maxTokens: 16 },
    timeoutMs
  );
  if (!result.ok) return { ok: false, error: result.error };
  if (!result.text.trim()) {
    return { ok: false, error: 'El proveedor respondió pero devolvió texto vacío. Revisá que el modelo indicado esté activo en tu cuenta.' };
  }
  return { ok: true, model: result.model };
}

// --------------------------------------------------------------------------
// Runtime resolution (used by the LLM router in llm.ts)
// --------------------------------------------------------------------------

/**
 * @summary Router-provider shaped entry for the BYOK override.
 */
export interface ByokRouterEntry {
  name: string;
  endpoint: string;
  apiKey: string;
  model: string;
  tenantId: string;
  provider: ByokProvider;
}

/**
 * @summary Resolve the active BYOK override for a tenant as a router entry.
 *
 * Returns null (system default applies) when: no tenant in scope, no config,
 * config disabled, or the stored key cannot be decrypted (e.g. the server
 * encryption key rotated: fail-closed to the system provider).
 *
 * @param tenantId - Explicit tenant, or omit to use the request tenant scope.
 */
export function getActiveByokRouterEntry(tenantId?: string, database: Database = db): ByokRouterEntry | null {
  const id = tenantId !== undefined ? tenantId : getCurrentTenantId();
  if (!id) return null;
  const cfg = getByokConfig(id, database);
  if (!cfg || !cfg.enabled) return null;
  const apiKey = decryptSecret(cfg.apiKeyEncrypted);
  if (!apiKey) return null;
  return {
    name: 'byok',
    endpoint: cfg.baseUrl,
    apiKey,
    model: cfg.modelDefault,
    tenantId: id,
    provider: cfg.provider,
  };
}

/**
 * @summary Execute one generation call against a tenant's BYOK provider.
 *
 * Called by the LLM router executor for providers with `provider_key === 'byok'`.
 * On 401/403 the override is auto-disabled and an event is recorded; the router
 * continues its cascade with the system providers (never crashes).
 *
 * @param entry - Active BYOK router entry (from getActiveByokRouterEntry).
 * @param request - Prompt/system to send.
 * @param signal - Abort signal from the router cascade.
 */
export async function executeByokGeneration(
  entry: ByokRouterEntry,
  request: { prompt: string; system?: string; temperature?: number; maxTokens?: number },
  signal?: AbortSignal,
  database: Database = db
): Promise<{ success: boolean; text: string; model: string; error?: string }> {
  const timeoutMs = 60_000;
  const result = await callByokProvider(
    { provider: entry.provider, apiKey: entry.apiKey, baseUrl: entry.endpoint, model: entry.model },
    { prompt: request.prompt, system: request.system, temperature: request.temperature, maxTokens: request.maxTokens ?? 2000 },
    timeoutMs
  );

  if (result.ok) {
    return { success: true, text: result.text, model: result.model || entry.model };
  }

  // Auth failures disable the override so the tenant falls back to the system
  // provider and gets a visible reason, instead of paying retries on a dead key.
  if (result.status === 401 || result.status === 403) {
    setByokEnabled(entry.tenantId, false, database);
    markByokVerification(entry.tenantId, { ok: false, error: result.error }, database);
    recordByokEvent(entry.tenantId, 'auth_failed', `HTTP ${result.status}: override deshabilitado automáticamente. ${result.error}`, database);
    logger.warn(`[byok] Tenant ${entry.tenantId}: override deshabilitado por HTTP ${result.status} (key inválida o sin permiso).`);
  } else {
    recordByokEvent(entry.tenantId, 'verification_failed', `Llamada fallida: ${result.error}`, database);
  }

  return { success: false, text: '', model: entry.model, error: result.error };
}

/**
 * @summary Tenant id used to attribute background/out-of-request LLM calls.
 */
export function currentLlmUsageTenantId(): string {
  return getCurrentTenantId() ?? DEFAULT_TENANT_ID;
}
