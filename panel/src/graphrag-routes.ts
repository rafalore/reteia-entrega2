/**
 * graphrag-routes.ts - Admin UI for the knowledge graph (GraphRAG).
 *
 * Routes under /admin/knowledge/graph: status + extract-from-text +
 * graph search. Feature flag `graphrag` is OFF by default (DEFAULT_OFF
 * pattern): when OFF the GET shows a friendly notice with a link to
 * Configuración → Módulos instead of the tools (never a 403). Forms are
 * plain POSTs: the layout injects _csrf and csrfMiddleware covers /admin/*.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { Hono } from 'hono';
import { layout, escapeHtml, helpLink } from './views';
import { getFeatureOverride, graphragCounts, type GraphragNodeRow, type GraphragEdgeRow } from './db';
import { extractTriples, upsertTriple, localSearch, type GraphragSubgraph } from './graphrag';
import { getTenantContext, tenantIdForInsert } from './tenant';

const PAGE_PATH = '/admin/knowledge/graph';
const BOOK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;margin-right:8px"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>';

type RequireAuth = (handler: (c: any, user: any) => Promise<Response> | Response, ...permissions: string[]) => (c: any) => Promise<Response>;

/** Flag gate: DEFAULT_OFF, so anything other than an explicit true is OFF. */
function graphragEnabled(): boolean {
  return getFeatureOverride('graphrag') === true;
}

/** Read scope: the owner sees every tenant; tenant users only their own. */
function tenantReadScope(c: any): string | undefined {
  const ctx = getTenantContext(c);
  return ctx.isOwner ? undefined : ctx.tenantId ?? undefined;
}

/** Write scope: owner writes into the default tenant. */
function tenantWriteId(c: any): string {
  return tenantIdForInsert(getTenantContext(c));
}

function redirectWithMessage(c: any, message: string, isError = false) {
  return c.redirect(`${PAGE_PATH}?message=${encodeURIComponent(message)}&error=${isError ? '1' : '0'}`);
}

/** Friendly notice shown when the module is OFF (no 403). */
function graphragDisabledPage(user: { username: string; role: string }): string {
  return layout(
    'Grafo de conocimiento',
    `
    <section class="hero">
      <h1>${BOOK_SVG} Grafo de conocimiento</h1>
      <p>Convertí el conocimiento de marca en un grafo de entidades y relaciones para explorarlo por saltos.</p>
    </section>
    <div class="card">
      <h2>Módulo no activado</h2>
      <p>El grafo de conocimiento viene apagado por defecto. Podés activarlo desde
        <a href="/admin/modules">Configurar → Módulos</a>, en la sección <strong>Inteligencia artificial</strong>.</p>
    </div>
    `,
    user,
  );
}

function nodeName(nodes: GraphragNodeRow[], id: number): string {
  return nodes.find((n) => n.id === id)?.name ?? `#${id}`;
}

/** Render the search results section (nodes + edges + source chunks). */
function searchResultsHtml(scope: string, query: string, hops: number, result: GraphragSubgraph): string {
  if (result.nodes.length === 0) {
    return `
      <div class="card">
        <h2>Resultados de búsqueda</h2>
        <p style="color:var(--muted)">No se encontraron entidades para <strong>${escapeHtml(query)}</strong> en el grafo${scope ? '' : ' (todos los tenants)'}.</p>
      </div>`;
  }
  const nodeRows = result.nodes
    .map((n) => `<tr><td><strong>${escapeHtml(n.name)}</strong></td><td>${escapeHtml(n.kind)}</td></tr>`)
    .join('');
  const edgeRows = result.edges.length
    ? result.edges
        .map((e) => `<tr><td>${escapeHtml(nodeName(result.nodes, e.src_node))}</td><td>—${escapeHtml(e.relation)}→</td><td>${escapeHtml(nodeName(result.nodes, e.dst_node))}</td><td>${e.weight}</td></tr>`)
        .join('')
    : '<tr><td colspan="4" style="color:var(--muted)">Sin relaciones dentro de la profundidad elegida.</td></tr>';
  const chunkBlock = result.chunks.length
    ? `
      <h3>Fragmentos fuente</h3>
      ${result.chunks.map((ch) => `<pre style="white-space:pre-wrap;background:var(--muted);padding:12px;border-radius:8px;color:var(--text);margin-bottom:8px">${escapeHtml(ch.slice(0, 600))}</pre>`).join('')}`
    : '';
  return `
    <div class="card">
      <h2>Resultados de búsqueda</h2>
      <p style="color:var(--muted)">Consulta: <strong>${escapeHtml(query)}</strong> · Profundidad: ${hops} salto${hops === 1 ? '' : 's'} · ${result.nodes.length} entidades, ${result.edges.length} relaciones.</p>
      <div class="table-wrap"><table>
        <thead><tr><th>Entidad</th><th>Tipo</th></tr></thead>
        <tbody>${nodeRows}</tbody>
      </table></div>
      <h3 style="margin-top:16px">Relaciones</h3>
      <div class="table-wrap"><table>
        <thead><tr><th>Sujeto</th><th>Relación</th><th>Objeto</th><th>Peso</th></tr></thead>
        <tbody>${edgeRows}</tbody>
      </table></div>
      ${chunkBlock}
    </div>`;
}

