/**
 * api-docs.ts - API reference scanner and generator.
 *
 * Scans panel route modules and the MCP server source to produce an
 * OpenAPI-like specification and a Spanish user guide. The generator is
 * invoked by `scripts/generate-api-docs.ts` to update static docs.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { resolve, dirname } from 'path';

/** A single HTTP route discovered in a source file. */
export interface ApiRoute {
  /** HTTP method (get, post, put, delete, patch, use, route). */
  method: string;
  /** Route path as defined in Hono. */
  path: string;
  /** Description extracted from preceding comments. */
  description: string;
  /** Source file where the route was found. */
  source: string;
  /** 1-based line number. */
  line: number;
}

/** A single MCP tool parameter. */
export interface McpToolParameter {
  name: string;
  type: string;
  required: boolean;
  description?: string;
}

/** A single MCP tool definition. */
export interface McpTool {
  name: string;
  description: string;
  parameters: McpToolParameter[];
}

/** Minimal OpenAPI-like specification shape. */
export interface OpenApiSpec {
  openapi: string;
  info: {
    title: string;
    version: string;
    description: string;
  };
  paths: Record<
    string,
    Record<
      string,
      {
        summary?: string;
        description?: string;
        operationId?: string;
        tags?: string[];
        parameters?: Array<{
          name: string;
          in: string;
          required?: boolean;
          schema?: { type?: string };
        }>;
        responses?: Record<string, { description: string }>;
      }
    >
  >;
  tags: Array<{ name: string; description: string }>;
  'x-mcp-tools': McpTool[];
}

/**
 * scanRoutes - Extract Hono route definitions from TypeScript source text.
 *
 * Matches calls such as `app.get('/path', ...)`, `router.post(...)` and
 * `app.route('/prefix', subRouter)`. Leading single-line comments are used
 * as the route description.
 *
 * @param source - Full source text.
 * @param fileName - Logical source name for diagnostics.
 * @returns Discovered routes sorted by path and method.
 */
