/**
 * @file mailing-templates-store.ts
 * @brief Local CRUD store for Reteia Mailing email templates (CW-190 fase 2a).
 *
 * @description
 * Persists campaign templates in a local `mailing_templates` table (SQLite,
 * multi-tenant) and pushes them to EnvíoSimple as provider templates through
 * the existing `createTemplate` client. The table is created idempotently on
 * first use (same self-migration pattern as `ads-job-queue.ts`), so no edit
 * to db.ts/index.ts is required. Every operation is tenant-scoped and
 * fail-closed: a template id owned by another tenant behaves exactly like a
 * nonexistent one (never cross tenants).
 *
 * Related files:
 *   - `envialosimple.ts`: `createTemplate` (provider template creation).
 *   - `db.ts`: shared SQLite singleton.
 *   - `ads-job-queue.ts`: self-migration pattern reference.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Database } from 'bun:sqlite';
import { db } from './db';
import { createTemplate } from './envialosimple';
import { plainTextToHtml } from './html-utils';

/**
 * @summary A stored mailing template.
 */
export interface MailingTemplate {
  id: number;
  tenant_id: string;
  name: string;
  subject: string | null;
  preview_text: string | null;
  html: string;
  tags: string[];
  esmsv_template_id: number | null;
  created_at: string;
  updated_at: string;
}

/**
 * @summary Input payload for `saveMailingTemplate`.
 */
export interface MailingTemplateInput {
  name: string;
  subject?: string;
  previewText?: string;
  html: string;
  tags?: string[];
  esmsvTemplateId?: number | null;
}

// ---------------------------------------------------------------------------
// Test seam: the EnvíoSimple template creator is swappable without mocks of
// node_modules or global fetch.
// ---------------------------------------------------------------------------

type TemplateCreator = typeof createTemplate;
let esmsvCreateTemplate: TemplateCreator = createTemplate;

/**
 * @summary Swap the EnvíoSimple template creator (tests only).
 * @param fn - Replacement, or omit to restore the real `createTemplate`.
 */
export function __setTemplateCreatorForTest(fn?: TemplateCreator) {
  esmsvCreateTemplate = fn || createTemplate;
}

// ---------------------------------------------------------------------------
// Schema (idempotent, self-migrating)
// ---------------------------------------------------------------------------

/**
 * @summary Ensure the `mailing_templates` table and its indexes exist.
 * @description `CREATE TABLE IF NOT EXISTS` + `CREATE INDEX IF NOT EXISTS`,
 * safe to run on every call. Accepts an explicit database handle so tests
 * can use an in-memory SQLite.
 */
