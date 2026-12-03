/**
 * ai-writers.ts - AI writer connectors (CW-22).
 *
 * Integrates third-party AI writing services so the panel can ask them for
 * draft text and store the result as a pending draft in the review queue
 * (HITL: nothing is ever published automatically).
 *
 * Two connector modes:
 *  - 'api': real HTTP integration against the provider's public API
 *           (Writesonic, Copy.ai, Rytr, Simplified). API keys are stored
 *           encrypted in app_settings and never logged.
 *  - 'manual': the provider has no usable public API (GrowthBar, ParagraphAI)
 *           or its API endpoints are not publicly documented (Anyword). The
 *           connector builds a packaged prompt and guides the user to paste
 *           the generated text back; the pasted text becomes a pending draft.
 *
 * Every connector is OFF by default and toggled from the UI (wizard or the
 * content-providers settings page). Errors are mapped to Spanish UI messages
 * that say what happened and how to fix it.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { getAppSetting, setAppSetting, createManualDraft, type Draft } from './db';
import { encryptSecret, decryptSecret } from './crypto';
import { logger } from './logger';

/**
 * AiWriterId - Stable identifiers for the supported AI writer connectors.
 */
export type AiWriterId =
  | 'writesonic'
  | 'copyai'
  | 'rytr'
  | 'growthbar'
  | 'simplified'
  | 'paragraphai'
  | 'anyword';

/**
 * AI_WRITER_IDS - All connector ids in UI display order.
 */
export const AI_WRITER_IDS: AiWriterId[] = [
  'writesonic',
  'copyai',
  'rytr',
  'growthbar',
  'simplified',
  'paragraphai',
  'anyword',
];

/**
 * AiWriterDef - Static metadata for one connector.
 */
export interface AiWriterDef {
  id: AiWriterId;
  /** Provider display name (UI, Spanish context). */
  name: string;
  /** 'api' = real HTTP integration; 'manual' = packaged prompt + paste back. */
  mode: 'api' | 'manual';
  /** Why the connector is 'manual', when it is. */
  manualReason?: string;
  /** Official site URL shown in the UI. */
  siteUrl: string;
  /** Official API docs URL shown in the UI. */
  docsUrl: string;
  /** One-line Spanish description for cards and wizard. */
  blurb: string;
}

/**
 * AI_WRITERS - Connector registry keyed by id.
 */
export const AI_WRITERS: Record<AiWriterId, AiWriterDef> = {
  writesonic: {
    id: 'writesonic',
    name: 'Writesonic',
    mode: 'api',
    siteUrl: 'https://writesonic.com',
    docsUrl: 'https://writesonic.com/api',
    blurb: 'Generador de contenido con API pública (X-API-KEY). Cada cliente paga su plan.',
  },
  copyai: {
    id: 'copyai',
    name: 'Copy.ai',
    mode: 'api',
    siteUrl: 'https://www.copy.ai',
    docsUrl: 'https://docs.copy.ai/docs/getting-started',
    blurb: 'Workflows de Copy.ai ejecutados por API (x-copy-ai-api-key). Requiere Workflow ID.',
  },
  rytr: {
    id: 'rytr',
    name: 'Rytr',
    mode: 'api',
    siteUrl: 'https://rytr.me',
    docsUrl: 'https://github.com/rytr-me/documentation',
    blurb: 'API de generación de Rytr (app.rytr.me/v1). Incluye hasta 10k caracteres gratis.',
  },
  growthbar: {
    id: 'growthbar',
    name: 'GrowthBar',
    mode: 'manual',
    manualReason:
      'GrowthBar no expone una API pública de escritura: es una extensión de Chrome/herramienta SEO. El conector empaqueta el prompt y guía el pegado del resultado.',
    siteUrl: 'https://www.growthbarseo.com',
    docsUrl: 'https://www.growthbarseo.com',
    blurb: 'Sin API pública: modo manual con prompt empaquetado (graceful degradation).',
  },
  simplified: {
    id: 'simplified',
    name: 'Simplified',
    mode: 'api',
    siteUrl: 'https://simplified.com',
    docsUrl: 'https://simplified.readme.io/reference/introduction',
    blurb: 'AI Writing API de Simplified (Authorization: Api-Key). Plantillas article-writer y más.',
  },
  paragraphai: {
    id: 'paragraphai',
    name: 'ParagraphAI',
    mode: 'manual',
    manualReason:
      'ParagraphAI no ofrece API pública: es una app/keyboard de escritura asistida. El conector empaqueta el prompt y guía el pegado del resultado.',
    siteUrl: 'https://www.paragraphai.com',
    docsUrl: 'https://www.paragraphai.com',
    blurb: 'Sin API pública: modo manual con prompt empaquetado (graceful degradation).',
  },
  anyword: {
    id: 'anyword',
    name: 'Anyword',
    mode: 'manual',
    manualReason:
      'Anyword anuncia API (anyword.com/api) pero no publica endpoints documentados: el acceso es comercial/enterprise. El conector empaqueta el prompt y guía el pegado del resultado hasta que haya documentación pública.',
    siteUrl: 'https://anyword.com',
    docsUrl: 'https://www.anyword.com/api',
    blurb: 'API no documentada públicamente: modo manual con prompt empaquetado.',
  },
};

