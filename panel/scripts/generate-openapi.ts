/**
 * generate-openapi.ts - Generates a basic OpenAPI 3.0 spec from the Hono
 * route registry in src/index.ts.
 *
 * src/index.ts is large (~12k lines), so it is scanned line by line with a
 * controlled regex over a stream — it is never fully loaded into memory.
 * Routers mounted via app.route('/prefix', factory) are followed: the factory
 * identifier is located in the src/ tree (TypeScript files) and its module is
 * scanned the same way.
 *
 * Output (generated artifacts, do not edit by hand):
 * - docs/api/openapi.json  (basic spec: paths, method, summary placeholder)
 * - docs/api/README.md     (explains the spec and how it is produced)
 *
 * For a richer spec (descriptions + MCP tools) run scripts/generate-api-docs.ts,
 * which overwrites docs/api/openapi.json with the enriched version.
 *
 * Usage:
 *   bun scripts/generate-openapi.ts [--src <path>] [--out <path>]
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { createReadStream, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'fs';
import { createInterface } from 'readline';
import { dirname, join, resolve } from 'path';

const HELP = `
generate-openapi.ts — Genera una spec OpenAPI 3.0 básica desde src/index.ts.

Uso:
  bun scripts/generate-openapi.ts [--src <ruta>] [--out <ruta>]

Opciones:
  --src <ruta>  Archivo de rutas principal (por defecto: src/index.ts).
  --out <ruta>  Spec de salida (por defecto: docs/api/openapi.json).
  -h, --help    Muestra esta ayuda.

Notas:
  - Lee src/index.ts línea por línea (streaming); no lo carga entero en memoria.
  - Sigue mounts app.route('/prefijo', factory) resolviendo el factory en src/.
  - También regenera docs/api/README.md.
  - Para una spec enriquecida (descripciones + MCP): bun run scripts/generate-api-docs.ts
`;

interface Args {
  srcPath: string;
  outPath: string;
}

function parseArgs(argv: string[]): Args | 'help' {
  const srcFlag = argv.indexOf('--src');
  const outFlag = argv.indexOf('--out');
  if (argv.includes('-h') || argv.includes('--help')) return 'help';
  return {
    srcPath:
      srcFlag !== -1 && argv[srcFlag + 1]
        ? resolve(argv[srcFlag + 1])
        : resolve(import.meta.dir, '../src/index.ts'),
    outPath:
      outFlag !== -1 && argv[outFlag + 1]
        ? resolve(argv[outFlag + 1])
        : resolve(import.meta.dir, '../docs/api/openapi.json'),
  };
}

/** A single HTTP route discovered in source code. */
interface DiscoveredRoute {
  method: string;
  path: string;
  source: string;
  line: number;
}

