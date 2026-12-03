/**
 * sources.test.ts - Scheduled external RAG sources: CRUD, incremental reindex,
 * anti-wipe, provenance isolation and due-source query.
 *
 * DB isolation: unique temp path per file, closed in afterAll (bun test shares
 * one process across files). Fetching goes through the crawler's injected
 * fetcher; embeddings through the deterministic fake (no network).
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { config } from './config';
import { closeDb, getDb } from './db';
import { __setFetcherForTest } from './crawler';
import { __setEmbedFnForTest } from './embeddings';
import { indexPages, indexStats } from './indexer';
import {
  createSource,
  deleteSource,
  getSource,
  listDueSources,
  listSources,
  reindexSourceById,
  toggleSource,
  updateSource,
  validateSourceInput,
} from './sources';

const TMP = `database/test-sources-${process.pid}.db`;

let embedCalls = 0;
function fakeEmbed(text: string) {
  embedCalls += 1;
  const dims = new Array(4).fill(0);
  const t = text.toLowerCase();
  if (t.includes('fibra')) dims[0] = 1;
  else if (t.includes('post')) dims[1] = 1;
  else dims[3] = 1;
  return Promise.resolve({ success: true, embedding: dims, provider: 'fake' });
}

/** Mutable fake blog: pages keyed by URL, null = fetch failure. */
const blog: Record<string, string | null> = {};

function blogPage(title: string, body: string, links: string[] = []): string {
  return `<html><head><title>${title}</title></head><body><p>${body}</p>${links.map((l) => `<a href="${l}">${l}</a>`).join('')}</body></html>`;
}

beforeAll(() => {
  (config as any).databasePath = TMP;
  getDb(TMP);
  __setEmbedFnForTest(fakeEmbed);
  blog['https://blog.example.com/'] = blogPage(
    'Blog Comway',
    'Notas sobre fibra óptica y redes.',
    ['/posts/a', '/posts/b'],
  );
  blog['https://blog.example.com/posts/a'] = blogPage('Post A', 'Post A sobre fibra.');
  blog['https://blog.example.com/posts/b'] = blogPage('Post B', 'Post B sobre telefonía.');
  __setFetcherForTest(async (url) => {
    const canonical = new URL(url).toString(); // normalize: no-trailing-slash keys still match '/'
    return canonical in blog ? blog[canonical] : null;
  });
});

afterAll(() => {
  __setFetcherForTest();
  __setEmbedFnForTest();
  closeDb();
  for (const suffix of ['', '-wal', '-shm']) {
    try { rmSync(TMP + suffix); } catch { /* already gone */ }
  }
});

describe('validateSourceInput', () => {
  test('accepts a valid payload and normalizes prefixes', () => {
    const input = validateSourceInput({ label: 'Blog', entry_url: 'https://blog.example.com/', allow_prefixes: 'posts, /blog/', run_days: '1,2,3', run_hour: '5', priority: '2' });
    expect(input.label).toBe('Blog');
    expect(input.entry_url).toBe('https://blog.example.com');
    expect(input.allow_prefixes).toBe('/posts,/blog/');
    expect(input.run_days).toBe('1,2,3');
    expect(input.run_hour).toBe(5);
    expect(input.priority).toBe(2);
  });

  test('rejects empty label and invalid URL with Spanish messages', () => {
    expect(() => validateSourceInput({ label: '', entry_url: 'https://x.com' })).toThrow(/etiqueta/i);
    expect(() => validateSourceInput({ label: 'X', entry_url: 'notaurl' })).toThrow(/URL/);
    expect(() => validateSourceInput({ label: 'X', entry_url: 'ftp://x.com' })).toThrow(/http/);
  });

  test('clamps run_hour to [0, 23] and defaults empty schedule to daily', () => {
    expect(validateSourceInput({ label: 'X', entry_url: 'https://x.com', run_hour: '99' }).run_hour).toBe(23);
    expect(validateSourceInput({ label: 'X', entry_url: 'https://x.com', run_hour: '-5' }).run_hour).toBe(0);
    expect(validateSourceInput({ label: 'X', entry_url: 'https://x.com' }).run_days).toBe('');
    expect(validateSourceInput({ label: 'X', entry_url: 'https://x.com', run_days: '0,1,2,3,4,5,6' }).run_days).toBe('');
    expect(validateSourceInput({ label: 'X', entry_url: 'https://x.com', run_days: '3,1,1,9,-2' }).run_days).toBe('1,3');
  });

  test('parses day_N checkboxes from the admin form', () => {
    expect(validateSourceInput({ label: 'X', entry_url: 'https://x.com', day_1: '1', day_3: '1', day_3_extra: 'x' } as any).run_days).toBe('1,3');
    // All unchecked => daily.
    expect(validateSourceInput({ label: 'X', entry_url: 'https://x.com', day_0: '', day_1: '' } as any).run_days).toBe('');
  });
});

