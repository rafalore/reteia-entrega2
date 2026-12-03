/**
 * embed.ts - Embeddable chat widget for client websites.
 *
 * Serves a zero-dependency vanilla JS widget (GET /embed.js) that any static
 * site can load with a single <script> tag, plus the JSON endpoint it calls
 * (POST /api/embed/chat). Answers are grounded on the company knowledge base
 * (knowledge_sources, company 1): term-frequency retrieval over the ready
 * sources (no embeddings, keeps it cheap), top 3 snippets wrapped in <info>
 * blocks, and a strict system prompt that forbids inventing data. When no
 * provider is available or generation fails, it falls back to the raw
 * snippets; when the KB is empty it answers a friendly generic greeting
 * without calling the LLM at all.
 *
 * Gating lives in app_settings:
 *   embed_chat_enabled  ('true' to activate)
 *   embed_chat_domains  (comma-separated allowlist; empty = all domains)
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Hono } from 'hono';
import { getAppSetting, listKnowledgeSources, type KnowledgeSource } from './db';
import { getBrand } from './brand';
import { generateContent } from './llm';
import { logger } from './logger';

/* ------------------------------------------------------------------ */
/* Widget frontend (served at GET /embed.js)                           */
/*                                                                     */
/* Plain ES5-ish JavaScript on purpose: it must run on any host site   */
/* without transpilation. NOTE: this string is a TS template literal,  */
/* so it must not contain backticks, "${" sequences or lone "\" escapes*/
/* (regexes below avoid backslash classes on purpose).                 */
/* ------------------------------------------------------------------ */

/**
 * EMBED_WIDGET_JS - Self-contained IIFE injected by one <script> tag.
 * Reads data-url / data-color / data-title / data-greeting from its own
 * script element, renders a floating button + chat panel using only
 * reteia- prefixed classes, and talks to POST {data-url}/api/embed/chat.
 */
