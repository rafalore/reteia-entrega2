// Servicio de la capa CRM genérica vía MCP: prueba de conexión, propuesta de
// mapeo, lectura de muestra y sincronización acotada (push de leads + pull opcional).
// Todo queda detrás del feature flag 'crm_generic_mcp' y de un mapeo confirmado
// por un humano: sin flag o sin confirmación, no se ejecuta nada.
import { createHash } from 'crypto';
import {
  mcpInitialize,
  mcpListTools,
  mcpCallTool,
  type McpClientConfig,
  type McpToolInfo,
} from '../mcp/client';
import { getFeatureOverride } from '../db';
import type { TenantContext } from '../tenant';
import type { CanonicalLead } from './canonical';
import {
  proposeMapping,
  isMappingConfirmed,
  mapLeadToRemotePayload,
  type ConfirmedMapping,
  type MappingProposal,
} from './matching';
import * as store from './store';
import type { CrmMcpConnector } from './store';

export const CRM_GENERIC_FEATURE = 'crm_generic_mcp';
export const MAX_SYNC_ATTEMPTS = 5;
const BASE_RETRY_SECONDS = 30;

// ---------------------------------------------------------------------------
// Feature flag (scope por tenant; owner cae en 'default')
// ---------------------------------------------------------------------------

export function isCrmGenericEnabled(ctx: TenantContext): boolean {
  const tenantId = ctx.tenantId || 'default';
  return getFeatureOverride(CRM_GENERIC_FEATURE, tenantId) === true;
}

// ---------------------------------------------------------------------------
// Config del cliente MCP a partir de un conector guardado
// ---------------------------------------------------------------------------

export function buildClientConfig(connector: CrmMcpConnector): McpClientConfig {
  const token = store.connectorPlainToken(connector);
  const cfg: McpClientConfig = {
    baseUrl: connector.base_url || '',
    apiKey: token,
    clientId: `crm-${connector.id}`,
    timeoutMs: 30000,
    useXApiKey: connector.auth_type === 'x-api-key',
    toolCallBody: connector.tool_call_body,
  };
  if (connector.tool_call_path) cfg.toolCallPath = connector.tool_call_path;
  return cfg;
}

function assertSupported(connector: CrmMcpConnector): void {
  if (connector.transport !== 'http') {
    throw new Error(
      `Transporte "${connector.transport}" aún no soportado por el cliente MCP del panel (solo HTTP por ahora).`
    );
  }
  if (!connector.base_url) throw new Error('Falta la URL base del conector.');
}

// ---------------------------------------------------------------------------
// Prueba de conexión: initialize + tools/list
// ---------------------------------------------------------------------------

export interface TestConnectionOutcome {
  ok: boolean;
  protocolVersion?: string;
  toolsCount?: number;
  promptsCount?: number;
  resourcesCount?: number;
  toolsPreview?: string[];
  error?: string;
}

