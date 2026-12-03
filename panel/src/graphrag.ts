/**
 * graphrag.ts - Knowledge graph (GraphRAG) over the brand knowledge base.
 *
 * Phase 2.1 of the SOTA course workflow (docs/workflows/sota-course-workflow.md):
 * LLM triple extraction with strict validation, entity resolution by
 * normalized name, and multi-hop local search (keyword seeds + BFS expansion).
 * Every query is scoped by tenant_id (absolute isolation; the owner-wide
 * scope is resolved one level up by the routes).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import {
  db,
  listGraphragNodes,
  listGraphragEdges,
  insertGraphragNode,
  findGraphragEdge,
  insertGraphragEdge,
  updateGraphragEdgeWeight,
  type GraphragNodeRow,
  type GraphragEdgeRow,
} from './db';
import { chatWithSchema, LlmSchemaError } from './llm';

/**
 * Closed set of node kinds. The LLM may suggest anything; normalizeKind()
 * folds free text into this enum (fallback 'otro').
 */
export const GRAPHRAG_NODE_KINDS = [
  'marca',
  'producto',
  'servicio',
  'persona',
  'organizacion',
  'lugar',
  'concepto',
  'evento',
  'otro',
] as const;
export type GraphragNodeKind = (typeof GRAPHRAG_NODE_KINDS)[number];

/** One validated (subject, predicate, object) triple. */
export interface GraphTriple {
  subject: string;
  predicate: string;
  object: string;
  subjectKind?: GraphragNodeKind;
  objectKind?: GraphragNodeKind;
}

/** Injectable LLM seam: prompt in, raw text out (used by tests). */
export type GraphragLlmFn = (prompt: string) => Promise<string>;

/** Strict schema for the extraction call. */
const TRIPLES_SCHEMA = {
  type: 'object',
  required: ['triples'],
  properties: {
    triples: {
      type: 'array',
      items: {
        type: 'object',
        required: ['sujeto', 'predicado', 'objeto'],
        properties: {
          sujeto: { type: 'string' },
          predicado: { type: 'string' },
          objeto: { type: 'string' },
          tipo_sujeto: { type: 'string' },
          tipo_objeto: { type: 'string' },
        },
      },
    },
  },
} as const;

const EXTRACTION_PROMPT = `Extraé triples de conocimiento del texto del usuario.

Respondé ÚNICAMENTE con un objeto JSON válido (sin markdown ni texto alrededor) con esta forma:
{"triples":[{"sujeto":"...","predicado":"...","objeto":"...","tipo_sujeto":"...","tipo_objeto":"..."}]}

Reglas:
- "sujeto" y "objeto" son entidades concretas (nombres cortos: persona, marca, producto, servicio, lugar, concepto, organización).
- "predicado" es la relación en minúsculas (por ejemplo: "ofrece", "es", "mejora", "instala_en").
- "tipo_sujeto" y "tipo_objeto" son opcionales; usá solo estos valores: marca, producto, servicio, persona, organizacion, lugar, concepto, evento, otro.
- Extraé como máximo 20 triples; priorizá los más relevantes.
- Si el texto no tiene relaciones claras, devolvé {"triples":[]}.`;

/**
 * normalizeEntityName - Canonical form for entity resolution.
 *
 * Lowercase, accents stripped (NFD), whitespace collapsed. "Fibra Óptica" and
 * "fibra optica" normalize to the same key and therefore resolve to one node.
 */
export function normalizeEntityName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Fold a free-text entity type into the closed kind enum. */
function normalizeKind(kind: string | undefined): GraphragNodeKind {
  const k = normalizeEntityName(kind ?? '').replace(/[^a-z]/g, '');
  if ((GRAPHRAG_NODE_KINDS as readonly string[]).includes(k)) return k as GraphragNodeKind;
  if (k === 'empresa' || k === 'compania' || k === 'institucion') return 'organizacion';
  if (k === 'tecnologia' || k === 'tecnica' || k === 'idea') return 'concepto';
  if (k === 'ubicacion' || k === 'zona' || k === 'ciudad' || k === 'pais') return 'lugar';
  return 'otro';
}

/** Normalize a predicate into a stable relation key. */
function normalizePredicate(predicate: string): string {
  return normalizeEntityName(predicate).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'relaciona';
}

/** Default LLM call: structured generation with retry, falling back to the
 *  raw text of the failed attempt so broken triples can still be salvaged. */
async function defaultLlmCall(prompt: string): Promise<string> {
  try {
    const result = await chatWithSchema({ prompt, schema: TRIPLES_SCHEMA as any, temperature: 0.2 });
    return result.text;
  } catch (err) {
    if (err instanceof LlmSchemaError && err.lastRaw) return err.lastRaw;
    throw err;
  }
}

/** Extract the first JSON value from raw model output (fenced or bare). */
function extractJsonCandidate(raw: string): unknown | null {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  const candidates: Array<string | undefined> = [
    fenced?.[1]?.trim(),
    raw.trim(),
    start >= 0 && end > start ? raw.slice(start, end + 1) : undefined,
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      return JSON.parse(candidate);
    } catch {
      // Try the next candidate.
    }
  }
  return null;
}

