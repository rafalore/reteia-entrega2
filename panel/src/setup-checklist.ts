/**
 * setup-checklist.ts - Checklist de configuración inicial del tenant.
 *
 * Detecta, a partir de tablas y claves REALES (no flags de "wizard visto"),
 * qué pasos de configuración inicial ya hizo el cliente y cuáles faltan. Cada
 * ítem apunta a la pantalla donde se completa (href) y a una búsqueda de ayuda
 * (helpQuery) para que la card del dashboard pueda derivar al usuario.
 *
 * Detección por ítem (verificada contra el código):
 *   1. empresa      brand_settings key 'company_name' no vacío (la guarda el
 *                   wizard 'general' vía setBrandSetting).
 *   2. marca        brand_settings keys 'logo_path' y 'accent_color' con fila
 *                   no vacía (getBrand aplica defaults, por eso se mira la
 *                   tabla y no getBrand).
 *   3. ia           llm_configs con is_active=1 y model no vacío, o
 *                   tenant_llm_overrides habilitado con model_default.
 *   4. redes        ≥1 fila en cualquiera de las tablas de cuentas sociales
 *                   (misma lista que SOCIAL_ACCOUNT_TABLES en license.ts).
 *   5. email        app_settings 'envialosimple_enabled' === 'true' y
 *                   'envialosimple_api_key' no vacía (ver envialosimple-routes).
 *   6. conocimiento brand_knowledge_base con identity/audience/tone, o
 *                   prompt_versions con content, o knowledge_sources.
 *   7. sitio        wordpress_sites o websites con ≥1 fila.
 *
 * Cada consulta corre en try/catch: una tabla ausente en un schema viejo se
 * toma como "no hecho" en vez de romper la card.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { Database } from 'bun:sqlite';
import { db as defaultDb } from './db';

/** Un paso de la configuración inicial. */
export interface SetupChecklistItem {
  id: string;
  label: string;
  done: boolean;
  href: string;
  helpQuery: string;
}

/** Resultado del checklist con contadores listos para la card. */
export interface SetupChecklist {
  items: SetupChecklistItem[];
  done: number;
  total: number;
  percent: number;
}

/**
 * Mapeo wizard → ítem del checklist: qué ítem (si hay) representa cada
 * asistente guiado en /admin/wizards. Los wizards de redes no se mapean: el
 * ítem "redes" es compartido entre todas las redes y sería engañoso repetirlo
 * en cada tarjeta.
 */
export const WIZARD_CHECKLIST_ITEM: Record<string, string> = {
  general: 'empresa',
  brand: 'marca',
  llm: 'ia',
  'email-channel': 'email',
  prompts: 'conocimiento',
  wordpress: 'sitio',
};

/** Tablas de cuentas sociales (espejo de SOCIAL_ACCOUNT_TABLES en license.ts). */
const SOCIAL_ACCOUNT_TABLES = [
  'linkedin_accounts',
  'twitter_accounts',
  'facebook_accounts',
  'instagram_accounts',
  'bluesky_accounts',
  'tiktok_accounts',
  'pinterest_accounts',
  'google_business_accounts',
  'youtube_accounts',
  'threads_accounts',
  'mastodon_accounts',
  'reddit_accounts',
  'whatsapp_accounts',
  'telegram_accounts',
];

function safeGet(database: Database, sql: string, ...params: string[]): unknown {
  try {
    return database.prepare(sql).get(...params);
  } catch {
    return undefined;
  }
}