describe('source CRUD', () => {
  test('create → list → update → toggle → delete', async () => {
    const id = createSource(validateSourceInput({ label: 'Blog', entry_url: 'https://blog.example.com', run_days: '1,3', run_hour: '7', priority: '1' }));
    expect(id).toBeGreaterThan(0);
    const s = getSource(id)!;
    expect(s.enabled).toBe(1);
    expect(s.run_days).toBe('1,3');
    expect(s.run_hour).toBe(7);
    expect(s.priority).toBe(1);

    expect(updateSource(id, validateSourceInput({ label: 'Blog v2', entry_url: 'https://blog.example.com', run_hour: '9' }))).toBe(true);
    expect(getSource(id)!.label).toBe('Blog v2');
    expect(getSource(id)!.run_hour).toBe(9);
    // Edit form must NOT reset enabled (toggle owns that flag).
    expect(getSource(id)!.enabled).toBe(1);
    expect(toggleSource(id)!.enabled).toBe(0);
    expect(toggleSource(id)!.enabled).toBe(1);
    expect(toggleSource(9999)).toBeNull();

    expect(await deleteSource(id)).toBe(true);
    expect(getSource(id)).toBeNull();
    expect(listSources().find((x) => x.id === id)).toBeUndefined();
  });
});

describe('reindexSourceById', () => {
  let sourceId = 0;
  const origin = () => `src:${sourceId}`;

  test('crawls only the source origin and keeps other provenance intact', async () => {
    // Seed the site scope + a manual doc: row so we can prove they survive.
    await indexPages([{ url: 'http://localhost/fibra/', title: 'Fibra', text: 'Planes de fibra óptica para hogares.' }]);
    const db = getDb();
    db.prepare("INSERT INTO assistant_pages (source, title, content, origin) VALUES ('doc:file:manual.md', 'Manual', 'contenido doc', 'doc')").run();
    db.prepare("INSERT INTO assistant_chunks (source, chunk_index, content, embedding) VALUES ('doc:file:manual.md', 0, 'contenido doc', '[1]')").run();

    sourceId = createSource(validateSourceInput({ label: 'Blog', entry_url: 'https://blog.example.com/' }));
    const result = await reindexSourceById(sourceId);

    expect(result.pages).toBe(3); // home + post A + post B
    expect(result.errors).toEqual([]);
    const rows = db.prepare('SELECT source FROM assistant_pages WHERE origin = ? ORDER BY source').all(origin()) as any[];
    expect(rows.map((r) => r.source)).toEqual([
      'https://blog.example.com',
      'https://blog.example.com/posts/a',
      'https://blog.example.com/posts/b',
    ]);
    // Site + doc: rows untouched.
    expect((db.prepare("SELECT COUNT(*) AS n FROM assistant_pages WHERE origin = 'site'").get() as any).n).toBe(1);
    expect((db.prepare("SELECT COUNT(*) AS n FROM assistant_pages WHERE origin = 'doc'").get() as any).n).toBe(1);
    // Cross-domain links never followed: only blog.example.com origins exist
    // (the seeded manual doc: row is not a fetchable URL, so it maps to 'doc').
    const allSources = (db.prepare('SELECT source FROM assistant_pages').all() as any[]).map((r) =>
      r.source.startsWith('doc:') ? 'doc' : new URL(r.source).hostname);
    expect(new Set(allSources)).toEqual(new Set(['localhost', 'blog.example.com', 'doc']));
  });

  test('incremental: unchanged pages skip embedding, changed pages re-embed', async () => {
    // Own site (news.example.com): keeps this source disjoint from `sourceId`
    // (blog.example.com) so ownership transfer can't leak between tests.
    blog['https://news.example.com/'] = blogPage('Noticias Comway', 'Novedades de fibra y redes.', ['/posts/a', '/posts/b']);
    blog['https://news.example.com/posts/a'] = blogPage('Nota A', 'Nota A sobre fibra.');
    blog['https://news.example.com/posts/b'] = blogPage('Nota B', 'Nota B sobre telefonía.');
    const id = createSource(validateSourceInput({ label: 'Noticias', entry_url: 'https://news.example.com/' }));
    embedCalls = 0;
    const first = await reindexSourceById(id);
    const callsAfterFirst = embedCalls; // probe + chunks of 3 pages
    expect(first.skipped).toBe(0);
    expect(embedCalls).toBeGreaterThan(0);

    // Second run, nothing changed: zero embedding calls, everything skipped.
    embedCalls = 0;
    const same = await reindexSourceById(id);
    expect(same.skipped).toBe(3);
    expect(embedCalls).toBe(0);

    // Change one page: only its chunks are re-embedded.
    blog['https://news.example.com/posts/a'] = blogPage('Nota A', 'Nota A sobre fibra y telefonía renovado.');
    embedCalls = 0;
    const updated = await reindexSourceById(id);
    expect(updated.skipped).toBe(2);
    expect(embedCalls).toBeLessThan(callsAfterFirst);
    expect(embedCalls).toBeGreaterThan(0);
    const db = getDb();
    expect((db.prepare("SELECT content FROM assistant_pages WHERE source = 'https://news.example.com/posts/a'").get() as any).content).toContain('renovado');
    await deleteSource(id);
  });

  test('baja: pages removed from the crawl are deleted, only within this origin', async () => {
    blog['https://blog.example.com/'] = blogPage('Blog Comway', 'Notas sobre fibra.', ['/posts/a']); // /posts/b link dropped
    const result = await reindexSourceById(sourceId);
    expect(result.removed).toBe(1);
    const db = getDb();
    expect(db.prepare("SELECT 1 FROM assistant_pages WHERE source = 'https://blog.example.com/posts/b'").get()).toBeNull();
    expect((db.prepare("SELECT COUNT(*) AS n FROM assistant_pages WHERE origin = 'site'").get() as any).n).toBe(1);
    expect((db.prepare("SELECT COUNT(*) AS n FROM assistant_pages WHERE origin = 'doc'").get() as any).n).toBe(1);
  });

  test('anti-wipe: a 0-page crawl with existing index aborts and touches nothing', async () => {
    const db = getDb();
    const before = indexStats();
    blog['https://blog.example.com/'] = null;
    blog['https://blog.example.com/posts/a'] = null;
    await expect(reindexSourceById(sourceId)).rejects.toThrow(/0 páginas/);
    expect(indexStats()).toEqual(before);
    expect(getSource(sourceId)!.last_status).toBe('error');
    expect(getSource(sourceId)!.last_error).toContain('0 páginas');
  });

  test('deleteSource removes only that source origin', async () => {
    const db = getDb();
    const before = indexStats();
    expect(await deleteSource(sourceId)).toBe(true);
    const after = indexStats();
    expect(before.pages - after.pages).toBe(2); // home + post A only
    expect((db.prepare("SELECT COUNT(*) AS n FROM assistant_pages WHERE origin = 'site'").get() as any).n).toBe(1);
    expect((db.prepare("SELECT COUNT(*) AS n FROM assistant_pages WHERE origin = 'doc'").get() as any).n).toBe(1);
  });
});

