/**
 * home-brief.ts - Brief proactivo del home agéntico (CW-138, H4).
 *
 * Resumen diario por tenant: alertas, pendientes de la bandeja, próximas
 * publicaciones, leads nuevos y cuentas con problemas, más 2-3 acciones
 * sugeridas accionables. Template determinístico SIN LLM: arma las líneas
 * con las mismas tools read-only del catálogo del home (home-tools.ts) y
 * reglas fijas, así el brief es estable, testeable y no gasta presupuesto.
 *
 * Configuración (app_settings, fail-closed):
 * - `home_brief_enabled` ('true'|'1'): OFF por default; sin esto el tick no
 *   genera nada.
 * - `home_brief_hour` (0-23, default 8): hora local del tenant a partir de
 *   la cual se genera el brief del día.
 *
 * Cache por día: app_settings key `home_brief:<tenantId>:<yyyy-mm-dd>` con
 * el JSON del brief. El tick (processDueHomeBriefs) corre en el MISMO
 * setInterval del scheduler de index.ts, junto a processDueAgenticTriggers;
 * no hay un cron paralelo (ley del owner). El brief no exige agentic_runtime
 * ni goal: es independiente del runtime agéntico, solo pide el flag
 * `home_agentico` del tenant.
 *
 * Copy 100% genérico: prohibido sesgo Comway/ISP/telco (ley del owner).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { db, getAppSetting, setAppSetting, getFeatureOverride } from '../db';
import { listTenants } from '../tenants';
import { HOME_AGENTIC_FEATURE, isHomeAgenticEnabled } from './home-feature';
import { homeToolCatalog, runHomeTool } from './home-tools';
import { logger } from '../logger';

const SETTING_ENABLED = 'home_brief_enabled';
const SETTING_HOUR = 'home_brief_hour';
const DEFAULT_HOUR = 8;
const DEFAULT_TIMEZONE = 'America/Argentina/Buenos_Aires';
const MAX_ACTIONS = 3;

export interface HomeBriefAction {
  label: string;
  link: string;
}

export interface HomeBrief {
  /** Fecha local del tenant (yyyy-mm-dd) a la que corresponde. */
  date: string;
  /** ISO timestamp de generación. */
  generated_at: string;
  lines: string[];
  actions: HomeBriefAction[];
}

/**
 * @summary Configuración efectiva del brief (fail-closed: OFF por default).
 */
export function homeBriefSettings(): { enabled: boolean; hour: number } {
  const rawEnabled = getAppSetting(SETTING_ENABLED);
  const enabled = rawEnabled === 'true' || rawEnabled === '1';
  const rawHour = Number.parseInt(getAppSetting(SETTING_HOUR) ?? '', 10);
  const hour = Number.isFinite(rawHour) && rawHour >= 0 && rawHour <= 23 ? rawHour : DEFAULT_HOUR;
  return { enabled, hour };
}

/**
 * @summary Zona horaria del panel para calcular la "mañana" del brief.
 */
export function homeBriefTimezone(): string {
  return getAppSetting('panel_timezone') || DEFAULT_TIMEZONE;
}

/**
 * @summary Fecha (yyyy-mm-dd) y hora local del tenant para un instante.
 * @description Usa Intl con la zona del setting panel_timezone; si la zona es
 *   inválida cae a la hora local del proceso (nunca tira).
 */
export function homeBriefLocalParts(nowMs: number, timeZone: string): { date: string; hour: number } {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(nowMs));
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    return { date: `${get('year')}-${get('month')}-${get('day')}`, hour: Number.parseInt(get('hour'), 10) || 0 };
  } catch {
    const d = new Date(nowMs);
    const pad = (n: number) => String(n).padStart(2, '0');
    return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, hour: d.getHours() };
  }
}

function cacheKey(tenantId: string, date: string): string {
  return `home_brief:${tenantId}:${date}`;
}

function asArray(value: unknown): Array<Record<string, unknown>> {
  return Array.isArray(value) ? (value as Array<Record<string, unknown>>) : [];
}

/**
 * @summary Genera el brief del día para un tenant (determinístico, sin LLM).
 * @description Lee solo a través de las tools del catálogo del home: un
 *   módulo apagado = dimensión ausente (misma ley que el scope del chat).
 *   Nunca escribe nada: solo compone líneas y acciones sugeridas.
 */
