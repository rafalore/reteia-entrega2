/**
 * account-test.ts - Listado y test de conexión de cuentas sociales, reusable
 * entre la ruta admin (/admin/deploy/api/test-linkedin) y los tools MCP
 * accounts.list / accounts.test (slice S4 del workflow multi-tenant/MCP).
 *
 * Soporta el scoping de tenant del MCP server-to-server: cuando se pasa un
 * tenantId las queries se filtran fail-closed via tenant.ts; sin tenantId el
 * comportamiento es el legacy de owner (ve todas las cuentas).
 *
 * Copyright (C) 2024-2026 Reteia core team
 *
 * This file is part of the Reteia panel. Related files: tenant.ts, mcp/server.ts.
 * License: see the LICENSE file at the project root.
 */
import { db } from './db';
import { dbAllTenant, dbGetTenant, type TenantContext } from './tenant';
import { testLinkedInConnection } from './linkedin';
import { testThreadsConnection } from './threads';
import { testYouTubeConnection } from './youtube';
import { testGoogleBusinessConnection } from './google-business';
import { testMastodonConnection } from './mastodon';

/**
 * @summary Definición de una red social soportada para accounts.list/test.
 *
 * LinkedIn usa una sola tabla con account_type; las demás redes tienen su
 * tabla propia. labelColumn es la columna de nombre visible de la cuenta.
 */
export interface AccountNetworkDef {
  network: string;
  table: string;
  labelColumn: string;
  /** Solo LinkedIn: filtra la fila por account_type. */
  accountType?: string;
}

/**
 * @summary Redes soportadas por accounts.list (mismo universo que el registro
 * unificado de social-intel/accounts.ts). accounts.test cubre el subconjunto
 * con test real implementado; el resto devuelve "test no implementado".
 */
export const ACCOUNT_NETWORKS: AccountNetworkDef[] = [
  { network: 'linkedin_personal', table: 'linkedin_accounts', labelColumn: 'name', accountType: 'personal' },
  { network: 'linkedin_page', table: 'linkedin_accounts', labelColumn: 'name', accountType: 'page' },
  { network: 'linkedin_community', table: 'linkedin_accounts', labelColumn: 'name', accountType: 'community' },
  { network: 'twitter', table: 'twitter_accounts', labelColumn: 'name' },
  { network: 'facebook_page', table: 'facebook_accounts', labelColumn: 'name' },
  { network: 'instagram', table: 'instagram_accounts', labelColumn: 'name' },
  { network: 'bluesky', table: 'bluesky_accounts', labelColumn: 'handle' },
  { network: 'tiktok', table: 'tiktok_accounts', labelColumn: 'name' },
  { network: 'pinterest', table: 'pinterest_accounts', labelColumn: 'name' },
  { network: 'google_business', table: 'google_business_accounts', labelColumn: 'name' },
  { network: 'youtube', table: 'youtube_accounts', labelColumn: 'name' },
  { network: 'threads', table: 'threads_accounts', labelColumn: 'name' },
  { network: 'mastodon', table: 'mastodon_accounts', labelColumn: 'name' },
];

/** @summary Networks aceptadas como argumento `network` de accounts.test. */
export const ACCOUNT_NETWORK_VALUES: string[] = ACCOUNT_NETWORKS.map((d) => d.network);

/** @summary Shape del contrato §5.2 para una cuenta en accounts.list. */
export interface McpAccountSummary {
  id: number;
  network: string;
  label: string;
  status: 'valid' | 'expired';
  last_test_at: string | null;
}

/** @summary Shape del contrato §5.2 para el resultado de accounts.test. */
export interface McpAccountTestResult {
  ok: boolean;
  detail: string;
}

/**
 * @summary Resuelve el contexto de tenant para el MCP server-to-server.
 *
 * Con tenantId definido: filtro fail-closed sobre ese tenant (nunca ve otras
 * cuentas). Sin tenantId: owner legacy (isOwner = true, sin filtro), que es
 * el comportamiento previo a S4. Ver workflow §5.2 y env MCP_TENANT_ID.
 */
export function buildMcpTenantContext(tenantId?: string | null): TenantContext {
  if (tenantId) return { tenantId, partnerId: null, isOwner: false };
  return { tenantId: null, partnerId: null, isOwner: true };
}

/**
 * @summary Cache de la columna de "último test" por tabla.
 *
 * Ninguna tabla de cuentas tiene hoy last_test_at/last_verified_at, pero el
 * lookup por PRAGMA hace que el día que se agregue la columna se use sin
 * cambios de código.
 */
const lastTestColumnCache = new Map<string, string | null>();

function resolveLastTestColumn(table: string): string | null {
  const cached = lastTestColumnCache.get(table);
  if (cached !== undefined) return cached;
  const cols = (db.prepare(`PRAGMA table_info(${table})`).all() as any[]).map((c) => c.name);
  const col = cols.includes('last_test_at')
    ? 'last_test_at'
    : cols.includes('last_verified_at')
      ? 'last_verified_at'
      : null;
  lastTestColumnCache.set(table, col);
  return col;
}

