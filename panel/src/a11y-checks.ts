/**
 * a11y-checks.ts - Pure, server-side WCAG 2.2 A/AA checks for rendered HTML.
 *
 * Each check receives a full HTML document string and returns a list of
 * violations. They are dependency-free and regex-based on purpose: the panel
 * renders HTML strings server-side, so these checks run both in unit tests
 * (`src/a11y-audit.test.ts`) and in the audit runner
 * (`scripts/a11y-audit.ts`) against a representative set of admin pages.
 *
 * Automated checks only cover a subset of WCAG 2.2. Things that need a real
 * browser or a human (focus order, screen-reader behaviour, real colour
 * contrast of computed styles) are documented as manual-review gaps in
 * `docs/guides/ACCESIBILIDAD.md`.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { findPlaceholderOnlyLabels } from './accessibility';

/**
 * Conformance level of the violated criterion. 'BP' marks best practices that
 * are not strict WCAG failures (e.g. inline event handlers, which are also
 * XSS/CSP hygiene) but are reported by the audit anyway.
 */
export type A11yLevel = 'A' | 'AA' | 'BP';

export interface A11yViolation {
  ruleId: string;
  level: A11yLevel;
  /** WCAG 2.2 success criterion number, or 'BP' for best practices. */
  wcag: string;
  /** Short Spanish description of the criterion. */
  criterion: string;
  /** Spanish explanation with the concrete element context. */
  message: string;
  /** Excerpt of the offending markup (truncated). */
  snippet: string;
}

interface RuleMeta {
  ruleId: string;
  level: A11yLevel;
  wcag: string;
  criterion: string;
}

const makeViolation = (
  meta: RuleMeta,
  message: string,
  snippet: string
): A11yViolation => ({
  ...meta,
  message,
  snippet: snippet.length > 160 ? snippet.slice(0, 157) + '...' : snippet,
});

/** Extract the value of an attribute from a raw tag string. */
function getAttr(tag: string, name: string): string | undefined {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const m = re.exec(tag);
  return m ? (m[1] ?? m[2] ?? m[3] ?? '') : undefined;
}

/** Strip <script>/<style> blocks so inline checks don't flag JS/CSS bodies. */
function stripNonMarkup(html: string): string {
  return html
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '');
}

/** Iterate over tags, invoking cb with (fullTag, attrs, index). */
function forEachTag(
  html: string,
  tagName: string,
  cb: (tag: string, attrs: string, index: number) => void
): void {
  const re = new RegExp(`<${tagName}\\b[^>]*>`, 'gi');
  for (const m of html.matchAll(re)) cb(m[0], m[0].replace(/^<\w+\b/, '').replace(/>$/, ''), m.index);
}

