/**
 * graphrag.test.ts - Tests for the knowledge graph (GraphRAG, CW-197).
 *
 * Covers: extraction discarding broken triples, entity resolution by
 * normalized name, 2-hop BFS bringing indirect relations, absolute tenant
 * isolation, and the DEFAULT_OFF feature flag showing a friendly notice.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { db, setFeatureOverride, deleteFeatureOverride } from './db';
import { extractTriples, upsertTriple, localSearch, normalizeEntityName } from './graphrag';
import { createGraphragRoutes } from './graphrag-routes';

const TENANT_A = 'graphrag-test-tenant-a';
const TENANT_B = 'graphrag-test-tenant-b';

function cleanTenant(tenantId: string) {
  db.prepare('DELETE FROM graphrag_edges WHERE tenant_id = ?').run(tenantId);
  db.prepare('DELETE FROM graphrag_nodes WHERE tenant_id = ?').run(tenantId);
}

/** requireAuth stand-in: injects a fixed tenant user like index.ts does. */
const requireAuth = (handler: (c: any, user: any) => Promise<Response> | Response) => {
  return async (c: any) => {
    const user = { username: 'graphrag-tester', role: 'admin', tenant_id: TENANT_A };
    c.set('user', user);
    c.set('tenantContext', { tenantId: TENANT_A, partnerId: null, isOwner: false });
    return handler(c, user);
  };
};

const app = createGraphragRoutes(requireAuth as any);

describe('graphrag extraction', () => {
  it('descarta triples rotos y conserva los válidos', async () => {
    const llm = async () => JSON.stringify({
      triples: [
        { sujeto: 'Comway', predicado: 'ofrece', objeto: 'Fibra Óptica', tipo_sujeto: 'organizacion', tipo_objeto: 'producto' },
        { sujeto: 'Triple roto' }, // falta predicado y objeto
        { sujeto: 'Comway', predicado: 'tiene', objeto: 123 }, // objeto no es string
        { sujeto: '', predicado: 'es', objeto: 'Vacío' }, // sujeto vacío
        { sujeto: 'Fibra Óptica', predicado: 'Mejora', objeto: 'Conectividad', tipo_objeto: 'concepto' },
      ],
    });
    const triples = await extractTriples('Comway ofrece fibra óptica y mejora la conectividad.', { llm });
    expect(triples.length).toBe(2);
    expect(triples[0].subject).toBe('Comway');
    expect(triples[0].object).toBe('Fibra Óptica');
    expect(triples[0].predicate).toBe('ofrece');
    expect(triples[0].subjectKind).toBe('organizacion');
    expect(triples[0].objectKind).toBe('producto');
    expect(triples[1].objectKind).toBe('concepto');
  });

  it('devuelve [] cuando el LLM no produce JSON parseable', async () => {
    const llm = async () => 'no soy json';
    const triples = await extractTriples('texto sin triples', { llm });
    expect(triples).toEqual([]);
  });

  it('devuelve [] con texto vacío sin llamar al LLM', async () => {
    let called = false;
    const llm = async () => { called = true; return '{"triples":[]}'; };
    const triples = await extractTriples('   ', { llm });
    expect(triples).toEqual([]);
    expect(called).toBe(false);
  });

  it('parsea respuestas con bloque fenced de markdown', async () => {
    const llm = async () => '```json\n{"triples":[{"sujeto":"A","predicado":"es","objeto":"B"}]}\n```';
    const triples = await extractTriples('algo', { llm });
    expect(triples.length).toBe(1);
    expect(triples[0].object).toBe('B');
  });
});

