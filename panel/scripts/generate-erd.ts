/**
 * generate-erd.ts - Generates docs/developer/ERD.generated.md from the real
 * panel SQLite database.
 *
 * Reads the schema directly with bun:sqlite in read-only mode, so it works
 * without a running server and never mutates data. The output is a Mermaid
 * erDiagram (entities, attributes and FK relationships) that must be treated
 * as a generated artifact: do not edit it by hand.
 *
 * Usage:
 *   bun scripts/generate-erd.ts [--db <path>] [--out <path>]
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { Database } from 'bun:sqlite';
import { existsSync, mkdirSync, statSync, writeFileSync } from 'fs';
import { dirname, resolve } from 'path';

const HELP = `
generate-erd.ts — Genera el ERD (Mermaid) del esquema real de la base de datos.

Uso:
  bun scripts/generate-erd.ts [--db <ruta>] [--out <ruta>]

Opciones:
  --db <ruta>   Ruta a la base SQLite (por defecto: DATABASE_PATH o database/panel.db).
  --out <ruta>  Archivo de salida (por defecto: docs/developer/ERD.generated.md).
  -h, --help    Muestra esta ayuda.

Notas:
  - Abre la base en modo solo lectura; no requiere el servidor corriendo.
  - El archivo generado es un artefacto: no editarlo a mano.
`;

interface Args {
  dbPath: string;
  outPath: string;
}

function parseArgs(argv: string[]): Args | 'help' {
  const dbFlag = argv.indexOf('--db');
  const outFlag = argv.indexOf('--out');
  if (argv.includes('-h') || argv.includes('--help')) return 'help';
  return {
    dbPath:
      dbFlag !== -1 && argv[dbFlag + 1]
        ? resolve(argv[dbFlag + 1])
        : process.env.DATABASE_PATH
          ? resolve(process.env.DATABASE_PATH)
          : resolve(import.meta.dir, '../database/panel.db'),
    outPath:
      outFlag !== -1 && argv[outFlag + 1]
        ? resolve(argv[outFlag + 1])
        : resolve(import.meta.dir, '../docs/developer/ERD.generated.md'),
  };
}

interface ColumnRow {
  cid: number;
  name: string;
  type: string;
  notnull: number;
  dflt_value: string | null;
  pk: number;
}

interface FkRow {
  id: number;
  seq: number;
  table: string;
  from: string;
  to: string;
}

interface TableInfo {
  name: string;
  columns: ColumnRow[];
  fks: FkRow[];
}

/** Sanitize an identifier for Mermaid (erDiagram accepts word chars). */
function mermaidIdent(name: string): string {
  return name.replace(/[^\w]/g, '_');
}

/** Map raw SQLite declared types to short Mermaid attribute types. */
function shortType(declared: string): string {
  const t = (declared || '').toUpperCase();
  if (t.includes('INT')) return 'INTEGER';
  if (t.includes('REAL') || t.includes('FLOA') || t.includes('DOUB')) return 'REAL';
  if (t.includes('BLOB')) return 'BLOB';
  if (t.includes('BOOL')) return 'BOOLEAN';
  if (t.includes('NUM')) return 'NUMERIC';
  return 'TEXT';
}

function readSchema(db: Database): TableInfo[] {
  const tables = db
    .query(
      `SELECT name FROM sqlite_master
       WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
       ORDER BY name`
    )
    .all() as Array<{ name: string }>;

  return tables.map(({ name }) => {
    const columns = db.query(`PRAGMA table_info("${name}")`).all() as ColumnRow[];
    const fks = db.query(`PRAGMA foreign_key_list("${name}")`).all() as FkRow[];
    return { name, columns, fks };
  });
}

function buildDiagram(tables: TableInfo[]): string {
  const lines: string[] = ['erDiagram'];
  const pkCols = new Map<string, Set<string>>();
  const fkCols = new Map<string, Set<string>>();

  for (const t of tables) {
    pkCols.set(
      t.name,
      new Set(t.columns.filter((c) => c.pk > 0).map((c) => c.name))
    );
    fkCols.set(t.name, new Set(t.fks.map((f) => f.from)));
  }

  for (const t of tables) {
    lines.push(`    ${mermaidIdent(t.name)} {`);
    for (const col of t.columns) {
      const flags: string[] = [];
      if (pkCols.get(t.name)!.has(col.name)) flags.push('PK');
      if (fkCols.get(t.name)!.has(col.name)) flags.push('FK');
      const flagStr = flags.length ? ` ${flags.join(' ')}` : '';
      lines.push(`        ${shortType(col.type)} ${mermaidIdent(col.name)}${flagStr}`);
    }
    lines.push('    }');
  }

  for (const t of tables) {
    for (const fk of t.fks) {
      // Child (many) -> parent (one). Skip self-reference loops are allowed in Mermaid.
      lines.push(
        `    ${mermaidIdent(t.name)} }o--|| ${mermaidIdent(fk.table)} : "${fk.from}"`
      );
    }
  }

  return lines.join('\n');
}

function main() {
  const parsed = parseArgs(process.argv.slice(2));
  if (parsed === 'help') {
    console.log(HELP);
    return;
  }
  const { dbPath, outPath } = parsed;

  if (!existsSync(dbPath) || !statSync(dbPath).isFile()) {
    console.error(`❌ No se encontró la base de datos: ${dbPath}`);
    console.error('   Indicá la ruta con --db <ruta> o la variable DATABASE_PATH.');
    process.exit(1);
  }

  let db: Database;
  try {
    db = new Database(dbPath, { readonly: true });
  } catch (err: any) {
    console.error(`❌ No se pudo abrir la base de datos en modo lectura: ${err.message}`);
    process.exit(1);
  }

  try {
    const tables = readSchema(db);
    if (tables.length === 0) {
      console.error('❌ La base no contiene tablas (¿esquema vacío?).');
      process.exit(1);
    }

    const totalCols = tables.reduce((acc, t) => acc + t.columns.length, 0);
    const totalFks = tables.reduce((acc, t) => acc + t.fks.length, 0);
    const now = new Date().toISOString();
    const diagram = buildDiagram(tables);

    const header = `# ERD generado — panel Reteia

> ⚠️ **ARCHIVO GENERADO** — No editar a mano. Se regenera con:
> \`bun scripts/generate-erd.ts\`
>
> Fuente: \`${dbPath}\` (solo lectura) — generado el ${now}.
> Tablas: ${tables.length} · Columnas: ${totalCols} · Claves foráneas: ${totalFks}.

## Diagrama completo

\`\`\`mermaid
${diagram}
\`\`\`

## Inventario de tablas

| Tabla | Columnas | FKs |
|---|---|---|
${tables.map((t) => `| \`${t.name}\` | ${t.columns.length} | ${t.fks.length} |`).join('\n')}
`;

    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, header);
    console.log(
      `✅ ERD generado: ${outPath} (${tables.length} tablas, ${totalCols} columnas, ${totalFks} FKs).`
    );
  } catch (err: any) {
    console.error(`❌ Error al leer el esquema: ${err.message}`);
    process.exit(1);
  } finally {
    db.close();
  }
}

main();
