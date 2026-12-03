/**
 * no-inline-handlers.test.ts - Guard against inline event handlers (CSP)
 *
 * Prerequisito del CSP estricto sin 'unsafe-inline': ninguna página servida
 * por el panel puede emitir atributos de evento inline (onclick=, onchange=,
 * onsubmit=, oninput=, onerror=, oninvalid=, onload=, onkeyup=, onkeydown=).
 * Este test renderiza las páginas migradas a la delegación data-action /
 * data-copy / addEventListener y verifica que el HTML no contenga handlers
 * inline, además de asertar la presencia de los data-attributes que los
 * reemplazan.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll } from 'bun:test';

/**
 * Ensures required secrets are present before importing view code that reads them.
 */
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

import {
  reviewDetailPage,
  researchAdvisorDetailPage,
  settingsPage,
  videoPage,
  videoProjectFormPage,
  imageEditorPage,
  competitorsBenchmarkPage,
  webhooksPage,
  mcpSettingsPage,
  phrasesToAvoidPage,
  gdprExportsPage,
  gdprDeletionsPage,
  bestTimeToPostPage,
  assetsPage,
  bulkSchedulePage,
  agentsPage,
  audioJobsPage,
  generateImagePage,
  linkedinProductsPage,
  providerCreditsPage,
  emailConfigFormPage,
  emailProvidersPage,
} from './views';
import { plagiarismModal } from './plagiarism-views';

const mockUser = { username: 'no-inline', role: 'admin' };
const mockUserWithId = { id: 999999, username: 'no-inline', role: 'admin' };

/** Atributos de evento inline prohibidos por el CSP estricto. */
const INLINE_HANDLER = /\s(onclick|onchange|oninput|onsubmit|onerror|oninvalid|onload|onkeyup|onkeydown)\s*=/i;

function expectNoInlineHandlers(html: string) {
  const match = INLINE_HANDLER.exec(html);
  expect(match).toBeNull();
}