export function generateHomeBrief(tenantId: string, nowMs = Date.now()): HomeBrief {
  const scope = tenantId === 'default' ? undefined : tenantId;
  const toolNames = new Set(homeToolCatalog(scope).map((t) => t.name));
  const lines: string[] = [];
  const actions: HomeBriefAction[] = [];

  if (toolNames.has('resumen_hoy')) {
    const r = runHomeTool('resumen_hoy', {}, { tenantId: scope });
    if (r.ok) {
      for (const a of asArray(r.value.alerts).slice(0, 3)) {
        const msg = typeof a.message === 'string' && a.message.trim() ? a.message : String(a.title ?? 'Alerta del panel');
        lines.push(`⚠️ ${msg}`);
      }
      const problemas = asArray(r.value.account_health).filter((h) => h.status === 'error' || h.status === 'inactive');
      if (problemas.length) {
        lines.push(`🔌 ${problemas.length} cuenta(s) de redes con problema de conexión.`);
      }
      const upcoming = asArray(r.value.upcoming);
      if (upcoming.length) {
        lines.push(`📅 Tenés ${upcoming.length} publicación(es) programada(s).`);
        actions.push({ label: 'Revisá el calendario de publicaciones', link: '/admin/social/calendar' });
      }
    }
  }

  if (toolNames.has('inbox_pendientes')) {
    const r = runHomeTool('inbox_pendientes', {}, { tenantId: scope });
    if (r.ok) {
      const pendientes = Number(r.value.pendientes ?? 0);
      const noLeidos = Number(r.value.no_leidos ?? 0);
      if (pendientes > 0 || noLeidos > 0) {
        lines.push(`📥 Bandeja de redes: ${pendientes} pendiente(s) y ${noLeidos} no leído(s).`);
        actions.push({ label: `Respondé ${pendientes > 0 ? pendientes : noLeidos} mensaje(s) de la bandeja`, link: '/admin/social/inbox' });
      } else {
        lines.push('📥 Bandeja de redes: todo al día, sin mensajes pendientes.');
      }
    }
  }

  if (toolNames.has('leads_nuevos')) {
    const r = runHomeTool('leads_nuevos', { limit: 5 }, { tenantId: scope });
    if (r.ok) {
      const leads = asArray(r.value.leads);
      if (leads.length) {
        lines.push(`🧲 ${leads.length} lead(s) nuevo(s) en el CRM.`);
        actions.push({ label: 'Revisá los leads nuevos', link: '/admin/integrations/crm' });
      }
    }
  }

  if (!lines.length) {
    lines.push('✅ Todo en orden: no hay alertas ni pendientes destacados hoy.');
  }
  if (actions.length > MAX_ACTIONS) actions.length = MAX_ACTIONS;
  if (!actions.length) {
    actions.push({ label: 'Preguntale al asistente del home', link: '/admin/home' });
  }

  const { date } = homeBriefLocalParts(nowMs, homeBriefTimezone());
  return { date, generated_at: new Date(nowMs).toISOString(), lines, actions };
}

/**
 * @summary Devuelve el brief cacheado del día para un tenant (sin generar).
 */
export function getHomeBrief(tenantId: string, nowMs = Date.now()): HomeBrief | undefined {
  const { date } = homeBriefLocalParts(nowMs, homeBriefTimezone());
  const raw = getAppSetting(cacheKey(tenantId, date));
  if (!raw) return undefined;
  try {
    const brief = JSON.parse(raw) as HomeBrief;
    if (!Array.isArray(brief.lines) || !Array.isArray(brief.actions)) return undefined;
    return brief;
  } catch {
    return undefined;
  }
}

function storeHomeBrief(tenantId: string, brief: HomeBrief): void {
  setAppSetting(cacheKey(tenantId, brief.date), JSON.stringify(brief));
}

/**
 * @summary Fuerza la regeneración del brief de hoy (borra el cache del día y
 *   genera síncrono). Lo usa el botón "Regenerar brief" de la vista home.
 */
export function regenerateHomeBrief(tenantId: string, nowMs = Date.now()): HomeBrief {
  const { date } = homeBriefLocalParts(nowMs, homeBriefTimezone());
  setAppSetting(cacheKey(tenantId, date), '');
  const brief = generateHomeBrief(tenantId, nowMs);
  storeHomeBrief(tenantId, brief);
  return brief;
}

/**
 * @summary Tenants candidatos a recibir brief: los que tienen el flag
 *   `home_agentico` resuelto en ON (fila propia o global). Con override
 *   global ON entran todos los tenants de la tabla tenants (más 'default').
 */
export function homeBriefCandidateTenants(): string[] {
  const ids = new Set<string>();
  if (isHomeAgenticEnabled('default')) ids.add('default');
  const rows = db
    .prepare(`SELECT DISTINCT tenant_id FROM feature_overrides WHERE feature = ? AND enabled = 1 AND tenant_id <> ''`)
    .all(HOME_AGENTIC_FEATURE) as Array<{ tenant_id: string }>;
  for (const row of rows) {
    if (isHomeAgenticEnabled(row.tenant_id)) ids.add(row.tenant_id);
  }
  if (getFeatureOverride(HOME_AGENTIC_FEATURE) === true) {
    for (const t of listTenants()) ids.add(t.id);
  }
  return [...ids].sort();
}

/**
 * @summary Tick del brief: genera el brief del día para cada tenant candidato
 *   una sola vez (cache por día), solo si pasó la hora configurada.
 * @returns Lista de tenants para los que se generó brief en este tick.
 */
export function processDueHomeBriefs(nowMs = Date.now()): string[] {
  const settings = homeBriefSettings();
  if (!settings.enabled) return [];
  const timeZone = homeBriefTimezone();
  const { date, hour } = homeBriefLocalParts(nowMs, timeZone);
  if (hour < settings.hour) return [];
  const generated: string[] = [];
  for (const tenantId of homeBriefCandidateTenants()) {
    if (getAppSetting(cacheKey(tenantId, date))) continue;
    try {
      storeHomeBrief(tenantId, generateHomeBrief(tenantId, nowMs));
      generated.push(tenantId);
    } catch (err) {
      logger.error(`[home-brief] No se pudo generar el brief de ${tenantId}:`, err);
    }
  }
  return generated;
}
