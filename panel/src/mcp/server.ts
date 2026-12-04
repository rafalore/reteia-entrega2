import { Hono } from 'hono';
import { z } from 'zod';
import {
  db, getAllCampaigns, getSocialInboxItems, getSocialInboxItemById, updateSocialInboxItem, createSocialReply, updateSocialReplyStatus, getAccountCredentials, isSgChatAutoReplyEnabled, type PublicationChannel,
} from '../db';
import { generateContent } from '../llm';
import { getNetworkPerformance } from '../social-intel/engine';
import { sendManualInboxReply } from '../inbox';
import { guardCheckMcpTool } from '../guardrails';
import {
  ACCOUNT_NETWORK_VALUES,
  buildMcpTenantContext,
  listSocialAccounts,
  testSocialAccount,
} from '../account-test';
import type { TenantContext } from '../tenant';
import { getEntitlements, FREE_TIER_FLAGS } from '../entitlements';
import { getTenant } from '../tenants';
import { getCurrentTenantId } from '../tenant-scope';
import { logger } from '../logger';
import {
  readLastSnapshot,
  tenantEnableSchema,
  tenantSetPlanSchema,
  tenantSuspendSchema,
} from './tenant-actions';
import { computeToolManifestHash, scanToolMetadata, sha256Short, spotlightToolForLlm } from './tool-metadata-guard';
import { createStreamableHttpHandler, type ToolDispatchOutcome } from './streamable-http';
import { containsHoneyToken } from '../agentic/honey-token';
import { scanImperativeContent } from '../agentic/injection-scan';
import { isSemanticGuardEnabled, scanSemantic } from '../agentic/semantic-guard';
import { sanitizePublicErrorMessage } from '../error-sanitize';
import { runWithTenantScope } from '../tenant-scope';
import { parseIntent, propose, CoworkError } from '../cowork/engine';
import { selectSkill, loadCoworkSkills } from '../cowork/skills';

/** Co-Work skill whose allowed_mcp_tools authorize the tenant.* proposals (skills/tenant-admin/SKILL.md). */
const TENANT_SKILL = 'tenant-admin';
import '../cowork/actions';
import { RESOURCES, readResourceRows } from '../cowork/resources';
import { appendTrace } from '../cowork/store';
import { mediateWrite, MediationRefusedError } from '../cowork/legacy-trace';

/**
 * @summary Allowlist estricta para servidores MCP con scope tenant (server-to-server).
 *
 * Contrato con SgChat (mailbox MSG 20/23): un servidor MCP con MCP_TENANT_ID
 * configurado solo expone y solo ejecuta estos tools. get_account_credentials
 * (cleartext) y social_reply (write) quedan bloqueados para tenants; el owner
 * legacy (sin MCP_TENANT_ID) los conserva. Fail-closed: tool fuera de la
 * lista = 403.
 */
const TENANT_ALLOWLIST: readonly string[] = ['accounts.list', 'accounts.test', 'entitlements.get'];

const channelValues: [PublicationChannel, ...PublicationChannel[]] = [
  'blog',
  'linkedin_personal',
  'linkedin_page',
  'linkedin_community',
  'twitter',
  'facebook_page',
  'instagram',
  'bluesky',
  'tiktok',
  'pinterest',
  'google_business',
];

const socialNetworkValues: [string, ...string[]] = [
  'linkedin',
  'linkedin_personal',
  'linkedin_page',
  'linkedin_community',
  'twitter',
  'facebook_page',
  'instagram',
  'bluesky',
  'tiktok',
  'pinterest',
  'blog',
  'telegram',
  'youtube',
  'google_business',
  'threads',
  'mastodon',
  'whatsapp',
];

