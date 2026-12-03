/**
 * @file sources.ts
 * @brief Scheduled external RAG sources: configurable web sources re-indexed
 *        incrementally on a per-source weekday/hour/priority schedule (CW-160).
 *
 * @description
 * The owner asked for a cron-like, UI-configurable refresh of RAG sources
 * (e.g. the company blog or a public LinkedIn page) that:
 *   1. re-crawls ONLY the source's own site (the crawler is confined to the
 *      entry URL origin — it can expand within that site but never crosses
 *      into third-party domains);
 *   2. updates incrementally: pages whose text hash did not change keep their
 *      existing chunks (no re-embedding, no provider calls); new/changed pages
 *      are embedded and swapped; pages that disappeared from THIS source's
 *      crawl are removed (the ABM "baja" of that source only);
 *   3. NEVER touches other provenance: `doc:` admin documents and `site`
 *      crawl rows are invisible to a source reindex, and sources that are not
 *      part of a run are never deleted (the owner rule: "no borrar lo que no
 *      está en el cron");
 *   4. is anti-wipe: a crawl that returns ZERO pages while the source already
 *      has indexed pages (blocked site, login wall, temporary 403) aborts and
 *      leaves the index untouched — a failed refresh can never empty the RAG.
 *
 * Every write goes through `withIndexLock()` (indexer.ts) together with the
 * site reindex and document indexing, so no two writers interleave.
 *
 * Related files:
 *   - `scheduler.ts`: the periodic driver (in-process, UI-configurable
 *     per-source weekday/hour/priority — no system cron needed).
 *   - `admin-ui.ts`: "Fuentes programadas" card in the RAG tab.
 *   - `db.ts`: `assistant_sources` table + `origin`/`content_hash` columns.
 */

import { getDb } from './db';
import { config } from './config';
import { chunkText } from './chunker';
import { crawlSite } from './crawler';
import { embedText } from './embeddings';
import { scanRagChunk } from './guard';
import { scanRagChunkSemantic } from './semantic-guard';
import { logSecurityEvent } from './security-log';
import { contentHash, withIndexLock } from './indexer';

/** One scheduled external source row. */
export interface RagSource {
  id: number;
  label: string;
  entry_url: string;
  /** Comma-separated path prefixes allowed under the entry origin ('' = entry path prefix only). */
  allow_prefixes: string;
  enabled: number;
  /** Comma-separated weekdays the source may run: 0=Sun … 6=Sat ('' or all = daily). */
  run_days: string;
  /** Local hour (0-23) from which the source is due on its run days. */
  run_hour: number;
  /** Higher runs first when several sources are due in the same tick. */
  priority: number;
  last_run_at: string | null;
  last_status: string;
  last_error: string;
  last_pages: number;
  last_chunks: number;
  created_at: string;
}

export type SourceInput = Pick<RagSource, 'label' | 'entry_url' | 'allow_prefixes' | 'run_days' | 'run_hour' | 'priority'>;

/** Normalize a weekday set from form checkboxes (day_0..day_6) or a CSV string. */
export function parseRunDays(raw: Record<string, string>): string {
  const days: number[] = [];
  const hasDayCheckboxes = Object.keys(raw).some((k) => /^day_[0-6]$/.test(k));
  if (hasDayCheckboxes) {
    for (let d = 0; d <= 6; d++) if ((raw[`day_${d}`] || '').trim() === '1') days.push(d);
  } else {
    for (const part of (raw.run_days || '').split(',')) {
      const d = parseInt(part.trim(), 10);
      if (Number.isInteger(d) && d >= 0 && d <= 6) days.push(d);
    }
  }
  const unique = [...new Set(days)].sort((a, b) => a - b);
  return unique.length === 0 || unique.length === 7 ? '' : unique.join(',');
}

/** Short weekday label for admin display: D L M X J V S (0=Dom … 6=Sáb). */
const DAY_LABELS = ['D', 'L', 'M', 'X', 'J', 'V', 'S'];
export function formatRunDays(runDays: string): string {
  const days = (runDays || '')
    .split(',')
    .map((d) => parseInt(d.trim(), 10))
    .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
  if (days.length === 0) return 'Diario';
  return days.map((d) => DAY_LABELS[d]).join(' ');
}