export const EMBED_WIDGET_JS = `(function () {
  'use strict';

  /* Find the <script> tag that loaded this file. */
  var script = document.currentScript;
  if (!script || !script.getAttribute('data-url')) {
    var allScripts = document.getElementsByTagName('script');
    for (var i = allScripts.length - 1; i >= 0; i--) {
      if (allScripts[i].getAttribute('data-url')) { script = allScripts[i]; break; }
    }
  }
  if (!script) return;

  var baseUrl = String(script.getAttribute('data-url') || '').replace(/\\/+$/, '');
  if (!baseUrl) return;
  var color = script.getAttribute('data-color') || '#2563EB';
  var chatTitle = script.getAttribute('data-title') || 'Chat';
  var greeting = script.getAttribute('data-greeting') || '';
  var history = [];
  var ZINDEX = 2147483000;
  var isOpen = false;
  var greeted = false;

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  /* Injected styles: every class is reteia- prefixed so it never collides
   * with the host page, and the z-index stays below the 32-bit max. */
  var css = [
    '.reteia-embed-btn{position:fixed;bottom:20px;right:20px;width:56px;height:56px;border-radius:50%;border:0;cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 14px rgba(0,0,0,.35);z-index:ZN;background:COLOR;color:#fff;}',
    '.reteia-embed-btn:hover{filter:brightness(1.1);}',
    '.reteia-embed-panel{position:fixed;bottom:88px;right:20px;width:340px;max-width:calc(100vw - 40px);height:480px;max-height:calc(100vh - 120px);background:#fff;border-radius:14px;box-shadow:0 10px 40px rgba(0,0,0,.35);display:none;flex-direction:column;overflow:hidden;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;z-index:ZN;}',
    '.reteia-embed-panel.reteia-embed-open{display:flex;}',
    '.reteia-embed-header{background:COLOR;color:#fff;padding:12px 14px;display:flex;align-items:center;justify-content:space-between;font-weight:600;font-size:15px;}',
    '.reteia-embed-close{background:transparent;border:0;color:#fff;font-size:22px;line-height:1;cursor:pointer;padding:0 2px;}',
    '.reteia-embed-body{flex:1;overflow-y:auto;padding:12px;background:#f3f4f6;display:flex;flex-direction:column;gap:8px;}',
    '.reteia-embed-msg{max-width:85%;padding:8px 12px;border-radius:12px;font-size:14px;line-height:1.45;white-space:pre-wrap;word-break:break-word;margin:0;}',
    '.reteia-embed-msg-bot{background:#fff;color:#111827;border:1px solid #e5e7eb;align-self:flex-start;border-bottom-left-radius:4px;}',
    '.reteia-embed-msg-user{background:COLOR;color:#fff;align-self:flex-end;border-bottom-right-radius:4px;}',
    '.reteia-embed-typing{background:#fff;border:1px solid #e5e7eb;color:#6b7280;font-style:italic;}',
    '.reteia-embed-footer{display:flex;gap:8px;padding:10px;border-top:1px solid #e5e7eb;background:#fff;}',
    '.reteia-embed-input{flex:1;border:1px solid #d1d5db;border-radius:999px;padding:8px 14px;font-size:14px;outline:none;font-family:inherit;}',
    '.reteia-embed-input:focus{border-color:COLOR;}',
    '.reteia-embed-send{background:COLOR;color:#fff;border:0;border-radius:999px;padding:8px 16px;font-size:14px;font-weight:600;cursor:pointer;font-family:inherit;}',
    '.reteia-embed-send:disabled{opacity:.6;cursor:default;}'
  ].join('\\n');
  css = css.split('ZN').join(String(ZINDEX)).split('COLOR').join(color);

  var styleNode = document.createElement('style');
  styleNode.textContent = css;
  document.head.appendChild(styleNode);

  /* Floating bubble button. */
  var btn = el('button', 'reteia-embed-btn');
  btn.setAttribute('aria-label', 'Abrir chat');
  btn.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26" fill="#ffffff" aria-hidden="true"><path d="M20 2H4a2 2 0 0 0-2 2v18l4-4h14a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2z"/></svg>';

  /* Chat panel. */
  var panel = el('div', 'reteia-embed-panel');
  var header = el('div', 'reteia-embed-header');
  header.appendChild(el('span', '', chatTitle));
  var closeBtn = el('button', 'reteia-embed-close', '\\u00d7');
  closeBtn.setAttribute('aria-label', 'Cerrar chat');
  header.appendChild(closeBtn);
  var body = el('div', 'reteia-embed-body');
  var footer = el('div', 'reteia-embed-footer');
  var input = el('input', 'reteia-embed-input');
  input.setAttribute('placeholder', 'Escrib\\u00ed tu pregunta\\u2026');
  input.setAttribute('maxlength', '2000');
  var sendBtn = el('button', 'reteia-embed-send', 'Enviar');
  footer.appendChild(input);
  footer.appendChild(sendBtn);
  panel.appendChild(header);
  panel.appendChild(body);
  panel.appendChild(footer);
  document.body.appendChild(btn);
  document.body.appendChild(panel);

  function scrollDown() { body.scrollTop = body.scrollHeight; }

  function addMsg(text, who) {
    var node = el('p', 'reteia-embed-msg reteia-embed-msg-' + who, text);
    body.appendChild(node);
    scrollDown();
    return node;
  }

  function showTyping() {
    var node = el('p', 'reteia-embed-msg reteia-embed-msg-bot reteia-embed-typing', 'Escribiendo\\u2026');
    body.appendChild(node);
    scrollDown();
    return node;
  }

  function toggle(open) {
    isOpen = typeof open === 'boolean' ? open : !isOpen;
    if (!isOpen) {
      panel.classList.remove('reteia-embed-open');
      return;
    }
    panel.classList.add('reteia-embed-open');
    if (!greeted) {
      greeted = true;
      if (greeting) addMsg(greeting, 'bot');
    }
    setTimeout(function () { input.focus(); }, 50);
  }

  function trimHistory() {
    if (history.length > 12) history = history.slice(-12);
  }

  function send() {
    var text = input.value.trim();
    if (!text) return;
    addMsg(text, 'user');
    history.push({ role: 'user', content: text });
    trimHistory();
    input.value = '';
    sendBtn.disabled = true;
    var typing = showTyping();
    var removeTyping = function () {
      if (typing.parentNode) typing.parentNode.removeChild(typing);
    };
    fetch(baseUrl + '/api/embed/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: text, history: history.slice(-6) })
    }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    }).then(function (data) {
      removeTyping();
      var answer = data && typeof data.answer === 'string' ? data.answer : '';
      if (!answer) throw new Error('empty answer');
      addMsg(answer, 'bot');
      history.push({ role: 'assistant', content: answer });
      trimHistory();
    }).catch(function () {
      removeTyping();
      addMsg('No pudimos responder ahora, prob\\u00e1 de nuevo en unos segundos.', 'bot');
    }).then(function () {
      sendBtn.disabled = false;
    }, function () {
      sendBtn.disabled = false;
    });
  }

  btn.addEventListener('click', function () { toggle(); });
  closeBtn.addEventListener('click', function () { toggle(false); });
  sendBtn.addEventListener('click', send);
  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') send();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && isOpen) toggle(false);
  });
})();
`;

