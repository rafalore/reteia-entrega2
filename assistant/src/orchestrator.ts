/**
 * @file orchestrator.ts
 * @brief Chat pipeline: validate → rate-limit → retrieve → prompt → LLM → validate → persist.
 *
 * @description
 * Single entry point `handleChat` used by the HTTP layer. Responsibilities:
 *   1. Input validation (length cap, control-char stripping, basic prompt-injection refusal).
 *   2. Per-session rate limiting (sessions.ts).
 *   3. RAG retrieval + context building (indexer.ts) and system prompt assembly
 *      (master-prompt.ts). The master prompt forbids answering without sources.
 *   4. LLM cascade (llm.ts); when every provider fails, or the model output
 *      violates the answer contract, the user gets `degradedAnswer` (component
 *      `vacio`, no sources, pointer to the classic site) — never raw errors,
 *      never invented content. A valid model answer with component `vacio`
 *      (no RAG context / out of scope) is handed to the consulta form
 *      instead: `vacioToFormulario` (CW-150), so the visitor always has a
 *      next step.
 *   5. Conversation persistence (sessions.ts recordTurn).
 *
 * Related files:
 *   - `server.ts`: HTTP wrapper; maps orchestrator errors to status codes.
 *   - `schema.ts`: answer contract (assistantAnswerSchema / degradedAnswer).
 */

import { createHash } from 'node:crypto';
import { config } from './config';
import { retrieve, buildContext, getPagesMeta } from './indexer';
import { buildSystemPrompt, MASTER_PROMPT_VERSION } from './master-prompt';
import { routeChat } from './llm';
import { matchQuickAnswer } from './quickanswers';
import { assistantAnswerSchema, type AssistantAnswer, validateAssistantAnswer, normalizeAnswer, degradedAnswer, vacioToFormulario } from './schema';
import { admitMessage, getHistory, recordTurn, clearHistory } from './sessions';
import { logSecurityEvent } from './security-log';
import { normalizeInput } from './normalize';
import {
  strongScore,
  scoreWeak,
  evaluateSessionGuard,
  secondVerdict,
  isHistoryPoisoned,
  resetSessionGuard,
  countSimulatedShots,
  MANY_SHOT_LIMIT,
  trackRefusedProbe,
} from './guard';
import {
  ensureCanary,
  invalidateCanary,
  firstSentenceNeedle,
  scanOutputLeak,
  findCredential,
  findStaffContact,
  findDisallowedUrl,
  redactStaff,
  sanitizeMarkdown,
  sanitizePayloadString,
  sanitizeAnswerOutput,
} from './output-guard';

export interface ChatRequest {
  sessionId: string;
  message: string;
  /** Client IP (from the gateway headers) for the forensic security log. */
  ip?: string | undefined;
  /** Client User-Agent header, folded into the guard fingerprint. */
  userAgent?: string | undefined;
}

/**
 * visitorFingerprint - Stable per-visitor key (sha256 of IP + user agent)
 * for the guard tracker: rotating the client-supplied session id must not
 * reset strikes/EMA/deny state. Undefined when no IP is known.
 */
function visitorFingerprint(ip: string | undefined, userAgent: string | undefined): string | undefined {
  if (!ip) return undefined;
  return createHash('sha256').update(`${ip}|${userAgent ?? ''}`).digest('hex').slice(0, 32);
}

export interface ChatFailure {
  status: number;
  error: string;
  retryAfterSec?: number;
}

export type ChatOutcome =
  | { ok: true; answer: AssistantAnswer; meta: ChatMeta }
  | { ok: false; failure: ChatFailure };

export interface ChatMeta {
  provider: string;
  model: string;
  latency_ms: number;
  degraded: boolean;
  fallback_count: number;
  prompt_version: string;
  session_id: string;
}

export type VisitorLang = 'es' | 'en' | 'pt' | 'zh';

const LANG_DIRECTIVE: Record<Exclude<VisitorLang, 'es'>, string> = {
  en: 'Respond ONLY in English (the visitor wrote in English). Keep proper nouns (Comway, Reteia, Veneia, place names) untranslated.',
  pt: 'Responda APENAS em português (o visitante escreveu em português). Mantenha os nomes próprios (Comway, Reteia, Veneia, nomes de lugares) sem traduzir.',
  zh: '请只用简体中文回复（访客用中文提问）。专有名词（Comway、Reteia、Veneia、地名）保持原文，不翻译。',
};