function nonEmpty(row: unknown, key = 'value'): boolean {
  const value = (row as Record<string, unknown> | undefined)?.[key];
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Calcula el checklist de configuración inicial para un tenant.
 * @param tenantId - Id del tenant (se usa para tenant_llm_overrides).
 * @param database - Conexión a usar; por defecto la DB del panel. Los tests
 *   pasan una `new Database(':memory:')` con el schema mínimo.
 */
export function computeSetupChecklist(tenantId: string, database: Database = defaultDb): SetupChecklist {
  const empresa = nonEmpty(safeGet(database, `SELECT value FROM brand_settings WHERE key = 'company_name'`));

  const marcaRow = safeGet(
    database,
    `SELECT
       (SELECT value FROM brand_settings WHERE key = 'logo_path') AS logo,
       (SELECT value FROM brand_settings WHERE key = 'accent_color') AS accent`
  ) as { logo?: string; accent?: string } | undefined;
  const marca = !!marcaRow && nonEmpty(marcaRow, 'logo') && nonEmpty(marcaRow, 'accent');

  let ia = false;
  const activeLlms = safeGet(database, `SELECT COUNT(*) AS c FROM llm_configs WHERE is_active = 1 AND model <> ''`) as
    | { c: number }
    | undefined;
  if (activeLlms && Number(activeLlms.c) > 0) ia = true;
  if (!ia) {
    const override = safeGet(
      database,
      `SELECT model_default FROM tenant_llm_overrides WHERE tenant_id = ? AND enabled = 1`,
      tenantId
    );
    if (nonEmpty(override, 'model_default')) ia = true;
  }

  let redes = false;
  for (const table of SOCIAL_ACCOUNT_TABLES) {
    const row = safeGet(database, `SELECT COUNT(*) AS c FROM ${table}`) as { c: number } | undefined;
    if (row && Number(row.c) > 0) {
      redes = true;
      break;
    }
  }

  const emailEnabled = safeGet(database, `SELECT value FROM app_settings WHERE key = 'envialosimple_enabled'`);
  const emailKey = safeGet(database, `SELECT value FROM app_settings WHERE key = 'envialosimple_api_key'`);
  const email =
    (emailEnabled as { value?: string } | undefined)?.value === 'true' && nonEmpty(emailKey);

  let conocimiento = false;
  const kb = safeGet(
    database,
    `SELECT identity, audience, tone FROM brand_knowledge_base ORDER BY id LIMIT 1`
  ) as { identity?: string; audience?: string; tone?: string } | undefined;
  if (kb && (nonEmpty(kb, 'identity') || nonEmpty(kb, 'audience') || nonEmpty(kb, 'tone'))) conocimiento = true;
  if (!conocimiento) {
    const pv = safeGet(database, `SELECT COUNT(*) AS c FROM prompt_versions WHERE content <> ''`) as
      | { c: number }
      | undefined;
    if (pv && Number(pv.c) > 0) conocimiento = true;
  }
  if (!conocimiento) {
    const ks = safeGet(database, `SELECT COUNT(*) AS c FROM knowledge_sources`) as { c: number } | undefined;
    if (ks && Number(ks.c) > 0) conocimiento = true;
  }

  let sitio = false;
  const wp = safeGet(database, `SELECT COUNT(*) AS c FROM wordpress_sites`) as { c: number } | undefined;
  if (wp && Number(wp.c) > 0) sitio = true;
  if (!sitio) {
    const sites = safeGet(database, `SELECT COUNT(*) AS c FROM websites`) as { c: number } | undefined;
    if (sites && Number(sites.c) > 0) sitio = true;
  }

  const items: SetupChecklistItem[] = [
    { id: 'empresa', label: 'Datos de tu empresa', done: empresa, href: '/admin/wizard/general', helpQuery: 'configuracion-inicial' },
    { id: 'marca', label: 'Logo y colores de marca', done: marca, href: '/admin/brand', helpQuery: 'marca' },
    { id: 'ia', label: 'Proveedor de IA conectado', done: ia, href: '/admin/settings/llm', helpQuery: 'llm-config' },
    { id: 'redes', label: 'Al menos una red social conectada', done: redes, href: '/admin/community', helpQuery: 'accounts' },
    { id: 'email', label: 'Envío de emails configurado', done: email, href: '/admin/settings/envialosimple', helpQuery: 'email-channel' },
    { id: 'conocimiento', label: 'Conocimiento de marca cargado', done: conocimiento, href: '/admin/knowledge', helpQuery: 'conocimiento de marca' },
    { id: 'sitio', label: 'Sitio web conectado', done: sitio, href: '/admin/websites', helpQuery: 'websites' },
  ];

  const done = items.filter((i) => i.done).length;
  const total = items.length;
  return { items, done, total, percent: total === 0 ? 0 : Math.round((done / total) * 100) };
}
