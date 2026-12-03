/**
 * @file db.ts
 * @brief SQLite storage for the site assistant.
 *
 * @description
 * Single-tenant embedded store (bun:sqlite, WAL) holding the RAG index
 * (pages + vector chunks with JSON embeddings, same lightweight pattern the
 * panel uses), chat sessions/messages and captured leads. Migrations run
 * idempotently at open. The DB path is injectable so tests isolate state in
 * a temp file.
 *
 * Related files:
 *   - `config.ts`: `databasePath`.
 *   - `indexer.ts`: writes pages/chunks, reads retrieval.
 *   - `sessions.ts`: session budget bookkeeping.
 *   - `leads.ts`: lead persistence.
 */

import { Database } from 'bun:sqlite';
import { config } from './config';

let db: Database | null = null;

/** Migrations applied in order; each is idempotent. */
const MIGRATIONS: string[] = [
  `CREATE TABLE IF NOT EXISTS assistant_pages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL DEFAULT '',
    content TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS assistant_chunks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source TEXT NOT NULL,
    chunk_index INTEGER NOT NULL,
    content TEXT NOT NULL,
    embedding TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_assistant_chunks_source ON assistant_chunks (source)`,
  `CREATE TABLE IF NOT EXISTS assistant_sessions (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_seen TEXT NOT NULL DEFAULT (datetime('now')),
    message_count INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS assistant_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_assistant_messages_session ON assistant_messages (session_id, id)`,
  `CREATE TABLE IF NOT EXISTS assistant_sources (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    label TEXT NOT NULL,
    entry_url TEXT NOT NULL,
    allow_prefixes TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 1,
    run_days TEXT NOT NULL DEFAULT '0,1,2,3,4,5,6',
    run_hour INTEGER NOT NULL DEFAULT 3,
    priority INTEGER NOT NULL DEFAULT 0,
    last_run_at TEXT,
    last_status TEXT NOT NULL DEFAULT '',
    last_error TEXT NOT NULL DEFAULT '',
    last_pages INTEGER NOT NULL DEFAULT 0,
    last_chunks INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS assistant_leads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre TEXT NOT NULL,
    email TEXT NOT NULL DEFAULT '',
    telefono TEXT NOT NULL DEFAULT '',
    empresa TEXT NOT NULL DEFAULT '',
    mensaje TEXT NOT NULL DEFAULT '',
    motivo TEXT NOT NULL DEFAULT '',
    origen TEXT NOT NULL DEFAULT 'assistant',
    url TEXT NOT NULL DEFAULT '',
    session_id TEXT NOT NULL DEFAULT '',
    notified INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
];

/**
 * Open (or reuse) the assistant database and apply migrations.
 * @param path - Optional DB path override; defaults to `config.databasePath`.
 */
export function getDb(path?: string): Database {
  if (db) return db;
  db = new Database(path || config.databasePath, { create: true });
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 5000;');
  for (const migration of MIGRATIONS) db.exec(migration);
  // Guarded column adds (idempotent; ALTER fails when the column exists).
  const pageCols = db.prepare('PRAGMA table_info(assistant_pages)').all() as { name: string }[];
  if (!pageCols.some((c) => c.name === 'image_url')) {
    db.exec(`ALTER TABLE assistant_pages ADD COLUMN image_url TEXT NOT NULL DEFAULT ''`);
  }
  // Provenance + incremental re-index columns (CW-160 scheduled RAG sources).
  // origin: 'site' = crawl of the configured site, 'doc' = admin-fed document
  // (documents.ts), 'src:<id>' = scheduled external source (sources.ts). The
  // site reindex wipes ONLY origin='site'; doc: and src: rows always survive.
  if (!pageCols.some((c) => c.name === 'origin')) {
    db.exec(`ALTER TABLE assistant_pages ADD COLUMN origin TEXT NOT NULL DEFAULT 'site'`);
  }
  if (!pageCols.some((c) => c.name === 'content_hash')) {
    db.exec(`ALTER TABLE assistant_pages ADD COLUMN content_hash TEXT NOT NULL DEFAULT ''`);
  }
  db.exec(`UPDATE assistant_pages SET origin = 'doc' WHERE origin = 'site' AND source LIKE 'doc:%'`);
  // Trust tier per chunk (CW-163): 'high' = admin-uploaded document content,
  // 'low' = anything crawled from the web (site pages, doc:url fetches,
  // scheduled sources). Legacy rows stay 'low'.
  const chunkCols = db.prepare('PRAGMA table_info(assistant_chunks)').all() as { name: string }[];
  if (!chunkCols.some((c) => c.name === 'trust_tier')) {
    db.exec(`ALTER TABLE assistant_chunks ADD COLUMN trust_tier TEXT NOT NULL DEFAULT 'low'`);
  }
  // Scheduled-source schedule columns (CW-160): weekday/hour/priority replaced
  // the per-source interval. Old rows keep their last interval only in
  // last_run_at; they now run daily at the default hour.
  const sourceCols = db.prepare('PRAGMA table_info(assistant_sources)').all() as { name: string }[];
  if (!sourceCols.some((c) => c.name === 'run_days')) {
    db.exec(`ALTER TABLE assistant_sources ADD COLUMN run_days TEXT NOT NULL DEFAULT '0,1,2,3,4,5,6'`);
  }
  if (!sourceCols.some((c) => c.name === 'run_hour')) {
    db.exec(`ALTER TABLE assistant_sources ADD COLUMN run_hour INTEGER NOT NULL DEFAULT 3`);
  }
  if (!sourceCols.some((c) => c.name === 'priority')) {
    db.exec(`ALTER TABLE assistant_sources ADD COLUMN priority INTEGER NOT NULL DEFAULT 0`);
  }
  return db;
}

/** Close the current connection (tests). */
export function closeDb() {
  if (db) {
    db.close();
    db = null;
  }
}