// === Settings (app_settings vault, API keys encrypted) ===

const SETTINGS_PREFIX = 'aiwriter_';

/**
 * AiWriterSettings - Per-connector persisted configuration.
 */
export interface AiWriterSettings {
  enabled: boolean;
  apiKey: string;
  /** Writesonic: content type path segment (e.g. 'paragraph-writer'). */
  contentType: string;
  /** Copy.ai: workflow id (usually WFCG-/PKGW- prefixed). */
  workflowId: string;
  /** Simplified: ai_writer template name. */
  template: string;
}

const DEFAULTS: Record<AiWriterId, Omit<AiWriterSettings, 'enabled' | 'apiKey'>> = {
  writesonic: { contentType: 'paragraph-writer', workflowId: '', template: '' },
  copyai: { contentType: '', workflowId: '', template: '' },
  rytr: { contentType: '', workflowId: '', template: '' },
  growthbar: { contentType: '', workflowId: '', template: '' },
  simplified: { contentType: '', workflowId: '', template: 'article-writer' },
  paragraphai: { contentType: '', workflowId: '', template: '' },
  anyword: { contentType: '', workflowId: '', template: '' },
};

function key(id: AiWriterId, field: string): string {
  return `${SETTINGS_PREFIX}${id}_${field}`;
}

/**
 * getAiWriterSettings - Read one connector's settings (decrypts the API key).
 */
export function getAiWriterSettings(id: AiWriterId): AiWriterSettings {
  return {
    enabled: getAppSetting(key(id, 'enabled')) === 'true',
    apiKey: decryptSecret(getAppSetting(key(id, 'api_key'))) || '',
    contentType: getAppSetting(key(id, 'content_type')) || DEFAULTS[id].contentType,
    workflowId: getAppSetting(key(id, 'workflow_id')) || DEFAULTS[id].workflowId,
    template: getAppSetting(key(id, 'template')) || DEFAULTS[id].template,
  };
}

/**
 * setAiWriterSettings - Persist one connector's settings.
 *
 * apiKey is only overwritten when a non-empty, non-mask value is supplied, so
 * forms can show '••••••••' without erasing the stored key.
 */
export function setAiWriterSettings(id: AiWriterId, settings: Partial<AiWriterSettings>): void {
  const s = getAiWriterSettings(id);
  if (settings.enabled !== undefined) setAppSetting(key(id, 'enabled'), settings.enabled ? 'true' : 'false');
  if (settings.apiKey && settings.apiKey !== '••••••••') {
    setAppSetting(key(id, 'api_key'), encryptSecret(settings.apiKey) ?? '');
  } else if (settings.apiKey === '') {
    // Explicit clear only when a save passes an empty string AND the caller
    // intends to clear; routes pass undefined to keep the previous key.
  }
  const contentType = settings.contentType !== undefined ? settings.contentType : s.contentType;
  if (contentType) setAppSetting(key(id, 'content_type'), contentType);
  const workflowId = settings.workflowId !== undefined ? settings.workflowId : s.workflowId;
  if (workflowId) setAppSetting(key(id, 'workflow_id'), workflowId);
  const template = settings.template !== undefined ? settings.template : s.template;
  if (template) setAppSetting(key(id, 'template'), template);
}