describe('graphrag entity resolution + search', () => {
  beforeEach(() => {
    cleanTenant(TENANT_A);
    cleanTenant(TENANT_B);
  });

  afterEach(() => {
    cleanTenant(TENANT_A);
    cleanTenant(TENANT_B);
  });

  it('une "Fibra Óptica" y "fibra optica" en un solo nodo', () => {
    upsertTriple({ subject: 'Fibra Óptica', predicate: 'es', object: 'Tecnología' }, TENANT_A);
    upsertTriple({ subject: 'fibra optica', predicate: 'mejora', object: 'Conectividad' }, TENANT_A);
    const nodes = db.prepare('SELECT * FROM graphrag_nodes WHERE tenant_id = ?').all(TENANT_A) as any[];
    const fibra = nodes.filter((n) => normalizeEntityName(n.name) === 'fibra optica');
    expect(fibra.length).toBe(1);
    expect(fibra[0].name).toBe('Fibra Óptica'); // conserva el nombre original
    expect(nodes.length).toBe(3);
    const edges = db.prepare('SELECT * FROM graphrag_edges WHERE tenant_id = ?').all(TENANT_A) as any[];
    expect(edges.length).toBe(2);
    // Ambas aristas parten del mismo nodo resuelto ("fibra optica" reusó el nodo).
    expect(new Set(edges.map((e) => e.src_node)).size).toBe(1);
    expect(edges[0].src_node).toBe(fibra[0].id);
  });

  it('re-ingresar el mismo triple sube el peso en vez de duplicar la arista', () => {
    const t = { subject: 'Comway', predicate: 'ofrece', object: 'Fibra Óptica' };
    upsertTriple(t, TENANT_A);
    upsertTriple(t, TENANT_A);
    const edges = db.prepare('SELECT * FROM graphrag_edges WHERE tenant_id = ?').all(TENANT_A) as any[];
    expect(edges.length).toBe(1);
    expect(edges[0].weight).toBe(2);
  });

  it('BFS a 2 saltos trae relaciones indirectas', () => {
    upsertTriple({ subject: 'Comway', predicate: 'ofrece', object: 'Fibra Óptica' }, TENANT_A);
    upsertTriple({ subject: 'Fibra Óptica', predicate: 'mejora', object: 'Conectividad' }, TENANT_A);
    upsertTriple({ subject: 'Conectividad', predicate: 'habilita', object: 'Teletrabajo' }, TENANT_A);

    const two = localSearch(TENANT_A, 'Comway', { maxHops: 2, topK: 8 });
    const names = two.nodes.map((n) => n.name);
    expect(names).toContain('Comway');
    expect(names).toContain('Fibra Óptica');
    expect(names).toContain('Conectividad'); // indirecta a 2 saltos
    expect(names).not.toContain('Teletrabajo'); // 3 saltos, fuera del alcance
    expect(two.edges.length).toBe(2);

    const one = localSearch(TENANT_A, 'Comway', { maxHops: 1, topK: 8 });
    expect(one.nodes.map((n) => n.name)).not.toContain('Conectividad');
  });

  it('un tenant no ve nada del grafo de otro tenant', () => {
    upsertTriple({ subject: 'Comway', predicate: 'ofrece', object: 'Fibra Óptica' }, TENANT_A);
    const result = localSearch(TENANT_B, 'Comway', { maxHops: 2, topK: 8 });
    expect(result.nodes).toEqual([]);
    expect(result.edges).toEqual([]);
    const nodes = db.prepare('SELECT COUNT(*) AS n FROM graphrag_nodes WHERE tenant_id = ?').get(TENANT_B) as any;
    expect(nodes.n).toBe(0);
  });
});

describe('graphrag routes + feature flag', () => {
  beforeEach(() => {
    cleanTenant(TENANT_A);
    deleteFeatureOverride('graphrag');
  });

  afterEach(() => {
    cleanTenant(TENANT_A);
    deleteFeatureOverride('graphrag');
  });

  it('flag OFF → GET muestra aviso amable con link a Módulos (no 403, sin herramientas)', async () => {
    const res = await app.request('/');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('no activado');
    expect(html).toContain('/admin/modules');
    expect(html).not.toContain('Extraer del texto');
    expect(html).not.toContain('Buscar en el grafo');
  });

  it('flag ON → GET muestra estado y formularios del tenant', async () => {
    setFeatureOverride('graphrag', true);
    upsertTriple({ subject: 'Comway', predicate: 'ofrece', object: 'Fibra Óptica' }, TENANT_A);
    const res = await app.request('/');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Grafo de conocimiento');
    expect(html).toContain('Extraer del texto');
    expect(html).toContain('Buscar en el grafo');
    expect(html).toContain('2</strong> entidades');
    expect(html).toContain(TENANT_A);
  });

  it('POST /search renderiza resultados dentro del tenant', async () => {
    setFeatureOverride('graphrag', true);
    upsertTriple({ subject: 'Comway', predicate: 'ofrece', object: 'Fibra Óptica' }, TENANT_A);
    const body = new URLSearchParams({ q: 'Comway', hops: '2' });
    const res = await app.request('/search', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Resultados de búsqueda');
    expect(html).toContain('Fibra Óptica');
  });
});
