// Motor de introspección y propuesta de mapeo para conectores CRM genéricos vía MCP.
// Funciones puras y sin estado: reciben la lista de tools publicada por el servidor MCP
// y proponen un mapeo sobre las entidades canónicas del panel. Propone, nunca decide:
// toda propuesta queda en estado "proposed" hasta que un humano la confirme.
import {
  CANONICAL_ENTITIES,
  CANONICAL_ENTITY_BY_ID,
  type CanonicalEntity,
  type CanonicalEntityId,
  type CanonicalField,
  type CanonicalLead,
} from './canonical';
import type { McpToolInfo } from '../mcp/client';

// ---------------------------------------------------------------------------
// Normalización
// ---------------------------------------------------------------------------

/** Pasa un nombre arbitrario a su forma comparable: minúsculas, solo alfanumérico,
 * separadores colapsados. `Hs_Lead-Score` → `hsleadscore`. */
export function normalize(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .trim();
}

export function normalizeForContains(raw: string): string {
  return (raw || '').toLowerCase().replace(/[_\-\s]+/g, ' ').trim();
}

// ---------------------------------------------------------------------------
// Extracción de campos desde un inputSchema JSON Schema
// ---------------------------------------------------------------------------

export interface SchemaField {
  name: string;
  type: string;
  required: boolean;
  description?: string;
}

/** Extrae los campos de entrada declarados en un JSON Schema (properties + required). */
export function extractInputFields(inputSchema?: Record<string, unknown>): SchemaField[] {
  if (!inputSchema || typeof inputSchema !== 'object') return [];
  const props = inputSchema['properties'];
  if (!props || typeof props !== 'object') return [];
  const requiredList = Array.isArray(inputSchema['required'])
    ? (inputSchema['required'] as unknown[])
    : [];
  const fields: SchemaField[] = [];
  for (const [name, rawDef] of Object.entries(props as Record<string, unknown>)) {
    const def = (rawDef && typeof rawDef === 'object' ? rawDef : {}) as Record<string, unknown>;
    const t = typeof def['type'] === 'string' ? (def['type'] as string) : 'string';
    fields.push({
      name,
      type: t,
      required: requiredList.includes(name),
      description: typeof def['description'] === 'string' ? def['description'] : undefined,
    });
  }
  return fields;
}

// ---------------------------------------------------------------------------
// Scoring de un candidato contra un campo canónico
// ---------------------------------------------------------------------------

/** Mapa de compatibilidad entre el tipo canónico y los tipos JSON Schema. */
function typeCompatible(canonicalType: CanonicalField['type'], jsonType: string): boolean {
  const j = (jsonType || '').toLowerCase();
  switch (canonicalType) {
    case 'string':
    case 'text':
    case 'enum':
      return j === 'string' || j === '';
    case 'email':
      return j === 'string' || j === '';
    case 'phone':
      return j === 'string' || j === 'number' || j === '';
    case 'number':
      return j === 'number' || j === 'integer' || j === 'string' || j === '';
    case 'date':
      return j === 'string' || j === 'number' || j === '';
    default:
      return true;
  }
}

/** Proporción de caracteres de `b` presentes en `a` (conteo por frecuencia). */
function charOverlap(a: string, b: string): number {
  if (!a || !b) return 0;
  const freq = new Map<string, number>();
  for (const ch of a) freq.set(ch, (freq.get(ch) || 0) + 1);
  let shared = 0;
  for (const ch of b) {
    const have = freq.get(ch) || 0;
    if (have > 0) {
      shared += 1;
      freq.set(ch, have - 1);
    }
  }
  return shared / Math.max(a.length, b.length);
}

/** Puntúa qué tan bien un nombre de campo candidato calza con un campo canónico (0..1). */
export function scoreFieldCandidate(canonical: CanonicalField, candidateName: string, candidateType?: string): number {
  const cand = normalize(candidateName);
  if (!cand) return 0;
  const canon = normalize(canonical.key);

  let score = 0;
  if (cand === canon) score = 1.0;
  else if ((canonical.synonyms || []).some((s) => normalize(s) === cand)) score = 0.85;
  else if (cand.includes(canon) || canon.includes(cand)) score = 0.6;
  else if (charOverlap(cand, canon) >= 0.7) score = 0.4;

  if (score > 0 && candidateType && typeCompatible(canonical.type, candidateType)) {
    score = Math.min(1, score + 0.05);
  }
  return Math.round(score * 100) / 100;
}

// ---------------------------------------------------------------------------
// Selección de tools (read/write) por entidad
// ---------------------------------------------------------------------------

const READ_VERBS = ['list', 'search', 'get', 'read', 'find', 'query', 'fetch'];
const WRITE_VERBS = ['create', 'add', 'new', 'update', 'write', 'insert', 'register'];

function toolTokens(toolName: string): string[] {
  return normalizeForContains(toolName).split(' ');
}

function verbScore(tokens: string[], verbs: string[]): number {
  for (const t of tokens) {
    for (const v of verbs) {
      if (t === v) return 1;
      if (t.startsWith(v) && t.length <= v.length + 3) return 0.8;
    }
  }
  return 0;
}

