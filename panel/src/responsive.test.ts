/**
 * responsive.test.ts - Snapshot-style tests for mobile-responsive page shells.
 *
 * This suite inspects the HTML emitted by view generators in ./views.ts. It
 * checks for viewport meta tags, hamburger menus, sidebar backdrops, mobile
 * toggle scripts, Escape-key handling, table wrappers, and global responsive
 * CSS rules across the main admin pages.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect } from 'bun:test';
import {
  layout,
  loginPage,
  dashboardPage,
  settingsPage,
  appSettingsPage,
  accountsPage,
  rolesPage,
  usersPageWithRoles,
  reviewListPage,
  publicationsPage,
  analyticsDashboardPage,
  imageEditorGalleryPage,
  videoProjectsPage,
  audioConfigsPage,
  adAccountsPage,
  unifiedInboxPage,
  helpCenterPage,
} from './views';

/** Minimal admin user passed to every page renderer that requires a session. */
const user = { username: 'test', role: 'admin' };

/**
 * hasViewportMeta - Check whether the page includes a standard viewport meta tag.
 *
 * @param html - Rendered page HTML.
 * @returns True when the viewport meta tag is present.
 */
function hasViewportMeta(html: string) {
  return html.includes('<meta name="viewport" content="width=device-width, initial-scale=1.0">');
}

/**
 * hasMobileMenu - Check for the hamburger button used on small screens.
 *
 * @param html - Rendered page HTML.
 * @returns True when the mobile menu button has both class and id markers.
 */
function hasMobileMenu(html: string) {
  return html.includes('class="mobile-menu-btn"') && html.includes('id="mobile-menu-btn"');
}

/**
 * hasSidebarBackdrop - Check for the overlay that closes the mobile sidebar.
 *
 * @param html - Rendered page HTML.
 * @returns True when the sidebar backdrop element is present.
 */
function hasSidebarBackdrop(html: string) {
  return html.includes('class="sidebar-backdrop"') && html.includes('id="sidebar-backdrop"');
}

/**
 * hasSidebarClose - Check for the explicit sidebar close button.
 *
 * @param html - Rendered page HTML.
 * @returns True when the close button is present.
 */
function hasSidebarClose(html: string) {
  return html.includes('class="sidebar-close"') && html.includes('id="sidebar-close"');
}

/**
 * hasMobileToggleScript - Check that the page contains the mobile menu toggle logic.
 *
 * @param html - Rendered page HTML.
 * @returns True when the script references setMobileOpen and aria-expanded.
 */
function hasMobileToggleScript(html: string) {
  return html.includes('setMobileOpen') && html.includes('aria-expanded');
}

/**
 * hasEscapeClose - Check that the Escape key closes the mobile sidebar.
 *
 * @param html - Rendered page HTML.
 * @returns True when the inline script handles the Escape key and open class.
 */
function hasEscapeClose(html: string) {
  return html.includes("e.key === 'Escape'") && html.includes('sidebar.classList.contains(\'open\')');
}

/**
 * tablesAreWrapped - Verify every <table> is wrapped for horizontal scrolling.
 *
 * Looks at the 400 characters preceding each table tag and requires either
 * table-wrap or table-wrapper class to be present. This prevents tables from
 * breaking the mobile viewport.
 *
 * @param html - Rendered page HTML.
 * @returns False if any table lacks a wrapping container.
 */
function tablesAreWrapped(html: string) {
  const tableMatches = [...html.matchAll(/<table[\s>]/g)];
  for (const match of tableMatches) {
    const start = Math.max(0, match.index! - 400);
    const snippet = html.slice(start, match.index!);
    if (!/class="table-wrap"/.test(snippet) && !/class="table-wrapper"/.test(snippet)) {
      return false;
    }
  }
  return true;
}

/**
 * globalCssHasResponsiveRules - Verify the shared responsive CSS is embedded.
 *
 * @param html - Rendered page HTML.
 * @returns True when key media queries, table overflow, grid collapse, touch
 *          target, and short-input rules are present.
 */
function globalCssHasResponsiveRules(html: string) {
  return (
    html.includes('@media (max-width: 768px)') &&
    html.includes('@media (max-width: 600px)') &&
    // design-system-overhaul added `position: relative` to the table-wrap rule
    // (sticky headers inside horizontally scrollable tables).
    html.includes('.table-wrap { overflow-x: auto; -webkit-overflow-scrolling: touch; position: relative; }') &&
    html.includes('[style*="grid-template-columns: 1fr 1fr"] { grid-template-columns: 1fr !important; }') &&
    html.includes('.actions button, td.actions button, .table-wrap button { min-height: 44px; min-width: 44px;') &&
    html.includes('.two-col-grid { display: grid; grid-template-columns: 1fr 1fr;') &&
    html.includes('.short-input { width: 70px; }')
  );
}

/**
 * layout responsive shell
 *
 * Checks the shared admin layout for mobile essentials: viewport, hamburger
 * menu, sidebar backdrop/close, toggle script, Escape handling, and CSS rules.
 */
