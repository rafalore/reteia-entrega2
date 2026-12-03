// Ingest M2M de leads (machine-to-machine): contrato canonical v1 acordado con
// Odoo por mailbox. SgChat (u otro sistema) hace POST al endpoint público
// /api/v1/crm/leads/ingest autenticándose con una API key por tenant.
//
// Lead canonical v1 (fuente de verdad: mailbox con Odoo):
//   { title*, contact_name, email, phone, mobile, source,
//     score (0..100), notes, kind: 'lead' | 'opportunity' }
// external_id = "<source>:<uuid>" es la clave de dedup/idempotencia.
//
// Todo sigue detrás del feature flag 'crm_generic_mcp' (lo chequea la ruta).
import { randomUUID } from 'crypto';
import type { CanonicalLead } from './canonical';

export const INGEST_KINDS = ['lead', 'opportunity'] as const;
export type IngestKind = (typeof INGEST_KINDS)[number];

/** Lead canonical v1 (payload del ingest). */
export interface IngestLeadPayload {
  title: string;
  contact_name?: string;
  email?: string;
  phone?: string;
  mobile?: string;
  source?: string;
  score?: number;
  notes?: string;
  kind?: IngestKind;
}

/** Body completo del POST /api/v1/crm/leads/ingest. */
export interface IngestRequestBody extends IngestLeadPayload {
  /** Dedup key "<source>:<uuid>". Si falta, se genera un uuid por llamada. */
  external_id?: string;
  /** Conector destino. Si falta, el conector activo con mapeo confirmado del tenant. */
  connector_id?: number;
  /** Si vienen, upsert en crm_client_linkage (linkage triple). */
  ispcube_id?: number;
  sgchat_conversation_id?: string;
}

export interface ParsedIngest {
  lead: CanonicalLead;
  externalId: string | null;
  connectorId: number | null;
  linkage: { sgchatConversationId?: string; ispcubeId?: number; displayLabel?: string } | null;
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

/**
 * Valida el body del ingest y lo traduce al CanonicalLead interno.
 * Lanza Error con mensaje en español (detalle para el 422) si algo falla.
 */
export function parseIngestBody(body: unknown): ParsedIngest {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new Error('El payload tiene que ser un objeto JSON.');
  }
  const b = body as Record<string, unknown>;

  // --- Lead canonical (title* es lo único estrictamente requerido) ---
  const title = b.title;
  if (!isNonEmptyString(title)) {
    throw new Error('El campo "title" es obligatorio y no puede estar vacío.');
  }
  const kind = b.kind ?? 'lead';
  if (typeof kind !== 'string' || !(INGEST_KINDS as readonly string[]).includes(kind)) {
    throw new Error(`El campo "kind" tiene que ser "lead" u "opportunity" (recibido: ${JSON.stringify(b.kind)}).`);
  }
  let score: number | undefined;
  if (b.score !== undefined && b.score !== null) {
    score = Number(b.score);
    if (!Number.isFinite(score) || score < 0 || score > 100) {
      throw new Error('El campo "score" tiene que ser un número entre 0 y 100.');
    }
  }
  const email = b.email ?? undefined;
  if (email !== undefined && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email))) {
    throw new Error(`El campo "email" no parece una dirección válida (recibido: ${JSON.stringify(b.email)}).`);
  }

  // --- Campos operativos del body ---
  let externalId: string | null = null;
  if (b.external_id !== undefined) {
    if (!isNonEmptyString(b.external_id)) throw new Error('El campo "external_id" tiene que ser un string no vacío.');
    externalId = b.external_id.trim();
  }
  let connectorId: number | null = null;
  if (b.connector_id !== undefined && b.connector_id !== null) {
    connectorId = Number(b.connector_id);
    if (!Number.isInteger(connectorId) || connectorId <= 0) {
      throw new Error('El campo "connector_id" tiene que ser un entero positivo.');
    }
  }
  let ispcubeId: number | undefined;
  if (b.ispcube_id !== undefined && b.ispcube_id !== null) {
    ispcubeId = Number(b.ispcube_id);
    if (!Number.isInteger(ispcubeId) || ispcubeId <= 0) {
      throw new Error('El campo "ispcube_id" tiene que ser un entero positivo (el ID que asigna Odoo/ISPCube).');
    }
  }
  let sgchatConversationId: string | undefined;
  if (b.sgchat_conversation_id !== undefined) {
    if (!isNonEmptyString(b.sgchat_conversation_id)) {
      throw new Error('El campo "sgchat_conversation_id" tiene que ser un string no vacío.');
    }
    sgchatConversationId = b.sgchat_conversation_id.trim();
  }
  const linkage =
    ispcubeId !== undefined || sgchatConversationId !== undefined
      ? {
          ispcubeId,
          sgchatConversationId,
          displayLabel: isNonEmptyString(b.contact_name) ? b.contact_name.trim() : title.trim(),
        }
      : null;

  // --- Traducción al CanonicalLead interno (campos canónicos + extras) ---
  const lead: CanonicalLead = {
    id: externalId ?? `reteia:${randomUUID()}`,
    nombre: isNonEmptyString(b.contact_name) ? b.contact_name.trim() : title.trim(),
    fuente: isNonEmptyString(b.source) ? b.source.trim() : undefined,
    notas: isNonEmptyString(b.notes) ? b.notes : undefined,
    kind,
    title: title.trim(),
    ...(email !== undefined ? { email: String(email).trim() } : {}),
    ...(isNonEmptyString(b.phone) ? { telefono: b.phone.trim() } : {}),
    ...(isNonEmptyString(b.mobile) ? { mobile: b.mobile.trim() } : {}),
    ...(score !== undefined ? { score } : {}),
    ...(externalId ? { external_id: externalId } : {}),
  };

  return { lead, externalId, connectorId, linkage };
}