/**
 * @summary Lista las cuentas sociales de todas las redes soportadas.
 *
 * Recorre ACCOUNT_NETWORKS y devuelve el shape del contrato §5.2. El status
 * se normaliza a valid|expired: 'active' → valid; 'expired' e 'inactive' →
 * expired (el contrato no tiene estado inactivo; se reporta como expired).
 *
 * @param ctx - Contexto de tenant (filtro fail-closed o owner legacy).
 * @returns Lista de cuentas con id, network, label, status y last_test_at.
 */
export function listSocialAccounts(ctx: TenantContext): McpAccountSummary[] {
  const out: McpAccountSummary[] = [];
  for (const def of ACCOUNT_NETWORKS) {
    const lastCol = resolveLastTestColumn(def.table);
    const params: (string | number)[] = [];
    let sql = `SELECT id, ${def.labelColumn} AS label, status, ${lastCol ?? 'NULL'} AS last_test_at FROM ${def.table}`;
    if (def.accountType) {
      sql += ' WHERE account_type = ?';
      params.push(def.accountType);
    }
    sql += ' ORDER BY id';
    const rows = dbAllTenant(db, ctx, sql, params) as any[];
    for (const row of rows) {
      out.push({
        id: row.id,
        network: def.network,
        label: row.label ?? '',
        status: row.status === 'active' ? 'valid' : 'expired',
        last_test_at: row.last_test_at ?? null,
      });
    }
  }
  return out;
}

/**
 * @summary Busca una cuenta por id (opcionalmente en una sola red) y dispara
 * el test de conexión real de esa red.
 *
 * Solo lectura desde la perspectiva de la base: no actualiza el status de la
 * cuenta (eso lo hace la ruta admin, que sí persiste el resultado). Las redes
 * sin test implementado devuelven { ok: false, detail: 'test no implementado
 * para <network>' } — nunca un 5xx por argumentos.
 *
 * @param ctx - Contexto de tenant (filtro fail-closed o owner legacy).
 * @param id - ID interno de la cuenta.
 * @param network - Red opcional para disambiguar ids repetidos entre tablas.
 * @returns Resultado del test, o null si la cuenta no existe/fuera del tenant.
 */
export async function testSocialAccount(
  ctx: TenantContext,
  id: number,
  network?: string,
): Promise<McpAccountTestResult | null> {
  const defs = network ? ACCOUNT_NETWORKS.filter((d) => d.network === network) : ACCOUNT_NETWORKS;
  for (const def of defs) {
    const params: (string | number)[] = [id];
    let sql = `SELECT * FROM ${def.table} WHERE id = ?`;
    if (def.accountType) {
      sql += ' AND account_type = ?';
      params.push(def.accountType);
    }
    const row = dbGetTenant(db, ctx, sql, params) as any;
    if (row) return runNetworkTest(def.network, row);
  }
  return null;
}

/**
 * @summary Dispara el test de conexión real según la red.
 *
 * Centraliza el dispatch para que la ruta admin y el tool MCP usen la misma
 * implementación (regla: no duplicar el test).
 */
async function runNetworkTest(network: string, account: any): Promise<McpAccountTestResult> {
  switch (network) {
    case 'linkedin_personal':
    case 'linkedin_page':
    case 'linkedin_community': {
      const r = await testLinkedInConnection(account.account_type, account);
      return { ok: r.success, detail: r.error ?? r.message };
    }
    case 'threads': {
      const r = await testThreadsConnection(account);
      return { ok: r.success, detail: r.error ?? r.message };
    }
    case 'youtube': {
      const r = await testYouTubeConnection(account);
      return { ok: r.success, detail: r.error ?? r.message };
    }
    case 'google_business': {
      const r = await testGoogleBusinessConnection(account);
      return { ok: r.success, detail: r.error ?? r.message };
    }
    case 'mastodon': {
      const r = await testMastodonConnection(account);
      return { ok: r.success, detail: r.error ?? r.message };
    }
    default:
      return { ok: false, detail: `test no implementado para ${network}` };
  }
}

/**
 * @summary Test de conexión de una cuenta LinkedIn por id, con persistencia.
 *
 * Extraído de la ruta /admin/deploy/api/test-linkedin para que la lógica del
 * test viva en un solo lugar. Actualiza el status de la cuenta según el
 * resultado (active/expired), como hacía la ruta original.
 *
 * @param id - ID interno de la cuenta LinkedIn.
 * @returns Resultado del test; found = false si la cuenta no existe.
 */
export async function testLinkedInAccountById(
  id: number,
): Promise<{ found: boolean; success: boolean; message: string; error?: string }> {
  const account = db.prepare('SELECT * FROM linkedin_accounts WHERE id = ?').get(id) as any;
  if (!account) {
    return { found: false, success: false, message: 'Cuenta no encontrada.' };
  }
  const result = await testLinkedInConnection(account.account_type, account);
  db.prepare('UPDATE linkedin_accounts SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
    .run(result.success ? 'active' : 'expired', id);
  return { found: true, success: result.success, message: result.message, error: result.error };
}