/** Elige la tool de lectura y la de escritura más probables para una entidad canónica. */
export function selectToolsForEntity(
  entity: CanonicalEntity,
  tools: McpToolInfo[]
): { read: McpToolInfo | null; write: McpToolInfo | null } {
  const tokens = entity.toolTokens.map((t) => normalize(t));
  let bestRead: { tool: McpToolInfo; score: number } | null = null;
  let bestWrite: { tool: McpToolInfo; score: number } | null = null;

  for (const tool of tools) {
    const toks = toolTokens(tool.name);
    const verbRead = verbScore(toks, READ_VERBS);
    const verbWrite = verbScore(toks, WRITE_VERBS);
    const entityHit = tokens.some((t) => toks.some((tok) => tok === t || tok === `${t}s` || (t.endsWith('s') && tok === t.slice(0, -1)))) ? 1 : 0;
    if (verbRead > 0 && entityHit) {
      const score = verbRead * 0.5 + entityHit * 0.5;
      if (!bestRead || score > bestRead.score) bestRead = { tool, score };
    }
    if (verbWrite > 0 && entityHit) {
      const score = verbWrite * 0.5 + entityHit * 0.5;
      if (!bestWrite || score > bestWrite.score) bestWrite = { tool, score };
    }
  }
  return { read: bestRead?.tool ?? null, write: bestWrite?.tool ?? null };
}

// ---------------------------------------------------------------------------
// Propuesta completa de mapeo
// ---------------------------------------------------------------------------

export interface FieldProposal {
  canonical: string;
  candidate: string | null;
  confidence: 'alta' | 'media' | 'baja' | null;
  score: number;
  alternatives: string[];
}

export interface EntityMappingProposal {
  entity: CanonicalEntityId;
  readTool: string | null;
  writeTool: string | null;
  remoteFields: string[];
  fields: FieldProposal[];
}

export interface MappingProposal {
  version: 1;
  generatedAt: string;
  allTools: string[];
  entities: EntityMappingProposal[];
}

function confidenceFor(score: number): 'alta' | 'media' | 'baja' | null {
  if (score >= 0.8) return 'alta';
  if (score >= 0.5) return 'media';
  if (score > 0) return 'baja';
  return null;
}

/** Genera la propuesta de mapeo para un servidor MCP a partir de sus tools. */
export function proposeMapping(tools: McpToolInfo[]): MappingProposal {
  const entities: EntityMappingProposal[] = [];
  for (const entity of CANONICAL_ENTITIES) {
    const { read, write } = selectToolsForEntity(entity, tools);
    const inputFields = read ? extractInputFields(read.inputSchema) : [];
    const writeFields = write ? extractInputFields(write.inputSchema) : [];
    // Se mapea contra los campos de la tool de escritura (payload de creación);
    // si no hay, contra los de lectura.
    const pool = writeFields.length > 0 ? writeFields : inputFields;

    const fields: FieldProposal[] = entity.fields.map((cf) => {
      let best: { name: string; score: number } | null = null;
      const scored: { name: string; score: number }[] = [];
      for (const f of pool) {
        const s = scoreFieldCandidate(cf, f.name, f.type);
        scored.push({ name: f.name, score: s });
        if (s > 0 && (!best || s > best.score)) best = { name: f.name, score: s };
      }
      const alternatives = scored
        .filter((x) => x.name !== best?.name && x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 3)
        .map((x) => x.name);
      return {
        canonical: cf.key,
        candidate: best ? best.name : null,
        confidence: best ? confidenceFor(best.score) : null,
        score: best ? best.score : 0,
        alternatives,
      };
    });

    entities.push({
      entity: entity.id,
      readTool: read?.name ?? null,
      writeTool: write?.name ?? null,
      remoteFields: pool.map((f) => f.name),
      fields,
    });
  }
  return { version: 1, generatedAt: new Date().toISOString(), allTools: tools.map((t) => t.name), entities };
}

// ---------------------------------------------------------------------------
// Helpers para el runtime: resolución de campos confirmados
// ---------------------------------------------------------------------------

/** Mapping confirmado y persistido: mismo shape que la propuesta pero con sello humano. */
export interface ConfirmedMapping extends MappingProposal {
  confirmedAt: string;
}

export function isMappingConfirmed(m: unknown): m is ConfirmedMapping {
  if (!m || typeof m !== 'object') return false;
  const o = m as Record<string, unknown>;
  return o['version'] === 1 && Array.isArray(o['entities']) && typeof o['confirmedAt'] === 'string';
}

export function entityMappingOf(m: MappingProposal | ConfirmedMapping, id: CanonicalEntityId): EntityMappingProposal | null {
  return m.entities.find((e) => e.entity === id) ?? null;
}

/** Traduce un lead canónico al payload del CRM remoto usando el mapeo confirmado. */
export function mapLeadToRemotePayload(
  mapping: MappingProposal | ConfirmedMapping,
  lead: CanonicalLead
): Record<string, unknown> {
  const em = entityMappingOf(mapping, 'lead');
  const payload: Record<string, unknown> = {};
  if (!em) return payload;
  const canonicalByKey = new Map(CANONICAL_ENTITY_BY_ID['lead'].fields.map((f) => [f.key, f]));
  for (const fp of em.fields) {
    if (!fp.candidate) continue;
    const cf = canonicalByKey.get(fp.canonical);
    if (!cf) continue;
    const value = (lead as unknown as Record<string, unknown>)[cf.leadProp ?? cf.key];
    if (value === undefined || value === null || value === '') continue;
    payload[fp.candidate] = value;
  }
  const canonicalKeys = new Set(CANONICAL_ENTITY_BY_ID['lead'].fields.map((f) => f.key));
  const canonicalProps = new Set(CANONICAL_ENTITY_BY_ID['lead'].fields.map((f) => f.leadProp ?? f.key));
  for (const [k, v] of Object.entries(lead)) {
    if (k === 'id' || k === 'extra' || canonicalKeys.has(k) || canonicalProps.has(k)) continue;
    if (v !== undefined && v !== null && v !== '') payload[k] = v;
  }
  if (lead.extra && typeof lead.extra === 'object') Object.assign(payload, lead.extra);
  return payload;
}
