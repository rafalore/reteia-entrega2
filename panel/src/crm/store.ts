// CRUD de conectores CRM genéricos vía MCP y de su cola de sincronización.
// Aislamiento por tenant fail-closed vía helpers de tenant.ts; el token de auth
// se guarda cifrado con el vault del panel (AES-256-GCM en src/crypto.ts).
import { randomBytes, timingSafeEqual } from 'crypto';
import { db } from '../db';
import {
  dbAllTenant,
  dbGetTenant,
  dbRunTenant,
  tenantIdForInsert,
  type TenantContext,
} from '../tenant';
import { encryptSecret, decryptSecret } from '../crypto';

export type CrmTransport = 'http' | 'stdio' | 'sse';
export type CrmAuthType = 'none' | 'bearer' | 'x-api-key';
export type CrmToolCallBody = 'jsonrpc' | 'args-only' | 'arguments-only';
export type CrmConnectorStatus = 'pending' | 'connected' | 'error';
export type CrmMappingStatus = 'none' | 'proposed' | 'confirmed';

export interface CrmMcpConnector {
  id: number;
  tenant_id: string;
  name: string;
  transport: CrmTransport;
  base_url: string | null;
  auth_type: CrmAuthType;
  auth_token_encrypted: string | null;
  tool_call_path: string | null;
  tool_call_body: CrmToolCallBody;
  enabled: number;
  status: CrmConnectorStatus;
  last_error: string | null;
  protocol_version: string | null;
  tools_summary: string | null;
  mapping_status: CrmMappingStatus;
  mapping_json: string | null;
  push_enabled: number;
  pull_enabled: number;
  pull_interval_min: number;
  last_pull_at: string | null;
  last_tested_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CrmSyncQueueItem {
  id: number;
  tenant_id: string;
  connector_id: number;
  direction: 'push' | 'pull';
  entity: string;
  idempotency_key: string;
  payload: string;
  status: 'pending' | 'done' | 'error';
  attempts: number;
  next_retry_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

export interface ConnectorInput {
  name: string;
  transport: CrmTransport;
  baseUrl: string;
  authType: CrmAuthType;
  authToken: string; // en claro; se cifra al guardar
  toolCallPath?: string;
  toolCallBody: CrmToolCallBody;
}

// ---------------------------------------------------------------------------
// Conectores
// ---------------------------------------------------------------------------

export function listConnectors(ctx: TenantContext): CrmMcpConnector[] {
  return dbAllTenant(db, ctx, 'SELECT * FROM crm_mcp_connectors ORDER BY created_at DESC') as CrmMcpConnector[];
}

export function getConnector(ctx: TenantContext, id: number): CrmMcpConnector | undefined {
  return dbGetTenant<CrmMcpConnector>(db, ctx, 'SELECT * FROM crm_mcp_connectors WHERE id = ?', [id]);
}

/** Devuelve el conector solo si existe; null si no existe en absoluto. */
export function connectorExistsAnyTenant(id: number): boolean {
  return !!db.prepare('SELECT 1 FROM crm_mcp_connectors WHERE id = ?').get(id);
}

export function createConnector(ctx: TenantContext, input: ConnectorInput): number {
  const tid = tenantIdForInsert(ctx);
  const res = db
    .prepare(
      `INSERT INTO crm_mcp_connectors
        (tenant_id, name, transport, base_url, auth_type, auth_token_encrypted, tool_call_path, tool_call_body)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      tid,
      input.name,
      input.transport,
      input.baseUrl || null,
      input.authType,
      input.authToken ? encryptSecret(input.authToken) : null,
      input.toolCallPath || null,
      input.toolCallBody
    );
  return Number(res.lastInsertRowid);
}

export function updateConnector(ctx: TenantContext, id: number, input: ConnectorInput): void {
  dbRunTenant(
    db,
    ctx,
    `UPDATE crm_mcp_connectors SET
       name = ?, transport = ?, base_url = ?, auth_type = ?,
       auth_token_encrypted = ?, tool_call_path = ?, tool_call_body = ?,
       status = 'pending', mapping_status = 'none', mapping_json = NULL,
       push_enabled = 0, pull_enabled = 0, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [
      input.name,
      input.transport,
      input.baseUrl || null,
      input.authType,
      input.authToken ? encryptSecret(input.authToken) : null,
      input.toolCallPath || null,
      input.toolCallBody,
      id,
    ]
  );
}

export function deleteConnector(ctx: TenantContext, id: number): void {
  dbRunTenant(db, ctx, 'DELETE FROM crm_mcp_connectors WHERE id = ?', [id]);
}

export function setConnectorEnabled(ctx: TenantContext, id: number, enabled: boolean): void {
  dbRunTenant(db, ctx, 'UPDATE crm_mcp_connectors SET enabled = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [enabled ? 1 : 0, id]);
}

export function setConnectorTestResult(
  ctx: TenantContext,
  id: number,
  result: { status: CrmConnectorStatus; lastError?: string | null; protocolVersion?: string | null; toolsSummary?: string | null }
): void {
  dbRunTenant(
    db,
    ctx,
    `UPDATE crm_mcp_connectors SET
       status = ?, last_error = ?, protocol_version = ?, tools_summary = ?,
       last_tested_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [result.status, result.lastError ?? null, result.protocolVersion ?? null, result.toolsSummary ?? null, id]
  );
}

export function saveMappingProposal(ctx: TenantContext, id: number, mappingJson: string): void {
  dbRunTenant(
    db,
    ctx,
    `UPDATE crm_mcp_connectors SET mapping_json = ?, mapping_status = 'proposed', updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    [mappingJson, id]
  );
}

export function confirmMapping(ctx: TenantContext, id: number, mappingJson: string): void {
  dbRunTenant(
    db,
    ctx,
    `UPDATE crm_mcp_connectors SET mapping_json = ?, mapping_status = 'confirmed', updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    [mappingJson, id]
  );
}

export function setSyncFlags(
  ctx: TenantContext,
  id: number,
  flags: { pushEnabled?: boolean; pullEnabled?: boolean; pullIntervalMin?: number }
): void {
  const cur = getConnector(ctx, id);
  if (!cur) return;
  dbRunTenant(
    db,
    ctx,
    `UPDATE crm_mcp_connectors SET
       push_enabled = ?, pull_enabled = ?, pull_interval_min = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [
      flags.pushEnabled === undefined ? cur.push_enabled : flags.pushEnabled ? 1 : 0,
      flags.pullEnabled === undefined ? cur.pull_enabled : flags.pullEnabled ? 1 : 0,
      flags.pullIntervalMin === undefined ? cur.pull_interval_min : flags.pullIntervalMin,
      id,
    ]
  );
}

export function markPullDone(ctx: TenantContext, id: number): void {
  dbRunTenant(db, ctx, 'UPDATE crm_mcp_connectors SET last_pull_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [id]);
}

/** Token de auth en claro (descifrado). Vacío si no hay. */
export function connectorPlainToken(connector: CrmMcpConnector): string {
  if (!connector.auth_token_encrypted) return '';
  try {
    return decryptSecret(connector.auth_token_encrypted) ?? '';
  } catch {
    return '';
  }
}

// ---------------------------------------------------------------------------
// Cola de sincronización
// ---------------------------------------------------------------------------

export function enqueueItem(
  ctx: TenantContext,
  item: {
    connectorId: number;
    direction: 'push' | 'pull';
    entity?: string;
    idempotencyKey: string;
    payload: Record<string, unknown>;
  }
): { inserted: boolean; id: number | null } {
  const tid = tenantIdForInsert(ctx);
  try {
    const res = db
      .prepare(
        `INSERT INTO crm_sync_queue (tenant_id, connector_id, direction, entity, idempotency_key, payload)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(tid, item.connectorId, item.direction, item.entity ?? 'lead', item.idempotencyKey, JSON.stringify(item.payload));
    return { inserted: true, id: Number(res.lastInsertRowid) };
  } catch {
    // UNIQUE(tenant_id, idempotency_key): ya encolado, idempotente por diseño.
    return { inserted: false, id: null };
  }
}

export function listQueue(ctx: TenantContext, connectorId: number, limit = 50): CrmSyncQueueItem[] {
  return dbAllTenant(
    db,
    ctx,
    'SELECT * FROM crm_sync_queue WHERE connector_id = ? ORDER BY created_at DESC LIMIT ?',
    [connectorId, limit]
  ) as CrmSyncQueueItem[];
}

export function getQueueItemById(ctx: TenantContext, id: number): CrmSyncQueueItem | undefined {
  return dbGetTenant<CrmSyncQueueItem>(db, ctx, 'SELECT * FROM crm_sync_queue WHERE id = ?', [id]);
}

export function pendingQueueItems(ctx: TenantContext, limit = 20): CrmSyncQueueItem[] {
  return dbAllTenant(
    db,
    ctx,
    `SELECT * FROM crm_sync_queue
     WHERE status = 'pending' AND (next_retry_at IS NULL OR next_retry_at <= CURRENT_TIMESTAMP)
     ORDER BY created_at ASC LIMIT ?`,
    [limit]
  ) as CrmSyncQueueItem[];
}

export function markQueueDone(id: number): void {
  db.prepare(`UPDATE crm_sync_queue SET status = 'done', last_error = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(id);
}

export function markQueueRetry(id: number, attempts: number, lastError: string, nextRetryAt: string): void {
  db.prepare(`UPDATE crm_sync_queue SET attempts = ?, last_error = ?, next_retry_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(
    attempts,
    lastError,
    nextRetryAt,
    id
  );
}

export function markQueueError(id: number, attempts: number, lastError: string): void {
  db.prepare(`UPDATE crm_sync_queue SET status = 'error', attempts = ?, last_error = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(
    attempts,
    lastError,
    id
  );
}

// ---------------------------------------------------------------------------
// Vinculación de clientes (linkage triple)
//
// Contrato countersignado con Odoo (fuente de verdad): la clave cross-sistema
// de cliente es ispcube_id (entero, owned por Odoo/ISPCube). Reteia solo
// referencia los ids que ya existen del lado Odoo/SgChat; NUNCA escribe
// identidad de clientes en Odoo (read-only mirror de ISPCube).
// ---------------------------------------------------------------------------

export interface CrmClientLinkage {
  id: number;
  tenant_id: string;
  sgchat_conversation_id: string | null;
  ispcube_id: number | null;
  display_label: string | null;
  created_at: string;
  updated_at: string;
}

export interface ClientLinkageInput {
  sgchatConversationId?: string;
  ispcubeId?: number | null;
  displayLabel?: string;
}

/** Normaliza y valida el input; lanza Error con mensaje en español si falla. */
function validateLinkageInput(input: ClientLinkageInput): {
  sgchat: string | null;
  ispcube: number | null;
  label: string | null;
} {
  const sgchat = (input.sgchatConversationId ?? '').trim() || null;
  const rawIspcube = input.ispcubeId;
  const ispcube = rawIspcube === null || rawIspcube === undefined ? null : Number(rawIspcube);
  if (ispcube !== null) {
    if (!Number.isInteger(ispcube) || ispcube <= 0) {
      throw new Error('El ID de ISPCube tiene que ser un entero positivo.');
    }
  }
  if (!sgchat && ispcube === null) {
    throw new Error('Tiene que estar presente al menos uno de los dos IDs (conversación de SgChat o ISPCube).');
  }
  const label = (input.displayLabel ?? '').trim() || null;
  return { sgchat, ispcube, label };
}

export function listClientLinkages(ctx: TenantContext): CrmClientLinkage[] {
  return dbAllTenant(
    db,
    ctx,
    `SELECT * FROM crm_client_linkage ORDER BY COALESCE(display_label, '') COLLATE NOCASE, id DESC`
  ) as CrmClientLinkage[];
}

export function getClientLinkage(ctx: TenantContext, id: number): CrmClientLinkage | undefined {
  return dbGetTenant<CrmClientLinkage>(db, ctx, 'SELECT * FROM crm_client_linkage WHERE id = ?', [id]);
}

export function createClientLinkage(ctx: TenantContext, input: ClientLinkageInput): number {
  const { sgchat, ispcube, label } = validateLinkageInput(input);
  const tid = tenantIdForInsert(ctx);
  const res = db
    .prepare(
      `INSERT INTO crm_client_linkage (tenant_id, sgchat_conversation_id, ispcube_id, display_label)
       VALUES (?, ?, ?, ?)`
    )
    .run(tid, sgchat, ispcube, label);
  return Number(res.lastInsertRowid);
}

export function updateClientLinkage(ctx: TenantContext, id: number, input: ClientLinkageInput): void {
  const { sgchat, ispcube, label } = validateLinkageInput(input);
  dbRunTenant(
    db,
    ctx,
    `UPDATE crm_client_linkage SET
       sgchat_conversation_id = ?, ispcube_id = ?, display_label = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [sgchat, ispcube, label, id]
  );
}

export function deleteClientLinkage(ctx: TenantContext, id: number): void {
  dbRunTenant(db, ctx, 'DELETE FROM crm_client_linkage WHERE id = ?', [id]);
}

/**
 * Upsert de vinculación para el ingest M2M: si ya existe una fila del tenant
 * con la misma conversación de SgChat, la actualiza; si no, la crea. La
 * conversación es la clave natural (índice único parcial); sin conversación,
 * siempre crea (no hay clave natural alternativa).
 */
export function upsertClientLinkage(ctx: TenantContext, input: ClientLinkageInput): number {
  const { sgchat, ispcube, label } = validateLinkageInput(input);
  const existing = sgchat
    ? dbGetTenant<CrmClientLinkage>(db, ctx, 'SELECT * FROM crm_client_linkage WHERE sgchat_conversation_id = ?', [sgchat])
    : undefined;
  if (existing) {
    dbRunTenant(
      db,
      ctx,
      `UPDATE crm_client_linkage SET
         sgchat_conversation_id = ?, ispcube_id = ?, display_label = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [sgchat, ispcube, label, existing.id]
    );
    return existing.id;
  }
  try {
    return createClientLinkage(ctx, input);
  } catch (err) {
    // Carrera con otra escritura sobre el índice único parcial: reintenta como update.
    if (sgchat) {
      const raced = dbGetTenant<CrmClientLinkage>(db, ctx, 'SELECT * FROM crm_client_linkage WHERE sgchat_conversation_id = ?', [sgchat]);
      if (raced) {
        dbRunTenant(
          db,
          ctx,
          `UPDATE crm_client_linkage SET
             sgchat_conversation_id = ?, ispcube_id = ?, display_label = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`,
          [sgchat, ispcube, label, raced.id]
        );
        return raced.id;
      }
    }
    throw err;
  }
}

/**
 * Conector por defecto para el ingest M2M cuando el payload no trae
 * connector_id: el activo con mapeo confirmado más reciente del tenant.
 */
export function getDefaultIngestConnector(ctx: TenantContext): CrmMcpConnector | undefined {
  return dbGetTenant<CrmMcpConnector>(
    db,
    ctx,
    `SELECT * FROM crm_mcp_connectors
     WHERE enabled = 1 AND mapping_status = 'confirmed'
     ORDER BY updated_at DESC LIMIT 1`
  );
}

// ---------------------------------------------------------------------------
// API keys del ingest M2M (machine-to-machine, sin sesión)
//
// Patrón híbrido: como los conectores MCP, el valor se guarda CIFRADO
// (encryptSecret) y scoping por tenant; como src/api-keys.ts, el plaintext se
// revela UNA sola vez al generar y la verificación compara en tiempo
// constante. Una sola key activa por tenant (índice único parcial).
// ---------------------------------------------------------------------------

export interface CrmIngestApiKey {
  id: number;
  tenant_id: string;
  name: string;
  key_encrypted: string;
  is_active: number;
  last_used_at: string | null;
  created_by: number | null;
  created_at: string;
  updated_at: string;
}

/** Genera el plaintext de una key nueva (prefijo rl_ = Reteia Leads). */
export function generateIngestApiKeyPlaintext(): string {
  return `rl_${randomBytes(32).toString('hex')}`;
}

export function createIngestApiKey(ctx: TenantContext, plaintext: string, createdBy?: number): number {
  const tid = tenantIdForInsert(ctx);
  const res = db
    .prepare(
      `INSERT INTO crm_ingest_api_keys (tenant_id, name, key_encrypted, created_by)
       VALUES (?, 'M2M ingest', ?, ?)`
    )
    .run(tid, encryptSecret(plaintext), createdBy ?? null);
  return Number(res.lastInsertRowid);
}

export function getIngestApiKeyById(ctx: TenantContext, id: number): CrmIngestApiKey | undefined {
  return dbGetTenant<CrmIngestApiKey>(db, ctx, 'SELECT * FROM crm_ingest_api_keys WHERE id = ?', [id]);
}

/** La key activa del tenant (como mucho una por el índice único parcial). */
export function getActiveIngestApiKey(ctx: TenantContext): CrmIngestApiKey | undefined {
  return dbGetTenant<CrmIngestApiKey>(
    db,
    ctx,
    'SELECT * FROM crm_ingest_api_keys WHERE is_active = 1 ORDER BY created_at DESC LIMIT 1'
  );
}

/** Desactiva una key del tenant (revocación soft, queda el registro). */
export function revokeIngestApiKey(ctx: TenantContext, id: number): boolean {
  const res = dbRunTenant(
    db,
    ctx,
    'UPDATE crm_ingest_api_keys SET is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND is_active = 1',
    [id]
  );
  return res.changes > 0;
}

/** Desactiva todas las keys activas del tenant (regenerar). */
export function revokeAllActiveIngestApiKeys(ctx: TenantContext): void {
  dbRunTenant(
    db,
    ctx,
    'UPDATE crm_ingest_api_keys SET is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE is_active = 1'
  );
}

/** Valor en claro de una key guardada (descifrado). Vacío si no se puede. */
export function ingestKeyPlaintext(record: CrmIngestApiKey): string {
  try {
    return decryptSecret(record.key_encrypted) ?? '';
  } catch {
    return '';
  }
}

/**
 * Verifica un plaintext contra las keys activas (de cualquier tenant: la key
 * ES la credencial y determina el tenant). Compara en tiempo constante y, al
 * acertar, refresca last_used_at. Devuelve el registro o undefined.
 */
export function verifyIngestApiKey(plaintext: string): CrmIngestApiKey | undefined {
  if (!plaintext) return undefined;
  const candidates = db
    .prepare('SELECT * FROM crm_ingest_api_keys WHERE is_active = 1')
    .all() as CrmIngestApiKey[];
  for (const record of candidates) {
    const stored = ingestKeyPlaintext(record);
    const a = Buffer.from(stored.padEnd(plaintext.length));
    const b = Buffer.from(plaintext.padEnd(stored.length));
    if (a.length !== b.length || !timingSafeEqual(a, b)) continue;
    db.prepare('UPDATE crm_ingest_api_keys SET last_used_at = CURRENT_TIMESTAMP WHERE id = ?').run(record.id);
    return record;
  }
  return undefined;
}
