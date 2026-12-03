/**
 * generate-ds-fixture.ts — Regenerates the SgChat design-token contract fixture.
 *
 * Canonical source: the shared SgChat drop of design tokens (ds.css, custom
 * properties --ds-*). The contract is FROZEN@1.0.0: same semantic roles on
 * both sides, canonical names --ds-*. This script reads the canonical ds.css,
 * applies the PANEL_MAP alias/literal decisions and rewrites
 * src/design-system/ds-tokens.fixture.json, which the gate test
 * (src/ds-tokens.test.ts) compares against the served CSS
 * (public/css/design-tokens.css).
 *
 * Run it when (and only when) the canonical catalog changes:
 *   bun run scripts/generate-ds-fixture.ts [path-to-ds.css]
 *
 * It fails loudly if the canonical catalog adds/renames/removes a --ds-*
 * token that has no PANEL_MAP entry, so a contract drift can never be
 * silently absorbed.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const PANEL_ROOT = join(import.meta.dir, '..');
const DEFAULT_SOURCE = '/mnt/mail/shared/reteia-delivery/ds.css';
const FIXTURE_PATH = join(PANEL_ROOT, 'src', 'design-system', 'ds-tokens.fixture.json');

/**
 * Panel-side decision for every canonical --ds-* token in the light :root
 * block. `panel` is either:
 *   - 'var(--panel-token)' → alias: the served --ds-* reads from the panel's
 *     own token, so both vocabularies resolve to the same value and the
 *     alias auto-flips under [data-theme="dark"] when the target does;
 *   - a literal (copied verbatim from the canonical ds.css) → the panel has
 *     no equivalent token, so the canonical contract value ships as-is.
 * Dark literal overrides live in DARK_LITERALS below.
 */
