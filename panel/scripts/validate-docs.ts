/**
 * validate-docs.ts - Documentation quality gate for the docs/ vault.
 *
 * Checks:
 *   A. Front-matter: files listed in docs/reference/NO_FRONTMATTER.md are
 *      known pending debt (warning); any OTHER file without front-matter is an
 *      error, except files newer than the baseline (e.g. guides being created
 *      in parallel), which are reported as warnings. Files WITH front-matter
 *      must define the mandatory fields from the docs skill.
 *   B. Internal links: /admin/docs/X and /docs/X links must resolve to real
 *      files under docs/ (the panel serves docs/ verbatim, so links without
 *      the .md extension 404).
 *   C. Mermaid: every ```mermaid block must close, start with a known diagram
 *      type and have balanced {}, [] and ().
 *
 * Exit code 0 when no errors; 1 otherwise.
 *
 * Usage:
 *   bun scripts/validate-docs.ts [--docs <dir>]
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { existsSync, readFileSync, readdirSync, statSync } from 'fs';
import { join, resolve, sep } from 'path';

const HELP = `
validate-docs.ts — Valida la calidad de la documentación en docs/.

Chequeos:
  A. Front-matter (según baseline docs/reference/NO_FRONTMATTER.md).
  B. Links internos /admin/docs/X y /docs/X → archivos existentes.
  C. Bloques mermaid con sintaxis básica parseable.

Uso:
  bun scripts/validate-docs.ts [--docs <dir>]

Opciones:
  --docs <dir>  Raíz de la documentación (por defecto: docs/).
  -h, --help    Muestra esta ayuda.

Exit code: 0 si no hay errores, 1 si hay.
`;

interface Issue {
  file: string;
  detail: string;
}

interface CheckResult {
  errors: Issue[];
  warnings: Issue[];
  info: string;
}

const MANDATORY_FIELDS = ['title', 'description', 'audience', 'tags', 'last_verified', 'status'];

/** Files produced by generator scripts or manifests: exempt from front-matter. */
const GENERATED_FILES = new Set([
  'docs/api/README.md', // generado por scripts/generate-openapi.ts
  'docs/developer/ERD.generated.md', // generado por scripts/generate-erd.ts
  'docs/screenshots/INDEX.md', // generado por scripts/capture-screenshots.ts
  'docs/reference/NO_FRONTMATTER.md', // manifiesto del baseline, no es un doc
]);

const MERMAID_TYPES = [
  'erDiagram', 'sequenceDiagram', 'classDiagram', 'stateDiagram', 'stateDiagram-v2',
  'gantt', 'pie', 'mindmap', 'timeline', 'journey', 'quadrantChart',
  'requirementDiagram', 'gitGraph', 'C4Context', 'C4Container', 'C4Component',
  'C4Dynamic', 'C4Deployment', 'packet-beta', 'architecture-beta',
  'flowchart', 'graph', 'block-beta', 'sankey-beta', 'xychart-beta',
];

function parseArgs(argv: string[]): { docsRoot: string } | 'help' {
  if (argv.includes('-h') || argv.includes('--help')) return 'help';
  const i = argv.indexOf('--docs');
  return {
    docsRoot:
      i !== -1 && argv[i + 1]
        ? resolve(argv[i + 1])
        : resolve(import.meta.dir, '../docs'),
  };
}

/** Recursively list .md files under a directory. */
function walkMd(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name.startsWith('.')) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walkMd(full));
    else if (name.endsWith('.md')) out.push(full);
  }
  return out;
}