/** Main graph page: status, extract form, search form and (optional) results. */
function graphPage(
  user: { username: string; role: string },
  scope: string | undefined,
  message?: string,
  isError = false,
  search?: { query: string; hops: number; result: GraphragSubgraph },
): string {
  const counts = graphragCounts(scope ?? null);
  const scopeLabel = scope
    ? `Tenant <strong>${escapeHtml(scope)}</strong>`
    : 'Todos los tenants (vista del dueño)';
  return layout(
    'Grafo de conocimiento',
    `
    <section class="hero">
      <h1>${BOOK_SVG} Grafo de conocimiento ${helpLink('guides/RAG.md', 'Ayuda')}</h1>
      <p>Extracción de entidades y relaciones sobre el conocimiento de marca, con búsqueda local multi-salto. Los datos quedan aislados por tenant.</p>
    </section>
    ${message ? `<div class="alert ${isError ? 'error' : 'success'}">${escapeHtml(message)}</div>` : ''}
    <div class="card">
      <h2>Estado</h2>
      <p>${scopeLabel}</p>
      <p><strong>${counts.nodes}</strong> entidades · <strong>${counts.edges}</strong> relaciones</p>
    </div>
    <div class="card">
      <h2>Extraer del texto</h2>
      <p class="hint">Pegá un texto de conocimiento de marca (o del curso) y la IA extrae triples sujeto-predicado-objeto que se cargan en el grafo.</p>
      <form method="POST" action="${PAGE_PATH}/extract">
        <label>Texto</label>
        <textarea name="text" rows="8" placeholder="Comway ofrece fibra óptica dedicada para empresas..."></textarea>
        <div class="actions" style="margin-top:12px">
          <button type="submit">Extraer y cargar</button>
        </div>
      </form>
    </div>
    <div class="card">
      <h2>Buscar en el grafo</h2>
      <form method="POST" action="${PAGE_PATH}/search">
        <label>Consulta</label>
        <input type="text" name="q" placeholder="¿Sobre qué querés descubrir relaciones?" value="${escapeHtml(search?.query ?? '')}">
        <label>Profundidad</label>
        <select name="hops">
          <option value="1" ${search?.hops === 1 ? 'selected' : ''}>1 salto (relaciones directas)</option>
          <option value="2" ${(search?.hops ?? 2) === 2 ? 'selected' : ''}>2 saltos (directas + indirectas)</option>
          <option value="3" ${search?.hops === 3 ? 'selected' : ''}>3 saltos (máximo)</option>
        </select>
        <div class="actions" style="margin-top:12px">
          <button type="submit">Buscar</button>
        </div>
      </form>
    </div>
    ${search ? searchResultsHtml(scope ?? '', search.query, search.hops, search.result) : ''}
    `,
    user,
  );
}

/**
 * createGraphragRoutes - Build the /admin/knowledge/graph router.
 *
 * @param requireAuth - Permission-aware middleware factory from index.ts.
 */
export function createGraphragRoutes(requireAuth: RequireAuth) {
  const app = new Hono();

  app.get('/', requireAuth(async (c: any, user: any) => {
    if (!graphragEnabled()) {
      return c.html(graphragDisabledPage(user));
    }
    return c.html(graphPage(user, tenantReadScope(c), c.req.query('message'), c.req.query('error') === '1'));
  }, 'prompts.view'));

  app.post('/extract', requireAuth(async (c: any, _user: any) => {
    if (!graphragEnabled()) {
      // CW-202: the sidebar group is "Configurar", not "Configuración" — menu copy fix.
      return redirectWithMessage(c, 'El grafo de conocimiento no está activado. Activá el módulo desde Configurar → Módulos.', true);
    }
    const body = await c.req.parseBody();
    const text = String(body.text || '').trim();
    if (!text) {
      return redirectWithMessage(c, 'Pegá un texto para extraer triples.', true);
    }
    const tenantId = tenantWriteId(c);
    const triples = await extractTriples(text);
    let loaded = 0;
    for (const t of triples) {
      upsertTriple(t, tenantId, { source: 'extract', at: new Date().toISOString() });
      loaded++;
    }
    if (loaded === 0) {
      return redirectWithMessage(c, 'No se pudieron extraer triples válidos del texto. Probá con un texto más descriptivo.', true);
    }
    return redirectWithMessage(c, `${loaded} triple${loaded === 1 ? '' : 's'} cargado${loaded === 1 ? '' : 's'} en el grafo.`);
  }, 'prompts.edit'));

  app.post('/search', requireAuth(async (c: any, user: any) => {
    if (!graphragEnabled()) {
      // CW-202: the sidebar group is "Configurar", not "Configuración" — menu copy fix.
      return redirectWithMessage(c, 'El grafo de conocimiento no está activado. Activá el módulo desde Configurar → Módulos.', true);
    }
    const body = await c.req.parseBody();
    const query = String(body.q || '').trim();
    const hopsRaw = parseInt(String(body.hops || '2'), 10);
    const hops = Number.isFinite(hopsRaw) ? Math.min(3, Math.max(1, hopsRaw)) : 2;
    const scope = tenantReadScope(c);
    if (!query) {
      return c.html(graphPage(user, scope, 'Escribí una consulta para buscar en el grafo.', true));
    }
    const result = localSearch(scope ?? null, query, { maxHops: hops, topK: 8 });
    return c.html(graphPage(user, scope, undefined, false, { query, hops, result }));
  }, 'prompts.view'));

  return app;
}