const PANEL_MAP: Record<string, { panel: string; role: string }> = {
  '--ds-bg': { panel: 'var(--bg)', role: 'Page background (app canvas)' },
  '--ds-surface': { panel: 'var(--card)', role: 'Card / elevated surface' },
  '--ds-surface-2': { panel: 'var(--bg2)', role: 'Secondary surface (subtle fills, footers)' },
  '--ds-line': { panel: 'var(--border)', role: 'Default border / hairline' },
  '--ds-line-strong': { panel: '#cfd8e6', role: 'Emphasized border (inputs, popovers)' },
  '--ds-text': { panel: 'var(--text)', role: 'Primary text' },
  '--ds-text-soft': { panel: 'var(--muted)', role: 'Secondary text' },
  '--ds-muted': { panel: 'var(--muted)', role: 'Muted / helper text' },
  '--ds-primary': { panel: 'var(--brand-primary)', role: 'Brand action color (comway brand contract: blue-600)' },
  '--ds-primary-700': { panel: 'var(--brand-primary-hover)', role: 'Primary hover / active' },
  '--ds-primary-soft': { panel: 'var(--cyan-soft)', role: 'Soft primary tint fill' },
  '--ds-btn-primary-text': { panel: 'var(--on-accent)', role: 'Text on primary buttons' },
  '--ds-accent': { panel: 'var(--brand-secondary)', role: 'Secondary accent (comway brand contract: violet-600)' },
  '--ds-ok': { panel: 'var(--success)', role: 'Success action fill' },
  '--ds-on-ok': { panel: '#062012', role: 'Text on success fills (AA both themes)' },
  '--ds-ok-text': { panel: 'var(--success-text)', role: 'Success text on surfaces (AA)' },
  '--ds-ok-soft': { panel: 'var(--success-bg)', role: 'Soft success tint fill' },
  '--ds-warn': { panel: 'var(--warning)', role: 'Warning amber' },
  '--ds-warn-soft': { panel: '#fdf2e0', role: 'Soft warning tint fill' },
  '--ds-danger': { panel: 'var(--danger)', role: 'Danger action fill' },
  '--ds-danger-soft': { panel: 'var(--danger-bg)', role: 'Soft danger tint fill' },
  '--ds-info-soft': { panel: '#e8f1fd', role: 'Soft info tint fill' },
  '--ds-info-line': { panel: '#bcd6f7', role: 'Info border' },
  '--ds-font': { panel: 'var(--font-body)', role: 'UI font family' },
  '--ds-font-mono': { panel: 'var(--font-mono)', role: 'Mono font (technical data only)' },
  '--ds-fs-xs': { panel: '.75rem', role: 'Font size XS' },
  '--ds-fs-sm': { panel: '.84rem', role: 'Font size SM' },
  '--ds-fs-md': { panel: '.95rem', role: 'Font size MD (base)' },
  '--ds-fs-lg': { panel: '1.12rem', role: 'Font size LG' },
  '--ds-fs-xl': { panel: '1.4rem', role: 'Font size XL (headings)' },
  '--ds-lh': { panel: '1.5', role: 'Base line height' },
  '--ds-fw-med': { panel: '550', role: 'Medium font weight' },
  '--ds-fw-bold': { panel: '680', role: 'Bold font weight' },
  '--ds-s1': { panel: 'var(--space-1)', role: 'Spacing 4px' },
  '--ds-s2': { panel: 'var(--space-2)', role: 'Spacing 8px' },
  '--ds-s3': { panel: 'var(--space-3)', role: 'Spacing 12px' },
  '--ds-s4': { panel: 'var(--space-4)', role: 'Spacing 16px' },
  '--ds-s5': { panel: 'var(--space-6)', role: 'Spacing 24px' },
  '--ds-s6': { panel: 'var(--space-8)', role: 'Spacing 32px' },
  '--ds-s8': { panel: 'var(--space-12)', role: 'Spacing 48px' },
  '--ds-r-sm': { panel: '6px', role: 'Radius small (tags, small controls)' },
  '--ds-r-md': { panel: 'var(--radius-btn)', role: 'Radius medium (buttons/inputs; comway brand: 8px)' },
  '--ds-r-lg': { panel: 'var(--radius-card)', role: 'Radius large (cards; comway brand: 16px)' },
  '--ds-r-pill': { panel: 'var(--radius-chip)', role: 'Radius pill (fully round)' },
  '--ds-sh-1': { panel: '0 1px 2px rgba(16,24,40,.06), 0 1px 3px rgba(16,24,40,.08)', role: 'Shadow elevation 1 (cards)' },
  '--ds-sh-2': { panel: '0 4px 12px rgba(16,24,40,.08), 0 2px 4px rgba(16,24,40,.05)', role: 'Shadow elevation 2 (raised)' },
  '--ds-sh-3': { panel: '0 12px 32px rgba(16,24,40,.14)', role: 'Shadow elevation 3 (popovers, modals)' },
  '--ds-focus': { panel: 'var(--focus-ring)', role: 'Accessible focus ring' },
  '--ds-dur': { panel: 'var(--transition-fast)', role: 'Base transition duration' },
};

/**
 * Tokens whose canonical [data-ds-theme="dark"] block ships a DIFFERENT value
 * that the panel must override explicitly (values verbatim from the canonical
 * ds.css). All other canonical dark --ds-* tokens are aliases in PANEL_MAP and
 * auto-flip via the panel's own [data-theme="dark"] block.
 */
const DARK_LITERALS: Record<string, string> = {
  '--ds-line-strong': '#3a4757',
  '--ds-warn-soft': '#332314',
  '--ds-info-soft': '#15263a',
  '--ds-info-line': '#284a72',
  '--ds-sh-1': '0 1px 2px rgba(0,0,0,.4)',
  '--ds-sh-2': '0 4px 12px rgba(0,0,0,.45)',
  '--ds-sh-3': '0 12px 32px rgba(0,0,0,.55)',
};

interface CssRule {
  selector: string;
  body: string;
}

/**
 * Minimal CSS rule parser (depth-aware, skips @media contents and any
 * [data-brand] scoped overrides — the fixture covers the BASE canonical
 * catalog only; brand remaps are documented as panel-equivalent aliases).
 */