/** Extract the documented file paths from NO_FRONTMATTER.md table rows. */
function loadBaseline(baselinePath: string): { files: Set<string>; mtime: number } {
  const empty = { files: new Set<string>(), mtime: 0 };
  if (!existsSync(baselinePath)) return empty;
  const content = readFileSync(baselinePath, 'utf-8');
  const files = new Set<string>();
  for (const m of content.matchAll(/`(docs\/[^\s`|]+\.md)`/g)) {
    files.add(m[1]);
  }
  return { files, mtime: statSync(baselinePath).mtimeMs };
}

/** Parse simple YAML-ish front-matter keys (top-level "key:" lines). */
function parseFrontMatterKeys(content: string): { has: boolean; keys: string[] } {
  const lines = content.split('\n');
  if (lines[0]?.trim() !== '---') return { has: false, keys: [] };
  const end = lines.findIndex((l, i) => i > 0 && l.trim() === '---');
  if (end === -1 || end > 60) return { has: false, keys: [] };
  const keys: string[] = [];
  for (const l of lines.slice(1, end)) {
    const m = /^([A-Za-z_][\w-]*)\s*:/.exec(l);
    if (m) keys.push(m[1]);
  }
  return { has: true, keys };
}

/** Strip fenced code blocks (links inside code examples are not real links). */
function stripCodeFences(content: string): string {
  return content.replace(/```[\s\S]*?(```|$)/g, '');
}

function checkFrontMatter(files: string[], docsRoot: string, baseline: { files: Set<string>; mtime: number }): CheckResult {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  let withFm = 0;
  let pendingBaseline = 0;

  for (const file of files) {
    const rel = `docs/${file.slice(docsRoot.length + 1).split(sep).join('/')}`;
    if (GENERATED_FILES.has(rel)) continue;
    const content = readFileSync(file, 'utf-8');
    const { has, keys } = parseFrontMatterKeys(content);
    if (has) {
      withFm++;
      const missing = MANDATORY_FIELDS.filter((f) => !keys.includes(f));
      if (missing.length) {
        errors.push({ file: rel, detail: `front-matter incompleto: falta ${missing.join(', ')}` });
      }
      continue;
    }
    if (baseline.files.has(rel)) {
      pendingBaseline++;
      continue;
    }
    const mtime = statSync(file).mtimeMs;
    if (baseline.mtime && mtime > baseline.mtime) {
      warnings.push({ file: rel, detail: 'sin front-matter (archivo nuevo, posiblemente en creación paralela)' });
    } else {
      errors.push({ file: rel, detail: 'sin front-matter y fuera del baseline NO_FRONTMATTER.md' });
    }
  }

  return {
    errors,
    warnings,
    info: `${withFm} con front-matter, ${pendingBaseline} pendientes del baseline (deuda conocida de Fase 1)`,
  };
}

function checkLinks(files: string[], docsRoot: string): CheckResult {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  let checked = 0;
  const LINK_RE = /\]\((\/admin\/docs\/[^)\s]+|\/docs\/[^)\s]+)\)|<((?:\/admin)?\/docs\/[^>\s]+)>/g;

  for (const file of files) {
    const rel = `docs/${file.slice(docsRoot.length + 1).split(sep).join('/')}`;
    const content = stripCodeFences(readFileSync(file, 'utf-8'));
    for (const m of content.matchAll(LINK_RE)) {
      const raw = (m[1] || m[2] || '').trim();
      const pathOnly = raw.split(/[?#]/)[0];
      if (pathOnly === '/docs' || pathOnly === '/docs/' || pathOnly === '/admin/docs') continue;
      const relPath = pathOnly.replace(/^\/admin\/docs\//, '').replace(/^\/docs\//, '');
      if (!relPath || relPath.includes('..')) continue;
      checked++;
      const target = join(docsRoot, relPath);
      if (existsSync(target)) continue;
      if (existsSync(`${target}.md`)) {
        warnings.push({ file: rel, detail: `${raw} → resuelve solo agregando ".md" (el panel responde 404 sin extensión)` });
      } else {
        errors.push({ file: rel, detail: `${raw} → no existe en docs/` });
      }
    }
  }

  return { errors, warnings, info: `${checked} links internos verificados` };
}

function checkMermaid(files: string[], docsRoot: string): CheckResult {
  const errors: Issue[] = [];
  let blocks = 0;

  for (const file of files) {
    const rel = `docs/${file.slice(docsRoot.length + 1).split(sep).join('/')}`;
    const lines = readFileSync(file, 'utf-8').split('\n');
    let inBlock = false;
    let buf: string[] = [];
    let startLine = 0;

    const validate = () => {
      blocks++;
      const first = buf.find((l) => l.trim())?.trim() || '';
      const head = first.split(/\s+/)[0];
      if (!MERMAID_TYPES.includes(head)) {
        errors.push({ file: rel, detail: `línea ${startLine}: tipo de diagrama desconocido "${head}"` });
        return;
      }
      let text = buf.join('\n');
      if (head === 'erDiagram') {
        // Cardinality markers (||, |o, o{, }o, |{, }|) legitimately unbalance {}.
        text = text.replace(/\|o|o\||\|\||o\{|\}o|\|\{|\}\|/g, '');
      }
      for (const [open, close, name] of [['{', '}', 'llaves'], ['[', ']', 'corchetes'], ['(', ')', 'paréntesis']] as const) {
        const count = (s: string) => s.split('').filter((ch) => ch === open).length - s.split('').filter((ch) => ch === close).length;
        if (count(text) !== 0) {
          errors.push({ file: rel, detail: `línea ${startLine}: ${name} desbalanceados en bloque ${head}` });
        }
      }
    };

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!inBlock && /^```\s*mermaid\s*$/.test(line.trim())) {
        inBlock = true;
        buf = [];
        startLine = i + 1;
        continue;
      }
      if (inBlock && line.trim().startsWith('```')) {
        validate();
        inBlock = false;
        continue;
      }
      if (inBlock) buf.push(line);
    }
    if (inBlock) {
      blocks++;
      errors.push({ file: rel, detail: `línea ${startLine}: bloque mermaid sin cerrar (falta fence de cierre)` });
    }
  }

  return { errors, warnings: [], info: `${blocks} bloques mermaid analizados` };
}