/**
 * isAiWriterEnabled - Feature flag check; every connector is OFF by default.
 */
export function isAiWriterEnabled(id: AiWriterId): boolean {
  return getAiWriterSettings(id).enabled;
}

// === Generation input / result ===

/**
 * AiWriterInput - Brief sent to a connector.
 */
export interface AiWriterInput {
  topic: string;
  description: string;
  tone?: string;
  keywords?: string;
}

/**
 * ManualPromptPackage - Pre-built prompt for manual connectors.
 */
export interface ManualPromptPackage {
  title: string;
  prompt: string;
  instructions: string[];
}

/**
 * AiWriterResult - Unified generation outcome.
 *  - ok + title/content: usable draft text (api mode success).
 *  - ok + manual: prompt package to hand to the user (manual mode).
 *  - !ok + error: Spanish message explaining what failed and how to fix it.
 */
export interface AiWriterResult {
  ok: boolean;
  title?: string;
  content?: string;
  manual?: ManualPromptPackage;
  error?: string;
}

const GENERATION_TIMEOUT_MS = 30000;
const COPYAI_POLL_TIMEOUT_MS = 60000;
const COPYAI_POLL_INTERVAL_MS = 2000;

/**
 * buildManualPromptPackage - Assemble the copy-paste prompt for manual connectors.
 */
export function buildManualPromptPackage(def: AiWriterDef, input: AiWriterInput): ManualPromptPackage {
  const keywords = (input.keywords || '').trim();
  const tone = (input.tone || '').trim();
  const lines = [
    `Escribí un borrador de post sobre: ${input.topic}.`,
    '',
    `Contexto: ${input.description}`,
  ];
  if (tone) lines.push(`Tono: ${tone}.`);
  if (keywords) lines.push(`Incluí estas palabras clave de forma natural: ${keywords}.`);
  lines.push('', 'Formato: texto plano, listo para revisar y publicar.');
  return {
    title: input.topic,
    prompt: lines.join('\n'),
    instructions: [
      `Abrí ${def.name} (${def.siteUrl}) en otra pestaña.`,
      'Pegá el prompt de abajo en su editor de IA y generá el contenido.',
      'Copiá el resultado y volvé acá para pegarlo en el campo de texto.',
      'Guardá: se crea un borrador pendiente de revisión (nada se publica solo).',
    ],
  };
}

/**
 * createDraftFromAiWriter - Store generated text as a pending draft (HITL).
 */
export function createDraftFromAiWriter(title: string, content: string): Draft {
  const clean = (content || '').trim();
  if (!clean) throw new Error('El contenido generado está vacío');
  // status 'pending' keeps the draft in the human review queue: the HITL
  // guarantee is that nothing leaves the panel without approval there.
  return createManualDraft({
    title: title || 'Borrador de escritor IA',
    content: clean,
    content_type: 'post',
    status: 'pending',
  });
}

// === Spanish error mapping ===

/**
 * spanishHttpError - Map an HTTP failure to an actionable Spanish UI message.
 */
export function spanishHttpError(provider: string, status: number, retryAfterSec?: number): string {
  if (status === 401) {
    return `${provider} rechazó la API key (401). Verificá que la clave sea válida y no haya expirado; regenerala en el panel de ${provider} y cargala de nuevo acá.`;
  }
  if (status === 403) {
    return `${provider} denegó el acceso (403). Tu plan puede no incluir API o se agotaron los créditos; revisá la suscripción del proveedor y reintentá.`;
  }
  if (status === 404) {
    return `${provider} respondió 404: el recurso pedido no existe. Revisá el identificador configurado (por ejemplo el Content Type o Workflow ID).`;
  }
  if (status === 429) {
    const wait = retryAfterSec ? ` Esperá ${retryAfterSec} segundos` : ' Esperá unos minutos';
    return `${provider} aplicó límite de peticiones (429).${wait} antes de reintentar; si se repite, revisá el plan del proveedor.`;
  }
  if (status >= 500) {
    return `${provider} tuvo un problema interno (HTTP ${status}). Reintentá en unos minutos; si persiste, el servicio del proveedor está caído.`;
  }
  return `${provider} respondió con un error inesperado (HTTP ${status}). Revisá la configuración del conector y reintentá.`;
}

