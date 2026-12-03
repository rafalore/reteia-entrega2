/**
 * @file quickanswers.ts
 * @brief Canned instant answers for the widget's preloaded suggestion chips.
 *
 * @description
 * The AI-First widget ships a set of suggested questions (chips). Those
 * questions have known, site-faithful answers, so they are served from
 * `data/quick-answers.md` — a human-editable markdown file, no LLM round
 * trip, no RAG, answer rendered in milliseconds. Anything not listed there
 * falls through to the normal LLM pipeline (orchestrator.ts).
 *
 * File format (documented at the top of the .md itself):
 *   ## <pregunta>            trigger (matched accent/case-insensitively)
 *   texto: <una linea>       main paragraph
 *   component_key: lista|card|formulario   (optional; lista if bullets)
 *   cta_href: /ruta          (optional, card CTA)
 *   cta_label: Texto         (optional, card CTA)
 *   - viñeta                 payload.items for `lista`
 *   Fuentes: /a, /b          relative site paths
 *
 * Related files:
 *   - `data/quick-answers.md`: the editable content.
 *   - `orchestrator.ts`: calls matchQuickAnswer() before the LLM step.
 */

import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { assistantAnswerSchema, normalizeAnswer, type AssistantAnswer } from './schema';

const FILE = join(import.meta.dir, '..', 'data', 'quick-answers.md');
const SITE = 'https://www.comway.com.ar';

/** Absolute path of the editable quick-answers markdown (admin UI saves here). */
export const QUICK_ANSWERS_FILE = FILE;

/** Raw markdown content of the editable file (admin UI textarea; '' when missing). */
export function readQuickAnswersMd(): string {
  try {
    return readFileSync(FILE, 'utf8');
  } catch {
    return '';
  }
}

/** Reloaded on every save: parses the markdown and drops any cached version. */
export function saveQuickAnswers(md: string): void {
  writeFileSync(FILE, md, 'utf8');
  cache = null;
}

/** Triggers of the currently configured quick answers (admin UI preview). */
export function listQuickAnswers(): { trigger: string; component_key: string }[] {
  return [...loadEntries().values()].map((e) => ({ trigger: e.trigger, component_key: e.component_key }));
}

/** Accent/case/punctuation-insensitive normalization for trigger matching. */
export function normalizeTrigger(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/^[¿¡\s]+/, '')
    .replace(/[?!.\s]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

interface QuickEntry {
  trigger: string;
  component_key: 'lista' | 'card' | 'formulario';
  texto: string;
  items: string[];
  fuentes: string[];
  cta_href: string;
  cta_label: string;
}

function resolveSource(path: string): string {
  const clean = path.trim();
  if (/^https?:\/\//.test(clean)) return clean;
  return SITE + (clean.startsWith('/') ? clean : '/' + clean);
}

function parseQuickAnswers(md: string): Map<string, QuickEntry> {
  const entries = new Map<string, QuickEntry>();
  let current: QuickEntry | null = null;

  const commit = () => {
    if (!current) return;
    if (!current.texto) current = null;
    else {
      if (current.component_key === 'lista' && !current.items.length && !current.cta_href) {
        current.component_key = 'card';
      }
      entries.set(normalizeTrigger(current.trigger), current);
    }
  };

  for (const rawLine of md.split('\n')) {
    const line = rawLine.trimEnd();
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('# ') && !trimmed.startsWith('## ')) continue;
    if (trimmed.startsWith('## ')) {
      commit();
      current = { trigger: trimmed.slice(3).trim(), component_key: 'lista', texto: '', items: [], fuentes: [], cta_href: '', cta_label: '' };
      continue;
    }
    if (!current) continue;
    if (trimmed.startsWith('- ')) { current.items.push(trimmed.slice(2).trim()); continue; }
    const m = trimmed.match(/^(texto|component_key|cta_href|cta_label|Fuentes)\s*:\s*(.*)$/);
    if (!m) continue;
    const [, key, value] = m;
    if (key === 'texto') current.texto = value.trim();
    else if (key === 'component_key' && ['lista', 'card', 'formulario'].includes(value.trim())) current.component_key = value.trim() as QuickEntry['component_key'];
    else if (key === 'cta_href') current.cta_href = value.trim();
    else if (key === 'cta_label') current.cta_label = value.trim();
    else if (key === 'Fuentes') current.fuentes = value.split(',').map((s) => resolveSource(s)).filter(Boolean);
  }
  commit();
  return entries;
}

let cache: { mtimeMs: number; entries: Map<string, QuickEntry> } | null = null;

function loadEntries(): Map<string, QuickEntry> {
  // Negative mtime marks a test-injected frozen cache (never reloaded).
  if (cache && cache.mtimeMs < 0) return cache.entries;
  let mtimeMs = 0;
  try { mtimeMs = statSync(FILE).mtimeMs; } catch { /* missing file */ }
  if (cache && cache.mtimeMs === mtimeMs) return cache.entries;
  let entries = new Map<string, QuickEntry>();
  try {
    entries = parseQuickAnswers(readQuickAnswersMd());
  } catch {
    // Unreadable file: no canned answers, LLM path always applies.
  }
  cache = { mtimeMs, entries };
  return entries;
}

/**
 * matchQuickAnswer - Look up a canned answer for an exact (normalized)
 * suggestion message. Returns null when the question is not preloaded.
 */
export function matchQuickAnswer(message: string): AssistantAnswer | null {
  const entry = loadEntries().get(normalizeTrigger(message));
  if (!entry) return null;
  const parsed = assistantAnswerSchema.safeParse({
    component_key: entry.component_key,
    texto: entry.texto,
    fuentes: entry.fuentes,
    intencion: 'pregunta_rapida',
    payload: {
      ...(entry.items.length ? { items: entry.items } : {}),
      ...(entry.cta_href ? { href: entry.cta_href } : {}),
      ...(entry.cta_label ? { title: entry.cta_label } : {}),
    },
  });
  if (!parsed.success) return null;
  return normalizeAnswer(parsed.data);
}

/** __setQuickAnswersForTest - Inject entries (tests only). No args = empty map; `undefined` restores disk loading. */
export function __setQuickAnswersForTest(entries?: Record<string, unknown>): void {
  if (!entries) { cache = { mtimeMs: -1, entries: new Map() }; return; }
  const map = new Map<string, QuickEntry>();
  for (const [trigger, raw] of Object.entries(entries)) {
    const e = raw as Partial<QuickEntry>;
    map.set(normalizeTrigger(trigger), {
      trigger, component_key: e.component_key ?? 'lista', texto: e.texto ?? '',
      items: e.items ?? [], fuentes: e.fuentes ?? [], cta_href: e.cta_href ?? '', cta_label: e.cta_label ?? '',
    });
  }
  cache = { mtimeMs: -1, entries: map };
}

/** __clearQuickAnswersCacheForTest - Drop the frozen test cache (tests only). */
export function __clearQuickAnswersCacheForTest(): void {
  cache = null;
}
