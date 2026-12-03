/**
 * canonical.ts - Canonical CRM entities for the generic MCP integration.
 *
 * Reteia never hardcodes a vendor schema. Instead, every external CRM is
 * mapped onto the canonical entities defined here: Lead, Contacto,
 * Oportunidad, Cliente and Soporte (ticket). Each canonical field declares
 * its type, an optional required flag and a list of normalized synonym tokens
 * used by the heuristic matching engine (matching.ts) to propose — never
 * decide — a field mapping from any MCP server's tools/list output.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

/** Primitive types a canonical field can hold. */
export type CanonicalFieldType = 'string' | 'text' | 'email' | 'phone' | 'number' | 'date' | 'enum';

/** A single field of a canonical entity. */
export interface CanonicalField {
  /** Stable machine key (snake_case, Spanish). */
  key: string;
  /** Human label shown in the mapping UI (Spanish). */
  label: string;
  /** Value type used for compatibility hints. */
  type: CanonicalFieldType;
  /** Whether the field is required to consider an entity usable. */
  required?: boolean;
  /**
   * Optional property name on the runtime CanonicalLead when it differs from
   * `key` (e.g. canonical key `id_externo` ↔ lead property `external_id`).
   */
  leadProp?: string;
  /** Normalized synonym tokens accepted as matches (see matching.normalize). */
  synonyms: string[];
}

/** A canonical entity with its fields and tool-name matching tokens. */
export interface CanonicalEntity {
  /** Stable machine id. */
  id: CanonicalEntityId;
  /** Human label shown in the mapping UI (Spanish). */
  label: string;
  /** Tokens that identify the entity inside MCP tool names (normalized form). */
  toolTokens: string[];
  /** Fields in display order. */
  fields: CanonicalField[];
}

/** Ids of the canonical entities. */
export type CanonicalEntityId = 'lead' | 'contacto' | 'oportunidad' | 'cliente' | 'ticket';

/**
 * CANONICAL_ENTITIES - The full canonical model.
 *
 * Tool tokens and synonyms are stored already normalized (lowercase, no
 * separators) so matching.ts can compare directly.
 */