/**
 * EMBED_DISABLED_JS - Served instead of the widget when the embed is off,
 * so the host site never breaks (it just logs a notice).
 */
export const EMBED_DISABLED_JS =
  "console.log('[Reteia] El chat embebido está deshabilitado. Activalo con la setting embed_chat_enabled en App settings del panel.');\n";

/* ------------------------------------------------------------------ */
/* Configuration                                                       */
/* ------------------------------------------------------------------ */

/**
 * EmbedConfig - Resolved embed feature flags.
 */
export interface EmbedConfig {
  /** True when app_settings.embed_chat_enabled === 'true'. */
  enabled: boolean;
  /** Allowlisted hostnames (empty = every domain can embed). */
  domains: string[];
}

/**
 * getEmbedConfig - Read the embed feature flags from app_settings.
 * @returns Resolved { enabled, domains } configuration.
 */
export function getEmbedConfig(): EmbedConfig {
  const enabled = getAppSetting('embed_chat_enabled') === 'true';
  const raw = (getAppSetting('embed_chat_domains') || '').trim();
  const domains = raw ? raw.split(',').map((d) => d.trim()).filter(Boolean) : [];
  return { enabled, domains };
}

/* ------------------------------------------------------------------ */
/* Answer engine                                                       */
/* ------------------------------------------------------------------ */

/**
 * EmbedChatMessage - One conversation turn (roles restricted to user/assistant).
 */
export interface EmbedChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

/**
 * EmbedAnswer - Result of answering one visitor question.
 */
export interface EmbedAnswer {
  answer: string;
  /** True when the answer used the knowledge base (LLM over snippets or raw snippets). */
  usedKb: boolean;
}

/* Retrieval limits. */
const EMBED_TOP_K = 3;
const EMBED_SNIPPET_LENGTH = 1200;
const EMBED_HISTORY_LIMIT = 6;

/* Spanish stopwords: natural questions still score on their content terms. */
const EMBED_STOPWORDS = new Set([
  'a', 'al', 'algo', 'como', 'cual', 'cuales', 'cuando', 'de', 'del', 'desde',
  'donde', 'e', 'el', 'ella', 'en', 'esa', 'ese', 'eso', 'esta', 'estan', 'estar',
  'estas', 'este', 'esto', 'estos', 'hay', 'hola', 'la', 'las', 'le', 'lo', 'los',
  'mas', 'me', 'mi', 'mucho', 'muy', 'no', 'nos', 'o', 'para', 'pero', 'por',
  'que', 'quien', 'quienes', 'se', 'si', 'sobre', 'su', 'sus', 'te', 'tu', 'un',
  'una', 'unas', 'uno', 'unos', 'ya', 'y', 'el', 'la', 'gracias', 'buenas', 'favor',
]);

/**
 * normalizeText - Lowercase + strip diacritics so "wifi" matches "WiFi".
 */
function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // combining diacritical marks U+0300-U+036F
    .replace(/[^a-z0-9ñ]+/g, ' ')
    .trim();
}

/**
 * extractTerms - Query content words (normalized, stopwords removed).
 */
