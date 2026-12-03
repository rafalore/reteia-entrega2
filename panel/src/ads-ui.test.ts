/**
 * ads-ui.test.ts - Tests for ads-related UI rendering.
 *
 * Validates the ads onboarding wizard, the post-boost form, publication detail
 * page, and the combined organic plus paid report page. These tests focus on
 * HTML output rather than external API calls.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, beforeAll } from 'bun:test';

/**
 * beforeAll - Ensure encryption and session secrets are set for tests.
 *
 * Some view helpers rely on encryption utilities that require a key of at
 * least 16 bytes; this guard avoids runtime failures during rendering.
 */
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

import { db } from './db';
import { createAdAccount, deleteAdAccount } from './db';
import { adsOnboardingWizard, selectedPlatforms } from './wizards/ads-onboarding';
import { renderStepBody } from './wizard-framework';
import { adBoostFormPage, adCombinedReportPage, publicationDetailPage } from './views';

/**
 * Ads onboarding wizard UI - Tests for the multi-step ads onboarding wizard.
 *
 * Verifies step count and identifiers, platform selection rendering with and
 * without connected accounts, account dropdowns, and selectedPlatforms().
 */
describe('Ads onboarding wizard UI', () => {
  beforeEach(() => {
    db.prepare('DELETE FROM ad_accounts').run();
  });

  it('tiene 6 pasos con los ids esperados', () => {
    expect(adsOnboardingWizard.steps.length).toBe(6);
    const ids = adsOnboardingWizard.steps.map((s) => s.id);
    expect(ids).toEqual(['goal', 'platforms', 'oauth', 'accounts', 'settings', 'review']);
  });

  it('el paso de plataformas deshabilita las redes sin cuenta conectada', () => {
    const html = renderStepBody(adsOnboardingWizard.steps[1], {
      wizardId: 'ads-onboarding',
      stepIndex: 1,
      totalSteps: 6,
      data: {},
      panelUrl: 'http://localhost:4322',
    });
    expect(html).toContain('Meta Ads');
    expect(html).toContain('LinkedIn Ads');
    expect(html).toContain('disabled');
    expect(html).toContain('sin cuenta conectada');
  });

  it('el paso de plataformas permite seleccionar una cuenta conectada', () => {
    createAdAccount({ channel: 'meta_ads', adAccountId: 'act_123', accessToken: 'token', status: 'active', createdBy: null });
    const html = renderStepBody(adsOnboardingWizard.steps[1], {
      wizardId: 'ads-onboarding',
      stepIndex: 1,
      totalSteps: 6,
      data: { platform_meta_ads: true },
      panelUrl: 'http://localhost:4322',
    });
    expect(html).not.toContain('name="platform_meta_ads" value="1"  disabled');
    expect(html).toContain('name="platform_meta_ads" value="1" checked');
  });

  it('el paso de cuentas muestra dropdown para plataformas seleccionadas', () => {
    createAdAccount({ channel: 'meta_ads', adAccountId: 'act_123', accessToken: 'token', status: 'active', createdBy: null });
    const html = renderStepBody(adsOnboardingWizard.steps[3], {
      wizardId: 'ads-onboarding',
      stepIndex: 3,
      totalSteps: 6,
      data: { platform_meta_ads: true, account_meta_ads: '' },
      panelUrl: 'http://localhost:4322',
    });
    expect(html).toContain('Meta Ads (Facebook / Instagram) · Cuenta de Ads');
    expect(html).toContain('<select');
    expect(html).toContain('act_123');
  });

  it('detecta plataformas seleccionadas desde los datos', () => {
    const data = { platform_meta_ads: true, platform_linkedin_ads: '1' };
    expect(selectedPlatforms(data)).toEqual(['meta_ads', 'linkedin_ads']);
  });
});

/**
 * Boost post UI - Tests for the post-boost form and publication detail page.
 *
 * Verifies that the boost form renders required fields, displays validation
 * errors, and that the publication detail page includes a boost action link.
 */
