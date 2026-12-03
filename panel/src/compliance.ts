/**
 * compliance.ts - Automatic GDPR/LGPD compliance checks.
 *
 * Computes the real compliance status of this panel installation: responsible
 * contact configuration, privacy policy URL, encryption key, audit activity,
 * retention policies, RBAC and the personal-data record inventory. Each check
 * returns { id, label, ok, detail } so it can be rendered in /admin/compliance
 * and unit-tested against a database.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { db, getAppSetting } from './db';

/**
 * @summary Result of a single automatic compliance check.
 */
export interface ComplianceCheck {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

/**
 * @summary Record count for one personal-data carrying table.
 */
export interface PersonalDataCount {
  table: string;
  description: string;
  count: number;
}

/**
 * @summary Tables that carry personal data, used for the inventory counts.
 *
 * Keep in sync with gdpr.ts PERSONAL_DATA_TABLES and docs/GDPR_LGPD.md.
 */
const PERSONAL_DATA_COUNT_TABLES: { table: string; description: string }[] = [
  { table: 'users', description: 'Cuentas de usuario del panel' },
  { table: 'email_subscriptions', description: 'Suscriptores de reportes por email' },
  { table: 'social_inbox_items', description: 'Mensajes del inbox social (autores externos)' },
  { table: 'social_inbox_replies', description: 'Respuestas enviadas desde el inbox' },
  { table: 'linkedin_accounts', description: 'Cuentas de LinkedIn conectadas' },
  { table: 'twitter_accounts', description: 'Cuentas de X/Twitter conectadas' },
  { table: 'facebook_accounts', description: 'Cuentas de Facebook conectadas' },
  { table: 'instagram_accounts', description: 'Cuentas de Instagram conectadas' },
  { table: 'bluesky_accounts', description: 'Cuentas de Bluesky conectadas' },
  { table: 'tiktok_accounts', description: 'Cuentas de TikTok conectadas' },
  { table: 'youtube_accounts', description: 'Cuentas de YouTube conectadas' },
  { table: 'threads_accounts', description: 'Cuentas de Threads conectadas' },
  { table: 'mastodon_accounts', description: 'Cuentas de Mastodon conectadas' },
  { table: 'reddit_accounts', description: 'Cuentas de Reddit conectadas' },
  { table: 'twitch_accounts', description: 'Cuentas de Twitch conectadas' },
  { table: 'whatsapp_accounts', description: 'Cuentas de WhatsApp conectadas' },
  { table: 'telegram_accounts', description: 'Cuentas de Telegram conectadas' },
  { table: 'pinterest_accounts', description: 'Cuentas de Pinterest conectadas' },
  { table: 'google_business_accounts', description: 'Cuentas de Google Business conectadas' },
  { table: 'influencers', description: 'Contactos de influencers (CRM)' },
  { table: 'lead_responsibles', description: 'Responsables de leads (nombre y email)' },
  { table: 'login_attempts', description: 'Intentos de login (IP y usuario)' },
  { table: 'audit_logs', description: 'Registro de auditoría' },
  { table: 'cookie_consent', description: 'Consentimientos de cookies (IP y user agent)' },
  { table: 'gdpr_deletion_requests', description: 'Solicitudes de eliminación' },
  { table: 'user_data_exports', description: 'Exportaciones de datos personales' },
];

/**
 * @summary True when the table exists in the current database.
 */
function tableExists(table: string): boolean {
  return !!db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?")
    .get(table);
}

/**
 * @summary Count rows of a table, returning 0 when it does not exist.
 */
function safeCount(table: string): number {
  if (!tableExists(table)) return 0;
  try {
    return Number((db.prepare(`SELECT COUNT(*) as c FROM ${table}`).get() as { c: number }).c);
  } catch {
    return 0;
  }
}

/**
 * @summary Build the personal-data record inventory (per-table counts).
 */
export function getPersonalDataCounts(): PersonalDataCount[] {
  return PERSONAL_DATA_COUNT_TABLES.map(({ table, description }) => ({
    table,
    description,
    count: safeCount(table),
  }));
}

/**
 * @summary Run all automatic compliance checks.
 *
 * Every check is read-only and never throws: failures are reported as
 * ok=false with an explanatory detail so the admin page can list them.
 */
export function runComplianceChecks(): ComplianceCheck[] {
  const checks: ComplianceCheck[] = [];

  // Contact email of the data protection responsible. Configurable from
  // /admin/app-settings under the key privacy_contact_email.
  const contact = (getAppSetting('privacy_contact_email') || '').trim();
  const contactLooksValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact);
  checks.push({
    id: 'privacy-contact',
    label: 'Email de contacto del responsable de protección de datos',
    ok: contactLooksValid,
    detail: contactLooksValid
      ? `Configurado: ${contact}`
      : 'GAP: configurá la clave privacy_contact_email en /admin/app-settings.',
  });

