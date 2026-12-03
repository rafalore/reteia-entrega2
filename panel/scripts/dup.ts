// Token-window clone detector for TypeScript (port of 2010 docs/normalization/code/dup.py, CCFinder-style).
// Identifiers -> ID, string/template literal parts -> S (template text is NOT tokenized as code), numbers -> N;
// comments/whitespace dropped; static import declarations are skipped.
// Usage: bun run dup.ts <root> [window=50]   Output: one JSON line {files,tokens,dup_tokens,dup_pct,window,top}
import ts from 'typescript';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const root = process.argv[2] ?? '.';
const W = Number(process.argv[3] ?? 50);
const files = [...new Bun.Glob('**/*.ts').scanSync({ cwd: root })]
  .filter((f) => !f.includes('node_modules/') && !f.endsWith('.d.ts')).sort();

function tokens(text: string): string[] {
  const sc = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.Standard, text);
  const out: string[] = [];
  const braces: boolean[] = []; // true = this `{` opened a template substitution `${`
  let inImport = false; // static import/export-from declarations are skipped (identifier lists are false clones)
  let prev = ts.SyntaxKind.Unknown;
  for (let k = sc.scan(); k !== ts.SyntaxKind.EndOfFileToken; prev = k, k = sc.scan()) {
    if (inImport) {
      if (k === ts.SyntaxKind.StringLiteral) inImport = false; // module specifier ends the declaration
      continue;
    }
    const atStmt = prev === ts.SyntaxKind.Unknown || prev === ts.SyntaxKind.SemicolonToken || prev === ts.SyntaxKind.CloseBraceToken;
    if (k === ts.SyntaxKind.ImportKeyword && atStmt) {
      const save = sc.getTokenEnd();
      const next = sc.scan();
      sc.resetTokenState(save);
      if (next !== ts.SyntaxKind.OpenParenToken && next !== ts.SyntaxKind.DotToken) { inImport = true; continue; }
    }
    if (k === ts.SyntaxKind.CloseBraceToken && braces.pop() === true) {
      k = sc.reScanTemplateToken(false); // continue the template literal: TemplateMiddle or TemplateTail
    }
    if (k === ts.SyntaxKind.TemplateHead || k === ts.SyntaxKind.TemplateMiddle) braces.push(true);
    else if (k === ts.SyntaxKind.OpenBraceToken) braces.push(false);
    if (k === ts.SyntaxKind.Identifier) out.push('ID');
    else if (k === ts.SyntaxKind.StringLiteral || k === ts.SyntaxKind.NoSubstitutionTemplateLiteral
      || (k >= ts.SyntaxKind.TemplateHead && k <= ts.SyntaxKind.TemplateTail)) out.push('S');
    else if (k === ts.SyntaxKind.NumericLiteral) out.push('N');
    else out.push(sc.getTokenText());
  }
  return out;
}

const seen = new Map<string, string>();
const dup = new Set<string>();
const perFile = new Map<string, number>();
let total = 0;
for (const f of files) {
  const t = tokens(readFileSync(`${root}/${f}`, 'utf8'));
  total += t.length;
  for (let i = 0; i + W <= t.length; i++) {
    const h = createHash('sha1').update(t.slice(i, i + W).join(' ')).digest('hex').slice(0, 16);
    const at = `${f}:${i}`;
    const prev = seen.get(h);
    if (prev === undefined) { seen.set(h, at); continue; }
    for (let k = 0; k < W; k++) {
      const key = `${f}:${i + k}`;
      if (!dup.has(key)) { dup.add(key); perFile.set(f, (perFile.get(f) ?? 0) + 1); }
    }
  }
}
const top = [...perFile.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
console.log(JSON.stringify({ files: files.length, tokens: total, dup_tokens: dup.size,
  dup_pct: Math.round((10000 * dup.size) / Math.max(total, 1)) / 100, window: W, top }));
