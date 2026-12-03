/**
 * utm.test.ts - Unit and integration tests for UTM link building and ROI tracking.
 *
 * Covers UTM URL construction, link CRUD, draft association, metric recording and
 * aggregation, and campaign-level ROI calculation.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { db, createCampaign, deleteCampaign } from './db';
import {
  buildUtmUrl,
  createUtmLink,
  getUtmLinks,
  getUtmLink,
  deleteUtmLink,
  recordUtmMetrics,
  aggregateUtmMetrics,
  getCampaignRoi,
  setUtmLinkDraft,
  getUtmLinkByDraftId,
} from './utm';

/**
 * cleanUtmTables - Removes UTM metrics and link rows.
 *
 * Keeps utm_* tables isolated between tests.
 */
function cleanUtmTables() {
  db.exec('DELETE FROM utm_metrics');
  db.exec('DELETE FROM utm_links');
}

/**
 * cleanCampaignsAndDrafts - Removes drafts linked to campaigns and campaigns.
 *
 * Ensures campaign-scoped UTM tests do not leak across test cases.
 */
function cleanCampaignsAndDrafts() {
  db.exec('DELETE FROM drafts WHERE campaign_id IS NOT NULL');
  db.exec('DELETE FROM campaigns');
}

/**
 * UTM Builder - Tests URL construction and link lifecycle.
 *
 * Verifies UTM parameter encoding, validation, persistence, filtering,
 * deletion, and draft association.
 */
describe('UTM Builder', () => {
  beforeEach(() => {
    cleanUtmTables();
    cleanCampaignsAndDrafts();
  });

  afterEach(() => {
    cleanUtmTables();
    cleanCampaignsAndDrafts();
  });

  it('construye una URL con parámetros UTM', () => {
    const url = buildUtmUrl('https://comway.com/servicios', {
      source: 'linkedin',
      medium: 'social',
      campaign: 'lanzamiento_2026',
      term: 'fibra_optica',
      content: 'variante_a',
    });
    expect(url).toContain('utm_source=linkedin');
    expect(url).toContain('utm_medium=social');
    expect(url).toContain('utm_campaign=lanzamiento_2026');
    expect(url).toContain('utm_term=fibra_optica');
    expect(url).toContain('utm_content=variante_a');
    expect(url.startsWith('https://comway.com/servicios?')).toBe(true);
  });

  it('falla con URL base inválida', () => {
    expect(() => buildUtmUrl('', { source: 'x', medium: 'y', campaign: 'z' })).toThrow();
    expect(() => buildUtmUrl('ftp://example.com', { source: 'x', medium: 'y', campaign: 'z' })).toThrow();
    expect(() => buildUtmUrl('no-es-url', { source: 'x', medium: 'y', campaign: 'z' })).toThrow();
  });

  it('crea y recupera un link UTM', () => {
    const link = createUtmLink({
      baseUrl: 'https://comway.com/contacto',
      source: 'twitter',
      medium: 'cpc',
      campaign: 'demo_q3',
      content: 'cta_principal',
      channel: 'twitter',
    });

    expect(link.id).toBeGreaterThan(0);
    expect(link.full_url).toContain('utm_source=twitter');
    expect(link.utm_medium).toBe('cpc');

    const fetched = getUtmLink(link.id);
    expect(fetched).not.toBeUndefined();
    expect(fetched?.full_url).toBe(link.full_url);
  });

  it('lista links UTM con filtros', () => {
    createUtmLink({ baseUrl: 'https://a.com', source: 'linkedin', medium: 'social', campaign: 'c1', channel: 'linkedin' });
    createUtmLink({ baseUrl: 'https://b.com', source: 'twitter', medium: 'social', campaign: 'c2', channel: 'twitter' });

    const all = getUtmLinks();
    expect(all.length).toBe(2);

    const linkedin = getUtmLinks({ channel: 'linkedin' });
    expect(linkedin.length).toBe(1);
    expect(linkedin[0].utm_source).toBe('linkedin');

    const search = getUtmLinks({ search: 'c2' });
    expect(search.length).toBe(1);
    expect(search[0].utm_campaign).toBe('c2');
  });

  it('elimina un link UTM', () => {
    const link = createUtmLink({ baseUrl: 'https://x.com', source: 'x', medium: 'y', campaign: 'z' });
    deleteUtmLink(link.id);
    expect(getUtmLink(link.id)).toBeUndefined();
  });

  it('asocia y desasocia un link UTM de un borrador', () => {
    const draftInsert = db.prepare(`
      INSERT INTO drafts (title, content, content_type, category, country, status)
      VALUES (?, ?, 'post', 'ia', 'both', 'pending')
    `).run('Draft UTM', 'Contenido');
    const draftId = Number(draftInsert.lastInsertRowid);

    const link = createUtmLink({
      baseUrl: 'https://comway.com',
      source: 'linkedin',
      medium: 'social',
      campaign: 'draft_test',
      draftId,
    });

    expect(link.draft_id).toBe(draftId);
    expect(getUtmLinkByDraftId(draftId)?.id).toBe(link.id);

    setUtmLinkDraft(link.id, null);
    expect(getUtmLinkByDraftId(draftId)).toBeUndefined();

    setUtmLinkDraft(link.id, draftId);
    expect(getUtmLinkByDraftId(draftId)?.id).toBe(link.id);
  });
});