function extractTerms(message: string): string[] {
  return normalizeText(message)
    .split(' ')
    .filter((t) => t.length >= 2 && !EMBED_STOPWORDS.has(t));
}

/**
 * scoreSource - Term-frequency score of one knowledge source for a query.
 * Whole-word-ish match counting, capped per term to avoid one repeated
 * keyword dominating everything.
 */
function scoreSource(text: string, terms: string[]): number {
  if (!terms.length) return 0;
  const haystack = ` ${normalizeText(text)} `;
  let score = 0;
  for (const term of terms) {
    let idx = 0;
    let count = 0;
    while (count < 25) {
      idx = haystack.indexOf(` ${term} `, idx);
      if (idx === -1) break;
      count += 1;
      idx += term.length + 1;
    }
    score += count;
  }
  return score;
}

/**
 * mapPosToOriginal - Map a character position in the normalized text back to
 * the original string (normalization drops combining marks and punctuation,
 * so indices drift; this walks the original counting only base alphanumerics).
 */
function mapPosToOriginal(text: string, basePos: number): number {
  let base = 0;
  let i = 0;
  while (i < text.length && base < basePos) {
    if (/[a-z0-9ñ]/i.test(text[i])) base += 1;
    i += 1;
  }
  return i;
}

/**
 * extractSnippet - Pull at most EMBED_SNIPPET_LENGTH chars from the source,
 * windowed around the first query-term hit so the excerpt stays relevant.
 */
function extractSnippet(text: string, terms: string[]): string {
  const normalized = normalizeText(text);
  let hit = -1;
  for (const term of terms) {
    const i = normalized.indexOf(` ${term} `);
    if (i !== -1 && (hit === -1 || i < hit)) hit = i;
  }
  const startBase = hit > 240 ? hit - 240 : 0;
  const start = mapPosToOriginal(text, startBase);
  const end = mapPosToOriginal(text, startBase + EMBED_SNIPPET_LENGTH);
  const snippet = text.slice(start, end).trim();
  const prefix = start > 0 ? '…' : '';
  const suffix = end < text.length ? '…' : '';
  return `${prefix}${snippet}${suffix}`;
}

/**
 * buildEmbedSystemPrompt - Strict, honest, Spanish-with-tuteo instructions.
 * @param companyName - Brand company name.
 * @param websiteUrl - Brand public site URL.
 */
function buildEmbedSystemPrompt(companyName: string, websiteUrl: string): string {
  return [
    `Sos el asistente virtual de ${companyName} (sitio: ${websiteUrl}).`,
    'Respondé en español, claro y breve (máx 3 párrafos cortos), usando SOLO la información provista entre <info>...</info>.',
    'Si la info no alcanza, decilo honestamente y sugerí contactar por el sitio.',
    'Nunca inventes precios ni datos.',
  ].join(' ');
}

/**
 * buildEmbedUserPrompt - History + retrieved snippets as the only context.
 */