describe('site reindex preserves scheduled sources', () => {
  test('indexPages wipes only origin=site; src: and doc: rows survive', async () => {
    const db = getDb();
    // The anti-wipe test nulled these pages; bring the fake blog back.
    blog['https://blog.example.com/'] = blogPage('Blog Comway', 'Notas sobre fibra óptica y redes.', ['/posts/a', '/posts/b']);
    blog['https://blog.example.com/posts/a'] = blogPage('Post A', 'Post A sobre fibra.');
    const id = createSource(validateSourceInput({ label: 'Blog2', entry_url: 'https://blog.example.com/' }));
    await reindexSourceById(id);
    const srcBefore = (db.prepare('SELECT COUNT(*) AS n FROM assistant_pages WHERE origin = ?').get(`src:${id}`) as any).n as number;
    expect(srcBefore).toBeGreaterThan(0);

    await indexPages([{ url: 'http://localhost/nueva/', title: 'Nueva', text: 'Página nueva del sitio.' }]);
    expect((db.prepare('SELECT COUNT(*) AS n FROM assistant_pages WHERE origin = ?').get(`src:${id}`) as any).n).toBe(srcBefore);
    expect((db.prepare("SELECT COUNT(*) AS n FROM assistant_pages WHERE origin = 'doc'").get() as any).n).toBe(1);
    expect((db.prepare("SELECT COUNT(*) AS n FROM assistant_pages WHERE origin = 'site'").get() as any).n).toBe(1);
    await deleteSource(id);
  });
});