/**
 * ROI Tracking - Tests UTM metric aggregation and campaign ROI.
 *
 * Verifies daily metric recording/upserts, per-link KPI aggregation,
 * and campaign-level ROI calculations.
 */
describe('ROI Tracking', () => {
  beforeEach(() => {
    cleanUtmTables();
    cleanCampaignsAndDrafts();
  });

  afterEach(() => {
    cleanUtmTables();
    cleanCampaignsAndDrafts();
  });

  it('registra y agrega métricas de un link UTM', () => {
    const link = createUtmLink({
      baseUrl: 'https://comway.com',
      source: 'linkedin',
      medium: 'social',
      campaign: 'roi_test',
    });

    recordUtmMetrics(link.id, { date: '2026-08-01', clicks: 100, impressions: 1000, conversions: 5, cost: 50, revenue: 150 });
    recordUtmMetrics(link.id, { date: '2026-08-02', clicks: 200, impressions: 2000, conversions: 10, cost: 100, revenue: 300 });

    const agg = aggregateUtmMetrics(link.id);
    expect(agg.clicks).toBe(300);
    expect(agg.impressions).toBe(3000);
    expect(agg.conversions).toBe(15);
    expect(agg.cost).toBe(150);
    expect(agg.revenue).toBe(450);
    expect(agg.ctr).toBeCloseTo(0.1, 5);
    expect(agg.cpc).toBeCloseTo(0.5, 5);
    expect(agg.roi).toBeCloseTo(2, 5);
  });

  it('hace upsert de métricas por fecha', () => {
    const link = createUtmLink({
      baseUrl: 'https://comway.com',
      source: 'linkedin',
      medium: 'social',
      campaign: 'upsert_test',
    });

    recordUtmMetrics(link.id, { date: '2026-08-01', clicks: 10 });
    recordUtmMetrics(link.id, { date: '2026-08-01', clicks: 25 });

    const agg = aggregateUtmMetrics(link.id);
    expect(agg.clicks).toBe(25);
  });

  it('devuelve KPIs nulos cuando no hay métricas', () => {
    const link = createUtmLink({
      baseUrl: 'https://comway.com',
      source: 'linkedin',
      medium: 'social',
      campaign: 'empty_test',
    });

    const agg = aggregateUtmMetrics(link.id);
    expect(agg.clicks).toBe(0);
    expect(agg.ctr).toBeNull();
    expect(agg.cpc).toBeNull();
    expect(agg.roi).toBeNull();
  });

  it('calcula ROI agregado de una campaña', () => {
    const campaign = createCampaign({ name: 'ROI Campaign', desiredPosts: 2 });
    const link1 = createUtmLink({
      baseUrl: 'https://comway.com/a',
      source: 'linkedin',
      medium: 'social',
      campaign: 'roi_campaign_a',
      campaignId: campaign.id,
    });
    const link2 = createUtmLink({
      baseUrl: 'https://comway.com/b',
      source: 'twitter',
      medium: 'cpc',
      campaign: 'roi_campaign_b',
      campaignId: campaign.id,
    });

    recordUtmMetrics(link1.id, { date: '2026-08-01', clicks: 100, impressions: 1000, conversions: 2, cost: 20, revenue: 80 });
    recordUtmMetrics(link2.id, { date: '2026-08-01', clicks: 50, impressions: 500, conversions: 1, cost: 30, revenue: 60 });

    const roi = getCampaignRoi(campaign.id);
    expect(roi.link_count).toBe(2);
    expect(roi.clicks).toBe(150);
    expect(roi.impressions).toBe(1500);
    expect(roi.conversions).toBe(3);
    expect(roi.cost).toBe(50);
    expect(roi.revenue).toBe(140);
    expect(roi.roi).toBeCloseTo(1.8, 5);
  });
});