describe('Boost post UI', () => {
  const user = { username: 'test', role: 'admin' };

  it('renderiza el formulario de boost con campos obligatorios', () => {
    const html = adBoostFormPage(
      user,
      { type: 'draft', id: 1, title: 'Título test', body: 'Cuerpo del post', imageUrl: '/hero.jpg', url: 'https://comway.com' },
      []
    );
    expect(html).toContain('Promocionar publicación');
    expect(html).toContain('ad_account_id');
    expect(html).toContain('objective');
    expect(html).toContain('budget');
    expect(html).toContain('audience');
    expect(html).toContain('call_to_action');
    expect(html).toContain('Crear campaña local');
    expect(html).toContain('Título test');
    expect(html).toContain('/hero.jpg');
  });

  it('muestra mensaje de error cuando se le pasa uno', () => {
    const html = adBoostFormPage(
      user,
      { type: 'draft', id: 1, title: 'T', body: 'B', imageUrl: null, url: null },
      [],
      'El presupuesto diario debe ser mayor a 0',
      true
    );
    expect(html).toContain('alert error');
    expect(html).toContain('El presupuesto diario debe ser mayor a 0');
  });

  it('renderiza el detalle de publicación con botón de impulsar', () => {
    const publication = {
      id: 1,
      draft_id: 2,
      channel: 'linkedin_page',
      account_id: 10,
      video_project_id: null,
      external_id: 'urn:li:share:123',
      published_at: new Date().toISOString(),
      scheduled_at: null,
      status: 'success',
      url: 'https://linkedin.com/feed/update/123',
      error_message: null,
      view_count: 100,
      created_at: new Date().toISOString(),
    } as any; // Cast to satisfy the view helper while only using a subset of fields.
    const draft = {
      id: 2,
      title: 'Post de prueba',
      content: 'Contenido de prueba',
      content_html: null,
      content_type: 'post',
      tone: 'professional',
      keywords: 'test',
      target: 'empresas',
      hero_image: null,
      hero_alt: null,
      category: 'ia',
      country: 'ar',
      status: 'published',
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
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    } as any; // Cast to satisfy the view helper while only using a subset of fields.
    const html = publicationDetailPage(user, publication, draft, {
      likes: 10,
      comments: 2,
      shares: 1,
      impressions: 500,
      clicks: 25,
      fetchedAt: new Date().toISOString(),
    });
    expect(html).toContain('Publicación #1');
    expect(html).toContain('Promocionar');
    expect(html).toContain('/admin/ads/boost-publication/1');
    expect(html).toContain('Post de prueba');
  });
});

/**
 * Combined report UI - Tests for the organic plus paid ads report page.
 *
 * Verifies that KPIs, an SVG chart, network/date breakdown tables, and the
 * top-performing ads table are all rendered in the HTML output.
 */
describe('Combined report UI', () => {
  const user = { username: 'test', role: 'admin' };

  it('renderiza KPIs, gráfico SVG y tablas', () => {
    const html = adCombinedReportPage(
      user,
      {
        totalSpend: 1500,
        totalImpressions: 30000,
        totalClicks: 450,
        totalConversions: 12,
        byNetwork: [
          { network: 'meta_ads', spend: 1000, impressions: 20000, clicks: 300 },
          { network: 'linkedin_ads', spend: 500, impressions: 10000, clicks: 150 },
        ],
        byDate: [
          { date: '2026-07-01', network: 'meta_ads', spend: 100, impressions: 2000, clicks: 30 },
          { date: '2026-07-02', network: 'meta_ads', spend: 150, impressions: 3000, clicks: 45 },
        ],
        topAds: [
          { name: 'Ad top', network: 'meta_ads', spend: 800, impressions: 16000, clicks: 240, ctr: 0.015 },
        ],
      },
      {
        totalImpressions: 5000,
        totalReach: 1200,
        totalEngagement: 350,
      },
      '2026-07-01',
      '2026-07-31'
    );
    expect(html).toContain('Reporte combinado: orgánico + pago');
    expect(html).toContain('1.500,00');
    expect(html).toContain('30.000');
    expect(html).toContain('5.000');
    expect(html).toContain('<svg');
    expect(html).toContain('Top performing ads');
    expect(html).toContain('Ad top');
  });
});