function parseRules(css: string): CssRule[] {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules: CssRule[] = [];
  const stack: string[] = [];
  let current = '';
  for (const ch of withoutComments) {
    if (ch === '{') {
      stack.push(current.trim());
      current = '';
    } else if (ch === '}') {
      const selector = stack.pop() ?? '';
      const isTopLevel = stack.length === 0;
      if (isTopLevel && selector !== '' && !selector.startsWith('@')) {
        rules.push({ selector, body: current.trim() });
      }
      current = '';
    } else {
      current += ch;
    }
  }
  return rules;
}

function extractDeclarations(body: string): Map<string, string> {
  const decls = new Map<string, string>();
  for (const segment of body.split(';')) {
    const match = segment.match(/^\s*(--[a-zA-Z0-9-]+)\s*:\s*([\s\S]+?)\s*$/);
    if (match) decls.set(match[1], match[2].trim());
  }
  return decls;
}

function main() {
  const sourcePath = process.argv[2] ?? DEFAULT_SOURCE;
  const css = readFileSync(sourcePath, 'utf-8');
  const rules = parseRules(css);

  const rootDecls = new Map<string, string>();
  const darkDecls = new Map<string, string>();
  for (const rule of rules) {
    // Base catalog only: exact :root / [data-ds-theme="dark"] selectors,
    // never brand-scoped remaps ([data-brand], @media brand queries).
    if (rule.selector.includes('[data-brand')) continue;
    const isRoot = rule.selector.split(',').some((s) => s.trim() === ':root');
    const isDark = rule.selector.split(',').some((s) => s.trim() === '[data-ds-theme="dark"]');
    if (!isRoot && !isDark) continue;
    const decls = extractDeclarations(rule.body);
    for (const [name, value] of decls) {
      if (!name.startsWith('--ds-')) continue;
      if (isDark) darkDecls.set(name, value);
      else rootDecls.set(name, value);
    }
  }

  const errors: string[] = [];
  for (const name of Object.keys(PANEL_MAP)) {
    if (!rootDecls.has(name)) errors.push(`PANEL_MAP has '${name}' but the canonical :root block does not (renamed/removed?)`);
  }
  for (const name of rootDecls.keys()) {
    if (!PANEL_MAP[name]) errors.push(`Canonical token '${name}' has no PANEL_MAP entry (added to the contract?) — decide panel alias/literal and rerun`);
  }
  for (const name of darkDecls.keys()) {
    if (!PANEL_MAP[name] && !DARK_LITERALS[name]) {
      errors.push(`Canonical dark token '${name}' has neither a PANEL_MAP alias nor a DARK_LITERALS override`);
    }
  }
  if (errors.length > 0) {
    console.error(`Refusing to regenerate fixture (${errors.length} drift(s) against FROZEN@1.0.0):`);
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }

  const tokens = [
    ...[...rootDecls.entries()].map(([name, value]) => ({
      name,
      theme: 'light',
      canonical: value,
      panel: PANEL_MAP[name].panel,
      role: PANEL_MAP[name].role,
    })),
    ...[...darkDecls.entries()].map(([name, value]) => ({
      name,
      theme: 'dark',
      canonical: value,
      // null = inherits the :root alias and auto-flips with the panel theme.
      panel: DARK_LITERALS[name] ?? null,
      role: PANEL_MAP[name].role,
    })),
  ];

  const fixture = {
    contract: 'FROZEN@1.0.0',
    source: sourcePath,
    sourceSha256: createHash('sha256').update(css).digest('hex'),
    note: 'Canonical SgChat design-token catalog. Regenerate with scripts/generate-ds-fixture.ts when the canonical ds.css changes; the gate test src/ds-tokens.test.ts compares public/css/design-tokens.css against this fixture.',
    tokens,
  };

  writeFileSync(FIXTURE_PATH, `${JSON.stringify(fixture, null, 2)}\n`, 'utf-8');
  const darkLiterals = tokens.filter((t) => t.theme === 'dark' && t.panel !== null).length;
  console.log(
    `Fixture regenerated: ${rootDecls.size} light tokens, ${darkDecls.size} dark tokens (${darkLiterals} literal overrides, ${darkDecls.size - darkLiterals} alias-inherited).`,
  );
  console.log(`Wrote ${FIXTURE_PATH}`);
}

main();
