/**
 * ds-tokens.test.ts — Gate test for the SgChat design-token contract (FROZEN@1.0.0).
 *
 * The canonical token catalog lives in src/design-system/ds-tokens.fixture.json
 * (regenerated from the shared SgChat ds.css via scripts/generate-ds-fixture.ts).
 * The panel serves the --ds-* contract tokens from public/css/design-tokens.css.
 * This test fails if:
 *   - a canonical --ds-* token disappears from the served CSS,
 *   - a served --ds-* value drifts from the fixture (alias or literal),
 *   - an undeclared --ds-* token sneaks into the served CSS (catalog must stay 1:1),
 *   - an alias points at a panel token that does not exist.
 *
 * If the canonical ds.css legitimately changes: update the PANEL_MAP /
 * DARK_LITERALS decisions in scripts/generate-ds-fixture.ts, regenerate the
 * fixture, mirror the change in public/css/design-tokens.css, and bump the
 * contract version in both places.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import fixture from './design-system/ds-tokens.fixture.json';

const PANEL_ROOT = join(import.meta.dir, '..');
const CSS_PATH = join(PANEL_ROOT, 'public', 'css', 'design-tokens.css');

interface FixtureToken {
  name: string;
  theme: 'light' | 'dark';
  canonical: string;
  panel: string | null;
  role: string;
}

const TOKENS = (fixture as { tokens: FixtureToken[] }).tokens;
const LIGHT_TOKENS = TOKENS.filter((t) => t.theme === 'light');
const DARK_LITERAL_TOKENS = TOKENS.filter((t) => t.theme === 'dark' && t.panel !== null);
const DARK_ALIAS_TOKENS = TOKENS.filter((t) => t.theme === 'dark' && t.panel === null);

/** Collapse whitespace so trivial formatting differences never mask real drift. */
function normalize(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

/** Depth-aware extraction of the token declarations for a given selector group. */
function extractBlock(css: string, match: (selector: string) => boolean): Map<string, string> {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const decls = new Map<string, string>();
  const stack: string[] = [];
  let current = '';
  let capture = false;
  let body = '';
  for (const ch of withoutComments) {
    if (ch === '{') {
      stack.push(current.trim());
      if (stack.length === 1 && match(current.trim())) {
        capture = true;
        body = '';
      }
      current = '';
    } else if (ch === '}') {
      if (capture && stack.length === 1) {
        for (const segment of body.split(';')) {
          const m = segment.match(/^\s*(--[a-zA-Z0-9-]+)\s*:\s*([\s\S]+?)\s*$/);
          if (m) decls.set(m[1], normalize(m[2]));
        }
        capture = false;
      }
      stack.pop();
      current = '';
    } else if (capture) {
      body += ch;
    } else {
      current += ch;
    }
  }
  return decls;
}

const cssText = readFileSync(CSS_PATH, 'utf-8');

function selectorList(selector: string): string[] {
  return selector.split(',').map((s) => s.trim());
}

const rootDecls = extractBlock(cssText, (sel) => selectorList(sel).includes(':root'));
const darkDecls = extractBlock(
  cssText,
  (sel) =>
    selectorList(sel).some((s) => s === '[data-theme="dark"]' || s === '[data-ds-theme="dark"]'),
);

describe('SgChat contract tokens (FROZEN@1.0.0) — light :root block', () => {
  test('every canonical light --ds-* token is served with the exact fixture value', () => {
    const failures: string[] = [];
    for (const token of LIGHT_TOKENS) {
      const served = rootDecls.get(token.name);
      if (served === undefined) {
        failures.push(`${token.name}: MISSING (canonical ${token.canonical})`);
      } else if (served !== normalize(token.panel!)) {
        failures.push(`${token.name}: served '${served}' != fixture '${token.panel}'`);
      }
    }
    expect(failures).toEqual([]);
  });

  test('no undeclared --ds-* token exists in :root (catalog stays 1:1)', () => {
    const catalog = new Set(LIGHT_TOKENS.map((t) => t.name));
    const extras = [...rootDecls.keys()].filter((name) => name.startsWith('--ds-') && !catalog.has(name));
    expect(extras).toEqual([]);
  });

  test('every --ds-* alias points at a panel token that exists in :root', () => {
    const failures: string[] = [];
    for (const token of LIGHT_TOKENS) {
      const alias = token.panel!.match(/^var\((--[a-zA-Z0-9-]+)\)$/);
      if (alias && !rootDecls.has(alias[1])) {
        failures.push(`${token.name} aliases '${alias[1]}' which is not defined in :root`);
      }
    }
    expect(failures).toEqual([]);
  });
});

describe('SgChat contract tokens (FROZEN@1.0.0) — dark block', () => {
  test('every canonical dark literal override is served with the exact fixture value', () => {
    const failures: string[] = [];
    for (const token of DARK_LITERAL_TOKENS) {
      const served = darkDecls.get(token.name);
      if (served === undefined) {
        failures.push(`${token.name}: MISSING dark override (canonical ${token.canonical})`);
      } else if (served !== normalize(token.panel!)) {
        failures.push(`${token.name}: served '${served}' != fixture '${token.panel}'`);
      }
    }
    expect(failures).toEqual([]);
  });

  test('aliased dark tokens are NOT re-declared in the dark block (they flip via the panel alias)', () => {
    const offenders = DARK_ALIAS_TOKENS.filter((t) => darkDecls.has(t.name)).map((t) => t.name);
    expect(offenders).toEqual([]);
  });

  test('no undeclared --ds-* token exists in the dark block', () => {
    const catalog = new Set(DARK_LITERAL_TOKENS.map((t) => t.name));
    const extras = [...darkDecls.keys()].filter((name) => name.startsWith('--ds-') && !catalog.has(name));
    expect(extras).toEqual([]);
  });
});