const META_LANG: RuleMeta = { ruleId: 'html-lang', level: 'A', wcag: '3.1.1', criterion: 'Idioma de la página' };
const META_TITLE: RuleMeta = { ruleId: 'page-title', level: 'A', wcag: '2.4.2', criterion: 'Título de la página' };
const META_VIEWPORT: RuleMeta = { ruleId: 'meta-viewport', level: 'AA', wcag: '1.4.10', criterion: 'Viewport / reflow' };
const META_SKIP_LINK: RuleMeta = { ruleId: 'skip-link', level: 'A', wcag: '2.4.1', criterion: 'Mecanismo para evitar bloques' };
const META_MAIN: RuleMeta = { ruleId: 'main-landmark', level: 'A', wcag: '1.3.1', criterion: 'Landmark principal' };
const META_IMG_ALT: RuleMeta = { ruleId: 'img-alt', level: 'A', wcag: '1.1.1', criterion: 'Texto alternativo de imágenes' };
const META_LABEL: RuleMeta = { ruleId: 'form-control-label', level: 'A', wcag: '1.3.1', criterion: 'Etiquetas de controles de formulario' };
const META_PLACEHOLDER_LABEL: RuleMeta = { ruleId: 'placeholder-only-label', level: 'AA', wcag: '3.3.2', criterion: 'Placeholders usados como única etiqueta' };
const META_TABINDEX: RuleMeta = { ruleId: 'tabindex-positive', level: 'A', wcag: '2.4.3', criterion: 'Orden de foco explícito' };
const META_DUP_ID: RuleMeta = { ruleId: 'duplicate-id', level: 'A', wcag: '4.1.1', criterion: 'IDs únicos' };
const META_ROLE: RuleMeta = { ruleId: 'aria-valid-role', level: 'A', wcag: '4.1.2', criterion: 'Roles ARIA válidos' };
const META_TABLE_TH: RuleMeta = { ruleId: 'table-headers', level: 'A', wcag: '1.3.1', criterion: 'Encabezados de tabla' };
const META_HEADING: RuleMeta = { ruleId: 'heading-structure', level: 'A', wcag: '1.3.1', criterion: 'Estructura de encabezados' };
const META_AUTOFOCUS: RuleMeta = { ruleId: 'autofocus', level: 'A', wcag: '2.4.3', criterion: 'autofocus (robo de foco)' };
const META_INLINE_HANDLER: RuleMeta = { ruleId: 'inline-handler', level: 'BP', wcag: 'BP', criterion: 'Manejadores de eventos inline (higiene CSP/XSS)' };
const META_LINK_TEXT: RuleMeta = { ruleId: 'link-text', level: 'A', wcag: '2.4.4', criterion: 'Propósito del enlace en su texto' };
const META_FORM_SUBMIT: RuleMeta = { ruleId: 'form-submit', level: 'A', wcag: '3.2.2', criterion: 'Formulario con botón de envío accesible' };

/** WCAG 1.3.1 / 3.1.1 A — <html> declares a lang. */
export function checkHtmlLang(html: string): A11yViolation[] {
  const m = /<html\b[^>]*>/i.exec(html);
  if (!m) return [];
  const lang = getAttr(m[0], 'lang');
  if (lang && lang.trim()) return [];
  return [makeViolation(META_LANG, 'El elemento <html> no declara lang.', m[0])];
}

/** WCAG 2.4.2 A — document has a non-empty <title>. */
export function checkTitle(html: string): A11yViolation[] {
  const m = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  if (m && m[1].replace(/<[^>]+>/g, '').trim()) return [];
  return [makeViolation(META_TITLE, 'El documento no tiene <title> o está vacío.', m ? m[0] : '<head>')];
}

