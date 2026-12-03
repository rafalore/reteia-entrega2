/**
 * update-ai-providers.ts - Regenerates docs/reference/ia-usada.md from the
 * panel database (or documented defaults when no DB is available).
 *
 * Reads provider configuration from llm_configs, image_configs and
 * video_configs (never selecting api_key material) plus the ollama_* keys in
 * app_settings, and renders a single reference page listing every AI
 * provider, its type, status and setup documentation.
 *
 * Usage:
 *   bun scripts/update-ai-providers.ts [--db <path>] [--out <path>]
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { existsSync } from 'fs';
import { resolve } from 'path';

const HELP = `
update-ai-providers.ts — Regenera docs/reference/ia-usada.md desde la base de datos del panel.

Lee las tablas llm_configs, image_configs y video_configs (sin tocar api_key) y las
claves ollama_* de app_settings. Si la base de datos no está disponible, documenta
la configuración por defecto de src/config.ts.

Uso:
  bun scripts/update-ai-providers.ts [--db <path>] [--out <path>]

Opciones:
  --db <path>   Ruta a la base de datos SQLite (por defecto: database/panel.db).
  --out <path>  Archivo de salida (por defecto: docs/reference/ia-usada.md).
  -h, --help    Muestra esta ayuda.

Exit code: 0 si se generó el documento, 1 en caso de error.
`;

interface CliArgs {
  db: string;
  out: string;
}

function parseArgs(argv: string[]): CliArgs | 'help' | { error: string } {
  if (argv.includes('-h') || argv.includes('--help')) return 'help';
  const args: CliArgs = {
    db: resolve(import.meta.dir, '../database/panel.db'),
    out: resolve(import.meta.dir, '../docs/reference/ia-usada.md'),
  };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--db') {
      if (!argv[i + 1]) return { error: '--db requiere una ruta' };
      args.db = resolve(argv[++i]);
    } else if (argv[i] === '--out') {
      if (!argv[i + 1]) return { error: '--out requiere una ruta' };
      args.out = resolve(argv[++i]);
    } else {
      return { error: `Opción desconocida: ${argv[i]}` };
    }
  }
  return args;
}

interface ProviderRow {
  provider: string;
  name: string;
  endpoint: string | null;
  model: string | null;
  is_default: number;
  is_active: number;
}

interface AiDocs {
  generatedAt: string;
  source: string;
  llm: ProviderRow[];
  image: ProviderRow[];
  video: ProviderRow[];
  ollamaUrl: string | null;
  ollamaModel: string | null;
  ollamaEmbedModel: string | null;
}

const SETUP_LINKS = {
  llm: '../guides/LLM_SETUP.md',
  image: '../guides/IMAGE_AI_SETUP.md',
  video: '../guides/VIDEO_AI_SETUP.md',
} as const;

const TYPE_LABELS = { llm: 'LLM (texto)', image: 'Imagen', video: 'Video' } as const;

/** Defaults documented when no database is available (mirrors src/config.ts). */
const DEFAULT_DOCS: AiDocs = {
  generatedAt: '',
  source: 'Configuración por defecto (src/config.ts); no se encontró base de datos.',
  llm: [
    {
      provider: 'ollama',
      name: 'Ollama local (por defecto)',
      endpoint: 'http://192.168.200.2:11435',
      model: 'comway-default',
      is_default: 1,
      is_active: 1,
    },
  ],
  image: [
    { provider: 'pollinations', name: 'Pollinations (por defecto)', endpoint: null, model: 'flux', is_default: 1, is_active: 1 },
  ],
  video: [
    { provider: 'replicate', name: 'Replicate (por defecto)', endpoint: null, model: 'tencent/hunyuan-video', is_default: 1, is_active: 1 },
  ],
  ollamaUrl: 'http://192.168.200.2:11435',
  ollamaModel: 'comway-default',
  ollamaEmbedModel: 'bge-m3',
};

function loadFromDb(dbPath: string): AiDocs {
  // bun:sqlite is imported lazily so --help works without a DB present.
  const { Database } = require('bun:sqlite');
  const db = new Database(dbPath, { readonly: true });
  try {
    const query = (table: string): ProviderRow[] => {
      try {
        return db
          .query(
            `SELECT provider, name, endpoint, model, is_default, is_active
             FROM ${table} ORDER BY sort_order, provider`,
          )
          .all() as ProviderRow[];
      } catch {
        console.warn(`⚠️  Tabla ${table} no disponible, se omite.`);
        return [];
      }
    };
    const setting = (key: string): string | null => {
      try {
        const row = db.query('SELECT value FROM app_settings WHERE key = ?').get(key) as { value: string } | null;
        return row?.value || null;
      } catch {
        return null;
      }
    };
    return {
      generatedAt: new Date().toISOString(),
      source: `Base de datos: ${dbPath}`,
      llm: query('llm_configs'),
      image: query('image_configs'),
      video: query('video_configs'),
      ollamaUrl: setting('ollama_url'),
      ollamaModel: setting('ollama_model'),
      ollamaEmbedModel: setting('ollama_embed_model'),
    };
  } finally {
    db.close();
  }
}