function networkError(provider: string, err: any): string {
  const name = err?.name || '';
  if (name === 'TimeoutError' || name === 'AbortError') {
    return `No hubo respuesta de ${provider} (timeout de ${Math.round(GENERATION_TIMEOUT_MS / 1000)} s). Revisá tu conexión, el firewall o reintentá en unos minutos.`;
  }
  return `No se pudo conectar con ${provider} (${err?.message || 'error de red'}). Revisá tu conexión y reintentá.`;
}

function retryAfterSeconds(res: Response): number | undefined {
  const raw = res.headers.get('retry-after');
  if (!raw) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 300) : undefined;
}

async function readJsonSafe(res: Response): Promise<any> {
  try {
    return await res.json();
  } catch {
    return {};
  }
}

/**
 * firstText - Tolerant extraction of generated text from provider payloads.
 * Providers wrap results differently (arrays, {data:[{text}]}, {text}, ...);
 * we scan the most common shapes without assuming a single one.
 */
export function firstText(payload: any): string {
  const candidates: any[] = [payload];
  const seen = new Set<any>();
  for (let i = 0; i < candidates.length; i++) {
    const cur = candidates[i];
    if (cur == null || seen.has(cur)) continue;
    seen.add(cur);
    if (typeof cur === 'string' && cur.trim()) return cur.trim();
    if (Array.isArray(cur)) {
      candidates.push(...cur);
      continue;
    }
    if (typeof cur === 'object') {
      for (const k of ['text', 'content', 'output', 'result', 'generated_text', 'description']) {
        if (typeof cur[k] === 'string' && cur[k].trim()) return cur[k].trim();
      }
      for (const k of ['data', 'results', 'outputs', 'variations', 'items']) {
        if (cur[k] != null) candidates.push(cur[k]);
      }
    }
  }
  return '';
}

// === API-mode implementations (fetch is injected for testability) ===

async function generateWritesonic(settings: AiWriterSettings, input: AiWriterInput): Promise<AiWriterResult> {
  const provider = 'Writesonic';
  const contentType = (settings.contentType || 'paragraph-writer').trim();
  const url = `https://api.writesonic.com/v2/business/content/${encodeURIComponent(contentType)}?language=es&num_copies=1`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'X-API-KEY': settings.apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ topic: input.topic, ...(input.description ? { description: input.description } : {}) }),
      signal: AbortSignal.timeout(GENERATION_TIMEOUT_MS),
    });
    if (!res.ok) {
      return { ok: false, error: spanishHttpError(provider, res.status, retryAfterSeconds(res)) };
    }
    const body = await readJsonSafe(res);
    const text = firstText(body);
    if (!text) return { ok: false, error: `${provider} respondió sin texto. Revisá el Content Type configurado (algunos tipos no existen en todos los planes) y reintentá.` };
    return { ok: true, title: input.topic, content: text };
  } catch (err: any) {
    logger.warn('[ai-writers] Writesonic error:', err.message);
    return { ok: false, error: networkError(provider, err) };
  }
}