/** WCAG 1.4.10 AA — responsive viewport meta present. */
export function checkViewport(html: string): A11yViolation[] {
  const m = /<meta\b[^>]*name=["']viewport["'][^>]*>/i.exec(html);
  if (m && /width\s*=\s*device-width/i.test(m[0])) return [];
  return [makeViolation(META_VIEWPORT, 'Falta <meta name="viewport" content="width=device-width...">.', m ? m[0] : '<head>')];
}

/** WCAG 2.4.1 A — skip link present and its target id exists in the document. */
export function checkSkipLink(html: string): A11yViolation[] {
  const markup = stripNonMarkup(html);
  const re = /<a\b[^>]*class=["'][^"']*\bskip-link\b[^"']*["'][^>]*>/gi;
  const links: string[] = [];
  for (const m of markup.matchAll(re)) links.push(m[0]);
  if (links.length === 0) {
    return [makeViolation(META_SKIP_LINK, 'No se encontró skip link ("Saltar al contenido") como primer foco de la página.', '<body>')];
  }
  const violations: A11yViolation[] = [];
  for (const link of links) {
    const href = getAttr(link, 'href');
    const target = href?.startsWith('#') ? href.slice(1) : '';
    if (!target || !new RegExp(`\\bid=["']${target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']`).test(markup)) {
      violations.push(
        makeViolation(META_SKIP_LINK, `El skip link apunta a "#${target}" pero ese id no existe en el documento.`, link)
      );
    }
  }
  return violations;
}

/** WCAG 1.3.1 A — exactly one visible main landmark is expected. */
export function checkMainLandmark(html: string): A11yViolation[] {
  const markup = stripNonMarkup(html);
  const mains = (markup.match(/<main\b/gi) || []).length + (markup.match(/\brole=["']main["']/gi) || []).length;
  if (mains === 0) {
    return [makeViolation(META_MAIN, 'No hay landmark <main> (ni role="main") en la página.', '<body>')];
  }
  return [];
}

/** WCAG 1.1.1 A — every <img> has an alt attribute (empty alt = decorative, ok). */
export function checkImgAlt(html: string): A11yViolation[] {
  const violations: A11yViolation[] = [];
  forEachTag(stripNonMarkup(html), 'img', (tag) => {
    if (getAttr(tag, 'alt') === undefined) {
      violations.push(makeViolation(META_IMG_ALT, `<img> sin atributo alt (${getAttr(tag, 'src') || 'src vacío'}).`, tag));
    }
  });
  return violations;
}

/** Control types that never need a text label. */
const UNLABELLED_INPUT_TYPES = new Set(['hidden', 'submit', 'button', 'reset', 'image']);

/**
 * Whether the control at `pos` is wrapped inside a <label>...</label> region.
 * Covers implicit association: <label><input ...> Texto</label>.
 */
function isWrappedInLabel(markup: string, pos: number): boolean {
  const open = /<label\b/gi;
  for (const m of markup.matchAll(open)) {
    if (m.index > pos) break;
    const close = /<\/label>/i.exec(markup.slice(m.index));
    if (close && m.index + close.index + close[0].length > pos) return true;
  }
  return false;
}

/**
 * WCAG 1.3.1 A — every input/select/textarea has a programmatic label:
 * associated <label for>, wrapping <label>, aria-label, aria-labelledby or title.
 */
export function checkFormControlLabels(html: string): A11yViolation[] {
  const markup = stripNonMarkup(html);
  const violations: A11yViolation[] = [];
  const seen = new Set<number>();
  const checkTag = (tag: string, pos: number, kind: string) => {
    const type = (getAttr(tag, 'type') || 'text').toLowerCase();
    if (kind === 'input' && UNLABELLED_INPUT_TYPES.has(type)) return;
    if (getAttr(tag, 'aria-label') || getAttr(tag, 'aria-labelledby') || getAttr(tag, 'title')) return;
    const id = getAttr(tag, 'id');
    if (id && new RegExp(`<label[^>]*\\bfor=["']${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']`, 'i').test(markup)) return;
    if (isWrappedInLabel(markup, pos)) return;
    if (seen.has(pos)) return;
    seen.add(pos);
    violations.push(
      makeViolation(META_LABEL, `<${kind}>${id ? ` #${id}` : ` name=${getAttr(tag, 'name') || '?'}`} sin etiqueta asociada (for/id, label envolvente, aria-label o title).`, tag)
    );
  };
  forEachTag(markup, 'input', (tag, _a, pos) => checkTag(tag, pos, 'input'));
  forEachTag(markup, 'select', (tag, _a, pos) => checkTag(tag, pos, 'select'));
  forEachTag(markup, 'textarea', (tag, _a, pos) => checkTag(tag, pos, 'textarea'));
  return violations;
}

/** WCAG 3.3.2 A — inputs whose only visible label is the placeholder. */
export function checkPlaceholderOnlyLabels(html: string): A11yViolation[] {
  return findPlaceholderOnlyLabels(html).map((placeholder) =>
    makeViolation(
      META_PLACEHOLDER_LABEL,
      `El input con placeholder "${placeholder}" no tiene etiqueta visible persistente.`,
      `<input placeholder="${placeholder}">`
    )
  );
}

/** WCAG 2.4.3 A — no positive tabindex. */
export function checkTabindex(html: string): A11yViolation[] {
  const violations: A11yViolation[] = [];
  const re = /\btabindex\s*=\s*(?:"(\d+)"|'(\d+)'|(\d+))/gi;
  const markup = stripNonMarkup(html);
  for (const m of markup.matchAll(re)) {
    const value = parseInt(m[1] ?? m[2] ?? m[3], 10);
    if (value > 0) {
      const tag = markup.slice(Math.max(0, m.index - 120), m.index).match(/<[a-z][^<]*$/i)?.[0] ?? '';
      violations.push(makeViolation(META_TABINDEX, `tabindex="${value}" altera el orden natural de foco.`, tag + m[0]));
    }
  }
  return violations;
}

/** WCAG 4.1.1 A — duplicated id attributes break label/reference wiring. */
export function checkDuplicateIds(html: string): A11yViolation[] {
  const markup = stripNonMarkup(html);
  const re = /(?<![-\w])id\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/gi;
  const seen = new Map<string, number>();
  const violations: A11yViolation[] = [];
  for (const m of markup.matchAll(re)) {
    const id = m[1] ?? m[2] ?? m[3];
    const count = (seen.get(id) || 0) + 1;
    seen.set(id, count);
    if (count === 2) {
      violations.push(makeViolation(META_DUP_ID, `El id "${id}" está duplicado en el documento.`, `id="${id}"`));
    }
  }
  return violations;
}

/** ARIA 1.2 role tokens considered valid. */
const VALID_ROLES = new Set([
  'alert', 'alertdialog', 'application', 'article', 'banner', 'button', 'cell', 'checkbox',
  'columnheader', 'combobox', 'complementary', 'contentinfo', 'definition', 'dialog',
  'directory', 'document', 'feed', 'figure', 'form', 'generic', 'grid', 'gridcell', 'group',
  'heading', 'img', 'link', 'list', 'listbox', 'listitem', 'log', 'main', 'marquee', 'math',
  'menu', 'menubar', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'navigation', 'none',
  'note', 'option', 'presentation', 'progressbar', 'radio', 'radiogroup', 'region',
  'row', 'rowgroup', 'rowheader', 'scrollbar', 'search', 'searchbox', 'separator', 'slider',
  'spinbutton', 'status', 'switch', 'tab', 'table', 'tablist', 'tabpanel', 'term', 'textbox',
  'timer', 'toolbar', 'tooltip', 'tree', 'treegrid', 'treeitem',
]);

/** WCAG 4.1.2 A — role attribute only uses valid ARIA roles. */
export function checkAriaRoles(html: string): A11yViolation[] {
  const violations: A11yViolation[] = [];
  const markup = stripNonMarkup(html);
  const re = /\brole\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/gi;
  for (const m of markup.matchAll(re)) {
    const tokens = (m[1] ?? m[2] ?? m[3]).trim().split(/\s+/);
    for (const token of tokens) {
      if (!VALID_ROLES.has(token.toLowerCase())) {
        const tag = markup.slice(Math.max(0, m.index - 120), m.index).match(/<[a-z][^<]*$/i)?.[0] ?? '';
        violations.push(makeViolation(META_ROLE, `role="${token}" no es un rol ARIA válido.`, tag + m[0]));
      }
    }
  }
  return violations;
}

/** WCAG 1.3.1 A — data tables must have at least one <th>. */
export function checkTableHeaders(html: string): A11yViolation[] {
  const violations: A11yViolation[] = [];
  const markup = stripNonMarkup(html);
  const re = /<table\b[\s\S]*?<\/table>/gi;
  for (const m of markup.matchAll(re)) {
    if (/<tr\b/i.test(m[0]) && !/<th\b/i.test(m[0])) {
      violations.push(makeViolation(META_TABLE_TH, 'Tabla con filas pero sin ninguna celda <th>.', m[0].slice(0, 120)));
    }
  }
  return violations;
}

/** WCAG 1.3.1 A — at least one h1; no level jumps greater than one. */
export function checkHeadingStructure(html: string): A11yViolation[] {
  const violations: A11yViolation[] = [];
  const markup = stripNonMarkup(html);
  const re = /<h([1-6])\b[^>]*>/gi;
  let hasH1 = false;
  let prev = 0;
  for (const m of markup.matchAll(re)) {
    const level = parseInt(m[1], 10);
    if (level === 1) hasH1 = true;
    if (prev > 0 && level > prev + 1) {
      violations.push(
        makeViolation(META_HEADING, `Salto de encabezado h${prev} → h${level} (más de un nivel).`, m[0])
      );
    }
    prev = level;
  }
  if (!hasH1 && /<h[2-6]\b/i.test(markup)) {
    violations.push(makeViolation(META_HEADING, 'La página usa subtítulos pero no tiene ningún <h1>.', '<body>'));
  }
  return violations;
}

/** WCAG 2.4.3 A (G201/G202 advisory) — autofocus steals the initial focus. */
export function checkAutofocus(html: string): A11yViolation[] {
  const violations: A11yViolation[] = [];
  const markup = stripNonMarkup(html);
  const re = /\bautofocus\b/gi;
  for (const m of markup.matchAll(re)) {
    const tag = markup.slice(Math.max(0, m.index - 120), m.index).match(/<[a-z][^<]*$/i)?.[0] ?? '';
    violations.push(makeViolation(META_AUTOFOCUS, 'autofocus mueve el foco inicial sin interacción del usuario.', tag + 'autofocus'));
  }
  return violations;
}

/** Best practice / CSP-XSS hygiene — no inline on* event handlers in markup. */
export function checkInlineHandlers(html: string): A11yViolation[] {
  const violations: A11yViolation[] = [];
  const markup = stripNonMarkup(html);
  const re = /\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;
  for (const m of markup.matchAll(re)) {
    const tag = markup.slice(Math.max(0, m.index - 120), m.index).match(/<[a-z][^<]*$/i)?.[0] ?? '';
    violations.push(makeViolation(META_INLINE_HANDLER, `Manejador inline ${m[0].split('=')[0].trim()} (bloqueado por CSP, usar delegación con data-*).`, tag + m[0]));
  }
  return violations;
}

const GENERIC_LINK_TEXT = /^(click aqu[ií]|clic aqu[ií]|ac[aá]|acceder|acced[eé]|entrar|link|leer m[aá]s|ver m[aá]s|m[aá]s|m[aá]s info(rmaci[oó]n)?|info|siguiente|aqu[ií])\.?$/i;

/** WCAG 2.4.4 A — links expose their purpose: non-empty, meaningful text. */
export function checkLinkText(html: string): A11yViolation[] {
  const violations: A11yViolation[] = [];
  const markup = stripNonMarkup(html);
  const re = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (const m of markup.matchAll(re)) {
    const body = m[2];
    const hasImgWithAlt = /<img\b[^>]*\balt=["'][^"']+["']/i.test(body);
    const text = body.replace(/<[^>]+>/g, '').replace(/&[a-z#0-9]+;/gi, ' ').trim();
    if (!text && !hasImgWithAlt) {
      violations.push(makeViolation(META_LINK_TEXT, `Enlace a "${m[1]}" sin texto accesible.`, m[0].slice(0, 160)));
    } else if (GENERIC_LINK_TEXT.test(text)) {
      violations.push(makeViolation(META_LINK_TEXT, `Enlace con texto genérico "${text}" (${m[1]}).`, m[0].slice(0, 160)));
    }
  }
  return violations;
}

/** WCAG 3.2.2 A — forms reachable by keyboard expose an explicit submit control. */
export function checkFormSubmit(html: string): A11yViolation[] {
  const violations: A11yViolation[] = [];
  const markup = stripNonMarkup(html);
  const re = /<form\b[\s\S]*?<\/form>/gi;
  for (const m of markup.matchAll(re)) {
    const form = m[0];
    if (/<input\b[^>]*\btype=["'](?:submit|image)["']/i.test(form)) continue;
    if (/<button\b[^>]*\btype=["']submit["']/i.test(form)) continue;
    if (/<button\b(?![^>]*\btype=)/i.test(form)) continue; // default type=submit
    violations.push(
      makeViolation(META_FORM_SUBMIT, 'Formulario sin botón de envío (type=submit ni button por defecto).', form.slice(0, 140))
    );
  }
  return violations;
}

/** All individual checks, in report order. */
export const A11Y_CHECKS: Array<{ ruleId: string; run: (html: string) => A11yViolation[] }> = [
  { ruleId: META_LANG.ruleId, run: checkHtmlLang },
  { ruleId: META_TITLE.ruleId, run: checkTitle },
  { ruleId: META_VIEWPORT.ruleId, run: checkViewport },
  { ruleId: META_SKIP_LINK.ruleId, run: checkSkipLink },
  { ruleId: META_MAIN.ruleId, run: checkMainLandmark },
  { ruleId: META_IMG_ALT.ruleId, run: checkImgAlt },
  { ruleId: META_LABEL.ruleId, run: checkFormControlLabels },
  { ruleId: META_PLACEHOLDER_LABEL.ruleId, run: checkPlaceholderOnlyLabels },
  { ruleId: META_TABINDEX.ruleId, run: checkTabindex },
  { ruleId: META_DUP_ID.ruleId, run: checkDuplicateIds },
  { ruleId: META_ROLE.ruleId, run: checkAriaRoles },
  { ruleId: META_TABLE_TH.ruleId, run: checkTableHeaders },
  { ruleId: META_HEADING.ruleId, run: checkHeadingStructure },
  { ruleId: META_AUTOFOCUS.ruleId, run: checkAutofocus },
  { ruleId: META_INLINE_HANDLER.ruleId, run: checkInlineHandlers },
  { ruleId: META_LINK_TEXT.ruleId, run: checkLinkText },
  { ruleId: META_FORM_SUBMIT.ruleId, run: checkFormSubmit },
];

/** Run every check against one HTML document. */
export function runA11yChecks(html: string): A11yViolation[] {
  const violations: A11yViolation[] = [];
  for (const check of A11Y_CHECKS) violations.push(...check.run(html));
  return violations;
}

export interface A11yPageReport {
  page: string;
  url: string;
  violations: A11yViolation[];
  countsByRule: Record<string, number>;
  errorCount: number;
}

export interface A11yAuditReport {
  generatedAt: string;
  wcag: '2.2 AA';
  pages: A11yPageReport[];
  totalViolations: number;
  countsByRule: Record<string, number>;
}

/** Group violations per page and compute totals for the JSON report. */
export function buildAuditReport(
  results: Array<{ page: string; url: string; html: string }>
): A11yAuditReport {
  const pages: A11yPageReport[] = results.map(({ page, url, html }) => {
    const violations = runA11yChecks(html);
    const countsByRule: Record<string, number> = {};
    for (const v of violations) countsByRule[v.ruleId] = (countsByRule[v.ruleId] || 0) + 1;
    return { page, url, violations, countsByRule, errorCount: violations.filter((v) => v.level !== 'BP').length };
  });
  const countsByRule: Record<string, number> = {};
  for (const p of pages) {
    for (const [rule, count] of Object.entries(p.countsByRule)) {
      countsByRule[rule] = (countsByRule[rule] || 0) + count;
    }
  }
  return {
    generatedAt: new Date().toISOString(),
    wcag: '2.2 AA',
    pages,
    totalViolations: pages.reduce((acc, p) => acc + p.violations.length, 0),
    countsByRule,
  };
}