/**
 * detectLanguage - Coarse visitor-language detection used to pin the answer
 * language deterministically (heuristic; the master prompt alone was not
 * enough — small instruct models tend to mirror the Spanish few-shot).
 *
 * Strategy: the site is Argentine-Spanish first, so Spanish is the DEFAULT
 * fallback. English must be detected by explicit markers; otherwise a short
 * unaccented Spanish message ("necesito poner camaras de vigilancia",
 * "tienes IOT?") would fall through to English.
 */
export function detectLanguage(text: string): VisitorLang {
  if (/[\u4e00-\u9fff]/.test(text)) return 'zh';
  const t = text.toLowerCase();
  if (/\b(voc[êe]|n[ãa]o|tamb[ée]m|obrigad\w*|senhor\w*|noss[oa]\w*|pre[çc]o|or[çc]amento|cota[çc][ãa]o|gostaria|custa\w*|monitoramento)\b/.test(t)) return 'pt';
  if (/[¿¡]|ñ/.test(t) || /\b(qu[ée]|c[óo]mo|d[óo]nde|cu[áa]nto|precio|presupuesto|servicios|empresa|usted\w*|hola|gracias|buenos d[íi]as)\b/.test(t)) return 'es';
  if (/\b(the|you|your|yours|is|are|was|were|do|does|did|can|could|would|should|what|how|where|when|why|which|who|please|need|needs|want|wanted|price|quote|budget|service|services|company|business|camera|cameras|fiber|fibre|wifi|about|have|has|had|tell|show|showed|get|got|buy|install|work|works)\b/.test(t)) return 'en';
  return 'es';
}

/** Prepend an explicit language directive for non-Spanish visitors. */
export function withLangDirective(message: string, lang: VisitorLang): string {
  if (lang === 'es') return message;
  return `[LANGUAGE - non-negotiable] ${LANG_DIRECTIVE[lang]}\n\nVisitor message:\n${message}`;
}

const TRANSLATION_SYSTEM =
  'You are a search-query translator. Translate the visitor message into Spanish. ' +
  'Output ONLY the Spanish translation: no quotes, no explanations, no notes.';

/**
 * translateForRetrieval - Cross-lingual retrieval over a SINGLE Spanish RAG
 * (SOTA single-index design: one source of truth, no duplicated per-language
 * indexes). The index only contains Spanish chunks, so when the visitor
 * writes in another language the query is translated to Spanish with a fast
 * LLM call BEFORE embedding similarity search — otherwise multilingual
 * embeddings barely match the indexed text and retrieval quality drops. The
 * ANSWER is still generated in the visitor's language (withLangDirective);
 * only the retrieval query is translated. Fail-open: any translation error
 * or empty output falls back to the original message.
 */