const METHOD_RE = /\.\b(get|post|put|delete|patch)\(\s*(['"`])([^'"`]+)\2/;
const DIRECT_APP_RE = /\bapp\.(get|post|put|delete|patch)\(\s*(['"`])([^'"`]+)\2/;
const MOUNT_RE = /\bapp\.route\(\s*(['"`])([^'"`]+)\1\s*,\s*([A-Za-z_$][\w$]*)/;

/** Scan a file line by line applying regexes; memory usage stays O(1) per file. */
async function scanFile(
  filePath: string,
  onRoute: (route: DiscoveredRoute) => void,
  onMount: (prefix: string, ident: string, line: number) => void
): Promise<void> {
  const rl = createInterface({ input: createReadStream(filePath), crlfDelay: Infinity });
  let lineNo = 0;
  for await (const line of rl) {
    lineNo++;
    const direct = DIRECT_APP_RE.exec(line);
    if (direct) {
      onRoute({ method: direct[1].toLowerCase(), path: direct[3], source: filePath, line: lineNo });
      continue;
    }
    const anyMethod = METHOD_RE.exec(line);
    if (anyMethod) {
      onRoute({ method: anyMethod[1].toLowerCase(), path: anyMethod[3], source: filePath, line: lineNo });
    }
    const mount = MOUNT_RE.exec(line);
    if (mount) {
      onMount(mount[2], mount[3], lineNo);
    }
  }
}

/** List candidate TypeScript source files under src/ (excluding tests). */
function listSourceFiles(srcRoot: string): string[] {
  const out: string[] = [];
  const walk = (dir: string, depth: number) => {
    if (depth > 2) return;
    for (const name of readdirSync(dir)) {
      if (name.startsWith('.') || name.endsWith('.test.ts')) continue;
      const full = join(dir, name);
      const st = statSync(full);
      if (st.isDirectory()) walk(full, depth + 1);
      else if (name.endsWith('.ts')) out.push(full);
    }
  };
  walk(srcRoot, 0);
  return out;
}

/** Find the file that defines the mounted router factory/constant. */
async function findDefinition(files: string[], ident: string): Promise<string | null> {
  const patterns = [
    new RegExp(`(export\\s+)?(async\\s+)?function\\s+${ident}\\b`),
    new RegExp(`${ident}\\s*=\\s*`),
  ];
  for (const file of files) {
    // Quick pre-filter with a streamed search to avoid reading big files twice.
    try {
      const probe = createReadStream(file, { start: 0, end: 200_000 });
      const rl = createInterface({ input: probe });
      let found = false;
      for await (const line of rl) {
        if (patterns.some((p) => p.test(line))) {
          found = true;
          break;
        }
      }
      if (found) return file;
    } catch {
      // unreadable file: skip
    }
  }
  return null;
}

function joinPaths(prefix: string, path: string): string {
  if (path === '/' || path === '') return prefix === '/' ? '/' : prefix;
  const joined = `${prefix.replace(/\/$/, '')}/${path.replace(/^\//, '')}`;
  return joined.length > 1 ? joined.replace(/\/$/, '') : joined;
}

function operationId(method: string, path: string): string {
  const clean = path.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'root';
  return `${method}_${clean}`;
}

function tagFor(path: string): string {
  const seg = path.split('/').filter(Boolean)[0];
  return seg ? seg.replace(/[^A-Za-z0-9_-]/g, '') : 'root';
}

function buildSpec(routes: DiscoveredRoute[]) {
  const paths: Record<string, Record<string, unknown>> = {};
  const seen = new Set<string>();
  for (const r of routes) {
    const key = `${r.method.toUpperCase()} ${r.path}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const responses: Record<string, { description: string }> = {
      '200': { description: 'Respuesta exitosa' },
    };
    if (r.path.startsWith('/admin')) {
      responses['401'] = { description: 'No autenticado' };
      responses['403'] = { description: 'Sin permisos' };
    }
    (paths[r.path] ??= {})[r.method] = {
      summary: key,
      operationId: operationId(r.method, r.path),
      tags: [tagFor(r.path)],
      responses,
    };
  }
  return {
    openapi: '3.0.0',
    info: {
      title: 'Reteia Panel API',
      version: '1.0.0',
      description:
        'Spec básica generada automáticamente desde src/index.ts (scripts/generate-openapi.ts). ' +
        'Los summaries son placeholders derivados de la ruta; no describen comportamiento real.',
    },
    paths: Object.fromEntries(Object.entries(paths).sort(([a], [b]) => a.localeCompare(b))),
  };
}

const README = `# docs/api — Referencia OpenAPI del panel

> ⚠️ **CONTENIDO GENERADO** — No editar \`openapi.json\` a mano.

## Qué es esto

\`openapi.json\` es una spec **OpenAPI 3.0 básica** generada automáticamente con:

\`\`\`bash
bun scripts/generate-openapi.ts
\`\`\`

El script recorre \`src/index.ts\` línea por línea (streaming, sin cargarlo entero
en memoria) con regex controlados sobre los registros \`app.get/post/put/delete/patch\`,
sigue los mounts \`app.route('/prefijo', factory)\` y escanea el módulo del factory.
Por cada ruta genera el \`path\`, el método HTTP y un \`summary\` placeholder
(\`GET /admin/drafts\`, etc.) — **los summaries no describen el comportamiento real**.

## Limitaciones conocidas

- No incluye payloads de request/response ni esquemas (\`components\`).
- No extrae descripciones de comentarios.
- Routers anidados dentro de factories de factories pueden quedar fuera.

## Versión enriquecida

Para una spec con descripciones extraídas del código y las herramientas MCP
incluidas, usá el generador completo (sobreescribe este mismo \`openapi.json\`):

\`\`\`bash
bun run scripts/generate-api-docs.ts
\`\`\`

## Uso de la spec

Podés visualizarla copiando el JSON en <https://editor.swagger.io> o sirviéndola
con cualquier viewer OpenAPI 3.0. La ruta canónica dentro del panel es
\`/admin/api/*\` (ver \`docs/guides/API_REFERENCE.md\`).
`;

async function main() {
  const parsed = parseArgs(process.argv.slice(2));
  if (parsed === 'help') {
    console.log(HELP);
    return;
  }
  const { srcPath, outPath } = parsed;

  if (!existsSync(srcPath)) {
    console.error(`❌ No se encontró el archivo de rutas: ${srcPath}`);
    process.exit(1);
  }

  const srcRoot = resolve(import.meta.dir, '../src');
  const sourceFiles = listSourceFiles(srcRoot);
  const routes: DiscoveredRoute[] = [];
  const mountedIdents = new Map<string, string>(); // ident -> prefix
  const scanned = new Set<string>();

  const onRoute = (r: DiscoveredRoute) => routes.push(r);
  const onMount = (prefix: string, ident: string) => {
    if (!mountedIdents.has(ident)) mountedIdents.set(ident, prefix);
  };

  await scanFile(srcPath, onRoute, onMount);
  scanned.add(srcPath);

  // Follow mounted routers: locate the factory module and scan it for routes.
  for (const [ident, prefix] of mountedIdents) {
    const defFile = await findDefinition(sourceFiles.filter((f) => !scanned.has(f)), ident);
    if (!defFile) {
      console.warn(`⚠️  No se encontró la definición de "${ident}" (prefijo ${prefix}); se omite.`);
      continue;
    }
    scanned.add(defFile);
    const before = routes.length;
    await scanFile(
      defFile,
      (r) => routes.push({ ...r, path: joinPaths(prefix, r.path) }),
      () => {}
    );
    console.log(`   ↳ ${ident} → ${defFile.replace(/^.*[\\/]src[\\/]/, 'src/')} (${routes.length - before} rutas)`);
  }

  if (routes.length === 0) {
    console.error('❌ No se detectaron rutas. ¿Cambió el estilo de registro en src/index.ts?');
    process.exit(1);
  }

  const spec = buildSpec(routes);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(spec, null, 2) + '\n');
  writeFileSync(resolve(dirname(outPath), 'README.md'), README);

  const uniquePaths = new Set(routes.map((r) => r.path)).size;
  console.log(`✅ Spec generada: ${outPath} (${routes.length} operaciones, ${uniquePaths} paths únicos).`);
  console.log('✅ README generado: docs/api/README.md');
}

main().catch((err) => {
  console.error('❌ Error inesperado:', err.message);
  process.exit(1);
});