async function generateCopyAi(settings: AiWriterSettings, input: AiWriterInput): Promise<AiWriterResult> {
  const provider = 'Copy.ai';
  const workflowId = settings.workflowId.trim();
  if (!workflowId) {
    return { ok: false, error: 'Falta el Workflow ID de Copy.ai. Copialo desde la pestaña API de tu workflow en Copy.ai (suele empezar con WFCG- o PKGW-) y cargalo en la configuración del conector.' };
  }
  const base = 'https://api.copy.ai/api/v1';
  try {
    const runRes = await fetch(`${base}/workflow/${encodeURIComponent(workflowId)}/run`, {
      method: 'POST',
      headers: { 'x-copy-ai-api-key': settings.apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        inputs: {
          topic: input.topic,
          description: input.description,
          ...(input.tone ? { tone: input.tone } : {}),
          ...(input.keywords ? { keywords: input.keywords } : {}),
        },
        metadata: { source: 'reteia-panel' },
      }),
      signal: AbortSignal.timeout(GENERATION_TIMEOUT_MS),
    });
    if (!runRes.ok) {
      return { ok: false, error: spanishHttpError(provider, runRes.status, retryAfterSeconds(runRes)) };
    }
    const runBody = await readJsonSafe(runRes);
    const runId = runBody?.id ?? runBody?.data?.id ?? runBody?.run_id;
    if (!runId) {
      return { ok: false, error: `${provider} no devolvió el identificador de la corrida. Revisá que el workflow esté publicado como API en Copy.ai y reintentá.` };
    }
    // Poll the run until it completes (Copy.ai workflows are asynchronous).
    const deadline = Date.now() + COPYAI_POLL_TIMEOUT_MS;
    let lastBody: any = runBody;
    while (Date.now() < deadline) {
      await new Promise(r => setTimeout(r, COPYAI_POLL_INTERVAL_MS));
      const statusRes = await fetch(`${base}/workflow/${encodeURIComponent(workflowId)}/run/${encodeURIComponent(String(runId))}`, {
        headers: { 'x-copy-ai-api-key': settings.apiKey, Accept: 'application/json' },
        signal: AbortSignal.timeout(GENERATION_TIMEOUT_MS),
      });
      if (!statusRes.ok) {
        return { ok: false, error: spanishHttpError(provider, statusRes.status, retryAfterSeconds(statusRes)) };
      }
      lastBody = await readJsonSafe(statusRes);
      const status = String(lastBody?.status ?? lastBody?.data?.status ?? '').toLowerCase();
      if (status === 'failed' || status === 'error') {
        return { ok: false, error: `${provider} falló al ejecutar el workflow. Revisá el workflow en Copy.ai (entradas requeridas y créditos) y reintentá.` };
      }
      if (status === 'complete' || status === 'completed' || status === 'success' || status === 'succeeded') break;
    }
    const outputs = lastBody?.data?.outputs ?? lastBody?.outputs ?? lastBody?.data ?? lastBody;
    const text = firstText(outputs);
    if (!text) {
      return { ok: false, error: `${provider} completó la corrida pero no devolvió texto usable. Revisá que el workflow tenga una salida de texto y reintentá.` };
    }
    return { ok: true, title: input.topic, content: text };
  } catch (err: any) {
    logger.warn('[ai-writers] Copy.ai error:', err.message);
    return { ok: false, error: networkError(provider, err) };
  }
}

/** Rytr API response list item (languages, tones, use cases). */
interface RytrListItem {
  id?: string;
  name?: string;
  label?: string;
  keyLabel?: string;
  displayName?: string;
  [k: string]: any;
}