describe('listDueSources', () => {
  test('honors weekday, run hour, already-run-today and enabled flag', async () => {
    const db = getDb();
    // Fixed "now": Wednesday (getDay()=3) at 10:00 local.
    const now = new Date(2026, 9, 7, 10, 0, 0); // Oct 7 2026 is a Wednesday
    const mk = (label: string, extra: Record<string, string> = {}) =>
      createSource(validateSourceInput({ label, entry_url: 'https://blog.example.com', ...extra }));
    const setLastRun = (id: number, isoUtc: string | null) =>
      db.prepare('UPDATE assistant_sources SET last_run_at = ? WHERE id = ?').run(isoUtc, id);

    const daily = mk('Daily'); // never run → due
    const tomorrow = mk('Tomorrow', { run_days: '4' }); // Thursday only
    const wedDue = mk('WedDue', { run_days: '3', run_hour: '9' }); // today, hour passed
    const wedLater = mk('WedLater', { run_days: '3', run_hour: '11' }); // today, hour not reached
    const ranToday = mk('RanToday', { run_days: '3', run_hour: '3' });
    setLastRun(ranToday, '2026-10-07 11:00:00'); // 11:00 UTC ≥ today's local slot
    const ranYesterday = mk('RanYesterday', { run_days: '0,1,2,3,4,5,6', run_hour: '3' });
    setLastRun(ranYesterday, '2026-10-06 11:00:00');
    const disabled = mk('Off');
    toggleSource(disabled);

    const due = listDueSources(now).map((s) => s.id);
    expect(due).toContain(daily);
    expect(due).toContain(wedDue);
    expect(due).toContain(ranYesterday);
    expect(due).not.toContain(tomorrow);
    expect(due).not.toContain(wedLater);
    expect(due).not.toContain(ranToday);
    expect(due).not.toContain(disabled);

    for (const id of [daily, tomorrow, wedDue, wedLater, ranToday, ranYesterday, disabled]) {
      await deleteSource(id);
    }
  });

  test('orders by priority desc, then id asc', async () => {
    const now = new Date(2026, 9, 7, 10, 0, 0);
    const low = createSource(validateSourceInput({ label: 'Low', entry_url: 'https://a.example.com', priority: '0' }));
    const high = createSource(validateSourceInput({ label: 'High', entry_url: 'https://b.example.com', priority: '9' }));
    const mid = createSource(validateSourceInput({ label: 'Mid', entry_url: 'https://c.example.com', priority: '5' }));
    const due = listDueSources(now).map((s) => s.id);
    const pos = (id: number) => due.indexOf(id);
    expect(pos(high)).toBeGreaterThanOrEqual(0);
    expect(pos(high)).toBeLessThan(pos(mid));
    expect(pos(mid)).toBeLessThan(pos(low));
    for (const id of [low, high, mid]) await deleteSource(id);
  });
});