function buildEmbedUserPrompt(message: string, history: EmbedChatMessage[], snippets: string[]): string {
  const historyBlock = history
    .slice(-EMBED_HISTORY_LIMIT)
    .map((m) => `${m.role === 'user' ? 'Visitante' : 'Asistente'}: ${m.content}`)
    .join('\n');
  const infoBlock = snippets.map((s) => `<info>\n${s}\n</info>`).join('\n');
  return [
    historyBlock ? `Historial reciente:\n${historyBlock}\n` : '',
    `Información disponible:\n${infoBlock || '(sin información)'}\n`,
    `Pregunta del visitante: ${message}`,
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * buildSnippetFallbackAnswer - Raw snippets shown as-is when the LLM fails.
 */
function buildSnippetFallbackAnswer(top: KnowledgeSource[], snippets: string[]): string {
  const lines = ['Esto es lo que tengo en mi base de conocimiento:', ''];
  top.forEach((source, i) => {
    const label = source.uri ? `${source.uri}: ` : '';
    lines.push(`${i + 1}. ${label}${snippets[i]}`);
    lines.push('');
  });
  return lines.join('\n').trim();
}

/**
 * answerEmbedQuestion - Answer one visitor question from the company KB.
 *
 * Retrieval is terms-only (frequency scoring over the ready sources of
 * company 1), top 3 snippets of at most 1200 chars each. With no ready
 * sources it returns a friendly generic greeting WITHOUT calling the LLM;
 * when generation fails it returns the raw snippets instead.
 *
 * @param message - Visitor question (already trimmed/capped by the route).
 * @param history - Recent conversation turns (only the last 6 are used).
 * @returns The answer text and whether the KB was used.
 */
export async function answerEmbedQuestion(message: string, history: EmbedChatMessage[]): Promise<EmbedAnswer> {
  const brand = getBrand();
  const sources = listKnowledgeSources(1).filter(
    (s) => s.status === 'ready' && (s.extracted_text || '').trim().length > 0
  );

  if (!sources.length) {
    return {
      answer: `¡Hola! Todavía estoy aprendiendo sobre ${brand.company_name}. Mientras tanto, contame en qué te puedo ayudar por el sitio.`,
      usedKb: false,
    };
  }

  const terms = extractTerms(message);
  const ranked = sources
    .map((source) => ({ source, score: scoreSource(source.extracted_text || '', terms) }))
    .sort((a, b) => b.score - a.score || a.source.id - b.source.id);
  // GNORM CW16 (Jev+RAG gate): deterministic abstention. When no source shares a single term with the
  // question, the answer is not in the documents: say so without calling the LLM (no invented data).
  if (terms.length > 0 && (ranked[0]?.score ?? 0) === 0) {
    return {
      answer: `No encontré esa información en los documentos de ${brand.company_name}. Si querés, dejá tu consulta y te responde una persona del equipo.`,
      usedKb: false,
    };
  }
  const top = ranked
    .slice(0, EMBED_TOP_K)
    .map((entry) => entry.source);
  const snippets = top.map((s) => extractSnippet(s.extracted_text || '', terms));

  const result = await generateContent({
    prompt: buildEmbedUserPrompt(message, history, snippets),
    system: buildEmbedSystemPrompt(brand.company_name, brand.website_url),
    temperature: 0.3,
    maxTokens: 400,
  });

  if (result.success && result.text.trim()) {
    return { answer: result.text, usedKb: true };
  }

  logger.warn(`[embed] LLM no disponible, respondo con snippets crudos: ${result.error || 'sin detalle'}`);
  return { answer: buildSnippetFallbackAnswer(top, snippets), usedKb: true };
}

/* ------------------------------------------------------------------ */
/* Rate limit (in-memory, same pattern as docsChatRateLimited)         */
/* ------------------------------------------------------------------ */

const embedHitsByIp = new Map<string, number[]>();
const EMBED_RATE_LIMIT = 10;
const EMBED_WINDOW_MS = 60_000;

/**
 * embedRateLimited - Sliding-window limiter: 10 requests/min per IP.
 */
export function embedRateLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (embedHitsByIp.get(ip) || []).filter((t) => now - t < EMBED_WINDOW_MS);
  if (recent.length >= EMBED_RATE_LIMIT) {
    embedHitsByIp.set(ip, recent);
    return true;
  }
  recent.push(now);
  embedHitsByIp.set(ip, recent);
  if (embedHitsByIp.size > 5000) {
    for (const [key, ts] of embedHitsByIp) {
      if (ts.length === 0 || now - ts[ts.length - 1] > EMBED_WINDOW_MS) embedHitsByIp.delete(key);
    }
  }
  return false;
}

/**
 * embedClientIp - Best-effort client IP from proxy headers.
 */
function embedClientIp(c: { req: { header: (name: string) => string | undefined } }): string {
  const forwarded = c.req.header('x-forwarded-for');
  const realIp = c.req.header('x-real-ip');
  return forwarded?.split(',')[0]?.trim() || realIp?.trim() || 'unknown';
}

/* ------------------------------------------------------------------ */
/* Origin allowlist                                                    */
/* ------------------------------------------------------------------ */

/**
 * hostnameOf - Extract a lowercase hostname from an origin/URL/domain,
 * tolerating values with or without scheme.
 */
function hostnameOf(value: string): string {
  const v = value.trim();
  if (!v) return '';
  try {
    return new URL(v.includes('://') ? v : `http://${v}`).hostname.toLowerCase();
  } catch {
    return '';
  }
}

/**
 * isOriginAllowed - Empty allowlist allows everything; otherwise the
 * Origin (or Referer) hostname must match or be a subdomain of a listed
 * domain. A non-parseable origin is rejected when a list exists.
 */
function isOriginAllowed(originOrReferer: string, domains: string[]): boolean {
  if (!domains.length) return true;
  const host = hostnameOf(originOrReferer);
  if (!host) return false;
  return domains.some((domain) => {
    const allowed = hostnameOf(domain);
    return allowed !== '' && (host === allowed || host.endsWith(`.${allowed}`));
  });
}

/* ------------------------------------------------------------------ */
/* Routes                                                              */
/* ------------------------------------------------------------------ */

/**
 * sanitizeEmbedHistory - Keep only valid user/assistant turns, last 6.
 */
function sanitizeEmbedHistory(raw: unknown): EmbedChatMessage[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: EmbedChatMessage[] = [];
  for (const item of raw.slice(-EMBED_HISTORY_LIMIT)) {
    if (!item || typeof item !== 'object') continue;
    const role = (item as { role?: unknown }).role;
    const content = String((item as { content?: unknown }).content ?? '');
    if (role !== 'user' && role !== 'assistant') continue;
    if (!content.trim()) continue;
    cleaned.push({ role, content: content.slice(0, 1000) });
  }
  return cleaned.slice(-EMBED_HISTORY_LIMIT);
}

/**
 * registerEmbedRoutes - Wire the embed widget routes on the Hono app.
 *
 *   GET    /embed.js          -> widget JS (or a console.log notice when off)
 *   OPTIONS /api/embed/chat   -> CORS preflight (204)
 *   POST   /api/embed/chat    -> JSON { answer } grounded on the KB
 *
 * @param app - Hono app instance.
 */
export function registerEmbedRoutes(app: Hono) {
  app.get('/embed.js', (c) => {
    const config = getEmbedConfig();
    if (!config.enabled) {
      return c.text(EMBED_DISABLED_JS, 200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'no-store',
      });
    }
    return c.text(EMBED_WIDGET_JS, 200, {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
    });
  });

  app.options('/api/embed/chat', (c) => {
    const config = getEmbedConfig();
    const origin = c.req.header('origin') || '';
    const headers: Record<string, string> = {
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '300',
    };
    if (origin && isOriginAllowed(origin, config.domains)) {
      headers['Access-Control-Allow-Origin'] = origin;
      headers['Vary'] = 'Origin';
    }
    return c.body(null, 204, headers);
  });

  app.post('/api/embed/chat', async (c) => {
    const config = getEmbedConfig();
    if (!config.enabled) {
      return c.json({ error: 'El chat embebido no está activo en este panel.' }, 403);
    }

    const origin = c.req.header('origin') || '';
    if (!isOriginAllowed(origin || c.req.header('referer') || '', config.domains)) {
      return c.json({ error: 'Este sitio no tiene permiso para usar el chat embebido.' }, 403);
    }

    const corsHeaders: Record<string, string> = {};
    if (origin) {
      corsHeaders['Access-Control-Allow-Origin'] = origin;
      corsHeaders['Vary'] = 'Origin';
    }

    if (embedRateLimited(embedClientIp(c))) {
      return c.json(
        { error: 'Mandaste muchos mensajes seguidos. Esperá un minuto y probá de nuevo.' },
        429,
        corsHeaders
      );
    }

    let body: unknown = null;
    try {
      body = await c.req.json();
    } catch {
      body = null;
    }
    const rawMessage = (body as { message?: unknown } | null)?.message;
    const message = typeof rawMessage === 'string' ? rawMessage.trim().slice(0, 2000) : '';
    if (!message) {
      return c.json({ error: 'El mensaje es obligatorio (máx. 2000 caracteres).' }, 400, corsHeaders);
    }

    const history = sanitizeEmbedHistory((body as { history?: unknown } | null)?.history);
    const { answer } = await answerEmbedQuestion(message, history);
    return c.json({ answer }, 200, corsHeaders);
  });
}