/** Parse + validate a source form payload. Throws with an admin-facing Spanish message. */
export function validateSourceInput(raw: Record<string, string>): SourceInput {
  const label = (raw.label || '').trim().slice(0, 120);
  if (!label) throw new Error('La etiqueta es obligatoria.');
  const entryUrl = (raw.entry_url || '').trim();
  let parsed: URL;
  try {
    parsed = new URL(entryUrl);
  } catch {
    throw new Error('URL de entrada inválida.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Solo URLs http/https.');
  }
  const allowPrefixes = (raw.allow_prefixes || '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => (p.startsWith('/') ? p : `/${p}`))
    .join(',')
    .slice(0, 500);
  return {
    label,
    entry_url: parsed.toString().replace(/\/+$/, ''),
    allow_prefixes: allowPrefixes,
    run_days: parseRunDays(raw),
    run_hour: Math.min(23, Math.max(0, parseInt(raw.run_hour || '3', 10) || 0)),
    priority: Math.trunc(parseInt(raw.priority || '0', 10) || 0),
  };
}

export function createSource(input: SourceInput): number {
  const db = getDb();
  db.prepare('INSERT INTO assistant_sources (label, entry_url, allow_prefixes, enabled, run_days, run_hour, priority) VALUES (?, ?, ?, 1, ?, ?, ?)').run(
    input.label,
    input.entry_url,
    input.allow_prefixes,
    input.run_days,
    input.run_hour,
    input.priority,
  );
  return Number((db.prepare('SELECT last_insert_rowid() AS id').get() as any).id);
}

/** Update fields from the edit form. `enabled` is owned by toggleSource only. */
export function updateSource(id: number, input: SourceInput): boolean {
  const db = getDb();
  const res = db.prepare('UPDATE assistant_sources SET label = ?, entry_url = ?, allow_prefixes = ?, run_days = ?, run_hour = ?, priority = ? WHERE id = ?').run(
    input.label,
    input.entry_url,
    input.allow_prefixes,
    input.run_days,
    input.run_hour,
    input.priority,
    id,
  );
  return res.changes > 0;
}

/**
 * deleteSource - Remove the source AND its indexed pages/chunks (the ABM
 * baja). Other origins (site, doc:, other sources) are untouched.
 */
export async function deleteSource(id: number): Promise<boolean> {
  const db = getDb();
  const existing = db.prepare('SELECT id FROM assistant_sources WHERE id = ?').get(id);
  if (!existing) return false;
  await withIndexLock(async () => {
    db.transaction(() => {
      db.prepare('DELETE FROM assistant_chunks WHERE source IN (SELECT source FROM assistant_pages WHERE origin = ?)').run(`src:${id}`);
      db.prepare('DELETE FROM assistant_pages WHERE origin = ?').run(`src:${id}`);
      db.prepare('DELETE FROM assistant_sources WHERE id = ?').run(id);
    })();
  });
  return true;
}

export function listSources(): RagSource[] {
  const db = getDb();
  return db.prepare('SELECT * FROM assistant_sources ORDER BY id').all() as any[];
}

/** Flip enabled on a source. Returns the new state, or null when not found. */
export function toggleSource(id: number): { label: string; enabled: number } | null {
  const db = getDb();
  const row = db.prepare('SELECT enabled, label FROM assistant_sources WHERE id = ?').get(id) as any;
  if (!row) return null;
  const enabled = row.enabled ? 0 : 1;
  db.prepare('UPDATE assistant_sources SET enabled = ? WHERE id = ?').run(enabled, id);
  return { label: row.label, enabled };
}

export function getSource(id: number): RagSource | null {
  const db = getDb();
  return (db.prepare('SELECT * FROM assistant_sources WHERE id = ?').get(id) as any) || null;
}

/** Mark a run as failed without touching the index (anti-wipe bookkeeping). */
function recordRun(id: number, status: 'ok' | 'error' | 'running', pages: number, chunks: number, error: string): void {
  const db = getDb();
  db.prepare(
    `UPDATE assistant_sources SET last_run_at = datetime('now'), last_status = ?, last_error = ?, last_pages = ?, last_chunks = ? WHERE id = ?`,
  ).run(status, error.slice(0, 500), pages, chunks, id);
}

/**
 * reindexSourceById - Incremental re-index of ONE scheduled source.
 *
 * Scope rules (owner contract):
 *   - crawl confined to the source entry URL origin;
 *   - upsert by URL within origin 'src:<id>'; pages missing from the new crawl
 *     are deleted (only within this origin);
 *   - unchanged pages (same content_hash) keep their chunks — zero embedding
 *     calls for them;
 *   - crawl of 0 pages with existing indexed pages => abort, index untouched;
 *   - embedding probe first: a degraded provider aborts before any write
 *     (poisoned-index protection, same rule as the site rebuild).
 */
export async function reindexSourceById(id: number): Promise<{ pages: number; chunks: number; skipped: number; removed: number; errors: string[] }> {
  const source = getSource(id);
  if (!source) throw new Error(`Fuente ${id} no encontrada.`);

  return withIndexLock(async () => {
    const entry = new URL(source.entry_url);
    const entryPrefix = entry.pathname.endsWith('/') ? entry.pathname : `${entry.pathname}/`;
    const allow = source.allow_prefixes
      ? source.allow_prefixes.split(',').map((p) => p.trim()).filter(Boolean)
      : [entryPrefix];

    const { pages: crawled, errors } = await crawlSite([source.entry_url], {
      allowPrefixes: allow,
      maxPages: config.crawlMaxPages,
      allowedOrigin: entry.origin,
    });

    const db = getDb();
    const origin = `src:${id}`;
    const existing = db.prepare('SELECT source, content_hash FROM assistant_pages WHERE origin = ?').all(origin) as { source: string; content_hash: string }[];
    const existingMap = new Map(existing.map((r) => [r.source, r.content_hash]));

    // Anti-wipe: a source that already has indexed pages must never be
    // emptied by a failed/blocked crawl (LinkedIn login wall, 403 storms).
    if (crawled.length === 0 && existing.length > 0) {
      const msg = `Crawl de "${source.label}" devolvió 0 páginas (¿sitio bloqueado o caído?). Índice NO tocado.`;
      recordRun(id, 'error', existing.length, 0, msg);
      throw new Error(msg);
    }

    const crawledUrls = new Set(crawled.map((p) => p.url));
    const removed = existing.filter((r) => !crawledUrls.has(r.source)).map((r) => r.source);
    const fresh: typeof crawled = [];
    let skipped = 0;
    for (const page of crawled) {
      if (existingMap.get(page.url) === contentHash(page.text)) skipped += 1;
      else fresh.push(page);
    }

    // Probe the embedding provider before any write (poisoned-index rule).
    if (fresh.length > 0) {
      const probe = await embedText('probe de disponibilidad del proveedor de embeddings');
      if (probe.degraded || !probe.success) {
        const msg = `Embedding provider degradado (probe: ${probe.provider}); fuente NO re-indexada`;
        recordRun(id, 'error', existing.length, 0, msg);
        throw new Error(msg);
      }
    }

    const pending: { source: string; index: number; content: string; embedding: number[] }[] = [];
    for (const page of fresh) {
      const chunks = chunkText(page.text);
      for (const [index, content] of chunks.entries()) {
        // CW-153: quarantine poisoned chunks at ingestion (same rule as the
        // site crawl in indexer.ts and documents.ts) — scheduled external
        // sources are web content and must not smuggle injection text in.
        if (scanRagChunk(content)) {
          void logSecurityEvent({
            type: 'rag_poisoning_blocked',
            snippet: `${page.url}#${index}`,
          });
          await new Promise((resolve) => setTimeout(resolve, 150)); // same pacing as the site crawl
          continue;
        }
        // CW-160: semantic layers (PromptGuard / Llama-Guard) on top of the
        // regex scan — no-op when no GUARD_* layer is configured.
        if (await scanRagChunkSemantic(content)) {
          void logSecurityEvent({
            type: 'rag_poisoning_blocked',
            snippet: `${page.url}#${index} (semantic)`,
          });
          await new Promise((resolve) => setTimeout(resolve, 150)); // same pacing as the site crawl
          continue;
        }
        const embed = await embedText(content);
        if (!embed.success || embed.degraded) {
          const msg = `Embedding falló en ${page.url}#${index} (${embed.provider}); fuente NO re-indexada`;
          recordRun(id, 'error', existing.length, 0, msg);
          throw new Error(msg);
        }
        pending.push({ source: page.url, index, content, embedding: embed.embedding });
        await new Promise((resolve) => setTimeout(resolve, 150)); // same pacing as the site crawl
      }
    }

    db.transaction(() => {
      const delChunks = db.prepare('DELETE FROM assistant_chunks WHERE source = ?');
      const delPage = db.prepare('DELETE FROM assistant_pages WHERE source = ?');
      for (const url of removed) {
        delChunks.run(url);
        delPage.run(url);
      }
      const upsertPage = db.prepare(
        `INSERT INTO assistant_pages (source, title, content, image_url, origin, content_hash, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(source) DO UPDATE SET title = excluded.title, content = excluded.content,
           image_url = excluded.image_url, origin = excluded.origin,
           content_hash = excluded.content_hash, updated_at = datetime('now')`,
      );
      // Scheduled-source content is web content: trust tier 'low' (CW-163).
      const insertChunk = db.prepare('INSERT INTO assistant_chunks (source, chunk_index, content, embedding, trust_tier) VALUES (?, ?, ?, ?, ?)');
      for (const page of fresh) {
        delChunks.run(page.url);
        upsertPage.run(page.url, page.title, page.text, page.image || '', origin, contentHash(page.text));
      }
      for (const row of pending) insertChunk.run(row.source, row.index, row.content, JSON.stringify(row.embedding), 'low');
    })();

    const totalChunks =
      (db.prepare('SELECT COUNT(*) AS n FROM assistant_chunks WHERE source IN (SELECT source FROM assistant_pages WHERE origin = ?)').get(origin) as any).n as number;
    recordRun(id, 'ok', crawled.length, totalChunks, errors.length ? `Errores parciales: ${errors.length} URL(s) no se pudieron bajar.` : '');
    return { pages: crawled.length, chunks: totalChunks, skipped, removed: removed.length, errors };
  });
}

/**
 * listDueSources - Sources owed a run at `now`: enabled, today is one of its
 * run days, the local hour has reached run_hour, and it has not run yet since
 * today's slot. Due-ness is computed in JS (not SQLite datetime math) to keep
 * timezone handling explicit: last_run_at is stored as UTC "YYYY-MM-DD HH:MM:SS"
 * and compared against today's local slot.
 *
 * @param now - Injectable clock (defaults to `new Date()`; tests pass a fixed one).
 */
export function listDueSources(now: Date = new Date()): RagSource[] {
  const db = getDb();
  const todaySlotLocal = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0).getTime();
  const rows = db.prepare('SELECT * FROM assistant_sources WHERE enabled = 1').all() as any[];
  const due = rows.filter((row) => {
    const days = (row.run_days || '')
      .split(',')
      .map((d: string) => parseInt(d.trim(), 10))
      .filter((d: number) => Number.isInteger(d) && d >= 0 && d <= 6);
    if (days.length > 0 && days.length < 7 && !days.includes(now.getDay())) return false;
    if (now.getHours() < (row.run_hour ?? 0)) return false;
    if (row.last_run_at) {
      const lastRun = new Date(String(row.last_run_at).replace(' ', 'T') + 'Z').getTime();
      if (lastRun >= todaySlotLocal) return false;
    }
    return true;
  });
  due.sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0) || a.id - b.id);
  return due as RagSource[];
}