/** Strict per-triple validation; broken entries are discarded. */
function parseTriples(raw: string): GraphTriple[] {
  const parsed = extractJsonCandidate(raw);
  if (!parsed || typeof parsed !== 'object') return [];
  const triples = (parsed as { triples?: unknown }).triples;
  if (!Array.isArray(triples)) return [];
  const out: GraphTriple[] = [];
  for (const item of triples) {
    if (!item || typeof item !== 'object') continue;
    const t = item as Record<string, unknown>;
    const subject = typeof t.sujeto === 'string' ? t.sujeto.trim() : '';
    const predicate = typeof t.predicado === 'string' ? t.predicado.trim() : '';
    const object = typeof t.objeto === 'string' ? t.objeto.trim() : '';
    // Broken triples (missing/empty/non-string parts) are discarded.
    if (!subject || !predicate || !object) continue;
    if (subject.length > 200 || object.length > 200 || predicate.length > 100) continue;
    if (normalizeEntityName(subject) === normalizeEntityName(object)) continue;
    out.push({
      subject,
      predicate: normalizePredicate(predicate),
      object,
      subjectKind: normalizeKind(typeof t.tipo_sujeto === 'string' ? t.tipo_sujeto : undefined),
      objectKind: normalizeKind(typeof t.tipo_objeto === 'string' ? t.tipo_objeto : undefined),
    });
    if (out.length >= 50) break;
  }
  return out;
}

/**
 * extractTriples - Ask the LLM for (sujeto, predicado, objeto, tipo) triples
 * and validate each one against the strict schema. Broken triples are
 * discarded instead of failing the whole batch.
 *
 * @param text - Source text (brand knowledge, course material, etc.).
 * @param opts.llm - Optional LLM seam for tests; defaults to chatWithSchema.
 * @returns Validated triples (may be empty).
 */
export async function extractTriples(text: string, opts: { llm?: GraphragLlmFn } = {}): Promise<GraphTriple[]> {
  const source = String(text || '').trim();
  if (!source) return [];
  const call = opts.llm ?? defaultLlmCall;
  let raw: string;
  try {
    raw = await call(`${EXTRACTION_PROMPT}\n\nTexto:\n"""${source.slice(0, 12000)}"""`);
  } catch {
    return [];
  }
  return parseTriples(raw);
}

/** Outcome of upserting one triple. */
export interface UpsertTripleResult {
  subjectNodeId: number;
  objectNodeId: number;
  edgeId: number;
  /** 1 when the subject node was created, 0 when an existing one was reused. */
  createdSubject: number;
  createdObject: number;
}

/**
 * resolveNodeId - Entity resolution by normalized name within the tenant.
 *
 * If a node with the same normalized name already exists it is reused;
 * otherwise it is created. Resolution never crosses tenants.
 */
function resolveNodeId(tenantId: string, name: string, kind: GraphragNodeKind): { id: number; created: number } {
  const key = normalizeEntityName(name);
  const existing = listGraphragNodes(tenantId).find((n) => normalizeEntityName(n.name) === key);
  if (existing) return { id: existing.id, created: 0 };
  const id = insertGraphragNode(tenantId, kind, name.trim(), JSON.stringify({ mentions: 1 }));
  return { id, created: 1 };
}

/**
 * upsertTriple - Insert a triple into the tenant's graph.
 *
 * Nodes are resolved by normalized name (reused when they already exist);
 * a repeated (src, dst, relation) edge gets its weight bumped by 1 instead
 * of a duplicate row.
 *
 * @param t - Validated triple.
 * @param tenantId - Owning tenant (mandatory).
 * @param provenance - Optional JSON-able provenance stored on the edge.
 */
export function upsertTriple(t: GraphTriple, tenantId: string, provenance?: Record<string, unknown> | null): UpsertTripleResult {
  const subject = resolveNodeId(tenantId, t.subject, t.subjectKind ?? 'otro');
  const object = resolveNodeId(tenantId, t.object, t.objectKind ?? 'otro');
  const relation = normalizePredicate(t.predicate);
  const existing = findGraphragEdge(tenantId, subject.id, object.id, relation);
  let edgeId: number;
  if (existing) {
    updateGraphragEdgeWeight(existing.id, existing.weight + 1);
    edgeId = existing.id;
  } else {
    edgeId = insertGraphragEdge(
      tenantId,
      subject.id,
      object.id,
      relation,
      1,
      JSON.stringify(provenance ?? { source: 'manual' }),
    );
  }
  return {
    subjectNodeId: subject.id,
    objectNodeId: object.id,
    edgeId,
    createdSubject: subject.created,
    createdObject: object.created,
  };
}

/** Spanish stopwords dropped from query keywords. */
const QUERY_STOPWORDS = new Set([
  'de', 'la', 'el', 'en', 'y', 'a', 'los', 'las', 'del', 'por', 'para', 'con', 'una', 'un',
  'su', 'sus', 'que', 'es', 'al', 'como', 'mas', 'o', 'e', 'u', 'se', 'lo', 'le', 'mi', 'tu',
  'nos', 'les', 'este', 'esta', 'esto', 'esa', 'ese', 'eso', 'son', 'esta', 'estan', 'cual',
]);

