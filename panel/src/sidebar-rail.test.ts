/**
 * sidebar-rail.test.ts - Tests for the collapsed "rail" mode of the sidebar (CW-178).
 *
 * When the sidebar is collapsed on desktop it must render as a clean icon-only
 * rail: labels hidden with display:none (never clipped with a visible
 * ellipsis), CSS-only tooltips fed by data-label attributes, and group /
 * subgroup clicks that expand the sidebar and open that section instead of
 * toggling an accordion. Mobile behavior (hamburger, backdrop, Escape) is
 * covered by responsive.test.ts and must stay untouched.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect } from 'bun:test';
import { layout, renderSidebarRailStyles, SIDEBAR_COLLAPSED_STORAGE_KEY } from './views';

/** Minimal admin user so layout() renders the authenticated shell. */
const user = { username: 'test', role: 'admin' };

const html = layout('Test', '<div class="card"><p>Hello</p></div>', user);
// 'Panel de control' maps to the dashboard activeItem, so that nav entry renders active.
const activeHtml = layout('Panel de control', '<div class="card"><p>Hello</p></div>', user);
const railCss = renderSidebarRailStyles();

describe('renderSidebarRailStyles', () => {
  it('scopes rail rules to desktop viewports only', () => {
    expect(railCss).toContain('@media (min-width: 769px)');
  });

  it('hides nav labels cleanly with display:none (no ellipsis clipping)', () => {
    expect(railCss).toContain('.sidebar.collapsed .nav-label { display: none; }');
    expect(railCss).toContain('.sidebar.collapsed .menu-subgroup-summary span { display: none; }');
    expect(railCss).toContain('.sidebar.collapsed .menu-group-summary span { display: none; }');
  });

  it('hides subgroup accordions until the rail expands', () => {
    expect(railCss).toContain('.sidebar.collapsed .menu-subgroup-items { display: none; }');
  });

  it('renders tooltips from data-label with theme variables', () => {
    expect(railCss).toContain('content: attr(data-label)');
    expect(railCss).toContain('background: var(--card)');
    expect(railCss).toContain('color: var(--text)');
    expect(railCss).toContain('border: 1px solid var(--border)');
    // Tooltip must not be clipped by the sidebar overflow.
    expect(railCss).toContain('.sidebar.collapsed { overflow: visible; }');
  });

  it('gives top-level groups their own icon in rail mode, with a generic glyph as fallback only', () => {
    expect(railCss).toContain('.sidebar.collapsed .menu-group-summary svg { width: 20px; height: 20px;');
    expect(railCss).toContain(".sidebar.collapsed .menu-group-summary:not(:has(svg))::before { content: '▦';");
  });
});

describe('layout sidebar rail markup', () => {
  it('embeds the rail styles in the layout CSS', () => {
    expect(html).toContain('.sidebar.collapsed .menu-subgroup-summary span { display: none; }');
    expect(html).toContain('content: attr(data-label)');
  });

  it('renders nav links with data-label carrying the full label text', () => {
    expect(html).toContain('class="nav-item" data-label="Panel de control"');
    expect(html).toContain('data-label="Cola de trabajos"');
    expect(html).toContain('data-label="Mejor horario"');
  });

  it('renders group and subgroup summaries with data-label', () => {
    expect(html).toContain('class="menu-group-summary" data-label="Panel"');
    expect(html).toContain('class="menu-subgroup-summary" data-label="Seguridad"');
  });

  it('renders footer buttons with data-label', () => {
    expect(html).toContain('id="theme-toggle-btn" aria-label="Cambiar tema" data-label="Tema"');
    expect(html).toContain('data-label="Reiniciar recorrido"');
    expect(html).toContain('class="nav-item logout" data-label="Salir"');
    expect(html).toContain('id="pwa-install-btn" data-label="Instalar Reteia"');
  });

  it('renders a toggle button with aria-label', () => {
    expect(html).toContain('id="sidebar-toggle"');
    expect(html).toContain('aria-label="Contraer/expandir"');
  });

  it('keeps the active item marked in rail-capable markup', () => {
    expect(activeHtml).toContain('class="nav-item active" data-label="Panel de control"');
  });

  it('opens the parent group when the active item lives inside a subgroup', () => {
    // 'Límites de seguridad' (guardrails) is a child of the 'Seguridad'
    // subgroup; the enclosing top-level group must render open so the user
    // can see where they are (regression: only direct children were matched).
    const guardrailsHtml = layout('Límites de seguridad', '<div class="card"><p>Hello</p></div>', user);
    expect(guardrailsHtml).toContain('class="menu-subgroup" open>');
    const groupMatch = guardrailsHtml.match(/<details class="menu-group"[^>]*>/g) || [];
    expect(groupMatch.filter((tag) => tag.includes('open')).length).toBeGreaterThan(0);
    // The subgroup itself must be open too (existing behavior, kept as guard).
    expect(guardrailsHtml).toContain('data-label="Seguridad"');
  });

  it('wraps the group label in a span so rail mode can hide it cleanly', () => {
    expect(html).toContain('<span>Panel</span>');
  });

  it('renders a distinct icon per top-level group', () => {
    // Plataforma no aparece con este usuario de test (todos sus items son
    // ownerOnly o requieren permiso; verifica su icono en wizard-general-save.test.ts).
    for (const label of ['Panel', 'Crear', 'Marketing', 'Revisar y publicar', 'Ver qué pasó', 'Redes sociales', 'Configurar', 'Operaciones', 'Integraciones', 'Administrar', 'Agentes']) {
      expect(html).toContain(`class="menu-group-summary" data-label="${label}"><svg`);
    }
  });
});

describe('layout sidebar rail script', () => {
  it('persists the collapsed state in localStorage under the shared key', () => {
    expect(SIDEBAR_COLLAPSED_STORAGE_KEY).toBe('panel-sidebar-collapsed');
    expect(html).toContain(`localStorage.getItem('${SIDEBAR_COLLAPSED_STORAGE_KEY}')`);
    expect(html).toContain(`localStorage.setItem('${SIDEBAR_COLLAPSED_STORAGE_KEY}', sidebar.classList.contains('collapsed'))`);
  });

  it('defaults to the expanded state (only restores when saved is true)', () => {
    expect(html).toContain(`if (saved === 'true' && window.innerWidth > 768 && sidebar) sidebar.classList.add('collapsed')`);
  });

  it('expands the sidebar and opens the section when a group icon is clicked in rail mode', () => {
    expect(html).toContain(`e.target.closest('.menu-subgroup-summary, .menu-group-summary')`);
    expect(html).toContain('sidebar.classList.remove(\'collapsed\')');
    expect(html).toContain(`localStorage.setItem('${SIDEBAR_COLLAPSED_STORAGE_KEY}', 'false')`);
    // CW-180: open EVERY ancestor details so a subgroup click also reveals
    // the parent group (closest('details') alone returned the subgroup).
    expect(html).toContain(`let ancestor = summary.closest('details')`);
    expect(html).toContain('ancestor.open = true;');
    // The rail handler must not run on mobile viewports.
    expect(html).toContain('window.innerWidth <= 768');
  });

  it('keeps plain nav links as navigation targets in rail mode', () => {
    expect(html).toContain('<a href="/admin/jobs" class="nav-item" data-label="Cola de trabajos">');
    expect(html).toContain('<a href="/admin" class="nav-item" data-label="Panel de control">');
  });
});