async function rytrGet<T = any>(path: string, apiKey: string): Promise<T | null> {
  const res = await fetch(`https://app.rytr.me/v1${path}`, {
    headers: { Authentication: `Bearer ${apiKey}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(GENERATION_TIMEOUT_MS),
  });
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status, retryAfter: retryAfterSeconds(res) });
  return readJsonSafe(res);
}

function pickRytrId(items: RytrListItem[], preferredNames: string[]): string {
  const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const names = items.map(i => i.name || i.label || i.displayName || '');
  for (const pref of preferredNames) {
    const idx = names.findIndex(n => norm(n).includes(norm(pref)));
    if (idx >= 0 && items[idx].id) return items[idx].id!;
  }
  return items.find(i => i.id)?.id || '';
}

async function generateRytr(settings: AiWriterSettings, input: AiWriterInput): Promise<AiWriterResult> {
  const provider = 'Rytr';
  try {
    const [languages, tones, useCases] = await Promise.all([
      rytrGet<RytrListItem[]>('/languages', settings.apiKey),
      rytrGet<RytrListItem[]>('/tones', settings.apiKey),
      rytrGet<RytrListItem[]>('/use-cases', settings.apiKey),
    ]);
    if (!Array.isArray(languages) || !Array.isArray(tones) || !Array.isArray(useCases)) {
      return { ok: false, error: `${provider} devolvió una respuesta inesperada al listar idiomas/tonos. Reintentá; si persiste, revisá la API key.` };
    }
    const languageId = pickRytrId(languages, ['español', 'spanish']) || languages[0]?.id;
    const toneId = pickRytrId(tones, ['convincing', 'entusiasta', 'casual']) || tones[0]?.id;
    const useCase = useCases.find(uc => Array.isArray(uc.contextInputs) && uc.contextInputs.length > 0) || useCases[0];
    const useCaseId = useCase?.id;
    if (!languageId || !toneId || !useCaseId) {
      return { ok: false, error: `${provider} no devolvió idiomas, tonos o casos de uso disponibles. Revisá tu cuenta y plan de Rytr y reintentá.` };
    }
    const contextKey = useCase.contextInputs?.[0]?.keyLabel || useCase.contextInputs?.[0]?.label || 'TEXT';
    const res = await fetch('https://app.rytr.me/v1/ryte', {
      method: 'POST',
      headers: {
        Authentication: `Bearer ${settings.apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        languageId,
        toneId,
        useCaseId,
        inputContexts: { [contextKey]: `${input.topic}\n\n${input.description}` },
        variations: 1,
        userId: 'reteia-panel',
        format: 'text',
        creativityLevel: 'default',
      }),
      signal: AbortSignal.timeout(GENERATION_TIMEOUT_MS),
    });
    if (!res.ok) {
      return { ok: false, error: spanishHttpError(provider, res.status, retryAfterSeconds(res)) };
    }
    const body = await readJsonSafe(res);
    const text = firstText(body);
    if (!text) return { ok: false, error: `${provider} respondió sin texto. Revisá los créditos de tu cuenta y reintentá.` };
    return { ok: true, title: input.topic, content: text };
  } catch (err: any) {
    logger.warn('[ai-writers] Rytr error:', err.message);
    if (err?.status) return { ok: false, error: spanishHttpError(provider, err.status, err.retryAfter) };
    return { ok: false, error: networkError(provider, err) };
  }
}