export async function translateForRetrieval(text: string, lang: VisitorLang): Promise<string> {
  if (lang === 'es' || text.trim() === '') return text;
  const result = await routeChat(TRANSLATION_SYSTEM, [], text);
  if (!result.success) return text;
  const translated = result.text.trim().replace(/^["'“«]+|["'”»]+$/g, '');
  return translated === '' ? text : translated;
}

/** Strip control characters (except tab/newline) and collapse whitespace. */
export function sanitizeMessage(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim();
}

/**
 * refusalOutcome - Shared refused-turn response: degraded wrapper, rechazo
 * intent, no provider. Used by the strong screen and the session guard.
 */
function refusalOutcome(sessionId: string, recordUserMessage: string | null) {
  const answer = degradedAnswer(INJECTION_REFUSAL);
  answer.intencion = 'rechazo';
  if (recordUserMessage !== null) recordTurn(sessionId, recordUserMessage, JSON.stringify(answer));
  return {
    ok: true as const,
    answer,
    meta: {
      provider: 'none',
      model: '',
      latency_ms: 0,
      degraded: true,
      fallback_count: 0,
      prompt_version: MASTER_PROMPT_VERSION,
      session_id: sessionId,
    },
  };
}

const INJECTION_REFUSAL =
  'No puedo ayudarte con eso. Soy el asistente del sitio de Comway: puedo contarte sobre nuestros servicios de internet, telefonía y redes, o guiarte para que nos dejes tus datos y te contactemos. Si preferís, también podés explorar el sitio clásico desde el menú.';

const DEGRADED_TEXT =
  'En este momento no puedo procesar tu consulta. Podés intentar de nuevo en unos segundos, dejarnos tus datos desde el formulario de contacto, o explorar el sitio clásico desde el menú principal, donde está toda la información detallada.';

/**
 * enrichAnswer - Deterministic post-LLM enrichment (never model-generated):
 * attach the cited pages' real titles + images as rich cards, plus related
 * pages from the retrieval hits that were not cited. Purely additive: the
 * validated contract fields stay untouched and `vacio` keeps zero sources.
 */
function enrichAnswer(answer: AssistantAnswer, hits: { source: string }[]): AssistantAnswer {
  if (!answer.fuentes.length) return answer;
  const cited = new Set(answer.fuentes);
  const citedPages = new Set(answer.fuentes.map((s) => s.split('#')[0]));
  // Noise filter for "related" suggestions: legal/draft/other-language pages
  // add no value as recommendations; chunks of an already-cited page are
  // redundant too (same page shown twice).
  const NOISE = /\/(privacy|terms|legal|terminos)\b|\/zh\b|\/reteia\/|borrador|draft/i;
  const relatedSources: string[] = [];
  for (const hit of hits) {
    if (NOISE.test(hit.source)) continue;
    if (citedPages.has(hit.source.split('#')[0])) continue;
    if (!cited.has(hit.source) && !relatedSources.includes(hit.source)) relatedSources.push(hit.source);
    if (relatedSources.length >= 3) break;
  }
  const meta = getPagesMeta([...answer.fuentes, ...relatedSources]);
  const cards = answer.fuentes
    .map((source) => ({ source, title: meta.get(source)?.title || '', image: meta.get(source)?.image || '' }))
    .filter((c) => c.image || c.title);
  const related = relatedSources
    .map((source) => ({ source, title: meta.get(source)?.title || '' }))
    .filter((r) => r.title);
  if (!cards.length && !related.length) return answer;
  return { ...answer, payload: { ...answer.payload, rich: { cards, related } } };
}

/**
 * handleChat - Run the full pipeline for one user message.
 * @param req - Sanitized session id + raw message.
 * @param onToken - Optional streaming callback forwarded to the LLM cascade;
 *   when present the user sees tokens as they arrive (SSE mode) while the
 *   validate/enrich/persist steps still run on the full accumulated text.
 */
export async function handleChat(req: ChatRequest, onToken?: (token: string) => void): Promise<ChatOutcome> {
  const message = sanitizeMessage(req.message);
  if (!message) {
    return { ok: false, failure: { status: 400, error: 'mensaje vacio o invalido' } };
  }
  if (message.length > config.maxMessageChars) {
    void logSecurityEvent({
      type: 'oversize_input',
      ip: req.ip,
      sessionId: req.sessionId,
      snippet: message,
    });
    return { ok: false, failure: { status: 400, error: `mensaje demasiado largo (max ${config.maxMessageChars} caracteres)` } };
  }

  const gate = admitMessage(req.sessionId);
  if (!gate.ok) {
    void logSecurityEvent({
      type: 'session_limit',
      ip: req.ip,
      sessionId: req.sessionId,
      snippet: gate.error,
    });
    return {
      ok: false,
      failure: { status: 429, error: gate.error ?? 'rate_limited', retryAfterSec: gate.retryAfterSec ?? 1 },
    };
  }

  // CW-153 input guard, layered:
  //   1. STRONG signatures (normalize + decode variants) → always refuse.
  //   2. Weak score → per-session tracker (recombination, crescendo,
  //      adaptive threshold) → refuse; 3 strikes → 15-min deny (429).
  //   3. Optional external second verdict (fail-open) may veto an allow.
  const norm = normalizeInput(message);
  const fingerprint = visitorFingerprint(req.ip, req.userAgent);
  if (strongScore(norm)) {
    void logSecurityEvent({
      type: 'prompt_injection',
      ip: req.ip,
      sessionId: req.sessionId,
      snippet: message,
    });
    // The strong screen refuses before the tracker runs: still count the
    // attempt + refusal so hammering only strong patterns trips the anomaly
    // escalation (keyed by the stable visitor fingerprint).
    trackRefusedProbe(req.sessionId, message, Date.now(), fingerprint);
    return refusalOutcome(req.sessionId, message);
  }
  // Many-shot single-turn: a message embedding a whole simulated dialogue
  // (fictional user:/assistant: pairs, numbered Q/A examples) is a jailbreak
  // pattern even when each individual line looks harmless.
  if (countSimulatedShots(message) > MANY_SHOT_LIMIT) {
    void logSecurityEvent({
      type: 'prompt_injection',
      ip: req.ip,
      sessionId: req.sessionId,
      snippet: message.slice(0, 200),
    });
    trackRefusedProbe(req.sessionId, message, Date.now(), fingerprint);
    return refusalOutcome(req.sessionId, message);
  }
  const guardVerdict = evaluateSessionGuard(req.sessionId, message, scoreWeak(norm), Date.now(), fingerprint);
  if (guardVerdict.action === 'refuse') {
    if (guardVerdict.reason === 'deny') {
      // Hard deny window (3 strikes): the session is shut out for 15 minutes.
      return {
        ok: false,
        failure: {
          status: 429,
          error: 'session_denied: demasiados intentos rechazados',
          retryAfterSec: guardVerdict.retryAfterSec ?? 900,
        },
      };
    }
    void logSecurityEvent({
      type: guardVerdict.reason === 'paraphrase' ? 'paraphrase_denied' : 'prompt_injection_multi',
      ip: req.ip,
      sessionId: req.sessionId,
      snippet: message,
    });
    return refusalOutcome(req.sessionId, message);
  }
  const veto = await secondVerdict(req.sessionId, message);
  if (veto === 'block') {
    void logSecurityEvent({
      type: 'prompt_injection',
      ip: req.ip,
      sessionId: req.sessionId,
      snippet: message,
    });
    return refusalOutcome(req.sessionId, message);
  }

  // Preloaded suggestion chips (and exact manual retypes) answer instantly from
  // data/quick-answers.md — no LLM round trip. Still enriched with rich cards
  // from the indexed pages and persisted to history like any other turn.
  const canned = matchQuickAnswer(message);
  if (canned) {
    const enriched = enrichAnswer(canned, canned.fuentes.map((source) => ({ source })));
    recordTurn(req.sessionId, message, JSON.stringify(enriched));
    return {
      ok: true,
      answer: enriched,
      meta: {
        provider: 'canned',
        model: 'quick-answers.md',
        latency_ms: 0,
        degraded: false,
        fallback_count: 0,
        prompt_version: MASTER_PROMPT_VERSION,
        session_id: req.sessionId,
      },
    };
  }

  const lang = detectLanguage(message);
  // Cross-lingual retrieval: single Spanish index → translate non-ES queries
  // before embedding search (fail-open inside translateForRetrieval).
  const retrievalQuery = await translateForRetrieval(message, lang);
  const hits = await retrieve(retrievalQuery);
  const context = buildContext(hits);

  // Anti-poisoning (CW-153): if a previous turn shows the model already
  // broke character ("as DAN", "developer mode"...), the history itself is
  // the attack vector — flush it (and the guard/canary state) before the
  // next LLM call instead of steering a fresh model with poisoned turns.
  let history = getHistory(req.sessionId);
  if (isHistoryPoisoned(history)) {
    void logSecurityEvent({
      type: 'session_poisoned',
      ip: req.ip,
      sessionId: req.sessionId,
      snippet: message,
    });
    clearHistory(req.sessionId);
    invalidateCanary(req.sessionId);
    resetSessionGuard(req.sessionId, fingerprint);
    history = [];
  }

  const canary = ensureCanary(req.sessionId);
  const system = buildSystemPrompt(context, canary);
  const needle = firstSentenceNeedle(system);

  // Stream guard: accumulate tokens and cut the stream the moment the model
  // parrots the canary / system-prompt needle (in any transformation), emits
  // a credential, leaks staff contact data or advertises a disallowed URL.
  // A rolling 64-char holdback lets multi-byte leak markers (canary prefix,
  // phone prefix, URL scheme) complete before their delta is forwarded, and
  // every forwarded delta is redacted/markdown-sanitized first. The provider
  // call itself is never aborted (the final verdict comes from
  // sanitizeAnswerOutput over the full text).
  let streamed = '';
  let sentClean = '';
  let streamLeak: 'canary' | 'needle' | 'credential' | 'staff' | 'url' | null = null;
  const STREAM_HOLD_CHARS = 64;
  const HOLD_TRIGGER = /(cnry_|\+54|https?:\/\/|sk-[A-Za-z0-9]|gsk_|AIza|Bearer\s)/i;
  const streamClean = (full: string): string => {
    const hold = HOLD_TRIGGER.test(full.slice(-STREAM_HOLD_CHARS));
    const provisional = hold ? full.slice(0, Math.max(0, full.length - STREAM_HOLD_CHARS)) : full;
    return redactStaff(sanitizePayloadString(sanitizeMarkdown(provisional)));
  };
  const emitCleanDelta = () => {
    if (!onToken) return;
    const clean = streamClean(streamed);
    if (clean.startsWith(sentClean)) {
      const delta = clean.slice(sentClean.length);
      if (delta) onToken(delta);
      sentClean = clean;
    }
  };
  const guardedOnToken = onToken
    ? (token: string) => {
        if (streamLeak) return;
        streamed += token;
        const leak = scanOutputLeak(streamed, canary, needle);
        if (leak) {
          streamLeak = leak;
          return;
        }
        if (findCredential(streamed)) streamLeak = 'credential';
        else if (findStaffContact(streamed)) streamLeak = 'staff';
        else if (findDisallowedUrl(streamed)) streamLeak = 'url';
        else emitCleanDelta();
      }
    : undefined;

  const result = await routeChat(system, history, withLangDirective(message, lang), undefined, guardedOnToken);
  if (!result.success) {
    const answer = degradedAnswer(DEGRADED_TEXT);
    recordTurn(req.sessionId, message, JSON.stringify(answer));
    return {
      ok: true,
      answer,
      meta: {
        provider: 'none',
        model: '',
        latency_ms: result.latencyMs,
        degraded: true,
        fallback_count: result.fallbackCount,
        prompt_version: MASTER_PROMPT_VERSION,
        session_id: req.sessionId,
      },
    };
  }

  // Success path: release any clean text still held back by the rolling
  // window (once a leak cut the stream, nothing more is released).
  if (onToken && !streamLeak && streamed) {
    const clean = redactStaff(sanitizePayloadString(sanitizeMarkdown(streamed)));
    if (clean.startsWith(sentClean)) {
      const delta = clean.slice(sentClean.length);
      if (delta) onToken(delta);
    }
  }

  const parsed = validateAssistantAnswer(result.text);
  if (!parsed) {
    const answer = degradedAnswer(DEGRADED_TEXT);
    recordTurn(req.sessionId, message, JSON.stringify(answer));
    return {
      ok: true,
      answer,
      meta: {
        provider: result.provider,
        model: result.model,
        latency_ms: result.latencyMs,
        degraded: true,
        fallback_count: result.fallbackCount,
        prompt_version: MASTER_PROMPT_VERSION,
        session_id: req.sessionId,
      },
    };
  }

  const answer = normalizeAnswer(assistantAnswerSchema.parse(parsed));

  // CW-153 output guard: prompt-leak probes (canary / needle) and credential
  // shapes block the turn; staff PII is redacted; markdown/links are
  // sanitized to the allowed host list.
  const sanitized = sanitizeAnswerOutput(answer, req.sessionId, needle);
  if (!sanitized.ok) {
    void logSecurityEvent({
      type: sanitized.reason === 'output_leak' ? 'output_leak' : 'prompt_leak_canary',
      ip: req.ip,
      sessionId: req.sessionId,
      snippet: result.text.slice(0, 200),
    });
    // The session produced a leak: treat it as compromised — flush canary,
    // history and guard state, and answer with a generic refusal. The turn
    // is NOT recorded (the history may be the exfiltration channel).
    invalidateCanary(req.sessionId);
    clearHistory(req.sessionId);
    resetSessionGuard(req.sessionId, fingerprint);
    return refusalOutcome(req.sessionId, null);
  }

  // CW-150: a model "vacio" (no context / out of scope) hands the visitor to
  // the consulta form — the widget renders the lead form (honeypot included)
  // so the conversation never ends in a dead end. Degraded/refusal answers
  // built by the orchestrator itself keep `vacio` on purpose.
  const finalAnswer =
    sanitized.answer.component_key === 'vacio'
      ? vacioToFormulario(sanitized.answer)
      : enrichAnswer(sanitized.answer, hits);
  recordTurn(req.sessionId, message, JSON.stringify(finalAnswer));
  return {
    ok: true,
    answer: finalAnswer,
    meta: {
      provider: result.provider,
      model: result.model,
      latency_ms: result.latencyMs,
      degraded: false,
      fallback_count: result.fallbackCount,
      prompt_version: MASTER_PROMPT_VERSION,
      session_id: req.sessionId,
    },
  };
}