export const CANONICAL_ENTITIES: CanonicalEntity[] = [
  {
    id: 'lead',
    label: 'Lead',
    toolTokens: ['lead', 'leads', 'prospect', 'prospecto', 'prospectos'],
    fields: [
      { key: 'nombre', label: 'Nombre', type: 'string', required: true, synonyms: ['name', 'fullname', 'nombre', 'nombrecompleto', 'contactname', 'title'] },
      { key: 'email', label: 'Email', type: 'email', synonyms: ['email', 'mail', 'correo', 'emailaddress', 'e-mail'] },
      { key: 'telefono', label: 'Teléfono', type: 'phone', synonyms: ['phone', 'tel', 'telefono', 'telephone', 'mobile', 'movil', 'celular', 'phone_number'] },
      { key: 'fuente', label: 'Fuente', type: 'string', synonyms: ['source', 'fuente', 'origen', 'leadsource', 'lead_source'] },
      { key: 'score', label: 'Score', type: 'number', synonyms: ['score', 'leadscore', 'lead_score', 'puntaje', 'ranking', 'rating'] },
      { key: 'estado', label: 'Estado', type: 'enum', synonyms: ['status', 'state', 'estado', 'stage', 'etapa', 'fase'] },
      { key: 'notas', label: 'Notas', type: 'text', synonyms: ['notes', 'note', 'notas', 'description', 'descripcion', 'comentarios', 'comment'] },
      {
        key: 'id_externo',
        label: 'ID externo (idempotencia)',
        type: 'string',
        leadProp: 'external_id',
        synonyms: ['xextleadref', 'xextleadid', 'externalid', 'externalref', 'externalreference', 'extid', 'refexterna', 'referenciaexterna', 'leadref', 'externalleadref'],
      },
    ],
  },
  {
    id: 'contacto',
    label: 'Contacto',
    toolTokens: ['contact', 'contacts', 'contacto', 'contactos'],
    fields: [
      { key: 'nombre', label: 'Nombre', type: 'string', required: true, synonyms: ['name', 'fullname', 'nombre', 'nombrecompleto'] },
      { key: 'email', label: 'Email', type: 'email', synonyms: ['email', 'mail', 'correo', 'emailaddress'] },
      { key: 'telefono', label: 'Teléfono', type: 'phone', synonyms: ['phone', 'tel', 'telefono', 'telephone', 'mobile', 'movil'] },
      { key: 'cargo', label: 'Cargo', type: 'string', synonyms: ['title', 'position', 'cargo', 'jobtitle', 'job_title', 'role'] },
      { key: 'empresa', label: 'Empresa', type: 'string', synonyms: ['company', 'empresa', 'organization', 'account', 'accountname'] },
      { key: 'notas', label: 'Notas', type: 'text', synonyms: ['notes', 'note', 'notas', 'description', 'descripcion'] },
    ],
  },
  {
    id: 'oportunidad',
    label: 'Oportunidad',
    toolTokens: ['deal', 'deals', 'opportunity', 'opportunities', 'oportunidad', 'oportunidades', 'pipeline'],
    fields: [
      { key: 'titulo', label: 'Título', type: 'string', required: true, synonyms: ['title', 'titulo', 'name', 'subject', 'dealname', 'deal_name', 'asunto'] },
      { key: 'monto', label: 'Monto', type: 'number', synonyms: ['amount', 'monto', 'value', 'valor', 'total', 'expectedrevenue'] },
      { key: 'estado', label: 'Estado', type: 'enum', synonyms: ['status', 'state', 'estado', 'stage', 'etapa', 'fase', 'phase'] },
      { key: 'probabilidad', label: 'Probabilidad (%)', type: 'number', synonyms: ['probability', 'probabilidad', 'likelihood', 'chance'] },
      { key: 'fecha_cierre', label: 'Fecha de cierre', type: 'date', synonyms: ['closedate', 'close_date', 'fechacierre', 'closingdate', 'expectedclose'] },
      { key: 'notas', label: 'Notas', type: 'text', synonyms: ['notes', 'note', 'notas', 'description', 'descripcion'] },
    ],
  },
  {
    id: 'cliente',
    label: 'Cliente',
    toolTokens: ['account', 'accounts', 'company', 'companies', 'cliente', 'clientes', 'customer', 'customers', 'organization', 'organizations'],
    fields: [
      { key: 'nombre', label: 'Nombre', type: 'string', required: true, synonyms: ['name', 'nombre', 'companyname', 'company_name', 'accountname', 'account_name', 'legalname'] },
      { key: 'email', label: 'Email', type: 'email', synonyms: ['email', 'mail', 'correo', 'emailaddress'] },
      { key: 'telefono', label: 'Teléfono', type: 'phone', synonyms: ['phone', 'tel', 'telefono', 'telephone'] },
      { key: 'industria', label: 'Industria', type: 'string', synonyms: ['industry', 'industria', 'sector'] },
      { key: 'sitio_web', label: 'Sitio web', type: 'string', synonyms: ['website', 'web', 'site', 'url', 'sitioweb', 'webpage', 'siteurl'] },
      { key: 'notas', label: 'Notas', type: 'text', synonyms: ['notes', 'note', 'notas', 'description', 'descripcion'] },
    ],
  },
  {
    id: 'ticket',
    label: 'Soporte (ticket)',
    toolTokens: ['ticket', 'tickets', 'case', 'cases', 'support', 'soporte', 'issue', 'issues'],
    fields: [
      { key: 'asunto', label: 'Asunto', type: 'string', required: true, synonyms: ['subject', 'asunto', 'title', 'titulo', 'summary'] },
      { key: 'descripcion', label: 'Descripción', type: 'text', synonyms: ['description', 'descripcion', 'body', 'detalle', 'detail', 'message'] },
      { key: 'estado', label: 'Estado', type: 'enum', synonyms: ['status', 'state', 'estado', 'stage'] },
      { key: 'prioridad', label: 'Prioridad', type: 'enum', synonyms: ['priority', 'prioridad', 'urgency', 'severidad', 'severity'] },
      { key: 'email_contacto', label: 'Email de contacto', type: 'email', synonyms: ['email', 'mail', 'correo', 'contactemail', 'contact_email', 'requester'] },
    ],
  },
];

/** Lookup by entity id. */
export const CANONICAL_ENTITY_BY_ID: Record<CanonicalEntityId, CanonicalEntity> = Object.fromEntries(
  CANONICAL_ENTITIES.map((e) => [e.id, e])
) as Record<CanonicalEntityId, CanonicalEntity>;

/**
 * CW-144: areas canonicas de leads. Enrutan el aviso de lead_captured /
 * inbound_message hacia los responsables del area (ABM en
 * /admin/responsibles) cuando SgChat no esta integrado. La lista es cerrada:
 * el formulario web solo puede elegir entre estas ids.
 */
export const LEAD_AREAS = [
  { id: 'ventas', label: 'Ventas' },
  { id: 'soporte', label: 'Soporte' },
  { id: 'administracion', label: 'Administración' },
  { id: 'marketing', label: 'Marketing' },
] as const;

/** Id de area de lead (miembro de {@link LEAD_AREAS}). */
export type LeadAreaId = (typeof LEAD_AREAS)[number]['id'];

/** @returns true si el valor es una id de area canonica valida. */
export function isLeadArea(v: unknown): v is LeadAreaId {
  return typeof v === 'string' && LEAD_AREAS.some((a) => a.id === v);
}

/** @returns El label legible del area, o la id misma si no existe. */
export function leadAreaLabel(id: string): string {
  return LEAD_AREAS.find((a) => a.id === id)?.label ?? id;
}

/** Canonical field value shape accepted by the sync layer (push of leads). */
export interface CanonicalLead {
  /** Stable external id used for the idempotency key. */
  id: string;
  nombre?: string;
  email?: string;
  telefono?: string;
  fuente?: string;
  score?: number;
  estado?: string;
  notas?: string;
  /** External reference of the source system (e.g. Odoo x_ext_lead_ref). Mapped via `id_externo`. */
  external_id?: string;
  /** CW-144: area canonica del lead (id de {@link LEAD_AREAS}); enruta el aviso a responsables del area. */
  area?: string;
  [extra: string]: unknown;
}