export function ensureMailingTemplatesTable(database: Database = db): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS mailing_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id TEXT NOT NULL DEFAULT 'default',
      name TEXT NOT NULL,
      subject TEXT,
      preview_text TEXT,
      html TEXT NOT NULL,
      tags TEXT,
      esmsv_template_id INTEGER,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_mailing_templates_tenant ON mailing_templates(tenant_id, updated_at);
  `);
}

// ---------------------------------------------------------------------------
// Row mapping + validation
// ---------------------------------------------------------------------------

function rowToTemplate(row: any): MailingTemplate {
  let tags: string[] = [];
  if (row.tags) {
    try {
      const parsed = JSON.parse(row.tags);
      if (Array.isArray(parsed)) tags = parsed.map(String);
    } catch {
      tags = [];
    }
  }
  return {
    id: Number(row.id),
    tenant_id: String(row.tenant_id ?? 'default'),
    name: String(row.name ?? ''),
    subject: row.subject ?? null,
    preview_text: row.preview_text ?? null,
    html: String(row.html ?? ''),
    tags,
    esmsv_template_id: row.esmsv_template_id === null || row.esmsv_template_id === undefined
      ? null
      : Number(row.esmsv_template_id),
    created_at: String(row.created_at ?? ''),
    updated_at: String(row.updated_at ?? ''),
  };
}

function validateInput(input: MailingTemplateInput): void {
  if (!input || typeof input.name !== 'string' || !input.name.trim()) {
    throw new Error('El nombre de la plantilla es obligatorio.');
  }
  if (typeof input.html !== 'string' || !input.html.trim()) {
    throw new Error('El HTML de la plantilla es obligatorio.');
  }
}

// ---------------------------------------------------------------------------
// Public API (tenant-scoped, fail-closed)
// ---------------------------------------------------------------------------

/**
 * @summary Adaptador de alto nivel para entregar borradores de otros módulos.
 * @description Recibe texto plano (body) y lo persiste como plantilla HTML
 * mínima del tenant. Punto de unión CW-191: el centro omnicanal llama a esta
 * función para entregar el borrador del canal 'email' al Mailing Studio.
 */
export async function createMailingTemplate(
  input: { name: string; subject?: string; body: string; source?: string },
  tenantId = 'default',
  database: Database = db
): Promise<MailingTemplate> {
  const name = input.name?.trim() || 'Borrador omnicanal';
  return saveMailingTemplate(
    tenantId,
    {
      name,
      subject: input.subject || name,
      html: plainTextToHtml(input.body),
      tags: ['omnichannel', input.source].filter(Boolean).map(String),
    },
    undefined,
    database,
  )!;
}

/**
 * @summary List templates of a tenant, most recently updated first.
 */
export function listMailingTemplates(tenantId: string, database: Database = db): MailingTemplate[] {
  ensureMailingTemplatesTable(database);
  const rows = database
    .prepare('SELECT * FROM mailing_templates WHERE tenant_id = ? ORDER BY updated_at DESC')
    .all(tenantId) as any[];
  return rows.map(rowToTemplate);
}

/**
 * @summary Get one template by id, only when it belongs to the tenant.
 * @returns The template, or `null` when missing or owned by another tenant.
 */
export function getMailingTemplate(id: number, tenantId: string, database: Database = db): MailingTemplate | null {
  ensureMailingTemplatesTable(database);
  const row = database
    .prepare('SELECT * FROM mailing_templates WHERE id = ? AND tenant_id = ?')
    .get(id, tenantId) as any;
  return row ? rowToTemplate(row) : null;
}

/**
 * @summary Create or update a template.
 * @description Without `id` inserts a new row. With `id`, updates only when
 * the row belongs to `tenantId`; otherwise returns `null` (fail-closed, same
 * as if the id did not exist).
 * @returns The saved template, or `null` when the update target is not owned by the tenant.
 */
export function saveMailingTemplate(
  tenantId: string,
  input: MailingTemplateInput,
  id?: number,
  database: Database = db
): MailingTemplate | null {
  ensureMailingTemplatesTable(database);
  validateInput(input);
  const tagsJson = JSON.stringify((input.tags || []).map(String));
  const subject = input.subject?.trim() || null;
  const previewText = input.previewText?.trim() || null;
  const esmsvId = input.esmsvTemplateId ?? null;

  if (id !== undefined && id !== null) {
    const result = database
      .prepare(
        `UPDATE mailing_templates
         SET name = ?, subject = ?, preview_text = ?, html = ?, tags = ?, esmsv_template_id = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND tenant_id = ?`
      )
      .run(input.name.trim(), subject, previewText, input.html, tagsJson, esmsvId, id, tenantId);
    if (result.changes === 0) return null;
    return getMailingTemplate(id, tenantId, database)!;
  }

  const result = database
    .prepare(
      `INSERT INTO mailing_templates (tenant_id, name, subject, preview_text, html, tags, esmsv_template_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(tenantId, input.name.trim(), subject, previewText, input.html, tagsJson, esmsvId);
  return getMailingTemplate(Number(result.lastInsertRowid), tenantId, database)!;
}

/**
 * @summary Delete a template, only when it belongs to the tenant.
 * @returns True when a row was deleted.
 */
export function deleteMailingTemplate(id: number, tenantId: string, database: Database = db): boolean {
  ensureMailingTemplatesTable(database);
  const result = database
    .prepare('DELETE FROM mailing_templates WHERE id = ? AND tenant_id = ?')
    .run(id, tenantId);
  return result.changes > 0;
}

/**
 * @summary Push a local template to EnvíoSimple as a provider template.
 * @description Loads the template (tenant-scoped), creates it through the
 * EnvíoSimple client and persists the returned `esmsv_template_id` locally.
 * On provider failure the local row is left untouched.
 * @returns `{ success: true, esmsvTemplateId }` or `{ success: false, error }`.
 */
export async function pushTemplateToEnvialoSimple(
  tenantId: string,
  id: number,
  apiKey: string,
  database: Database = db
): Promise<{ success: boolean; esmsvTemplateId?: number; error?: string }> {
  const template = getMailingTemplate(id, tenantId, database);
  if (!template) {
    return { success: false, error: 'Plantilla no encontrada.' };
  }
  if (!apiKey || !apiKey.trim()) {
    return { success: false, error: 'Falta la API key de EnvíoSimple.' };
  }

  const result = await esmsvCreateTemplate(apiKey.trim(), {
    name: template.name,
    content: template.html,
    tags: template.tags,
  });
  if (!result.success) {
    return { success: false, error: result.error || 'EnvíoSimple rechazó la plantilla.' };
  }

  const esmsvTemplateId = typeof result.id === 'number'
    ? result.id
    : Number(result.id);
  const storedId = Number.isFinite(esmsvTemplateId) ? esmsvTemplateId : null;
  database
    .prepare('UPDATE mailing_templates SET esmsv_template_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?')
    .run(storedId, id, tenantId);

  return { success: true, esmsvTemplateId: storedId ?? undefined };
}