export function scanRoutes(source: string, fileName: string): ApiRoute[] {
  const routes: ApiRoute[] = [];
  const lines = source.split('\n');
  let pendingComments: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    const commentMatch = trimmed.match(/^\/\/\s?(.*)$/);
    if (commentMatch) {
      pendingComments.push(commentMatch[1].trim());
      continue;
    }

    if (trimmed === '') {
      pendingComments = [];
      continue;
    }

    const routeMatch = trimmed.match(
      /\b(app|router|routes|\w+Routes)\.(get|post|put|delete|patch|use|route)\s*\(\s*['"`]([^'"`]+)['"`]/i,
    );
    if (routeMatch) {
      const handler = routeMatch[2].toLowerCase();
      const path = routeMatch[3];
      // Skip wildcard-only middleware paths that do not represent real endpoints.
      if (path === '*' || path.trim() === '') {
        pendingComments = [];
        continue;
      }
      const description = pendingComments.join(' ').trim();
      routes.push({
        method: handler,
        path,
        description,
        source: fileName,
        line: i + 1,
      });
      pendingComments = [];
    } else {
      // Keep the last comment only when chaining Hono methods on the same line is possible.
      // For simplicity we reset; this avoids unrelated comments being attached.
      pendingComments = [];
    }
  }

  return routes.sort((a, b) => {
    if (a.path !== b.path) return a.path.localeCompare(b.path);
    return a.method.localeCompare(b.method);
  });
}

/**
 * scanRouteFiles - Read a set of source files and extract routes from each.
 *
 * @param files - Absolute or relative paths to TypeScript route modules.
 * @returns Flattened route list.
 */
export function scanRouteFiles(files: string[]): ApiRoute[] {
  const all: ApiRoute[] = [];
  for (const file of files) {
    try {
      const source = readFileSync(file, 'utf-8');
      const routes = scanRoutes(source, file.replace(/^.*[\\/]/, ''));
      all.push(...routes);
    } catch (err: any) {
      // Continue gracefully if a file is missing or unreadable.
      // eslint-disable-next-line no-console
      console.warn(`[api-docs] could not scan ${file}: ${err.message}`);
    }
  }
  return all;
}

/**
 * tagForRoute - Derive a documentation tag from the route path.
 *
 * @param path - Hono route path.
 * @returns Human-readable tag name.
 */
export function tagForRoute(path: string): string {
  if (path.startsWith('/api/internal/')) return 'Internal API';
  if (path.startsWith('/api/extension/')) return 'Browser Extension';
  if (path.startsWith('/api/')) return 'Public API';
  if (path.startsWith('/admin/api/')) return 'Panel API';
  if (path.startsWith('/admin/')) {
    const segments = path.slice('/admin/'.length).split('/');
    const first = segments.find((s) => s && s !== '*');
    if (!first) return 'Admin';
    return first
      .split('-')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  }
  if (path.startsWith('/mcp/')) return 'MCP';
  if (path.startsWith('/webhook/')) return 'Webhooks';
  return 'Other';
}

/**
 * extractPathParameters - Return Hono path parameters such as `:id`.
 *
 * @param path - Route path.
 * @returns Array of parameter names.
 */
function extractPathParameters(path: string): string[] {
  const params: string[] = [];
  const regex = /:([^/]+)/g;
  for (const match of path.matchAll(regex)) {
    params.push(match[1]);
  }
  return params;
}

/**
 * buildOpenApiSpec - Build an OpenAPI-like document from routes and MCP tools.
 *
 * @param routes - Routes discovered by scanRouteFiles/scanRoutes.
 * @param tools - MCP tools discovered by extractMcpTools.
 * @param info - API metadata.
 * @returns OpenAPI-like specification object.
 */
export function buildOpenApiSpec(
  routes: ApiRoute[],
  tools: McpTool[],
  info: { title: string; version: string; description: string } = {
    title: 'Reteia Panel API',
    version: '1.0.0',
    description: 'Auto-generated reference of panel HTTP routes and MCP tools.',
  },
): OpenApiSpec {
  const paths: OpenApiSpec['paths'] = {};
  const tagSet = new Map<string, string>();

  for (const route of routes) {
    if (!paths[route.path]) paths[route.path] = {};
    const method = route.method === 'route' ? 'mount' : route.method;
    const tag = tagForRoute(route.path);
    tagSet.set(tag, tag);

    const parameters = extractPathParameters(route.path).map((name) => ({
      name,
      in: 'path',
      required: true,
      schema: { type: 'string' },
    }));

    paths[route.path][method] = {
      summary: route.description || `${method.toUpperCase()} ${route.path}`,
      description: route.description || undefined,
      operationId: `${method}${route.path.replace(/[^a-zA-Z0-9]/g, '_')}`,
      tags: [tag],
      parameters: parameters.length > 0 ? parameters : undefined,
      responses: {
        '200': { description: 'Successful response' },
        '401': { description: 'Unauthorized' },
        '403': { description: 'Forbidden' },
        '404': { description: 'Not found' },
      },
    };
  }

  const tags = Array.from(tagSet.entries())
    .map(([name]) => ({ name, description: `${name} endpoints` }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    openapi: '3.0.0',
    info,
    paths,
    tags,
    'x-mcp-tools': tools,
  };
}

/**
 * extractMcpToolsFromSource - Parse MCP tool definitions from source text.
 *
 * Locates `buildToolsList` and extracts tool names, descriptions and input schemas.
 *
 * @param source - Full MCP server source text.
 * @returns Discovered MCP tools.
 */
export function extractMcpToolsFromSource(source: string): McpTool[] {
  const tools: McpTool[] = [];
  const functionMatch = source.match(/function\s+buildToolsList\s*\([^)]*\)\s*\{/);
  if (!functionMatch || functionMatch.index === undefined) return tools;

  let braceDepth = 1;
  let pos = functionMatch.index + functionMatch[0].length;
  while (braceDepth > 0 && pos < source.length) {
    const char = source[pos];
    if (char === '{') braceDepth++;
    if (char === '}') braceDepth--;
    pos++;
  }
  const body = source.slice(functionMatch.index + functionMatch[0].length, pos - 1);

  // Split into top-level tool objects. Each tool starts with `{ name: '...',`.
  const toolBlocks = body.split(/\{\s*name:\s*'/).slice(1);

  for (const block of toolBlocks) {
    const nameEnd = block.indexOf("',");
    if (nameEnd < 0) continue;
    const name = block.slice(0, nameEnd);

    const descriptionMatch = block.match(/description:\s*'((?:[^'\\]|\\.)*)'/s);
    const description = descriptionMatch
      ? descriptionMatch[1].replace(/\\'/g, "'")
      : '';

    const properties: McpToolParameter[] = [];
    const required: string[] = [];

    const requiredMatch = block.match(/required:\s*\[([^\]]*)\]/s);
    if (requiredMatch) {
      requiredMatch[1]
        .split(',')
        .map((s) => s.trim().replace(/^['"]|['"]$/g, ''))
        .filter(Boolean)
        .forEach((r) => { required.push(r); });
    }

    const propsMatch = block.match(/properties:\s*\{([\s\S]*?)\n\s*\},\s*\n\s*required:/s);
    if (propsMatch) {
      const propsBlock = propsMatch[1];
      const propRegex = /(\w+):\s*\{([^}]+)\}/g;
      for (const propMatch of propsBlock.matchAll(propRegex)) {
        const propName = propMatch[1];
        const propBody = propMatch[2];
        const typeMatch = propBody.match(/type:\s*'([^']+)'/);
        const descMatch = propBody.match(/description:\s*'((?:[^'\\]|\\.)*)'/s);
        properties.push({
          name: propName,
          type: typeMatch ? typeMatch[1] : 'unknown',
          required: required.includes(propName),
          description: descMatch ? descMatch[1].replace(/\\'/g, "'") : undefined,
        });
      }
    }

    tools.push({ name, description, parameters: properties });
  }

  return tools.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * extractMcpTools - Parse MCP tool definitions from the server source file.
 *
 * Reads `src/mcp/server.ts` (or the provided path), locates `buildToolsList`,
 * and extracts tool names, descriptions and input schemas.
 *
 * @param filePath - Path to the MCP server module.
 * @returns Discovered MCP tools.
 */
export function extractMcpTools(filePath: string): McpTool[] {
  let source: string;
  try {
    source = readFileSync(filePath, 'utf-8');
  } catch (err: any) {
    console.warn(`[api-docs] could not read MCP server ${filePath}: ${err.message}`);
    return [];
  }
  return extractMcpToolsFromSource(source);
}

/**
 * renderApiReferenceMarkdown - Render a Spanish user guide from the spec.
 *
 * @param spec - OpenAPI-like specification.
 * @returns Markdown content.
 */
export function renderApiReferenceMarkdown(spec: OpenApiSpec): string {
  const lines: string[] = [];

  /* Front-matter with the regeneration date so validate-docs stays green. */
  const today = new Date().toISOString().slice(0, 10);
  lines.push('---');
  lines.push('title: 📡 Referencia de API');
  lines.push('description: Endpoints REST del panel, herramientas MCP disponibles y webhooks salientes. Contenido generado automáticamente desde el código fuente.');
  lines.push('audience: developer');
  lines.push('tags: [api, reference, mcp, webhooks, generated]');
  lines.push(`last_verified: ${today}`);
  lines.push('status: generated');
  lines.push('---');
  lines.push('');

  lines.push('> [!INFO]');
  lines.push('> Referencia de API generada automáticamente desde el código fuente del panel.');
  lines.push('');
  lines.push('# 📡 Referencia de API');
  lines.push('');
  lines.push('Esta guía describe los endpoints REST del panel, las herramientas MCP disponibles y los webhooks salientes. El contenido se regenera automáticamente ejecutando `bun run scripts/generate-api-docs.ts`.');
  lines.push('');

  lines.push('## 🔐 Autenticación');
  lines.push('');
  // CW-202: menu copies — sidebar groups are "Configurar" / "Administrar", not "Configuración".
  lines.push('- **Rutas de administración (`/admin/*`)**: requieren sesión de usuario vía cookie JWT. Algunas rutas también requieren permisos RBAC específicos.');
  lines.push('- **MCP server (`/mcp/*` o `/v1/*`)**: requiere API key configurada en **Configurar → Conexión con SgChat**. Enviarla como header `Authorization: Bearer <api-key>` o `X-API-Key: <api-key>`.');
  lines.push('- **API pública (`/api/*`)**: varía según el endpoint. La extensión de navegador usa scoped API keys.');
  lines.push('');

  lines.push('## 🌐 Endpoints del panel');
  lines.push('');
  lines.push('Las rutas están agrupadas por área funcional. Los métodos `mount` indican que bajo ese prefijo se monta un sub-router con más endpoints.');
  lines.push('');

  const routesByTag = new Map<string, ApiRoute[]>();
  for (const [path, methods] of Object.entries(spec.paths)) {
    for (const [method, op] of Object.entries(methods)) {
      const tag = op.tags?.[0] ?? 'Other';
      if (!routesByTag.has(tag)) routesByTag.set(tag, []);
      routesByTag.get(tag)!.push({
        method,
        path,
        description: op.description ?? '',
        source: '',
        line: 0,
      });
    }
  }

  for (const tag of Array.from(routesByTag.keys()).sort()) {
    lines.push(`### ${tag}`);
    lines.push('');
    lines.push('| Método | Ruta | Descripción |');
    lines.push('|---|---|---|');
    for (const route of routesByTag.get(tag)!) {
      const methodBadge = route.method.toUpperCase();
      const desc = route.description || '—';
      lines.push(`| ${methodBadge} | \`${route.path}\` | ${desc} |`);
    }
    lines.push('');
  }

  lines.push('## 🛠️ Herramientas MCP');
  lines.push('');
  lines.push('El servidor MCP expone las siguientes herramientas para integraciones externas (por ejemplo, SgChat). La lista puede restringirse desde **Configurar → Conexión con SgChat → Herramientas permitidas**.');
  lines.push('');

  for (const tool of spec['x-mcp-tools']) {
    lines.push(`### ${tool.name}`);
    lines.push('');
    lines.push(tool.description || 'Sin descripción.');
    lines.push('');
    if (tool.parameters.length > 0) {
      lines.push('| Parámetro | Tipo | Requerido | Descripción |');
      lines.push('|---|---|---|---|');
      for (const p of tool.parameters) {
        lines.push(`| ${p.name} | ${p.type} | ${p.required ? 'Sí' : 'No'} | ${p.description || '—'} |`);
      }
      lines.push('');
    }
  }

  lines.push('## 🪝 Webhooks salientes');
  lines.push('');
  lines.push('El panel puede notificar eventos a URLs configuradas por el usuario en **Administrar → Avisos automáticos**. Los eventos soportados incluyen cambios de estado en publicaciones, generaciones completadas y reportes listos. Para más detalles ver la guía de Webhooks.');
  lines.push('');

  lines.push('## 🔄 Regenerar esta referencia');
  lines.push('');
  lines.push('```bash');
  lines.push('cd /home/claude/comway-FINAL/panel');
  lines.push('bun run scripts/generate-api-docs.ts');
  lines.push('```');
  lines.push('');
  lines.push('Esto actualiza `docs/api/openapi.json` y `docs/guides/API_REFERENCE.md` a partir del código fuente actual.');
  lines.push('');

  lines.push('---');
  lines.push('');
  lines.push(`_Generado el ${new Date().toISOString().slice(0, 10)} para ${spec.info.title} ${spec.info.version}._`);
  lines.push('');

  return lines.join('\n');
}

/**
 * defaultRouteFiles - Return the default list of source files to scan.
 *
 * @param baseDir - Project root; defaults to `process.cwd()`.
 * @returns Absolute file paths.
 */
export function defaultRouteFiles(baseDir: string = process.cwd()): string[] {
  return [
    resolve(baseDir, 'src/index.ts'),
    resolve(baseDir, 'src/feature-routes.ts'),
    resolve(baseDir, 'src/ads-routes.ts'),
    resolve(baseDir, 'src/email-routes.ts'),
    resolve(baseDir, 'src/wordpress-routes.ts'),
    resolve(baseDir, 'src/sgchat-mcp-routes.ts'),
    resolve(baseDir, 'src/repurposing-routes.ts'),
    resolve(baseDir, 'src/research-routes.ts'),
    resolve(baseDir, 'src/geo-routes.ts'),
    resolve(baseDir, 'src/plagiarism-routes.ts'),
    resolve(baseDir, 'src/seo-routes.ts'),
    resolve(baseDir, 'src/brand-voice-routes.ts'),
    resolve(baseDir, 'src/grammar-routes.ts'),
    resolve(baseDir, 'src/update-routes.ts'),
    resolve(baseDir, 'src/server-settings-routes.ts'),
    resolve(baseDir, 'src/slack-routes.ts'),
    resolve(baseDir, 'src/template-routes.ts'),
    resolve(baseDir, 'src/extension-routes.ts'),
    resolve(baseDir, 'src/case-studies-routes.ts'),
  ];
}

/**
 * generateApiDocs - Scan sources and write generated API docs to disk.
 *
 * @param options - Output paths and source file list.
 */
export async function generateApiDocs(options?: {
  baseDir?: string;
  routeFiles?: string[];
  mcpFile?: string;
  openApiOut?: string;
  markdownOut?: string;
}): Promise<void> {
  const baseDir = options?.baseDir ?? process.cwd();
  const routeFiles = options?.routeFiles ?? defaultRouteFiles(baseDir);
  const mcpFile = options?.mcpFile ?? resolve(baseDir, 'src/mcp/server.ts');
  const openApiOut = options?.openApiOut ?? resolve(baseDir, 'docs/api/openapi.json');
  const markdownOut = options?.markdownOut ?? resolve(baseDir, 'docs/guides/API_REFERENCE.md');

  const routes = scanRouteFiles(routeFiles);
  const tools = extractMcpTools(mcpFile);
  const spec = buildOpenApiSpec(routes, tools);

  mkdirSync(dirname(openApiOut), { recursive: true });
  mkdirSync(dirname(markdownOut), { recursive: true });

  writeFileSync(openApiOut, JSON.stringify(spec, null, 2), 'utf-8');
  writeFileSync(markdownOut, renderApiReferenceMarkdown(spec), 'utf-8');
}
