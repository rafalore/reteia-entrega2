/**
 * a11y-audit.ts - WCAG 2.2 AA audit runner for the Reteia panel admin UI.
 *
 * Renders a representative set of admin pages server-side (no HTTP server, no
 * production DB writes: the seeded test DB is copied to a temp file first) and
 * runs the pure checks from `src/a11y-checks.ts` over each HTML document.
 *
 * Usage:
 *   bun scripts/a11y-audit.ts          # audit + JSON report
 *   bun scripts/a11y-audit.ts --json-only
 *
 * Output: console summary + `data/a11y-audit.json`.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { existsSync, copyFileSync, mkdirSync, rmSync } from 'fs';
import { resolve } from 'path';

const PANEL_ROOT = resolve(import.meta.dir, '..');

/**
 * Point the DB and the env-file to throwaway copies BEFORE importing any
 * panel module, so brand seeding or license helpers can never write to the
 * real installation. ESM imports are hoisted, hence the dynamic imports below.
 */
function isolateEnvironment(): string {
  const dataDir = resolve(PANEL_ROOT, 'data');
  mkdirSync(dataDir, { recursive: true });
  const candidates = ['database/panel-test.db', 'database/panel.db'];
  const source = candidates
    .map((p) => resolve(PANEL_ROOT, p))
    .find((p) => existsSync(p));
  if (!source) {
    throw new Error('No se encontró ninguna base de datos para el audit (panel-test.db / panel.db).');
  }
  const tmpDb = resolve(dataDir, `a11y-audit-${process.pid}.db`);
  copyFileSync(source, tmpDb);
  process.env.DATABASE_PATH = tmpDb;
  process.env.RETEIA_ENV_PATH = resolve(dataDir, `.env-a11y-audit-${process.pid}`);
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'a11y-audit-key-32chars-pad!!!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'a11y-audit-secret-32chars-pad!!!';
  }
  return tmpDb;
}

const tmpDb = isolateEnvironment();

interface PageSpec {
  page: string;
  url: string;
  render: () => string;
}

async function collectPages(): Promise<PageSpec[]> {
  const views = await import('../src/views');
  const seoViews = await import('../src/seo-views');
  const modulesViews = await import('../src/modules-views');
  const wizardFramework = await import('../src/wizard-framework');
  const { automationWizard } = await import('../src/wizards/automation');

  const user = { username: 'admin', role: 'admin', id: 1 };
  const step = automationWizard.steps[1];
  const stepBody = step.fields
    ? wizardFramework.renderWizardFields(step.fields, {})
    : step.render
      ? step.render({ wizardId: automationWizard.id, stepIndex: 1, totalSteps: automationWizard.steps.length, data: {}, panelUrl: 'http://localhost' })
      : '';

  return [
    { page: 'login', url: '/admin/login', render: () => views.loginPage() },
    { page: 'dashboard', url: '/admin/dashboard', render: () => views.dashboardPage(user) },
    {
      page: 'composer',
      url: '/admin/drafts/new',
      render: () => views.manualDraftFormPage(user, [], [], []),
    },
    {
      page: 'calendar',
      url: '/admin/calendar',
      render: () =>
        views.socialCalendarPage(user, [
          {
            id: 1,
            draft_id: 1,
            title: 'Post de prueba',
            content_snippet: 'Snippet',
            channel: 'facebook',
            date: '2026-10-15T09:00:00Z',
            type: 'scheduled',
            status: 'pending',
            is_thread_post: false,
          },
        ]),
    },
    {
      page: 'modules',
      url: '/admin/modules',
      render: () => modulesViews.renderModulesPage(user, false),
    },
    {
      page: 'settings',
      url: '/admin/settings',
      render: () => views.settingsPage(user, [], {}),
    },
    {
      page: 'seo-editor',
      url: '/admin/seo',
      render: () =>
        seoViews.seoEditorPage(user, { posts: [], current: null, siteUrl: 'https://example.com' }),
    },
    {
      page: 'compliance',
      url: '/admin/compliance',
      render: () => views.compliancePage(user, { checks: [], counts: [] }),
    },
    {
      page: 'test-report',
      url: '/admin/test-report',
      render: () =>
        views.testReportPage(user, { report: null, stale: false, locked: false, canRun: true }),
    },
    {
      page: 'wizard',
      url: `/admin/wizard/${automationWizard.id}`,
      render: () => wizardFramework.renderWizardLayout(automationWizard, 1, stepBody, user),
    },
  ];
}

async function main(): Promise<void> {
  const { buildAuditReport } = await import('../src/a11y-checks');
  const jsonOnly = process.argv.includes('--json-only');

  const pages = await collectPages();
  const results = [];
  for (const spec of pages) {
    let html: string;
    try {
      html = spec.render();
    } catch (err) {
      console.error(`⚠️  ${spec.page}: falló el render (${(err as Error).message}) — se omite.`);
      continue;
    }
    results.push({ page: spec.page, url: spec.url, html });
  }

  const report = buildAuditReport(results);

  if (!jsonOnly) {
    console.log(`\n=== Auditoría WCAG 2.2 AA — ${report.generatedAt} ===`);
    console.log(`${report.pages.length} páginas renderizadas server-side, sin DB de producción.\n`);
    for (const p of report.pages) {
      const status = p.errorCount === 0 ? '✅' : '⚠️ ';
      console.log(`${status} ${p.page} (${p.url}): ${p.violations.length} violaciones (${p.errorCount} A/AA)`);
      const rules = Object.entries(p.countsByRule).sort((a, b) => b[1] - a[1]);
      for (const [rule, count] of rules) {
        console.log(`     · ${rule}: ${count}`);
        for (const v of p.violations.filter((v) => v.ruleId === rule).slice(0, 3)) {
          console.log(`        - ${v.message}`);
        }
      }
    }
    console.log(`\nTotal: ${report.totalViolations} violaciones (${report.pages.reduce((a, p) => a + p.errorCount, 0)} A/AA, ${report.totalViolations - report.pages.reduce((a, p) => a + p.errorCount, 0)} best-practice)`);
    console.log(`Detalle completo: data/a11y-audit.json\n`);
  }

  const outPath = resolve(PANEL_ROOT, 'data', 'a11y-audit.json');
  mkdirSync(resolve(PANEL_ROOT, 'data'), { recursive: true });
  const { writeFileSync } = await import('fs');
  writeFileSync(outPath, JSON.stringify(report, null, 2));
  console.log(`JSON escrito en ${outPath}`);

  rmSync(tmpDb, { force: true });
  rmSync(`${tmpDb}-wal`, { force: true });
  rmSync(`${tmpDb}-shm`, { force: true });
  rmSync(process.env.RETEIA_ENV_PATH || '', { force: true });
}

main().catch((err) => {
  console.error('Audit failed:', err);
  rmSync(tmpDb, { force: true });
  process.exit(1);
});