/** Hard cap on expanded nodes so a dense graph cannot blow up a search. */
const MAX_EXPANDED_NODES = 150;

/** Subgraph returned by localSearch. */
export interface GraphragSubgraph {
  nodes: GraphragNodeRow[];
  edges: GraphragEdgeRow[];
  /** Parsed provenance of the edges in the subgraph. */
  provenance: Array<Record<string, unknown>>;
  /** Source chunk contents referenced by edge provenance (when available). */
  chunks: string[];
}

function queryKeywords(query: string): string[] {
  return normalizeEntityName(query)
    .split(/[^a-z0-9]+/)
    .map((k) => k.trim())
    .filter((k) => k.length >= 3 && !QUERY_STOPWORDS.has(k));
}

/**
 * localSearch - Multi-hop local search over the tenant's graph.
 *
 * Seed: nodes whose name matches the query keywords (exact token match scores
 * higher than substring match); vectorial seeding can replace this once node
 * embeddings exist. Expansion: BFS over edges up to maxHops. Everything is
 * filtered by tenant_id.
 *
 * @param tenantId - Owning tenant (null = owner-wide scope, resolved by routes).
 * @param query - Free-text query.
 * @param opts.maxHops - BFS depth (default 2).
 * @param opts.topK - Seed cap (default 8).
 */
export function localSearch(
  tenantId: string | null,
  query: string,
  opts: { maxHops?: number; topK?: number } = {},
): GraphragSubgraph {
  const empty: GraphragSubgraph = { nodes: [], edges: [], provenance: [], chunks: [] };
  const keywords = queryKeywords(query);
  if (keywords.length === 0) return empty;

  const maxHops = Math.max(1, Math.min(4, opts.maxHops ?? 2));
  const topK = Math.max(1, opts.topK ?? 8);
  const allNodes = listGraphragNodes(tenantId);

  // Seed: keyword match over node names.
  const scored = allNodes
    .map((node) => {
      const nameKey = normalizeEntityName(node.name);
      const nameTokens = new Set(nameKey.split(' '));
      let score = 0;
      for (const kw of keywords) {
        if (nameTokens.has(kw)) score += 2;
        else if (nameKey.includes(kw)) score += 1;
      }
      return { node, score };
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.node.id - b.node.id)
    .slice(0, topK);

  if (scored.length === 0) return empty;

  const seedIds = scored.map((s) => s.node.id);
  const visited = new Set<number>(seedIds);
  const collectedEdges = new Map<number, GraphragEdgeRow>();
  let frontier = [...seedIds];
  const allEdges = listGraphragEdges(tenantId);

  for (let hop = 0; hop < maxHops && frontier.length > 0; hop++) {
    const frontierSet = new Set(frontier);
    const nextFrontier: number[] = [];
    for (const edge of allEdges) {
      if (collectedEdges.has(edge.id)) continue;
      const fromSrc = frontierSet.has(edge.src_node);
      const fromDst = frontierSet.has(edge.dst_node);
      if (!fromSrc && !fromDst) continue;
      collectedEdges.set(edge.id, edge);
      const other = fromSrc ? edge.dst_node : edge.src_node;
      if (!visited.has(other)) {
        if (visited.size >= MAX_EXPANDED_NODES) continue;
        visited.add(other);
        nextFrontier.push(other);
      }
    }
    frontier = nextFrontier;
  }

  const nodeIds = new Set<number>(visited);
  const nodes = allNodes.filter((n) => nodeIds.has(n.id));
  const edges = [...collectedEdges.values()];

  const provenance: Array<Record<string, unknown>> = [];
  const chunkRefs = new Map<string, { source: string; chunkIndex: number }>();
  for (const edge of edges) {
    if (!edge.provenance_json) continue;
    try {
      const parsed = JSON.parse(edge.provenance_json) as Record<string, unknown>;
      provenance.push(parsed);
      const source = typeof parsed.source === 'string' ? parsed.source : typeof parsed.chunkSource === 'string' ? parsed.chunkSource : null;
      const chunkIndex = typeof parsed.chunkIndex === 'number' ? parsed.chunkIndex : null;
      if (source !== null && chunkIndex !== null) {
        chunkRefs.set(`${source}#${chunkIndex}`, { source, chunkIndex });
      }
    } catch {
      // Provenance is best-effort; skip unparseable rows.
    }
  }

  const chunks: string[] = [];
  if (chunkRefs.size > 0) {
    try {
      for (const ref of chunkRefs.values()) {
        const row = db
          .prepare('SELECT content FROM site_context_chunks WHERE source = ? AND chunk_index = ?')
          .get(ref.source, ref.chunkIndex) as { content: string } | undefined;
        if (row && !chunks.includes(row.content)) chunks.push(row.content);
      }
    } catch {
      // Chunk table may not exist in every environment; chunks stay empty.
    }
  }

  return { nodes, edges, provenance, chunks };
}