// CW-163: every tool argument schema is strict — unknown keys are rejected
// (defense-in-depth against argument smuggling into tool handlers).
const toolArgumentSchemas = {
  // GNORM CW7: the agent can only PROPOSE through MCP; approval happens in the panel (human session).
  'cowork.propose': z.object({
    intent: z.object({}).passthrough(),
    action: z.string().min(1).max(64),
    args: z.record(z.string(), z.unknown()),
  }).strict(),
  // GNORM CW9: policy decision for a legacy low-risk write (the panel middleware dispatches the same
  // function in-process). Pure: writes nothing; refuses any route outside a named low-risk class.
  'cowork.mediate_write': z.object({
    selected_ids: z.array(z.string().max(64)).max(100),
    current_view: z.string().max(512),
    human_intent: z.string().max(1024),
    constraints: z.record(z.string(), z.unknown()).default({}),
    method: z.enum(['POST', 'PUT', 'PATCH', 'DELETE']),
    route: z.string().min(1).max(512).regex(/^\//),
    payload: z.unknown().optional(),
  }).strict(),
  list_drafts: z.object({}).strict(),
  create_draft: z.object({
    title: z.string().min(1, 'El título es obligatorio'),
    content: z.string().min(1, 'El contenido es obligatorio'),
    content_type: z.enum(['post', 'article']),
    status: z.enum(['pending', 'approved', 'rejected', 'published']).optional(),
  }).strict(),
  schedule_post: z.object({
    draft_id: z.number().int().positive(),
    channel: z.enum(channelValues),
    scheduled_at: z.string().datetime(),
  }).strict(),
  get_metrics: z.object({
    days: z.number().int().positive().optional(),
  }).strict(),
  generate_content: z.object({
    prompt: z.string().min(1, 'El prompt es obligatorio'),
    system: z.string().optional(),
    temperature: z.number().optional(),
    maxTokens: z.number().int().positive().optional(),
  }).strict(),
  list_campaigns: z.object({
    status: z.enum(['active', 'paused', 'completed', 'archived']).optional(),
  }).strict(),
  get_publication_status: z.object({
    status: z.enum(['pending', 'success', 'error']).optional(),
    channel: z.enum(channelValues).optional(),
    since: z.string().datetime().optional(),
    limit: z.number().int().min(1).max(100).optional(),
  }).strict(),
  get_recent_analytics: z.object({
    days: z.number().int().positive().optional(),
  }).strict(),
  get_deploy_status: z.object({}).strict(),
  get_content_inventory: z.object({
    limit: z.number().int().min(1).max(100).optional(),
  }).strict(),
  list_published_content: z.object({
    since: z.string().datetime().optional(),
    limit: z.number().int().min(1).max(100).optional(),
  }).strict(),
  social_list_inbound: z.object({
    channel: z.enum(socialNetworkValues as [string, ...string[]]).optional(),
    status: z.enum(['unread', 'read', 'replied', 'archived', 'pending_approval', 'pending', 'auto']).optional(),
    since: z.string().datetime().optional(),
    limit: z.number().int().min(1).max(100).optional(),
  }).strict(),
  social_reply: z.object({
    platform: z.enum(socialNetworkValues as [string, ...string[]]),
    target_id: z.union([z.string(), z.number()]),
    text: z.string().min(1, 'El texto de la respuesta es obligatorio'),
    auto_approve: z.boolean().optional(),
  }).strict(),
  get_account_credentials: z.object({
    platform: z.string().optional(),
    account_id: z.number().int().positive().optional(),
  }).strict(),
  guard_check: z.object({
    prompt: z.string().min(1, 'El prompt es obligatorio'),
  }).strict(),
  'accounts.list': z.object({}).strict(),
  'accounts.test': z.object({
    id: z.number().int().positive(),
    network: z.enum(ACCOUNT_NETWORK_VALUES as [string, ...string[]]).optional(),
  }).strict(),
  'entitlements.get': z.object({
    tenant_ref: z.string().min(1).optional(),
  }).strict(),
  'tenant.enable': tenantEnableSchema,
  'tenant.set_plan': tenantSetPlanSchema,
  'tenant.suspend': tenantSuspendSchema,
};

export const toolNames = [
  'list_drafts',
  'create_draft',
  'schedule_post',
  'get_metrics',
  'generate_content',
  'list_campaigns',
  'get_publication_status',
  'get_recent_analytics',
  'get_deploy_status',
  'get_content_inventory',
  'list_published_content',
  'social_list_inbound',
  'social_reply',
  'get_account_credentials',
  'guard_check',
  'accounts.list',
  'accounts.test',
  'entitlements.get',
  'tenant.enable',
  'tenant.set_plan',
  'tenant.suspend',
  'cowork.propose',
  'cowork.mediate_write',
] as const;

type ToolName = (typeof toolNames)[number];

function buildToolsList(allowedTools?: string[]) {
  const all = [
    {
      name: 'list_drafts',
      description: 'Lista los 20 borradores más recientes con id, título, tipo de contenido y estado.',
      inputSchema: {
        type: 'object' as const,
        properties: {},
        required: [] as string[],
      },
    },
    {
      name: 'create_draft',
      description: 'Crea un borrador con título, contenido, tipo y estado.',
      inputSchema: {
        type: 'object' as const,
        properties: {
          title: { type: 'string', description: 'Título del borrador' },
          content: { type: 'string', description: 'Cuerpo del borrador' },
          content_type: { type: 'string', enum: ['post', 'article'] },
          status: { type: 'string', enum: ['pending', 'approved', 'rejected', 'published'] },
        },
        required: ['title', 'content', 'content_type'],
      },
    },
    {
      name: 'schedule_post',
      description: 'Agenda una publicación a partir de un borrador en un canal y fecha determinados.',
      inputSchema: {
        type: 'object' as const,
        properties: {
          draft_id: { type: 'number', description: 'ID del borrador' },
          channel: { type: 'string', enum: channelValues },
          scheduled_at: { type: 'string', format: 'date-time', description: 'Fecha/hora ISO de publicación' },
        },
        required: ['draft_id', 'channel', 'scheduled_at'],
      },
    },
    {
      name: 'get_metrics',
      description: 'Obtiene el resumen de rendimiento por red social de los últimos N días.',
      inputSchema: {
        type: 'object' as const,
        properties: {
          days: { type: 'number', description: 'Cantidad de días hacia atrás (default: 30)' },
        },
        required: [] as string[],
      },
    },
    {
      name: 'generate_content',
      description: 'Genera texto usando el proveedor LLM configurado en el panel.',
      inputSchema: {
        type: 'object' as const,
        properties: {
          prompt: { type: 'string', description: 'Prompt de usuario' },
          system: { type: 'string', description: 'Instrucciones de sistema opcionales' },
          temperature: { type: 'number', description: 'Temperatura de muestreo opcional' },
          maxTokens: { type: 'number', description: 'Máximo de tokens opcional' },
        },
        required: ['prompt'],
      },
    },
    {
      name: 'list_campaigns',
      description: 'Lista las campañas editoriales del panel.',
      inputSchema: {
        type: 'object' as const,
        properties: {
          status: { type: 'string', enum: ['active', 'paused', 'completed', 'archived'] },
        },
        required: [] as string[],
      },
    },
    {
      name: 'get_publication_status',
      description:
        'Lista publicaciones recientes con filtros opcionales de estado, canal y fecha. Devuelve id, canal, estado, fecha agendada, fecha publicada y título del borrador.',
      inputSchema: {
        type: 'object' as const,
        properties: {
          status: { type: 'string', enum: ['pending', 'success', 'error'], description: 'Estado de la publicación' },
          channel: { type: 'string', enum: channelValues, description: 'Canal de publicación' },
          since: { type: 'string', format: 'date-time', description: 'Fecha ISO mínima de creación' },
          limit: { type: 'number', description: 'Máximo de resultados (1-100, default 20)' },
        },
        required: [] as string[],
      },
    },
    {
      name: 'get_recent_analytics',
      description:
        'Resumen de KPIs y analytics de los últimos N días (default 30). Incluye rendimiento por canal, vistas del blog y totales de LinkedIn.',
      inputSchema: {
        type: 'object' as const,
        properties: {
          days: { type: 'number', description: 'Cantidad de días hacia atrás (default: 30)' },
        },
        required: [] as string[],
      },
    },
    {
      name: 'get_deploy_status',
      description:
        'Estado de los destinos de deploy configurados (comway.com.ar, comway.com.py). Nota: no existe tabla de histórico de deploys; devuelve los sitios configurados.',
      inputSchema: {
        type: 'object' as const,
        properties: {},
        required: [] as string[],
      },
    },
    {
      name: 'get_content_inventory',
      description:
        'Inventario reciente de activos de contenido: borradores, imágenes, videos, audio, composiciones y proyectos de video.',
      inputSchema: {
        type: 'object' as const,
        properties: {
          limit: { type: 'number', description: 'Máximo de resultados (1-100, default 20)' },
        },
        required: [] as string[],
      },
    },
    {
      name: 'list_published_content',
      description:
        'Lista contenido publicado exitosamente, deduplicado por borrador maestro. Devuelve el texto canónico (versión más extensa) y las redes donde se publicó, con variant_len de cada publicación. READ-only. Útil para ingestión incremental en RAG.',
      inputSchema: {
        type: 'object' as const,
        properties: {
          since: { type: 'string', format: 'date-time', description: 'Fecha ISO mínima de first_published_at (incremental)' },
          limit: { type: 'number', description: 'Máximo de resultados (1-100, default 50)' },
        },
        required: [] as string[],
      },
    },
    {
      name: 'social_list_inbound',
      description:
        'Lista mensajes entrantes de redes sociales (comentarios, menciones, DMs) filtrados por red, estado y fecha. Devuelve id, red, tipo, autor, texto, permalink y timestamp.',
      inputSchema: {
        type: 'object' as const,
        properties: {
          channel: { type: 'string', enum: socialNetworkValues, description: 'Red social' },
          status: { type: 'string', enum: ['unread', 'read', 'replied', 'archived', 'pending_approval', 'pending', 'auto'], description: 'Estado del mensaje' },
          since: { type: 'string', format: 'date-time', description: 'Fecha ISO mínima de recepción' },
          limit: { type: 'number', description: 'Máximo de resultados (1-100, default 20)' },
        },
        required: [] as string[],
      },
    },
    {
      name: 'social_reply',
      description:
        'Encola una respuesta a un mensaje entrante de red social. Por defecto queda pendiente de aprobación humana (HITL); no publica automáticamente.',
      inputSchema: {
        type: 'object' as const,
        properties: {
          platform: { type: 'string', enum: socialNetworkValues, description: 'Red social' },
          target_id: { type: 'string', description: 'ID interno o external_item_id del mensaje' },
          text: { type: 'string', description: 'Texto de la respuesta' },
          auto_approve: { type: 'boolean', description: 'Aprobar automáticamente (requiere configuración explícita; default false)' },
        },
        required: ['platform', 'target_id', 'text'],
      },
    },
    {
      name: 'get_account_credentials',
      description:
        'Exporta credenciales descifradas de cuentas sociales para importación segura por SgChat. Solo lectura; requiere habilitación explícita porque expone tokens.',
      inputSchema: {
        type: 'object' as const,
        properties: {
          platform: { type: 'string', description: 'Filtrar por plataforma (opcional)' },
          account_id: { type: 'number', description: 'Filtrar por ID interno de cuenta (opcional)' },
        },
        required: [] as string[],
      },
    },
    {
      name: 'guard_check',
      description:
        'Ejecuta la cascada de guardrails de seguridad sobre un prompt y devuelve el veredicto. OFF por defecto; habilitar solo cuando SgChat requiera validación explícita.',
      inputSchema: {
        type: 'object' as const,
        properties: {
          prompt: { type: 'string', description: 'Prompt de usuario a evaluar' },
        },
        required: ['prompt'] as string[],
      },
    },
    {
      name: 'accounts.list',
      description:
        'Lista las cuentas sociales conectadas de todas las redes soportadas (solo lectura). Devuelve id, network, label, status (valid|expired) y last_test_at. Scope: si el servidor MCP tiene tenant configurado (MCP_TENANT_ID), solo ve cuentas de ese tenant.',
      inputSchema: {
        type: 'object' as const,
        properties: {},
        required: [] as string[],
      },
    },
    {
      name: 'accounts.test',
      description:
        'Dispara el test real de conexión de una cuenta social (solo lectura; no publica ni modifica nada). Requiere el id de la cuenta (de accounts.list); network es opcional y disambigúa ids repetidos entre redes. Redes sin test implementado devuelven ok=false con el detalle. Scope: respeta el tenant configurado del servidor MCP.',
      inputSchema: {
        type: 'object' as const,
        properties: {
          id: { type: 'number', description: 'ID interno de la cuenta (según accounts.list)' },
          network: { type: 'string', enum: ACCOUNT_NETWORK_VALUES, description: 'Red social (opcional, para disambiguar)' },
        },
        required: ['id'],
      },
    },
    {
      name: 'entitlements.get',
      description:
        'Devuelve los entitlements del tenant del servidor MCP (shape firmado entitlements.get.v1: schema_version, tenant_id, status, plan, flags, partner_id, fetched_at). Solo lectura. Scope: sin argumentos resuelve siempre para el tenant configurado del servidor (MCP_TENANT_ID), nunca para otro tenant; con tenant_ref (solo scope owner) resuelve desde el registro local (tablas tenants + entitlement_snapshots).',
      inputSchema: {
        type: 'object' as const,
        properties: {
          tenant_ref: { type: 'string', description: 'Slug/id del tenant a consultar (opcional; solo scope owner)' },
        },
        required: [] as string[],
      },
    },
    {
      name: 'tenant.enable',
      description:
        'Propone (HITL, no escribe) activar o crear un tenant (scope owner; canal MCP inverso Odoo). Devuelve la propuesta AWAITING_HUMAN_APPROVAL con el diff exacto; un humano la aplica en el panel (Co-Work). Con tenant_ref reactiva ese tenant (404 si no existe); sin tenant_ref acuña un slug opaco único y lo crea. Persiste plan/flags en entitlement_snapshots (flags restringidos a las claves conocidas del bundle). Idempotente por idempotency_key.',
      inputSchema: {
        type: 'object' as const,
        properties: {
          idempotency_key: { type: 'string', description: 'Clave de idempotencia (replay = 409 con el resultado original)' },
          tenant_ref: { type: 'string', description: 'Slug/id del tenant a reactivar (opcional; sin él se crea uno nuevo)' },
          partner_id: { type: 'string', description: 'Partner comercial de Odoo (opcional)' },
          plan: { type: 'string', description: 'Plan comercial a persistir' },
          flags: { type: 'object', description: 'Overrides de flags conocidos del bundle (claves desconocidas se ignoran)' },
          effective_at: { type: 'string', description: 'Fecha efectiva ISO (opcional, informativo)' },
          reason: { type: 'string', description: 'Motivo comercial (opcional, informativo)' },
        },
        required: ['idempotency_key', 'plan'],
      },
    },
    {
      name: 'tenant.set_plan',
      description:
        'Propone (HITL, no escribe) cambiar el plan/flags de un tenant existente (scope owner; canal MCP inverso Odoo); un humano la aplica en el panel (Co-Work), conservando su status actual. Upsert del snapshot de entitlement_snapshots. 404 si el tenant no existe. Idempotente por idempotency_key.',
      inputSchema: {
        type: 'object' as const,
        properties: {
          idempotency_key: { type: 'string', description: 'Clave de idempotencia (replay = 409 con el resultado original)' },
          tenant_ref: { type: 'string', description: 'Slug/id del tenant' },
          plan: { type: 'string', description: 'Nuevo plan comercial' },
          flags: { type: 'object', description: 'Overrides de flags conocidos del bundle (claves desconocidas se ignoran)' },
          effective_at: { type: 'string', description: 'Fecha efectiva ISO (opcional, informativo)' },
          reason: { type: 'string', description: 'Motivo comercial (opcional, informativo)' },
        },
        required: ['idempotency_key', 'tenant_ref', 'plan'],
      },
    },
    {
      name: 'tenant.suspend',
      description:
        'Propone (HITL, no escribe) suspender un tenant (soft; scope owner; canal MCP inverso Odoo); un humano la aplica en el panel (Co-Work). reason "debt" marca suspended_debt; cualquier otro motivo, suspended_voluntary. Conserva plan/flags del último snapshot. PROHIBIDO suspender el tenant "default" (409). Idempotente por idempotency_key.',
      inputSchema: {
        type: 'object' as const,
        properties: {
          idempotency_key: { type: 'string', description: 'Clave de idempotencia (replay = 409 con el resultado original)' },
          tenant_ref: { type: 'string', description: 'Slug/id del tenant a suspender' },
          reason: { type: 'string', description: 'Motivo: "debt" (deuda) o cualquier otro (voluntario)' },
          effective_at: { type: 'string', description: 'Fecha efectiva ISO (opcional, informativo)' },
        },
        required: ['idempotency_key', 'tenant_ref', 'reason'],
      },
    },
    {
      name: 'cowork.propose',
      description:
        'Co-Work HITL: propone UNA accion tipada sobre los registros seleccionados. Devuelve la propuesta (AWAITING_HUMAN_APPROVAL) con el diff exacto valor actual -> propuesto; NO escribe nada. La aprobacion la da un humano en el panel (Co-Work), nunca por MCP. La accion debe estar permitida por la skill elegida segun current_view.',
      inputSchema: {
        type: 'object' as const,
        properties: {
          intent: { type: 'object', description: '{selected_ids: string[], current_view: string, human_intent: string, constraints?: object}' },
          action: { type: 'string', description: 'Accion tipada, ej. campaign.update / campaign.delete' },
          args: { type: 'object', description: 'Argumentos tipados de la accion' },
        },
        required: ['intent', 'action', 'args'],
      },
    },
    {
      name: 'cowork.mediate_write',
      description:
        'Co-Work politica de escritura legacy: clasifica una escritura del panel (method + route) y devuelve la decision {decision: mediated, class, risk: low, skill: legacy-write-policy} con el payload redactado. Solo acepta rutas de una clase de bajo riesgo con nombre; cualquier otra ruta se rechaza (requiere aprobacion humana del diff exacto). No escribe nada.',
      inputSchema: {
        type: 'object' as const,
        properties: {
          selected_ids: { type: 'array', items: { type: 'string' }, description: 'IDs seleccionados en la vista' },
          current_view: { type: 'string', description: 'Vista actual del panel' },
          human_intent: { type: 'string', description: 'Intencion humana, ej. "POST /admin/campaigns"' },
          constraints: { type: 'object', description: 'Restricciones (opcional)' },
          method: { type: 'string', enum: ['POST', 'PUT', 'PATCH', 'DELETE'], description: 'Metodo HTTP' },
          route: { type: 'string', description: 'Ruta concreta, ej. /admin/campaigns' },
          payload: { type: 'object', description: 'Cuerpo de la solicitud (se redacta)' },
        },
        required: ['selected_ids', 'current_view', 'human_intent', 'method', 'route'],
      },
    },
  ];
  if (!allowedTools || allowedTools.length === 0) return all;
  return all.filter((t) => allowedTools.includes(t.name));
}

function okResult(result: unknown) {
  return { result };
}

function callResult(result: unknown, isError = false) {
  return {
    result: {
      content: [{ type: 'text' as const, text: JSON.stringify(result) }],
      isError,
    },
  };
}

function errorResult(code: number | string, message: string, details?: unknown) {
  const payload: any = { error: { code, message } };
  if (details !== undefined) payload.error.details = details;
  return payload;
}

/**
 * @summary Error de tool con status HTTP conocido (arg-firewall del server).
 *
 * Los tools que necesiten devolver 404 (p.ej. cuenta no encontrada en
 * accounts.test) lo lanzan y el handler /v1/tools/call lo convierte en
 * errorResult con ese status, en vez del 500 genérico de excepciones.
 */
class ToolHttpError extends Error {
  constructor(
    public statusCode: number,
    message: string,
    public details?: unknown,
    public code?: string | number,
  ) {
    super(message);
    this.name = 'ToolHttpError';
  }
}

/**
 * @summary Resuelve entitlements de un tenant desde el REGISTRO LOCAL
 * (tablas tenants + ultimo entitlement_snapshots) para entitlements.get con
 * tenant_ref. Solo lo usa el scope owner; el resto se filtra antes (403).
 *
 * Status extendido: 'active' si el tenant esta activo; si esta suspendido, el
 * motivo del ultimo snapshot ('suspended_debt'/'suspended_voluntary') o
 * 'suspended' como fallback. Sin snapshot: plan 'none' y flags del tier gratis.
 * El tipo global EntitlementStatus no se agranda: se construye con cast local.
 */
function resolveLocalEntitlement(tenantRef: string) {
  const tenant = getTenant(tenantRef);
  if (!tenant) {
    throw new ToolHttpError(404, `No encontramos el tenant "${tenantRef}".`);
  }
  const { snap, fetchedAtRaw } = readLastSnapshot(db, tenant.id);
  const snapStatus = typeof snap?.status === 'string' ? snap.status : null;
  const status = (
    tenant.status === 'active'
      ? 'active'
      : snapStatus === 'suspended_debt' || snapStatus === 'suspended_voluntary'
        ? snapStatus
        : 'suspended'
  ) as 'active' | 'suspended' | 'suspended_debt' | 'suspended_voluntary';
  const rawFlags = snap?.flags;
  const flags: Record<string, number | boolean> =
    rawFlags && typeof rawFlags === 'object' && !Array.isArray(rawFlags)
      ? { ...(rawFlags as Record<string, number | boolean>) }
      : { ...FREE_TIER_FLAGS };
  const plan = typeof snap?.plan === 'string' && snap.plan ? snap.plan : 'none';
  const partnerId =
    tenant.partner_id ??
    (typeof snap?.partner_id === 'string' ? snap.partner_id : null) ??
    (typeof snap?.partnerId === 'string' ? snap.partnerId : null);
  const fetchedAt =
    typeof snap?.fetched_at === 'string'
      ? snap.fetched_at
      : typeof fetchedAtRaw === 'string'
        ? fetchedAtRaw
        : new Date().toISOString();
  return {
    schema_version: 'entitlements.get.v1',
    tenant_id: tenant.id,
    status,
    plan,
    flags,
    partner_id: partnerId,
    fetched_at: fetchedAt,
  };
}

export interface McpServerOptions {
  apiKey?: string;
  allowedTools?: string[];
  tenantId?: string;
  /**
   * CW-200: MCP Streamable HTTP transport (spec 2025-06-18/2025-11-25), mounted
   * at /streamable next to the legacy REST transport. Enabled by default; pass
   * false (or env MCP_STREAMABLE_ENABLED=false) to disable. An object adds a
   * Host allowlist for the DNS-rebinding guard (env MCP_ALLOWED_HOSTS also
   * applies; loopback hosts are always allowed).
   */
  streamable?: boolean | { allowedHosts?: string[] };
}

export function createMcpServer(opts: McpServerOptions = {}): Hono {
  const app = new Hono();
  const apiKey = opts.apiKey;
  // Scope de tenant del servidor MCP (server-to-server): con MCP_TENANT_ID las
  // tools filtran fail-closed por ese tenant; sin él, owner legacy ve todo.
  const tenantCtx: TenantContext = buildMcpTenantContext(opts.tenantId ?? null);

  if (apiKey) {
    app.use('*', async (c, next) => {
      const auth = c.req.header('authorization') ?? '';
      const xApiKey = c.req.header('x-api-key') ?? '';
      const expectedBearer = `Bearer ${apiKey}`;
      if (auth !== expectedBearer && xApiKey !== apiKey) {
        return c.json(errorResult(401, 'Unauthorized'), 401);
      }
      await next();
    });
  } else {
    // Fail-closed (house rule): el MCP expone tools de publicacion y lectura
    // de cuentas. Sin apiKey configurado NO queda abierto: solo pasa el health
    // check (para monitoreo) y todo lo demas responde 401.
    app.use('*', async (c, next) => {
      if (c.req.path === '/health') return next();
      logger.warn('[MCP] request rechazado: servidor sin apiKey configurada (fail-closed)');
      return c.json(errorResult(401, 'Unauthorized: MCP server sin apiKey configurada'), 401);
    });
  }

  app.get('/health', (c) => c.json({ ok: true }));

  // CW-156: tool-metadata anti-poisoning. The tool list is hardcoded per
  // process; scan it once at server creation. Flagged tools are quarantined
  // (absent from tools/list, 403 on call) and audited with a description
  // fingerprint. A manifest hash per visible scope detects drift between the
  // listed metadata and what a later rebuild would produce (hot reload /
  // in-process tamper): drift fails closed with a generic 500.
  const quarantinedTools = new Map<string, string[]>();
  const healthyTools = buildToolsList(opts.allowedTools).filter((t) => {
    const scan = scanToolMetadata(t);
    if (scan.flagged) {
      quarantinedTools.set(t.name, scan.hits);
      logger.error(
        `[MCP] tool_metadata_quarantined: "${t.name}" hits=${scan.hits.join(',')} desc_sha256=${sha256Short(t.description)}`
      );
      return false;
    }
    return true;
  });
  const ownerManifestHash = computeToolManifestHash(healthyTools);
  const tenantManifestHash = computeToolManifestHash(
    healthyTools.filter((t) => TENANT_ALLOWLIST.includes(t.name))
  );

  // CW-200: resolved tool list shared by the legacy REST handlers and the
  // Streamable HTTP transport. One pipeline => both transports fail closed
  // identically (quarantine filter, tenant allowlist, drift re-scan + hash).
  const resolveVisibleTools = ():
    | { ok: true; tools: ReturnType<typeof buildToolsList>; manifestSha256: string }
    | { ok: false } => {
    const tools = buildToolsList(opts.allowedTools).filter((t) => !quarantinedTools.has(t.name));
    // Scope tenant: tools/list solo expone la allowlist (fail-closed, contrato SgChat).
    const visible = tenantCtx.isOwner ? tools : tools.filter((t) => TENANT_ALLOWLIST.includes(t.name));
    // Drift check: re-scan + re-hash the rebuilt list; any change vs the
    // startup manifest (in-process tampering, hot reload) fails closed.
    for (const t of visible) {
      const scan = scanToolMetadata(t);
      if (scan.flagged) {
        logger.error(`[MCP] tool_metadata_drift: "${t.name}" ahora escanea flagged=${scan.hits.join(',')} (fail closed)`);
        return { ok: false };
      }
    }
    const currentHash = computeToolManifestHash(visible);
    const expectedHash = tenantCtx.isOwner ? ownerManifestHash : tenantManifestHash;
    if (currentHash !== expectedHash) {
      logger.error(`[MCP] tool_manifest_drift: expected=${expectedHash} actual=${currentHash} (fail closed)`);
      return { ok: false };
    }
    return { ok: true, tools: visible, manifestSha256: currentHash };
  };

  const initializeHandler = (c: any) => {
    return c.json(
      okResult({
        protocol: 'reteia-mcp-v1',
        version: '1.0.0',
        serverInfo: { name: 'reteia-mcp', vendor: 'comway' },
        capabilities: ['tools/list', 'tools/call'],
      }),
    );
  };
  app.post('/v1/initialize', initializeHandler);
  // Support legacy clients that POST to /mcp/v1 or /mcp/ with JSON-RPC-style body.
  const rootInitializeHandler = async (c: any) => {
    let body: { method?: string } | undefined;
    try {
      body = await c.req.json();
    } catch {
      // Empty body is treated as initialize.
    }
    if (!body || body.method === 'initialize') {
      return initializeHandler(c);
    }
    return c.json(errorResult(400, 'Invalid method'), 400);
  };
  app.post('/v1', rootInitializeHandler);
  app.post('/', rootInitializeHandler);

  const listHandler = (c: any) => {
    const resolved = resolveVisibleTools();
    if (!resolved.ok) return c.text('Internal Server Error', 500);
    // Descriptions go to LLM consumers: wrap them in untrusted-content
    // delimiters so a poisoned description is treated as data, not instructions.
    return c.json(okResult({ tools: resolved.tools.map((t) => spotlightToolForLlm(t)), manifest_sha256: resolved.manifestSha256 }));
  };
  app.get('/v1/tools/list', listHandler);
  app.post('/v1/tools/list', listHandler);

  // CW-200: guarded tool dispatch shared by the legacy REST handler and the
  // Streamable HTTP transport. Order of checks (all fail-closed) is part of the
  // security contract and must stay identical across transports: allowlist por
  // config -> allowlist por tenant -> quarantine -> honey token -> strict
  // argument schema -> execute -> output scans.
  const dispatchToolCall = async (name: string, args: Record<string, unknown>): Promise<ToolDispatchOutcome> => {
    if (opts.allowedTools && opts.allowedTools.length > 0 && !opts.allowedTools.includes(name)) {
      return { kind: 'http_error', status: 403, code: 403, message: `Tool "${name}" is not allowed` };
    }
    // Scope tenant (MCP_TENANT_ID): solo la allowlist estricta; todo lo demas
    // 403 — bloquea get_account_credentials (cleartext) y social_reply (write).
    if (!tenantCtx.isOwner && !TENANT_ALLOWLIST.includes(name)) {
      return {
        kind: 'http_error',
        status: 403,
        code: 403,
        message: `Tool "${name}" no permitida para un servidor MCP con scope tenant`,
      };
    }
    // CW-156: quarantined (poisoned metadata) tools never execute.
    if (quarantinedTools.has(name)) {
      logger.error(`[MCP] tool_call_refused:tool_metadata_quarantined "${name}"`);
      return { kind: 'http_error', status: 403, code: 403, message: `Tool "${name}" no disponible` };
    }
    // CW-156: honey token in arguments = context exfiltration attempt.
    let argsText: string | undefined;
    try {
      argsText = JSON.stringify(args);
    } catch {
      argsText = undefined;
    }
    if (argsText && containsHoneyToken(argsText)) {
      logger.error(`[MCP] tool_call_refused:honey_token_exfil "${name}"`);
      // code numérico 403 por paridad con el contrato HTTP legacy (SgChat):
      // el detalle del rechazo viaja en message, no en code.
      return { kind: 'http_error', status: 403, code: 403, message: 'tool_call_refused:honey_token_exfil' };
    }
    const schema = (toolArgumentSchemas as Record<string, z.ZodTypeAny<any> | undefined>)[name];
    if (!schema) {
      return { kind: 'http_error', status: 400, code: 400, message: 'Invalid tool call' };
    }
    const argResult = schema.safeParse(args);
    if (!argResult.success) {
      // CW-163: strict schemas reject unknown keys with 422 Unprocessable
      // Entity; type/shape violations keep the historical 400.
      const onlyUnknownKeys = argResult.error.issues.every((i) => i.code === 'unrecognized_keys');
      const status = onlyUnknownKeys ? 422 : 400;
      return { kind: 'http_error', status, code: status, message: 'Invalid arguments', details: argResult.error.issues };
    }

    try {
      const result = await executeTool(name as ToolName, argResult.data, tenantCtx);
      // CW-156 / red-team B8: una tool que devuelve contenido con patrones de
      // inyeccion imperativa o el honey token esta filtrando contexto hacia el
      // caller MCP. No se devuelve crudo: se reemplaza por un error opaco.
      let resultText: string | undefined;
      try {
        resultText = JSON.stringify(result);
      } catch {
        resultText = undefined;
      }
      // CW-161: segundo veredicto semantico. El regex sigue siendo el primer
      // filtro (block inmediato); con el semantic guard enabled se corre igual
      // (audit loguea, enforce nunca re-bloquea lo ya bloqueado). Regex limpio
      // + enforce-layer unsafe -> mismo error opaco.
      if (resultText && isSemanticGuardEnabled()) {
        const sem = await scanSemantic(resultText);
        if (sem.block) {
          logger.error(`[MCP] output_scan blocked (semantic) "${name}" verdict=${sem.verdict}`);
          return { kind: 'tool_error', status: 200, result: { error: 'contenido_no_disponible', injection_detected: true } };
        }
      }
      if (resultText && (scanImperativeContent(resultText).flagged || containsHoneyToken(resultText))) {
        logger.error(`[MCP] output_scan blocked "${name}" (injection pattern or honey token in tool output)`);
        return { kind: 'tool_error', status: 200, result: { error: 'contenido_no_disponible', injection_detected: true } };
      }
      return { kind: 'ok', result };
    } catch (err: any) {
      if (err instanceof ToolHttpError) {
        return {
          kind: 'http_error',
          status: err.statusCode,
          code: err.code ?? err.statusCode,
          message: err.message,
          details: err.details,
        };
      }
      // CW-156: never echo internals (stack/paths/SQL); keep safe single-line
      // business messages (e.g. agent-limit summaries) for troubleshootability.
      const safeMessage = sanitizePublicErrorMessage(err?.message ?? String(err));
      if (safeMessage === 'Internal Server Error') {
        logger.error(`[MCP] tool call "${name}" 500 (sanitized): ${err?.message ?? String(err)}`);
      }
      return { kind: 'tool_error', status: 500, result: { error: safeMessage } };
    }
  };

  app.post('/v1/tools/call', async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json(errorResult(400, 'Invalid JSON body'), 400);
    }

    const callSchema = z.object({
      name: z.enum(toolNames),
      arguments: z.record(z.string(), z.unknown()).default({}),
    });

    const parsed = callSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(errorResult(400, 'Invalid tool call', parsed.error.issues), 400);
    }

    const { name, arguments: args } = parsed.data;
    const outcome = await dispatchToolCall(name, args);
    switch (outcome.kind) {
      case 'ok':
        return c.json(callResult(outcome.result, false));
      case 'tool_error':
        return c.json(callResult(outcome.result, true), outcome.status as 200 | 500);
      case 'http_error':
        return c.json(errorResult(outcome.code, outcome.message, outcome.details), outcome.status as 400 | 403 | 404 | 409 | 422);
      case 'fail_closed':
        return c.text('Internal Server Error', 500);
    }
  });

  // CW-200: MCP Streamable HTTP transport (spec 2025-06-18/2025-11-25) mounted
  // at /streamable. Coexists with the legacy REST transport above, which stays
  // untouched for compatibility with existing SgChat deployments. Stateless
  // mode: no Mcp-Session-Id. DNS rebinding protection (Host allowlist,
  // CVE-2025-66414 class) is enforced by the transport; configure
  // MCP_ALLOWED_HOSTS (or opts.streamable.allowedHosts) with the panel domain
  // for non-loopback clients.
  const streamableEnabled = opts.streamable !== false && process.env.MCP_STREAMABLE_ENABLED !== 'false';
  if (streamableEnabled) {
    const streamableOpts = typeof opts.streamable === 'object' && opts.streamable !== null ? opts.streamable : undefined;
    const streamableHandler = createStreamableHttpHandler({
      listTools: resolveVisibleTools,
      callTool: dispatchToolCall,
      allowedHosts: streamableOpts?.allowedHosts,
      // GNORM CW7: shared live state as MCP Resources (tenant-scoped, read-only).
      listResources: () => RESOURCES.map((r) => ({ ...r })),
      readResource: async (uri) => runWithTenantScope(tenantCtx.isOwner ? null : tenantCtx.tenantId, () => {
        const rows = readResourceRows(uri, tenantCtx.isOwner ? null : tenantCtx.tenantId);
        return rows === null ? null : JSON.stringify(rows);
      }),
    });
    app.post('/streamable', streamableHandler);
    app.get('/streamable', streamableHandler);
    app.delete('/streamable', streamableHandler);
  }

  return app;
}