export async function testConnectorConnection(
  ctx: TenantContext,
  connectorId: number
): Promise<TestConnectionOutcome> {
  const connector = store.getConnector(ctx, connectorId);
  if (!connector) return { ok: false, error: 'Conector no encontrado.' };
  try {
    assertSupported(connector);
    const cfg = buildClientConfig(connector);
    const init = await mcpInitialize(cfg);
    if (!init.ok) {
      store.setConnectorTestResult(ctx, connectorId, { status: 'error', lastError: init.error });
      return { ok: false, error: init.error };
    }
    const listed = await mcpListTools(cfg);
    if (!listed.ok) {
      store.setConnectorTestResult(ctx, connectorId, { status: 'error', lastError: listed.error });
      return { ok: false, error: listed.error };
    }
    const tools = listed.result.tools || [];
    const caps = init.result.capabilities ?? {};
    const countCap = (key: string): number => {
      const v = caps[key];
      return v && typeof v === 'object' ? Object.keys(v as Record<string, unknown>).length : 0;
    };
    const summary = JSON.stringify({
      tools: tools.length,
      prompts: countCap('prompts'),
      resources: countCap('resources'),
    });
    store.setConnectorTestResult(ctx, connectorId, {
      status: 'connected',
      lastError: null,
      protocolVersion: init.result.protocolVersion,
      toolsSummary: summary,
    });
    return {
      ok: true,
      protocolVersion: init.result.protocolVersion,
      toolsCount: tools.length,
      promptsCount: countCap('prompts'),
      resourcesCount: countCap('resources'),
      toolsPreview: tools.slice(0, 8).map((t) => t.name),
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    store.setConnectorTestResult(ctx, connectorId, { status: 'error', lastError: message });
    return { ok: false, error: message };
  }
}

// ---------------------------------------------------------------------------
// Propuesta y confirmación de mapeo
// ---------------------------------------------------------------------------

function fetchToolsForMapping(connector: CrmMcpConnector): Promise<McpToolInfo[]> {
  assertSupported(connector);
  const cfg = buildClientConfig(connector);
  return mcpListTools(cfg).then((r) => {
    if (!r.ok) throw new Error(r.error);
    return r.result.tools || [];
  });
}

export async function generateMappingProposal(ctx: TenantContext, connectorId: number): Promise<MappingProposal> {
  const connector = store.getConnector(ctx, connectorId);
  if (!connector) throw new Error('Conector no encontrado.');
  const tools = await fetchToolsForMapping(connector);
  const proposal = proposeMapping(tools);
  store.saveMappingProposal(ctx, connectorId, JSON.stringify(proposal));
  return proposal;
}

export function getMapping(connector: CrmMcpConnector): MappingProposal | ConfirmedMapping | null {
  if (!connector.mapping_json) return null;
  try {
    return JSON.parse(connector.mapping_json) as MappingProposal | ConfirmedMapping;
  } catch {
    return null;
  }
}

/** Guarda un mapeo editado a mano y lo marca confirmado (sello humano). */
export function confirmMapping(ctx: TenantContext, connectorId: number, mapping: MappingProposal): ConfirmedMapping {
  const confirmed: ConfirmedMapping = { ...mapping, confirmedAt: new Date().toISOString() };
  store.confirmMapping(ctx, connectorId, JSON.stringify(confirmed));
  return confirmed;
}

/** Ejecuta una lectura de muestra con la tool de lectura elegida (limit 1). */
export async function runSampleRead(
  ctx: TenantContext,
  connectorId: number
): Promise<{ ok: boolean; tool?: string; sample?: unknown; error?: string }> {
  const connector = store.getConnector(ctx, connectorId);
  if (!connector) return { ok: false, error: 'Conector no encontrado.' };
  const mapping = getMapping(connector);
  const leadEntity = mapping?.entities.find((e) => e.entity === 'lead');
  const readTool = leadEntity?.readTool;
  if (!readTool) return { ok: false, error: 'No hay tool de lectura elegida para la entidad Lead.' };
  try {
    assertSupported(connector);
    const res = await mcpCallTool(buildClientConfig(connector), readTool, { limit: 1 });
    if (!res.ok) return { ok: false, error: res.error };
    return { ok: true, tool: readTool, sample: res.result };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

// ---------------------------------------------------------------------------
// Push de leads calificados (idempotente, con reintentos)
// ---------------------------------------------------------------------------

/** Hash estable tenant + conector + id de lead: la misma entrega nunca se duplica. */
export function leadIdempotencyKey(ctx: TenantContext, connectorId: number, leadId: string): string {
  const tenantId = ctx.tenantId || 'default';
  return createHash('sha256').update(`${tenantId}|${connectorId}|${leadId}`).digest('hex');
}

/**
 * Encola un lead calificado para push. Devuelve false si ya estaba encolado (idempotente).
 *
 * opts.externalId (opcional): idempotency key sobre un id externo acordado con
 * el otro sistema, con formato "<source>:<uuid>" (p. ej. "sgchat:<uuid>"). Si
 * no viene, se usa lead.id como antes (backward-compatible).
 */
export function enqueueQualifiedLead(
  ctx: TenantContext,
  connectorId: number,
  lead: CanonicalLead,
  opts?: { externalId?: string }
): { inserted: boolean; idempotencyKey: string } {
  const leadId = opts?.externalId ?? lead.id;
  const key = leadIdempotencyKey(ctx, connectorId, leadId);
  const res = store.enqueueItem(ctx, {
    connectorId,
    direction: 'push',
    entity: 'lead',
    idempotencyKey: key,
    payload: lead as unknown as Record<string, unknown>,
  });
  return { inserted: res.inserted, idempotencyKey: key };
}

function nextRetryIso(attempts: number): string {
  const seconds = BASE_RETRY_SECONDS * Math.pow(2, Math.max(0, attempts - 1));
  return new Date(Date.now() + seconds * 1000).toISOString();
}

/** Ejecuta un ítem de la cola: traduce el lead con el mapeo confirmado y llama la tool de escritura. */
export async function executeQueueItem(ctx: TenantContext, itemId: number): Promise<'done' | 'retry' | 'error' | 'skipped'> {
  const row = store.getQueueItemById(ctx, itemId);
  if (!row) return 'skipped';
  if (row.status !== 'pending') return 'skipped';
  const connector = store.getConnector(ctx, row.connector_id);
  if (!connector || !connector.enabled) return 'skipped';
  if (!isCrmGenericEnabled(ctx) || connector.mapping_status !== 'confirmed') return 'skipped';

  const mapping = getMapping(connector);
  if (!mapping || !isMappingConfirmed(mapping)) return 'skipped';
  const leadEntity = mapping.entities.find((e) => e.entity === 'lead');
  if (!leadEntity?.writeTool) {
    store.markQueueError(row.id, row.attempts, 'El mapeo confirmado no tiene tool de escritura para Lead.');
    return 'error';
  }

  const lead = JSON.parse(row.payload || '{}') as CanonicalLead;
  const payload = mapLeadToRemotePayload(mapping, lead);
  try {
    assertSupported(connector);
    const res = await mcpCallTool(buildClientConfig(connector), leadEntity.writeTool, payload);
    if (res.ok) {
      store.markQueueDone(row.id);
      return 'done';
    }
    const attempts = row.attempts + 1;
    if (attempts >= MAX_SYNC_ATTEMPTS) {
      store.markQueueError(row.id, attempts, res.error);
      return 'error';
    }
    store.markQueueRetry(row.id, attempts, res.error, nextRetryIso(attempts));
    return 'retry';
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const attempts = row.attempts + 1;
    if (attempts >= MAX_SYNC_ATTEMPTS) {
      store.markQueueError(row.id, attempts, message);
      return 'error';
    }
    store.markQueueRetry(row.id, attempts, message, nextRetryIso(attempts));
    return 'retry';
  }
}

/** Procesa los ítems pendientes del tenant (botón "Sincronizar ahora"). */
export async function processQueue(ctx: TenantContext, limit = 20): Promise<{ done: number; retry: number; error: number; skipped: number }> {
  const counts = { done: 0, retry: 0, error: 0, skipped: 0 };
  const items = store.pendingQueueItems(ctx, limit);
  for (const item of items) {
    const outcome = await executeQueueItem(ctx, item.id);
    counts[outcome] += 1;
  }
  return counts;
}

// ---------------------------------------------------------------------------
// Pull opcional (OFF por default): lee estados remotos y guarda snapshot
// ---------------------------------------------------------------------------

export async function pullRemoteStates(
  ctx: TenantContext,
  connectorId: number
): Promise<{ ok: boolean; pulled?: number; error?: string }> {
  const connector = store.getConnector(ctx, connectorId);
  if (!connector) return { ok: false, error: 'Conector no encontrado.' };
  if (!isCrmGenericEnabled(ctx) || !connector.enabled || connector.mapping_status !== 'confirmed') {
    return { ok: false, error: 'Sync no habilitado: revisá el feature flag, el conector y el mapeo confirmado.' };
  }
  const mapping = getMapping(connector);
  const oppEntity = mapping?.entities.find((e) => e.entity === 'oportunidad');
  const readTool = oppEntity?.readTool ?? mapping?.entities.find((e) => e.entity === 'lead')?.readTool;
  if (!readTool) return { ok: false, error: 'No hay tool de lectura elegida en el mapeo.' };
  try {
    assertSupported(connector);
    const res = await mcpCallTool(buildClientConfig(connector), readTool, { limit: 50 });
    if (!res.ok) return { ok: false, error: res.error };
    const snapshot = {
      tool: readTool,
      at: new Date().toISOString(),
      data: res.result,
    };
    store.enqueueItem(ctx, {
      connectorId,
      direction: 'pull',
      entity: oppEntity?.readTool ? 'oportunidad' : 'lead',
      idempotencyKey: createHash('sha256').update(`pull|${connectorId}|${snapshot.at}`).digest('hex'),
      payload: snapshot,
    });
    store.markPullDone(ctx, connectorId);
    const data = res.result as { items?: unknown[]; results?: unknown[] };
    const pulled = Array.isArray(data?.items) ? data.items.length : Array.isArray(data?.results) ? data.results.length : 1;
    return { ok: true, pulled };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