  // Public privacy policy URL, surfaced to data subjects.
  const policyUrl = (getAppSetting('privacy_policy_url') || '').trim();
  const policyLooksValid = /^https?:\/\/.+/.test(policyUrl);
  checks.push({
    id: 'privacy-policy-url',
    label: 'URL de la política de privacidad',
    ok: policyLooksValid,
    detail: policyLooksValid
      ? `Configurada: ${policyUrl}`
      : 'GAP: configurá la clave privacy_policy_url en /admin/app-settings.',
  });

  // Encryption key for secrets at rest (API keys, OAuth tokens).
  const key = process.env.PANEL_ENCRYPTION_KEY || '';
  checks.push({
    id: 'encryption-key',
    label: 'Clave de encriptación de secretos en reposo (PANEL_ENCRYPTION_KEY)',
    ok: key.length >= 16,
    detail: key.length >= 16
      ? `Presente (${key.length} caracteres). AES-256-GCM vía src/crypto.ts.`
      : 'GAP: definí PANEL_ENCRYPTION_KEY con al menos 16 caracteres en el .env.',
  });

  // Audit log activity in the last 90 days.
  let auditRecent = 0;
  try {
    auditRecent = Number(
      (
        db
          .prepare("SELECT COUNT(*) as c FROM audit_logs WHERE created_at >= datetime('now', '-90 days')")
          .get() as { c: number }
      ).c
    );
  } catch {
    auditRecent = 0;
  }
  checks.push({
    id: 'audit-active',
    label: 'Registro de auditoría activo (últimos 90 días)',
    ok: auditRecent > 0,
    detail:
      auditRecent > 0
        ? `${auditRecent} entradas de auditoría recientes.`
        : 'GAP: sin entradas de auditoría en los últimos 90 días. Verificá que audit_logs se esté poblando.',
  });

  // Retention policies configured for personal-data tables.
  let policyCount = 0;
  try {
    policyCount = Number(
      (db.prepare('SELECT COUNT(*) as c FROM data_retention_policies').get() as { c: number }).c
    );
  } catch {
    policyCount = 0;
  }
  checks.push({
    id: 'retention-configured',
    label: 'Políticas de retención configuradas',
    ok: policyCount >= 5,
    detail:
      policyCount >= 5
        ? `${policyCount} políticas activas. Gestionarlas en /admin/gdpr/retention.`
        : `GAP: solo ${policyCount} políticas configuradas (se esperan al menos 5).`,
  });

  // RBAC seeded (roles and permissions present).
  const roleCount = safeCount('roles');
  const permissionCount = safeCount('permissions');
  checks.push({
    id: 'rbac-active',
    label: 'Control de acceso basado en roles (RBAC)',
    ok: roleCount > 0 && permissionCount > 0,
    detail:
      roleCount > 0 && permissionCount > 0
        ? `${roleCount} roles y ${permissionCount} permisos definidos.`
        : 'GAP: RBAC no inicializado (roles o permisos vacíos).',
  });

  // Deletion request workflow tables exist (self-healed by gdpr.ts).
  const deletionsReady = tableExists('gdpr_deletion_requests') && tableExists('user_data_exports');
  checks.push({
    id: 'deletion-workflow',
    label: 'Flujo de derechos: exportación y eliminación de datos',
    ok: deletionsReady,
    detail: deletionsReady
      ? 'Tablas de exportaciones y solicitudes de eliminación disponibles.'
      : 'GAP: faltan tablas del flujo GDPR (gdpr_deletion_requests / user_data_exports).',
  });

  return checks;
}
