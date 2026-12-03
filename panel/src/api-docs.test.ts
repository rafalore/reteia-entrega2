/**
 * api-docs.test.ts - Unit tests for the API reference scanner/generator.
 *
 * Tests route extraction, MCP tool parsing, OpenAPI spec building and
 * markdown rendering in isolation (no DB or heavy module imports).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect } from 'bun:test';
import {
  scanRoutes,
  scanRouteFiles,
  tagForRoute,
  buildOpenApiSpec,
  extractMcpToolsFromSource,
  renderApiReferenceMarkdown,
  generateApiDocs,
} from './api-docs';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

const sampleRouteSource = `
// Dashboard metrics
app.get('/admin/dashboard', async (c) => { ... });

// List campaigns
app.get('/admin/campaigns', async (c) => { ... });

// Create campaign
app.post('/admin/api/campaigns', async (c) => { ... });

// Update campaign
app.put('/admin/api/campaigns/:id', async (c) => { ... });

// Delete campaign
app.delete('/admin/api/campaigns/:id', async (c) => { ... });

// Mount ads routes
app.route('/admin/ads', adsRoutes);

// Public health check
app.get('/api/health', (c) => c.json({ ok: true }));
`;

const sampleMcpSource = `
function buildToolsList(allowedTools?: string[]) {
  const all = [
    {
      name: 'list_drafts',
      description: 'Lista borradores.',
      inputSchema: {
        type: 'object' as const,
        properties: {},
        required: [] as string[],
      },
    },
    {
      name: 'create_draft',
      description: 'Crea un borrador.',
      inputSchema: {
        type: 'object' as const,
        properties: {
          title: { type: 'string', description: 'Título del borrador' },
          content: { type: 'string', description: 'Cuerpo del borrador' },
          content_type: { type: 'string', enum: ['post', 'article'] },
        },
        required: ['title', 'content', 'content_type'] as string[],
      },
    },
  ];
  return all;
}
`;

describe('scanRoutes', () => {
  it('extracts routes with methods and descriptions', () => {
    const routes = scanRoutes(sampleRouteSource, 'sample.ts');
    expect(routes.length).toBe(7);

    const dashboard = routes.find((r) => r.path === '/admin/dashboard');
    expect(dashboard).toBeDefined();
    expect(dashboard!.method).toBe('get');
    expect(dashboard!.description).toBe('Dashboard metrics');

    const create = routes.find((r) => r.path === '/admin/api/campaigns' && r.method === 'post');
    expect(create).toBeDefined();
    expect(create!.description).toBe('Create campaign');
  });

  it('sorts routes by path then method', () => {
    const routes = scanRoutes(sampleRouteSource, 'sample.ts');
    const paths = routes.map((r) => `${r.method} ${r.path}`);
    // Paths are sorted by path first, then by method within the same path.
    const expected = [
      'route /admin/ads',
      'post /admin/api/campaigns',
      'delete /admin/api/campaigns/:id',
      'put /admin/api/campaigns/:id',
      'get /admin/campaigns',
      'get /admin/dashboard',
      'get /api/health',
    ];
    expect(paths).toEqual(expected);
  });

  it('recognizes router and routes variables', () => {
    const source = `
// List items
router.get('/api/items', async (c) => {});
// Create item
routes.post('/api/items', async (c) => {});
// Sub-router mount
adminRoutes.route('/admin/users', userRoutes);
`;
    const routes = scanRoutes(source, 'router-sample.ts');
    expect(routes.map((r) => `${r.method} ${r.path}`)).toEqual([
      'route /admin/users',
      'get /api/items',
      'post /api/items',
    ]);
  });
});

describe('scanRouteFiles', () => {
  it('reads files and ignores missing files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'api-docs-test-'));
    const filePath = join(dir, 'routes.ts');
    writeFileSync(filePath, sampleRouteSource, 'utf-8');

    try {
      const routes = scanRouteFiles([filePath, join(dir, 'missing.ts')]);
      expect(routes.length).toBe(7);
      expect(routes[0].source).toBe('routes.ts');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('tagForRoute', () => {
  it('derives tags from admin and api prefixes', () => {
    expect(tagForRoute('/admin/dashboard')).toBe('Dashboard');
    expect(tagForRoute('/admin/api/campaigns')).toBe('Panel API');
    expect(tagForRoute('/api/health')).toBe('Public API');
    expect(tagForRoute('/api/internal/heartbeat')).toBe('Internal API');
    expect(tagForRoute('/admin/settings/llm')).toBe('Settings');
    expect(tagForRoute('/')).toBe('Other');
  });
});

describe('buildOpenApiSpec', () => {
  it('groups routes into paths and tags', () => {
    const routes = scanRoutes(sampleRouteSource, 'sample.ts');
    const tools = extractMcpToolsFromSource(sampleMcpSource);
    const spec = buildOpenApiSpec(routes, tools);

    expect(spec.openapi).toBe('3.0.0');
    expect(spec.info.title).toBe('Reteia Panel API');
    expect(spec.paths['/admin/api/campaigns']).toBeDefined();
    expect(spec.paths['/admin/api/campaigns'].post).toBeDefined();
    expect(spec.paths['/admin/api/campaigns/:id'].put).toBeDefined();
    expect(spec.paths['/admin/api/campaigns/:id'].put.parameters).toEqual([
      { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
    ]);
    expect(spec.tags.some((t) => t.name === 'Panel API')).toBe(true);
    expect(spec['x-mcp-tools'].length).toBe(2);
  });

  it('uses mount method for app.route calls', () => {
    const routes = scanRoutes(sampleRouteSource, 'sample.ts');
    const spec = buildOpenApiSpec(routes, []);
    expect(spec.paths['/admin/ads'].mount).toBeDefined();
  });
});

describe('extractMcpToolsFromSource', () => {
  it('extracts tool names, descriptions and parameters', () => {
    const tools = extractMcpToolsFromSource(sampleMcpSource);
    expect(tools.length).toBe(2);

    const listDrafts = tools.find((t) => t.name === 'list_drafts');
    expect(listDrafts).toBeDefined();
    expect(listDrafts!.description).toBe('Lista borradores.');
    expect(listDrafts!.parameters).toEqual([]);

    const createDraft = tools.find((t) => t.name === 'create_draft');
    expect(createDraft).toBeDefined();
    expect(createDraft!.parameters.length).toBe(3);
    expect(createDraft!.parameters.find((p) => p.name === 'title')).toEqual({
      name: 'title',
      type: 'string',
      required: true,
      description: 'Título del borrador',
    });
  });

  it('returns empty array when buildToolsList is missing', () => {
    const tools = extractMcpToolsFromSource('const x = 1;');
    expect(tools).toEqual([]);
  });
});

describe('renderApiReferenceMarkdown', () => {
  it('renders Spanish markdown with route tables and tools', () => {
    const routes = scanRoutes(sampleRouteSource, 'sample.ts');
    const tools = extractMcpToolsFromSource(sampleMcpSource);
    const spec = buildOpenApiSpec(routes, tools);
    const md = renderApiReferenceMarkdown(spec);

    expect(md).toContain('# 📡 Referencia de API');
    expect(md).toContain('## 🔐 Autenticación');
    expect(md).toContain('## 🌐 Endpoints del panel');
    expect(md).toContain('## 🛠️ Herramientas MCP');
    expect(md).toContain('/admin/api/campaigns');
    expect(md).toContain('| POST | `/admin/api/campaigns` | Create campaign |');
    expect(md).toContain('list_drafts');
    expect(md).toContain('bun run scripts/generate-api-docs.ts');
  });
});

describe('generateApiDocs', () => {
  it('writes openapi.json and markdown guide', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'api-docs-gen-'));
    const routeFile = join(dir, 'routes.ts');
    const mcpFile = join(dir, 'mcp-server.ts');
    writeFileSync(routeFile, sampleRouteSource, 'utf-8');
    writeFileSync(mcpFile, sampleMcpSource, 'utf-8');

    try {
      await generateApiDocs({
        baseDir: dir,
        routeFiles: [routeFile],
        mcpFile,
        openApiOut: join(dir, 'docs/api/openapi.json'),
        markdownOut: join(dir, 'docs/guides/API_REFERENCE.md'),
      });

      const spec = JSON.parse(readFileSync(join(dir, 'docs/api/openapi.json'), 'utf-8'));
      expect(spec.paths['/admin/dashboard']).toBeDefined();
      expect(spec['x-mcp-tools'].length).toBe(2);

      const md = readFileSync(join(dir, 'docs/guides/API_REFERENCE.md'), 'utf-8');
      expect(md).toContain('Referencia de API');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