function printReport(name: string, result: CheckResult): boolean {
  const ok = result.errors.length === 0;
  console.log(`${ok ? '✅' : '❌'} ${name} — ${result.info}`);
  for (const w of result.warnings.slice(0, 10)) {
    console.log(`   ⚠️  ${w.file}: ${w.detail}`);
  }
  if (result.warnings.length > 10) console.log(`   ⚠️  … y ${result.warnings.length - 10} advertencias más`);
  for (const e of result.errors.slice(0, 15)) {
    console.log(`   ❌ ${e.file}: ${e.detail}`);
  }
  if (result.errors.length > 15) console.log(`   ❌ … y ${result.errors.length - 15} errores más`);
  return ok;
}

function main() {
  const parsed = parseArgs(process.argv.slice(2));
  if (parsed === 'help') {
    console.log(HELP);
    return;
  }
  const { docsRoot } = parsed;
  if (!existsSync(docsRoot)) {
    console.error(`❌ No se encontró el directorio de documentación: ${docsRoot}`);
    process.exit(1);
  }

  const files = walkMd(docsRoot).sort();
  const baseline = loadBaseline(join(docsRoot, 'reference', 'NO_FRONTMATTER.md'));

  console.log(`Validando ${files.length} archivos markdown en ${docsRoot}\n`);
  const a = checkFrontMatter(files, docsRoot, baseline);
  const b = checkLinks(files, docsRoot);
  const c = checkMermaid(files, docsRoot);

  console.log('—'.repeat(60));
  const okA = printReport('A. Front-matter', a);
  const okB = printReport('B. Links internos', b);
  const okC = printReport('C. Mermaid', c);
  console.log('—'.repeat(60));

  const totalWarnings = a.warnings.length + b.warnings.length + c.warnings.length;
  const totalErrors = a.errors.length + b.errors.length + c.errors.length;
  if (okA && okB && okC) {
    console.log(`✅ Validación OK (${totalWarnings} advertencias, 0 errores).`);
  } else {
    console.log(`❌ Validación con errores (${totalErrors} errores, ${totalWarnings} advertencias).`);
    process.exit(1);
  }
}

main();
