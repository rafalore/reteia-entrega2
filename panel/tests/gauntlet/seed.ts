#!/usr/bin/env bun
/**
 * seed.ts - Seed idempotente del gauntlet Reteia.
 *
 * Crea los usuarios de prueba con TOTP conocido y datos base para IDOR/RBAC.
 * Ejecutar con el MISMO env que el server de test (DATABASE_PATH apuntando a
 * la DB del gauntlet). Uso:
 *   bun run tests/gauntlet/seed.ts
 */
import { Database } from 'bun:sqlite';

const DB_PATH = process.env.DATABASE_PATH;
if (!DB_PATH) {
  console.error('[seed] DATABASE_PATH requerido');
  process.exit(1);
}

const TOTP_SECRET = 'KVKFKRCPNZQUYMLXOVYDSQKJKZDTSRLD';
const PASSWORD = process.env.GAUNTLET_PASSWORD || 'GauntletPass123!';

const { createUser } = await import('../../src/auth');

const db = new Database(DB_PATH);

async function ensureUser(username: string, role: 'admin' | 'editor') {
  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username) as any;
  if (existing) {
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP_SECRET, existing.id);
    console.log(`[seed] ${username} ya existe (id=${existing.id}), TOTP actualizado`);
    return;
  }
  const user = await createUser(username, PASSWORD, role, undefined, true);
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP_SECRET, user.id);
  console.log(`[seed] ${username} creado (id=${user.id}, role=${role})`);
}

await ensureUser('gauntlet.admin', 'admin');
await ensureUser('gauntlet.editor', 'editor');

// Borrador base para pruebas IDOR/estado (propiedad de gauntlet.admin).
const admin = db.prepare("SELECT id FROM users WHERE username = 'gauntlet.admin'").get() as any;
const existingDraft = db
  .prepare("SELECT id FROM drafts WHERE title = 'GAUNTLET_SEED_DRAFT'")
  .get() as any;
if (!existingDraft) {
  db.prepare(
    "INSERT INTO drafts (title, content, content_type, category, country, status) VALUES ('GAUNTLET_SEED_DRAFT', 'contenido seed del gauntlet', 'post', 'ia', 'both', 'pending')"
  ).run();
  console.log('[seed] borrador GAUNTLET_SEED_DRAFT creado');
} else {
  console.log(`[seed] borrador seed ya existe (id=${existingDraft.id})`);
}

console.log('[seed] listo');