function statusLabel(row: ProviderRow): string {
  if (row.is_active && row.is_default) return 'Activo (predeterminado)';
  if (row.is_active) return 'Activo';
  if (row.is_default) return 'Inactivo (marcado como predeterminado)';
  return 'Inactivo';
}

function renderRow(row: ProviderRow, type: keyof typeof SETUP_LINKS): string {
  const endpoint = row.endpoint ? ` \`${row.endpoint}\`` : '';
  const model = row.model ? ` \`${row.model}\`` : '';
  return `| ${row.provider} | ${row.name}${endpoint}${model} | ${TYPE_LABELS[type]} | ${statusLabel(row)} | [Guía de configuración](${SETUP_LINKS[type]}) |`;
}

function renderDocs(d: AiDocs): string {
  const lines: string[] = [];
  lines.push('---');
  lines.push('title: Proveedores de IA en uso');
  lines.push('description: Listado generado automáticamente de los proveedores de LLM, imagen y video configurados en el panel.');
  lines.push('audience: developer');
  lines.push('tags: [ia, proveedores, llm, imagen, video, referencia]');
  lines.push(`last_verified: ${d.generatedAt.slice(0, 10)}`);
  lines.push('status: generated');
  lines.push('---');
  lines.push('');
  lines.push('# Proveedores de IA en uso');
  lines.push('');
  lines.push('> **Documento generado automáticamente.** No editar a mano: se regenera con');
  lines.push('> `bun scripts/update-ai-providers.ts`.');
  lines.push('');
  lines.push(`_Fuente: ${d.source}_`);
  lines.push('');
  lines.push('## Resumen');
  lines.push('');
  lines.push('| Proveedor | Nombre / Endpoint / Modelo | Tipo | Estado | Documentación |');
  lines.push('| --------- | -------------------------- | ---- | ------ | ------------- |');
  for (const row of d.llm) lines.push(renderRow(row, 'llm'));
  for (const row of d.image) lines.push(renderRow(row, 'image'));
  for (const row of d.video) lines.push(renderRow(row, 'video'));
  lines.push('');
  if (d.ollamaUrl || d.ollamaModel || d.ollamaEmbedModel) {
    lines.push('## Ollama (servidor local)');
    lines.push('');
    lines.push('| Parámetro | Valor |');
    lines.push('| --------- | ----- |');
    if (d.ollamaUrl) lines.push(`| URL | \`${d.ollamaUrl}\` |`);
    if (d.ollamaModel) lines.push(`| Modelo de texto | \`${d.ollamaModel}\` |`);
    if (d.ollamaEmbedModel) lines.push(`| Modelo de embeddings | \`${d.ollamaEmbedModel}\` |`);
    lines.push('');
    lines.push('Ver [guía de configuración de LLM](../guides/LLM_SETUP.md).');
    lines.push('');
  }
  lines.push('## Guías de configuración');
  lines.push('');
  lines.push('- LLM: [LLM_SETUP.md](../guides/LLM_SETUP.md)');
  lines.push('- Imagen: [IMAGE_AI_SETUP.md](../guides/IMAGE_AI_SETUP.md)');
  lines.push('- Video: [VIDEO_AI_SETUP.md](../guides/VIDEO_AI_SETUP.md)');
  lines.push('');
  return lines.join('\n');
}

function main() {
  const parsed = parseArgs(process.argv.slice(2));
  if (parsed === 'help') {
    console.log(HELP);
    return;
  }
  if ('error' in parsed) {
    console.error(`❌ ${parsed.error}`);
    console.error('Ejecutá bun scripts/update-ai-providers.ts --help para ver el uso.');
    process.exit(1);
  }

  let docs: AiDocs;
  if (existsSync(parsed.db)) {
    try {
      docs = loadFromDb(parsed.db);
      console.log(`📖 Leyendo configuración de IA desde ${parsed.db}`);
    } catch (err) {
      console.error(`❌ No se pudo abrir la base de datos ${parsed.db}: ${(err as Error).message}`);
      process.exit(1);
    }
  } else {
    console.warn(`⚠️  No se encontró ${parsed.db}; se documenta la configuración por defecto.`);
    docs = { ...DEFAULT_DOCS, generatedAt: new Date().toISOString() };
  }

  const content = renderDocs(docs);
  try {
    Bun.write(parsed.out, content);
  } catch (err) {
    console.error(`❌ No se pudo escribir ${parsed.out}: ${(err as Error).message}`);
    process.exit(1);
  }
  const total = docs.llm.length + docs.image.length + docs.video.length;
  console.log(`✅ Documento generado: ${parsed.out} (${total} proveedores documentados).`);
}

main();