describe('layout responsive shell', () => {
  const html = layout('Test', '<div class="card"><p>Hello</p></div>', user);

  it('renders viewport meta tag', () => {
    expect(hasViewportMeta(html)).toBe(true);
  });

  it('renders hamburger button with aria controls', () => {
    expect(hasMobileMenu(html)).toBe(true);
    expect(html.includes('aria-controls="sidebar"')).toBe(true);
  });

  it('renders sidebar backdrop and close button', () => {
    expect(hasSidebarBackdrop(html)).toBe(true);
    expect(hasSidebarClose(html)).toBe(true);
  });

  it('includes mobile toggle script with aria-expanded', () => {
    expect(hasMobileToggleScript(html)).toBe(true);
  });

  it('closes mobile menu with Escape key', () => {
    expect(hasEscapeClose(html)).toBe(true);
  });

  it('includes global responsive CSS rules', () => {
    expect(globalCssHasResponsiveRules(html)).toBe(true);
  });
});

/**
 * scoped views are responsive
 *
 * Iterates over the major admin page renderers and verifies that each one
 * includes the viewport meta tag, mobile menu (except login), sidebar
 * backdrop/close, and wrapped tables.
 */
describe('scoped views are responsive', () => {
  const views = [
    { name: 'loginPage', html: loginPage() },
    {
      name: 'dashboardPage',
      html: dashboardPage(user, {} as any, { metrics: {} as any, sparklines: [], alerts: [], accountHealth: [], upcoming: [] }),
    },
    {
      name: 'settingsPage',
      html: settingsPage(user, [], {}, undefined, '', false, []),
    },
    {
      name: 'appSettingsPage',
      html: appSettingsPage(user, []),
    },
    {
      name: 'accountsPage',
      html: accountsPage(user, [{ id: 1, name: 'Test', account_type: 'personal', status: 'active', updated_at: new Date().toISOString() }]),
    },
    {
      name: 'rolesPage',
      html: rolesPage(user, [], []),
    },
    {
      name: 'usersPageWithRoles',
      html: usersPageWithRoles(user, [{ id: 1, username: 'u', role: 'admin', created_at: new Date().toISOString() } as any], []),
    },
    {
      name: 'reviewListPage',
      html: reviewListPage(user, [{ id: 1, title: 'T', content_type: 'post', status: 'pending', category: '-', country: '-', created_at: new Date().toISOString() }]),
    },
    {
      name: 'publicationsPage',
      html: publicationsPage(user, [{ id: 1, draft_id: 1, draft_title: 'T', channel: 'linkedin_personal', status: 'success' }]),
    },
    {
      name: 'analyticsDashboardPage',
      html: analyticsDashboardPage(user, {
        kpis: [],
        byChannel: {},
        trends: {},
        heatmap: [],
        publications: [],
        alerts: [],
        activeAlerts: [],
        days: 7,
        comparison: {
          impressions: { label: 'Imp', current: 0, previous: 0, change: 0 },
          engagement: { label: 'Eng', current: 0, previous: 0, change: 0 },
          clicks: { label: 'Clk', current: 0, previous: 0, change: 0 },
          blogViews: { label: 'Blog', current: 0, previous: 0, change: 0 },
          publications: { label: 'Pub', current: 0, previous: 0, change: 0 },
        },
        charts: { blogViews: [], linkedIn: [], publicationsByStatus: [] },
        topPosts: [],
      }),
    },
    {
      name: 'imageEditorGalleryPage',
      html: imageEditorGalleryPage(user, []),
    },
    {
      name: 'videoProjectsPage',
      html: videoProjectsPage(user, [], []),
    },
    {
      name: 'audioConfigsPage',
      html: audioConfigsPage(user, []),
    },
    {
      name: 'adAccountsPage',
      html: adAccountsPage(user, []),
    },
    {
      name: 'unifiedInboxPage',
      html: unifiedInboxPage(user, [], {}, [], [], 0),
    },
  ];

  // The help center now renders as a standalone full-width page (like the
  // tutorial pages): no panel sidebar, so the mobile-shell assertions below
  // do not apply. It gets its own minimal checks instead.
  describe('helpCenterPage (standalone)', () => {
    const html = helpCenterPage(user, {}, []);

    it('has viewport meta tag', () => {
      expect(hasViewportMeta(html)).toBe(true);
    });

    it('renders without the panel sidebar shell', () => {
      expect(hasMobileMenu(html)).toBe(false);
      expect(hasSidebarBackdrop(html)).toBe(false);
      expect(html).not.toContain('class="sidebar"');
      expect(html).toContain('class="help-standalone"');
    });
  });

  for (const view of views) {
    describe(view.name, () => {
      it('has viewport meta tag', () => {
        expect(hasViewportMeta(view.html)).toBe(true);
      });

      if (view.name !== 'loginPage') {
        it('has mobile hamburger menu', () => {
          expect(hasMobileMenu(view.html)).toBe(true);
        });

        it('has sidebar backdrop and close button', () => {
          expect(hasSidebarBackdrop(view.html)).toBe(true);
          expect(hasSidebarClose(view.html)).toBe(true);
        });
      }

      it('wraps every table with table-wrap or table-wrapper', () => {
        expect(tablesAreWrapped(view.html)).toBe(true);
      });
    });
  }
});