async function generateSimplified(settings: AiWriterSettings, input: AiWriterInput): Promise<AiWriterResult> {
  const provider = 'Simplified';
  const template = (settings.template || 'article-writer').trim();
  const keywords = (input.keywords || '').split(',').map(k => k.trim()).filter(Boolean);
  let payload: Record<string, any>;
  if (template === 'blog-generator') {
    payload = { blog_title: input.topic, blog_introduction: input.description, keywords };
  } else if (template === 'freestyle') {
    payload = { what_are_you_looking_to_write: input.topic, description: input.description };
  } else {
    // article-writer (default) and compatible templates.
    payload = { topic_of_the_article: input.topic, description: input.description };
  }
  try {
    const res = await fetch(`https://api.simplified.com/api/v1/service/ai_writer/${encodeURIComponent(template)}`, {
      method: 'POST',
      headers: {
        Authorization: `Api-Key ${settings.apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ no_variations: 1, creativity_level: 'original', output_language: 'es', payload }),
      signal: AbortSignal.timeout(GENERATION_TIMEOUT_MS),
    });
    if (!res.ok) {
      return { ok: false, error: spanishHttpError(provider, res.status, retryAfterSeconds(res)) };
    }
    const body = await readJsonSafe(res);
    const text = firstText(body);
    if (!text) return { ok: false, error: `${provider} respondió sin texto. Revisá la plantilla configurada (${template}) y reintentá.` };
    return { ok: true, title: input.topic, content: text };
  } catch (err: any) {
    logger.warn('[ai-writers] Simplified error:', err.message);
    return { ok: false, error: networkError(provider, err) };
  }
}

/**
 * generateWithAiWriter - Run one connector against a brief.
 *
 * api mode performs the remote generation; manual mode returns the packaged
 * prompt. Both outcomes feed the same review-queue draft flow.
 */
export async function generateWithAiWriter(id: AiWriterId, input: AiWriterInput): Promise<AiWriterResult> {
  const def = AI_WRITERS[id];
  const settings = getAiWriterSettings(id);
  if (!settings.enabled) {
    return { ok: false, error: `El conector ${def.name} está desactivado. Activálo desde el asistente de configuración o la pantalla de proveedores de contenido.` };
  }
  if (def.mode === 'manual') {
    return { ok: true, manual: buildManualPromptPackage(def, input) };
  }
  if (!settings.apiKey) {
    return { ok: false, error: `Falta la API key de ${def.name}. Cargala en la configuración del conector (se guarda cifrada) y reintentá.` };
  }
  switch (id) {
    case 'writesonic':
      return generateWritesonic(settings, input);
    case 'copyai':
      return generateCopyAi(settings, input);
    case 'rytr':
      return generateRytr(settings, input);
    case 'simplified':
      return generateSimplified(settings, input);
    default:
      return { ok: false, error: `El conector ${def.name} no soporta generación por API.` };
  }
}

// === Connection test ===

/**
 * AiWriterTestResult - Outcome of the "Probar conexión" action.
 */
export interface AiWriterTestResult {
  success: boolean;
  error?: string;
  detail?: string;
}

/**
 * testAiWriterConnection - Verify one connector's configuration.
 *
 * Where the provider exposes a free/cheap read endpoint we call it for real
 * (Rytr usage, Copy.ai run list); otherwise we validate the local config and
 * report that the credentials are verified on first generation. Manual
 * connectors always succeed: there is nothing to connect.
 */
export async function testAiWriterConnection(id: AiWriterId): Promise<AiWriterTestResult> {
  const def = AI_WRITERS[id];
  const settings = getAiWriterSettings(id);
  if (def.mode === 'manual') {
    return { success: true, detail: `Modo manual: no hay conexión que probar. ${def.manualReason || ''}` };
  }
  if (!settings.enabled) return { success: false, error: `El conector ${def.name} está desactivado. Activálo primero.` };
  if (!settings.apiKey) return { success: false, error: `Falta la API key de ${def.name}. Cargala y guardá antes de probar.` };

  try {
    if (id === 'rytr') {
      const usage = await rytrGet('/usage', settings.apiKey);
      return { success: true, detail: `Conexión OK. Uso del período: ${JSON.stringify(usage ?? {}).slice(0, 200)}` };
    }
    if (id === 'copyai') {
      const workflowId = settings.workflowId.trim();
      if (!workflowId) return { success: false, error: 'Falta el Workflow ID de Copy.ai.' };
      const res = await fetch(`https://api.copy.ai/api/v1/workflow/${encodeURIComponent(workflowId)}/run`, {
        headers: { 'x-copy-ai-api-key': settings.apiKey, Accept: 'application/json' },
        signal: AbortSignal.timeout(GENERATION_TIMEOUT_MS),
      });
      if (!res.ok) return { success: false, error: spanishHttpError('Copy.ai', res.status, retryAfterSeconds(res)) };
      return { success: true, detail: 'Conexión OK: la API respondió y el Workflow ID existe.' };
    }
    // Writesonic / Simplified: no cheap read endpoint is documented, so the
    // key is verified on the first real generation instead of here.
    return { success: true, detail: `Configuración guardada. ${def.name} no expone un endpoint de consulta gratuito: la API key se verifica al generar el primer borrador.` };
  } catch (err: any) {
    logger.warn(`[ai-writers] Test ${id} failed:`, err.message);
    if (err?.status) return { success: false, error: spanishHttpError(def.name, err.status, err.retryAfter) };
    return { success: false, error: networkError(def.name, err) };
  }
}
