/**
 * command-palette.test.ts — Palette "¿Qué querés hacer? (Ctrl+K)" (tres piezas UX).
 *
 * La búsqueda global (#global-search-overlay, Ctrl+K) ya existía; se extendió
 * con una sección "Acciones" que indexa el menú visible del usuario
 * (server-side, mismos filtros que el sidebar: ownerOnly, permission y
 * feature flags) embebida como JSON (PALETTE_ACTIONS). Este test verifica:
 * placeholder, JSON íntegro con shape correcto, sinónimos (normalización
 * NFD igual que el cliente), gating owner vs. usuario común y CSP
 * (sin onclick inline en la zona de la palette).
 */
import { describe, it, expect } from 'bun:test';
import { layout } from './views';

/** Usuario común (sin id): no ve ítems ownerOnly ni con permission. */
const plainUser = { username: 'test', role: 'admin' };
/** Owner de plataforma (id 1, sin tenant): ve ítems ownerOnly. */
const ownerUser = { username: 'owner', role: 'owner', id: 1, tenant_id: null };

const plainHtml = layout('Test', '<div class="card"><p>Hello</p></div>', plainUser);
const ownerHtml = layout('Test', '<div class="card"><p>Hello</p></div>', ownerUser);

interface PaletteAction {
  label: string;
  href: string;
  group: string;
  keywords: string;
}

function extractPaletteActions(html: string): PaletteAction[] {
  const marker = 'const PALETTE_ACTIONS = ';
  const start = html.indexOf(marker);
  expect(start).toBeGreaterThan(-1);
  const from = start + marker.length;
  const end = html.indexOf(';\n', from);
  expect(end).toBeGreaterThan(from);
  return JSON.parse(html.slice(from, end));
}

/** Igual que la normalización del cliente (views.ts). */
const normalize = (s: string): string =>
  String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

function matches(actions: PaletteAction[], term: string): PaletteAction[] {
  const q = normalize(term);
  return actions.filter((a) => normalize(a.label + ' ' + a.keywords).includes(q));
}

describe('command palette — placeholder y JSON de acciones', () => {
  it('el input de búsqueda global usa el placeholder "¿Qué querés hacer? (Ctrl+K)"', () => {
    expect(plainHtml).toContain('placeholder="¿Qué querés hacer? (Ctrl+K)"');
    expect(plainHtml).toContain('aria-label="¿Qué querés hacer?');
  });

  it('PALETTE_ACTIONS es JSON parseable con shape correcto', () => {
    const actions = extractPaletteActions(plainHtml);
    expect(actions.length).toBeGreaterThanOrEqual(20);
    for (const a of actions) {
      expect(typeof a.label).toBe('string');
      expect(a.label.length).toBeGreaterThan(0);
      expect(a.href.startsWith('/admin')).toBe(true);
      expect(typeof a.keywords).toBe('string');
      expect(a.keywords.length).toBeGreaterThan(0);
      expect(typeof a.group).toBe('string');
    }
  });

  it('los sinónimos matchean destinos reales del menú (normalización NFD)', () => {
    const actions = extractPaletteActions(plainHtml);
    // "cola" → Cola de trabajos (/admin/jobs)
    expect(matches(actions, 'cola').some((a) => a.href === '/admin/jobs')).toBe(true);
    // "onboarding"/"checklist" → Asistentes guiados (/admin/wizards)
    expect(matches(actions, 'onboarding').some((a) => a.href === '/admin/wizards')).toBe(true);
    expect(matches(actions, 'checklist').some((a) => a.href === '/admin/wizards')).toBe(true);
    // "ayuda" → /admin/help
    expect(matches(actions, 'ayuda').some((a) => a.href === '/admin/help')).toBe(true);
    // acentos: "publicaciones" matchea "Publicaciones" aunque el término no tenga acento
    expect(matches(actions, 'publicaciones').some((a) => a.href === '/admin/publications')).toBe(true);
  });

  it('los términos de búsqueda de contenido del server siguen combinados con acciones', () => {
    const marker = 'Búsqueda global + palette';
    const start = plainHtml.indexOf(marker);
    const end = plainHtml.indexOf('F2.4 Forms', start);
    const section = plainHtml.slice(start, end);
    expect(section).toContain('actionSection + serverHtml');
    expect(section).toContain("fetch('/admin/search?q='");
  });
});

describe('command palette — gating por rol', () => {
  it('íems ownerOnly aparecen solo para el owner de plataforma', () => {
    const plain = extractPaletteActions(plainHtml);
    const owner = extractPaletteActions(ownerHtml);
    expect(owner.some((a) => a.href === '/admin/tenants')).toBe(true);
    expect(plain.some((a) => a.href === '/admin/tenants')).toBe(false);
  });

  it('el owner ve al menos tantas acciones como el usuario común', () => {
    expect(extractPaletteActions(ownerHtml).length)
      .toBeGreaterThanOrEqual(extractPaletteActions(plainHtml).length);
  });
});

describe('command palette — CSP y teclado', () => {
  it('la zona de la palette no usa onclick inline y navega con listeners', () => {
    const marker = 'Búsqueda global + palette';
    const start = plainHtml.indexOf(marker);
    const end = plainHtml.indexOf('F2.4 Forms', start);
    const section = plainHtml.slice(start, end);
    expect(section.length).toBeGreaterThan(1000);
    expect(section.includes('onclick=')).toBe(false);
    expect(section).toContain('addEventListener');
    // teclado: Ctrl+K abre, flechas navegan, Enter activa el ítem
    expect(section).toContain("e.key === 'k'");
    expect(section).toContain('ArrowDown');
    expect(section).toContain('ArrowUp');
    expect(section).toContain("e.key === 'Enter'");
    // los links de acción cierran el overlay vía data-close-search
    expect(section).toContain('data-close-search');
    // CSS del ítem activo (flechas)
    expect(plainHtml).toContain('.global-search-result.active');
  });
});