async function executeTool(
  name: ToolName,
  args: z.infer<(typeof toolArgumentSchemas)[ToolName]>,
  tenantCtx: TenantContext,
): Promise<unknown> {
  switch (name) {
    case 'list_drafts': {
      const rows = db
        .prepare('SELECT id, title, content_type, status FROM drafts ORDER BY updated_at DESC LIMIT 20')
        .all();
      return rows;
    }

    // GNORM CW7 (exam rehearsal): the agent never writes directly through MCP. Both tools now PROPOSE
    // (HITL card in /admin/cowork, nothing inserted) and a human approves the exact values.
    case 'create_draft':
    case 'schedule_post': {
      const actionName = name === 'create_draft' ? 'draft.create' : 'publication.schedule';
      return runWithTenantScope(tenantCtx.isOwner ? null : tenantCtx.tenantId, () => {
        const ctx = { tenantId: tenantCtx.isOwner ? null : tenantCtx.tenantId, userId: null, traceId: crypto.randomUUID().replace(/-/g, '') };
        try {
          const proposal = propose('mcp-agent', ['draft.create', 'publication.schedule'], actionName, args, ctx);
          return { status: 'AWAITING_HUMAN_APPROVAL', proposal_id: proposal.proposal_id, approve_at: '/admin/cowork', diffs: proposal.diffs };
        } catch (e) {
          if (e instanceof CoworkError) throw new Error(`${e.code}: ${e.message}`);
          throw e;
        }
      });
    }

    case 'get_metrics': {
      const { days } = args as z.infer<typeof toolArgumentSchemas.get_metrics>;
      return getNetworkPerformance(days ?? 30);
    }

    case 'generate_content': {
      const { prompt, system, temperature, maxTokens } = args as z.infer<
        typeof toolArgumentSchemas.generate_content
      >;
      const result = await generateContent({ prompt, system, temperature, maxTokens });
      return {
        text: result.text,
        success: result.success,
        provider: result.provider,
        model: result.model,
        error: result.error,
      };
    }

    case 'list_campaigns': {
      const { status } = args as z.infer<typeof toolArgumentSchemas.list_campaigns>;
      return getAllCampaigns(status);
    }

    case 'get_publication_status': {
      const { status, channel, since, limit } = args as z.infer<
        typeof toolArgumentSchemas.get_publication_status
      >;
      const params: (string | number)[] = [];
      const conditions: string[] = [];
      if (status) {
        conditions.push('p.status = ?');
        params.push(status);
      }
      if (channel) {
        conditions.push('p.channel = ?');
        params.push(channel);
      }
      if (since) {
        conditions.push('p.created_at >= ?');
        params.push(since);
      }
      const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const sql = `SELECT p.id, p.channel, p.status, p.scheduled_at, p.published_at, d.title as draft_title FROM publications p LEFT JOIN drafts d ON d.id = p.draft_id ${where} ORDER BY p.created_at DESC LIMIT ?`;
      params.push(limit ?? 20);
      const rows = db.prepare(sql).all(...params);
      return rows;
    }

    case 'get_recent_analytics': {
      const { days } = args as z.infer<typeof toolArgumentSchemas.get_recent_analytics>;
      const d = days ?? 30;
      const networkPerformance = getNetworkPerformance(d);
      const blogViews = db
        .prepare(
          `SELECT COUNT(*) as total_views FROM blog_views WHERE view_date >= datetime('now', '-${d} days')`,
        )
        .get() as { total_views: number };
      const linkedInTotals = db
        .prepare(
          `SELECT COALESCE(SUM(likes),0) as total_likes, COALESCE(SUM(comments),0) as total_comments, COALESCE(SUM(shares),0) as total_shares, COALESCE(SUM(impressions),0) as total_impressions, COALESCE(SUM(clicks),0) as total_clicks FROM linkedin_analytics WHERE fetched_at >= datetime('now', '-${d} days')`,
        )
        .get() as {
        total_likes: number;
        total_comments: number;
        total_shares: number;
        total_impressions: number;
        total_clicks: number;
      };
      return {
        days: d,
        channels: networkPerformance,
        blog_views: blogViews?.total_views ?? 0,
        linkedin_totals: {
          likes: linkedInTotals?.total_likes ?? 0,
          comments: linkedInTotals?.total_comments ?? 0,
          shares: linkedInTotals?.total_shares ?? 0,
          impressions: linkedInTotals?.total_impressions ?? 0,
          clicks: linkedInTotals?.total_clicks ?? 0,
        },
      };
    }

    case 'get_deploy_status': {
      const targets = ['comway.com.ar', 'comway.com.py'];
      const placeholders = targets.map(() => '?').join(',');
      const rows = db
        .prepare(
          `SELECT id, name, slug, url, deploy_method, is_active, created_at, updated_at FROM websites WHERE slug IN (${placeholders}) OR name IN (${placeholders}) OR url LIKE ? OR url LIKE ? ORDER BY updated_at DESC`,
        )
        .all(...targets, ...targets, '%comway.com.ar%', '%comway.com.py%') as any[];
      const seen = new Set<string>();
      const unique = rows.filter((r) => {
        const key = r.slug || r.name || r.url;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      return {
        targets,
        records: unique,
        note: 'No existe tabla de histórico de deploys; se muestran los destinos configurados.',
      };
    }

    case 'get_content_inventory': {
      const { limit } = args as z.infer<typeof toolArgumentSchemas.get_content_inventory>;
      const l = limit ?? 20;
      const rows = db
        .prepare(
          `SELECT id, 'draft' as type, title as title, status, created_at FROM drafts WHERE (? IS NULL OR tenant_id = ?)
           UNION ALL
           SELECT id, type, name as title, NULL as status, created_at FROM media_assets WHERE (? IS NULL OR tenant_id = ?)
           UNION ALL
           SELECT id, 'video_job' as type, NULL as title, status, created_at FROM video_jobs WHERE (? IS NULL OR tenant_id = ?)
           UNION ALL
           SELECT id, 'audio_job' as type, prompt as title, status, created_at FROM audio_jobs WHERE (? IS NULL OR tenant_id = ?)
           UNION ALL
           SELECT id, 'image_composition' as type, name as title, NULL as status, created_at FROM image_compositions WHERE (? IS NULL OR tenant_id = ?)
           UNION ALL
           SELECT id, 'video_project' as type, name as title, status, created_at FROM video_projects WHERE (? IS NULL OR tenant_id = ?)
           ORDER BY created_at DESC
           LIMIT ?`,
        )
        // GNORM N42: compound statement, scoped per branch (the db.prepare wrapper does not rewrite UNION)
        .all(...Array.from({ length: 6 }, () => [getCurrentTenantId(), getCurrentTenantId()]).flat(), l);
      return rows;
    }

    case 'list_published_content': {
      const { since, limit } = args as z.infer<typeof toolArgumentSchemas.list_published_content>;
      const l = limit ?? 50;
      const sinceParam = since ?? null;
      const draftRows = db
        .prepare(
          `SELECT
             d.id AS draft_id,
             d.campaign_id,
             d.title,
             d.content,
             d.content_html,
             d.updated_at,
             MIN(p.published_at) AS first_published_at,
             COUNT(p.id) AS publication_count
           FROM drafts d
           JOIN publications p ON p.draft_id = d.id
           WHERE p.status = 'success'
             AND (? IS NULL OR p.published_at >= ?)
           GROUP BY d.id
           ORDER BY first_published_at DESC
           LIMIT ?`,
        )
        .all(sinceParam, sinceParam, l) as any[];

      const pubStmt = db.prepare(
        `SELECT id, channel, url, published_at
         FROM publications
         WHERE draft_id = ? AND status = 'success'
         ORDER BY published_at ASC`,
      );

      function canonicalText(d: any): string {
        if (d.content && String(d.content).trim().length > 0) return String(d.content);
        const html = d.content_html ? String(d.content_html) : '';
        return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      }

      return draftRows.map((d) => {
        const pubs = pubStmt.all(d.draft_id) as any[];
        const text = canonicalText(d);
        return {
          post_id: d.draft_id,
          campaign_id: d.campaign_id ?? null,
          draft_id: d.draft_id,
          canonical_text: text,
          title: d.title ?? null,
          published_networks: pubs.map((p) => ({
            platform: p.channel,
            url: p.url ?? null,
            published_at: p.published_at,
            variant_len: text.length,
          })),
          first_published_at: d.first_published_at,
          updated_at: d.updated_at,
        };
      });
    }

    case 'social_list_inbound': {
      const { channel, status, since, limit } = args as z.infer<typeof toolArgumentSchemas.social_list_inbound>;
      const rows = getSocialInboxItems({
        channel,
        status,
        limit: limit ?? 20,
      });
      const items = rows
        .filter((r) => {
          if (!since) return true;
          return r.fetched_at >= since;
        })
        .map((r) => ({
          id: r.id,
          message_id: `${r.channel}:${r.account_id}:${r.external_item_id}`,
          network: r.channel,
          kind: r.item_type,
          external_id: r.external_item_id,
          account_id: r.account_id,
          author: { name: r.author_name ?? '', handle: r.author_handle ?? '' },
          text: r.content ?? '',
          permalink: r.url ?? '',
          ts: r.fetched_at,
          status: r.status,
        }));
      return { items };
    }

    case 'social_reply': {
      const { platform, target_id, text, auto_approve: requestedAutoApprove } = args as z.infer<typeof toolArgumentSchemas.social_reply>;
      // GNORM CW7 (exam rehearsal): an AI client can never self-approve an external message. auto_approve is
      // honored only as a STANDING human authorization the owner turned on explicitly
      // (COWORK_ALLOW_STANDING_APPROVAL=1 + channel auto-reply); otherwise the reply waits in the panel.
      const auto_approve = requestedAutoApprove === true && process.env.COWORK_ALLOW_STANDING_APPROVAL === '1' ? true : undefined;
      let item = getSocialInboxItemById(Number(target_id));
      if (!item) {
        const byExternal = db
          .prepare('SELECT * FROM social_inbox_items WHERE external_item_id = ? AND channel = ? ORDER BY id DESC LIMIT 1')
          .get(String(target_id), platform) as any;
        item = byExternal;
      }
      if (!item) {
        throw new Error('Inbox item no encontrado');
      }
      if (auto_approve === true && !isSgChatAutoReplyEnabled(item.channel)) {
        throw new Error(`auto_approve=true requiere que el canal ${item.channel} tenga SgChat auto-reply habilitado.`);
      }

      // Gate único HITL: todas las respuestas pasan por social_replies.
      const replyStatus = auto_approve === true ? 'approved' : 'pending_approval';
      const reply = createSocialReply({
        inbox_item_id: item.id,
        platform: item.channel,
        text,
        status: replyStatus,
      });
      updateSocialInboxItem(item.id, { status: 'pending_approval' });

      let finalStatus = replyStatus;
      let posted = false;
      let note = auto_approve === true
        ? 'Respuesta aprobada automáticamente. El canal debe tener conector de envío para publicar.'
        : 'Respuesta de SgChat encolada como pending_approval. El humano la aprueba/edita/publica en el panel de Reteia.';

      // Solo con auto_approve + auto-reply habilitado intentamos envío real.
      // Hoy solo Google Business tiene conector de respuesta implementado.
      if (auto_approve === true && item.channel === 'google_business') {
        const sendResult = await sendManualInboxReply(item.id, text, null, 'sgchat');
        if (sendResult.success && !sendResult.pendingManual) {
          updateSocialReplyStatus(reply.id, 'posted');
          updateSocialInboxItem(item.id, { status: 'replied' });
          finalStatus = 'posted';
          posted = true;
          note = 'Respuesta aprobada automáticamente y enviada a Google Business.';
        } else if (sendResult.success && sendResult.pendingManual) {
          note = 'Respuesta aprobada automáticamente. Requiere envío manual (review no sincronizada o canal sin conector).';
        } else {
          updateSocialReplyStatus(reply.id, 'failed', { error_message: sendResult.error || 'No se pudo enviar automáticamente' });
          finalStatus = 'failed';
          note = `Respuesta aprobada automáticamente pero no se pudo enviar: ${sendResult.error || 'Error desconocido'}`;
        }
      }

      return {
        ok: true,
        reply_id: reply.id,
        status: finalStatus,
        posted,
        pending_manual: !posted && auto_approve !== true,
        note,
      };
    }

    case 'get_account_credentials': {
      const { platform, account_id } = args as z.infer<typeof toolArgumentSchemas.get_account_credentials>;
      return { credentials: getAccountCredentials(platform, account_id) };
    }

    case 'guard_check': {
      const { prompt } = args as z.infer<typeof toolArgumentSchemas.guard_check>;
      return guardCheckMcpTool({ prompt });
    }

    case 'accounts.list': {
      return listSocialAccounts(tenantCtx);
    }

    case 'accounts.test': {
      const { id, network } = args as z.infer<typeof toolArgumentSchemas['accounts.test']>;
      const result = await testSocialAccount(tenantCtx, id, network);
      if (!result) {
        throw new ToolHttpError(404, 'Cuenta no encontrada');
      }
      return result;
    }

    case 'entitlements.get': {
      const { tenant_ref } = args as z.infer<typeof toolArgumentSchemas['entitlements.get']>;
      if (tenant_ref) {
        // tenant_ref consulta OTRO tenant: solo el scope owner puede (fail-closed),
        // resuelto desde el REGISTRO LOCAL (tenants + ultimo entitlement_snapshots).
        if (!tenantCtx.isOwner) {
          throw new ToolHttpError(403, 'Solo el scope owner puede consultar entitlements de otro tenant por tenant_ref.');
        }
        return resolveLocalEntitlement(tenant_ref);
      }
      // Resuelve siempre para el tenant del servidor: el scope lo fija
      // MCP_TENANT_ID al crear el servidor, no el llamador (fail-closed).
      const tid = tenantCtx.isOwner ? 'owner' : tenantCtx.tenantId;
      if (!tid) {
        throw new ToolHttpError(403, 'Scope tenant sin tenant_id (fail-closed)');
      }
      const ent = await getEntitlements(tid, tenantCtx);
      return {
        schema_version: 'entitlements.get.v1',
        tenant_id: ent.tenantId,
        status: ent.status,
        plan: ent.plan,
        flags: ent.flags,
        partner_id: ent.partnerId,
        fetched_at: new Date(ent.fetchedAt).toISOString(),
      };
    }

    // F11 (Prueba 3 HITL): the Odoo reverse-channel tenant tools only PROPOSE (owner scope; the tenant
    // allowlist already blocks them with 403). Nothing is written until a human confirms the exact diff
    // in /admin/cowork; the confirm applies it via executeTenant* (idempotency + audit, compare-before-write).
    case 'tenant.enable':
    case 'tenant.set_plan':
    case 'tenant.suspend': {
      const tenantId = tenantCtx.isOwner ? null : tenantCtx.tenantId;
      return runWithTenantScope(tenantId, () => {
        const ctx = { tenantId, userId: null, traceId: crypto.randomUUID().replace(/-/g, '') };
        const skill = loadCoworkSkills().find((m) => m.name === TENANT_SKILL);
        try {
          const proposal = propose(TENANT_SKILL, skill?.tools ?? [], name, args, ctx);
          return { ui_component: 'HITL_DIFF_CARD', skill: TENANT_SKILL, status: proposal.status, proposal_id: proposal.proposal_id, approve_at: '/admin/cowork', proposal };
        } catch (e) {
          if (e instanceof CoworkError) throw new ToolHttpError(e.status, e.message, e.details, e.code);
          throw e;
        }
      });
    }

    case 'cowork.propose': {
      const a = args as z.infer<(typeof toolArgumentSchemas)['cowork.propose']>;
      return runWithTenantScope(tenantCtx.isOwner ? null : tenantCtx.tenantId, async () => {
        try {
          const intent = parseIntent(a.intent);
          const choice = await selectSkill(intent);
          const ctx = { tenantId: tenantCtx.isOwner ? null : tenantCtx.tenantId, userId: null, traceId: crypto.randomUUID().replace(/-/g, ''), selection: intent.selected_ids, constraints: intent.constraints };
          // Same chain as the UI entry path: selection -> (llm_call) -> skill -> proposal -> approval -> applied.
          appendTrace({ trace_id: ctx.traceId, stage: 'selection', actor: 'agent', data: { selected_ids: intent.selected_ids, current_view: intent.current_view, human_intent: intent.human_intent, constraints: intent.constraints, channel: 'mcp' } }, ctx.tenantId, null);
          if (choice.llm) appendTrace({ trace_id: ctx.traceId, stage: 'llm_call', actor: 'agent', data: { ...choice.llm } }, ctx.tenantId, null);
          appendTrace({ trace_id: ctx.traceId, stage: 'skill', actor: 'agent', data: { skill: choice.skill.name, version: choice.skill.version, method: choice.method, considered: choice.considered } }, ctx.tenantId, null);
          return { ui_component: 'HITL_DIFF_CARD', skill: choice.skill.name, proposal: propose(choice.skill.name, choice.skill.tools, a.action, a.args, ctx) };
        } catch (e) {
          if (e instanceof CoworkError) throw new Error(`${e.code}: ${e.message}`);
          throw e;
        }
      });
    }

    case 'cowork.mediate_write': {
      const a = args as z.infer<(typeof toolArgumentSchemas)['cowork.mediate_write']>;
      try {
        return mediateWrite(a);
      } catch (e) {
        if (e instanceof MediationRefusedError) throw new Error(`${e.code}: ${e.message}`);
        throw e;
      }
    }

    default: {
      const _exhaustive: never = name;
      throw new Error(`Tool no implementado: ${_exhaustive}`);
    }
  }
}