const draftFixture: any = {
  id: 999999,
  title: 'Borrador sin handlers',
  content: 'Contenido de prueba.',
  content_html: null,
  content_type: 'post',
  tone: 'professional',
  keywords: '',
  target: '',
  hashtags: '',
  hero_image: null,
  hero_alt: null,
  category: 'general',
  country: 'both',
  status: 'pending',
  publish_when: 'now',
  scheduled_date: null,
  ab_test_id: null,
  ab_variant: 0,
  reference_image: null,
  edit_instruction: null,
  network: null,
  campaign_id: null,
  campaign_order: 0,
  is_thread_post: 0,
  thread_parent_id: null,
  thread_order: 0,
  approved_by: null,
  created_by: 'admin',
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

const emptyAccounts: any = { linkedin: [], twitter: [], facebook: [], instagram: [], bluesky: [], tiktok: [], pinterest: [], google_business: [], youtube: [], threads: [], mastodon: [] };

describe('no inline event handlers (CSP hardening)', () => {
  it('reviewDetailPage delegates via data-attributes and ids', () => {
    const html = reviewDetailPage(mockUserWithId, draftFixture, emptyAccounts);
    expectNoInlineHandlers(html);
    expect(html).toContain('data-copy=');
    expect(html).toContain('data-toggle-schedule');
    expect(html).toContain('id="seo-intel-btn"');
    expect(html).toContain('id="client-link-btn"');
  });

  it('researchAdvisorDetailPage renders actions without inline handlers', () => {
    const request: any = {
      id: 999999,
      status: 'completed',
      topic: 'Tema de prueba',
      created_at: new Date().toISOString(),
      proposed_actions: JSON.stringify([
        { title: 'Acción 1', description: 'Descripción', priority: 'high', risk: 'low', files: [] },
      ]),
      approved_actions: '[]',
      report: null,
    };
    const html = researchAdvisorDetailPage(mockUser, request);
    expectNoInlineHandlers(html);
    expect(html).toContain('data-research-approve="0"');
    expect(html).toContain('data-research-reject');
  });

  it('settingsPage (LLM) has no inline handlers', () => {
    const html = settingsPage(mockUser, [], {});
    expectNoInlineHandlers(html);
    expect(html).toContain('id="llm-provider"');
  });

  it('videoPage and videoProjectFormPage delegate overlays and sources', () => {
    const html = videoPage(mockUser, [], []);
    expectNoInlineHandlers(html);
    expect(html).toContain('data-image-source=');
    expect(html).toContain('data-audio-source');
    expect(html).toContain('id="add-overlay-btn"');

    const project: any = { id: 1, name: 'Proyecto', text_overlays: '[]' };
    const job: any = { params: '{}' };
    const formHtml = videoProjectFormPage(mockUser, project, job, []);
    expectNoInlineHandlers(formHtml);
    expect(formHtml).toContain('overlay-remove-btn');
  });

  it('imageEditorPage layers carry data-attributes instead of onclick', () => {
    const empty = imageEditorPage(mockUser);
    expectNoInlineHandlers(empty);
    expect(empty).toContain('id="add-text-layer-btn"');
    const composition: any = { id: 1, name: 'Comp', layers: '[]', base_image_path: '', width: 1024, height: 1024, output_path: '' };
    const html = imageEditorPage(mockUser, composition);
    expectNoInlineHandlers(html);
    expect(html).toContain('id="save-composition-btn"');
    expect(html).toContain('id="render-composition-btn"');
    expect(html).toContain('id="layers-list"');
  });

  it('dialog-based edit pages use data-action="dialog-open/close"', () => {
    const compHtml = competitorsBenchmarkPage(mockUser, [
      { id: 1, name: 'Competidor', website: '', rss_url: '', is_active: 1 },
    ]);
    expectNoInlineHandlers(compHtml);
    expect(compHtml).toContain('data-action="dialog-open"');
    expect(compHtml).toContain('data-action="dialog-close"');

    const hooksHtml = webhooksPage(mockUser, [{ id: 1, url: 'https://example.com/hook', events: '[]', enabled: 1 }], ['draft.approved']);
    expectNoInlineHandlers(hooksHtml);
    expect(hooksHtml).toContain('data-dialog="edit-hook-1"');
  });

  it('mcpSettingsPage uses submit-form and data-copy', () => {
    const cfg: any = {
      enabled: false,
      apiKeyMasked: '',
      allowedTools: [],
      allTools: [],
    };
    const html = mcpSettingsPage(mockUser, cfg);
    expectNoInlineHandlers(html);
    expect(html).toContain('data-action="submit-form"');
    expect(html).toContain('data-set="regenerate-flag:1"');
    expect(html).toContain('data-copy=');
  });

  it('phrasesToAvoidPage and linkedinProductsPage toggle via data-action', () => {
    const phrasesHtml = phrasesToAvoidPage(mockUser, [
      { id: 1, phrase: 'en el mundo actual', category: 'generic', is_active: 1, created_at: new Date().toISOString(), updated_at: new Date().toISOString() } as any,
    ]);
    expectNoInlineHandlers(phrasesHtml);
    expect(phrasesHtml).toContain('data-action="toggle"');
    expect(phrasesHtml).toContain('.hidden { display: none; }');

    const productsHtml = linkedinProductsPage(mockUser, [
      { id: 1, product_name: 'Producto', status: 'pending' },
    ]);
    expectNoInlineHandlers(productsHtml);
    expect(productsHtml).toContain('data-toggle-target="#edit-1"');
  });

  it('gdprExportsPage and gdprDeletionsPage delegate prompt and complete', () => {
    const exportsHtml = gdprExportsPage(mockUser, {
      exports: [{ id: 1, status: 'pending', user_id: 42, requested_by: 1, error_message: null, created_at: new Date().toISOString(), completed_at: null, result_json: null }],
    });
    expectNoInlineHandlers(exportsHtml);
    expect(exportsHtml).toContain('data-complete-export="1"');

    const deletionsHtml = gdprDeletionsPage(mockUser, {
      requests: [{ id: 1, user_id: 42, status: 'pending', created_at: new Date().toISOString(), notes: '', completed_at: null, completed_by: null }],
    });
    expectNoInlineHandlers(deletionsHtml);
    expect(deletionsHtml).toContain('data-prompt-field="reason"');
  });

  it('bestTimeToPostPage copies schedule labels via data-copy', () => {
    const html = bestTimeToPostPage(mockUser, {
      selectedNetwork: 'linkedin',
      networks: ['linkedin'],
      slots: [{ dayOfWeek: 'Lunes', hour: 9, score: 100, confidence: 'high' }],
      heatmap: { maxScore: 100, cells: [] },
      days: 30,
    });
    expectNoInlineHandlers(html);
    expect(html).toContain('data-copy=');
  });

  it('assetsPage, bulkSchedulePage and agentsPage are handler-free', () => {
    const assetFixture: any = {
      id: 1, name: 'Asset', type: 'image', filename: 'x.png', original_name: 'x.png',
      folder: 'general', tags: '', description: null, sort_order: 0, mime_type: 'image/png',
      size_bytes: 100, created_by: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    };
    const assetsHtml = assetsPage(mockUser, [assetFixture], []);
    expectNoInlineHandlers(assetsHtml);
    expect(assetsHtml).toContain('data-copy=');

    const bulkJob: any = {
      id: 1, filename: 'x.csv', total_rows: 2, success_rows: 1, error_rows: 1,
      status: 'error', errors_json: JSON.stringify([{ row: 2, field: 'title', message: 'vacío' }]),
      created_at: new Date().toISOString(),
    };
    const bulkHtml = bulkSchedulePage(mockUser, [bulkJob]);
    expectNoInlineHandlers(bulkHtml);
    expect(bulkHtml).toContain('data-action="toggle"');

    const agentsHtml = agentsPage(mockUser, []);
    expectNoInlineHandlers(agentsHtml);
    expect(agentsHtml).toContain('id="memory-query-btn"');
  });

  it('audioJobsPage delegates listen-job and auto-submit', () => {
    const html = audioJobsPage(
      mockUser,
      [{ id: 1, status: 'pending', metadata: '{}', provider: 'test', prompt: 'x', created_at: new Date().toISOString() }],
      [], [], []
    );
    expectNoInlineHandlers(html);
    expect(html).toContain('data-listen-job="1"');
  });

  it('generateImagePage binds reference toggle via addEventListener', () => {
    const html = generateImagePage(mockUser, []);
    expectNoInlineHandlers(html);
    expect(html).toContain('id="use_reference_image"');
  });

  it('providerCreditsPage and emailConfigFormPage delegate provider actions', () => {
    const creditsHtml = providerCreditsPage(mockUser, [
      { provider: 'openrouter', label: 'OpenRouter', providerType: 'llm', status: 'ok', supportsAutoFetch: true, balance: 10, balanceCurrency: 'USD', usageToday: null, usageMonth: null, limitAmount: null, errorMessage: null, rechargeUrl: null },
    ]);
    expectNoInlineHandlers(creditsHtml);
    expect(creditsHtml).toContain('data-refresh-provider="openrouter"');
    expect(creditsHtml).toContain('data-open-manual="openrouter"');

    const emailEditing: any = {
      id: 1, provider: 'brevo', name: 'Canal', endpoint: '', api_key: '',
      from_name: 'Remitente', from_email: 'a@b.com', is_default: 0, enabled: 1,
    };
    const emailHtml = emailConfigFormPage(mockUser, emailEditing);
    expectNoInlineHandlers(emailHtml);
    expect(emailHtml).toContain('id="email-provider"');
  });

  it('emailProvidersPage has no inline handlers', () => {
    const html = emailProvidersPage(mockUser, []);
    expectNoInlineHandlers(html);
  });

  it('plagiarismModal uses data-action modal-remove/modal-dismiss', () => {
    const result: any = { score: 0.95, provider: 'copyleaks', matches: [], sources: [] };
    const html = plagiarismModal(1, result);
    expectNoInlineHandlers(html);
    expect(html).toContain('data-action="modal-dismiss"');
    expect(html).toContain('data-action="modal-remove"');
  });
});
