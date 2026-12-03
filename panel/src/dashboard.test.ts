/**
 * dashboard.test.ts - Unit tests for dashboard data aggregation and rendering helpers.
 *
 * Covers sparkline SVG generation, relative time formatting, 7-day publication
 * sparklines, upcoming-publication queries, account health, alert generation,
 * AI context building, and the fallback summary renderer used when LLM
 * summarization is unavailable.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { db, createLinkedInAccount, createManualDraft, createPublication, upsertKpiGoal, createNotification } from './db';
import {
  getDashboardSparklines,
  getDashboardUpcomingPublications,
  getDashboardAccountHealth,
  getDashboardAlerts,
  buildDashboardAiContext,
  generateDashboardFallbackSummary,
  type DashboardAlert,
} from './dashboard';
import type { DashboardMetrics } from './db';
import { renderSparklineSvg, formatRelativeTime } from './views';

/**
 * Dashboard helpers
 *
 * Validates the pure and database-backed helpers that feed the admin dashboard.
 */
describe('Dashboard helpers', () => {
  /**
   * beforeEach - Clear dashboard-related tables before every test.
   *
   * Removes metrics, publications, drafts, LinkedIn accounts, notifications,
   * and KPI goals so each assertion starts from a known empty state.
   */
  beforeEach(() => {
    db.exec("DELETE FROM social_metrics");
    db.exec("DELETE FROM publications");
    db.exec("DELETE FROM drafts");
    db.exec("DELETE FROM linkedin_accounts");
    db.exec("DELETE FROM notifications");
    db.exec("DELETE FROM kpi_goals");
  });

  /**
   * afterEach - Clean up dashboard-related tables after every test.
   *
   * Mirrors beforeEach to prevent test data from leaking between cases.
   */
  afterEach(() => {
    db.exec("DELETE FROM social_metrics");
    db.exec("DELETE FROM publications");
    db.exec("DELETE FROM drafts");
    db.exec("DELETE FROM linkedin_accounts");
    db.exec("DELETE FROM notifications");
    db.exec("DELETE FROM kpi_goals");
  });

  /**
   * renderSparklineSvg
   *
   * Ensures the SVG helper emits a valid <svg> and renders polyline/area
   * elements only when data points are supplied.
   */
  describe('renderSparklineSvg', () => {
    it('renders empty svg for empty values', () => {
      const svg = renderSparklineSvg([], '#00f0ff');
      expect(svg).toContain('<svg');
      expect(svg).not.toContain('<polyline');
    });

    it('renders polyline and area for values', () => {
      const svg = renderSparklineSvg([1, 2, 3], '#22c55e');
      expect(svg).toContain('<polyline');
      expect(svg).toContain('<polygon');
      expect(svg).toContain('stroke="#22c55e"');
    });
  });

  /**
   * formatRelativeTime
   *
   * Verifies Spanish relative-time formatting for future/past timestamps and
   * the fallback dash returned for invalid inputs.
   */
  describe('formatRelativeTime', () => {
    it('formats minutes in the future', () => {
      const d = new Date(Date.now() + 30 * 60 * 1000).toISOString();
      expect(formatRelativeTime(d)).toMatch(/en \d+ min/);
    });

    it('formats hours in the past', () => {
      const d = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
      expect(formatRelativeTime(d)).toMatch(/hace \d+ h/);
    });

    it('returns dash for invalid date', () => {
      expect(formatRelativeTime('invalid')).toBe('-');
    });
  });

  /**
   * getDashboardSparklines
   *
   * Checks that the dashboard returns four 7-day series and that successful
   * publications are reflected in the correct series.
   */
  describe('getDashboardSparklines', () => {
    it('returns four 7-day series', () => {
      const sparklines = getDashboardSparklines();
      expect(sparklines).toHaveLength(4);
      for (const sp of sparklines) {
        expect(sp.values).toHaveLength(7);
      }
    });

    it('reflects successful publications in last 7 days', () => {
      const draft = createManualDraft({ title: 'Test', content: 'Test', content_type: 'post' });
      const scheduled = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      createPublication({ draftId: draft.id, channel: 'linkedin_personal', status: 'success', scheduledAt: scheduled });

      const sparklines = getDashboardSparklines();
      const successSp = sparklines.find((s) => s.label === 'Publicaciones exitosas');
      expect(successSp).toBeDefined();
      const todayValue = successSp!.values[6];
      expect(todayValue).toBe(1);
    });
  });

  /**
   * getDashboardUpcomingPublications
   *
   * Tests querying of pending scheduled publications ordered by scheduled time,
   * including the is_soon flag and review_url helpers.
   */
  describe('getDashboardUpcomingPublications', () => {
    it('returns upcoming pending publications ordered by scheduled time', () => {
      const d1 = createManualDraft({ title: 'A', content: 'A', content_type: 'post' });
      const d2 = createManualDraft({ title: 'B', content: 'B', content_type: 'post' });
      const soon = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      const later = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      createPublication({ draftId: d2.id, channel: 'twitter', status: 'pending', scheduledAt: later });
      createPublication({ draftId: d1.id, channel: 'linkedin_personal', status: 'pending', scheduledAt: soon });

      const upcoming = getDashboardUpcomingPublications(5);
      expect(upcoming).toHaveLength(2);
      expect(upcoming[0].draft_id).toBe(d1.id);
      expect(upcoming[0].is_soon).toBe(true);
      expect(upcoming[1].draft_id).toBe(d2.id);
      expect(upcoming[1].review_url).toBe(`/admin/review/${d2.id}`);
    });

    it('excludes non-pending publications', () => {
      const draft = createManualDraft({ title: 'Test', content: 'Test', content_type: 'post' });
      const scheduled = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      createPublication({ draftId: draft.id, channel: 'linkedin_personal', status: 'success', scheduledAt: scheduled });

      const upcoming = getDashboardUpcomingPublications(5);
      expect(upcoming).toHaveLength(0);
    });
  });

  /**
   * getDashboardAccountHealth
   *
   * Verifies the health indicators for connected social accounts, including
   * active and expired LinkedIn accounts.
   */
  describe('getDashboardAccountHealth', () => {
    it('includes active linkedin account as ok', () => {
      createLinkedInAccount('Test Account', 'personal', 'linkedin-id-1', 'https://linkedin.com/in/test', 'token', 'refresh', undefined, 'r_basicprofile', null, 'active');
      const health = getDashboardAccountHealth();
      const item = health.find((h) => h.channel === 'linkedin_personal');
      expect(item).toBeDefined();
      expect(item!.status).toBe('ok');
      expect(item!.link).toBe('/admin/accounts');
    });

    it('flags expired account as error', () => {
      const expires = new Date(Date.now() - 1000).toISOString();
      createLinkedInAccount('Expired', 'personal', 'linkedin-id-2', undefined, 'token', undefined, expires, undefined, null, 'expired');
      const health = getDashboardAccountHealth();
      const item = health.find((h) => h.name === 'Expired');
      expect(item).toBeDefined();
      expect(item!.status).toBe('error');
    });
  });

  /**
   * getDashboardAlerts
   *
   * Tests alert generation for publication failures, KPI threshold breaches,
   * and unread notifications.
   */
  describe('getDashboardAlerts', () => {
    it('creates alert for failed publications', () => {
      // DashboardMetrics is a wide interface; all fields must be provided even
      // though only publication error counts are relevant for this assertion.
      const metrics: DashboardMetrics = {
        draftsTotal: 0,
        draftsPending: 0,
        draftsApproved: 0,
        draftsPublished: 0,
        draftsRejected: 0,
        publicationsTotal: 5,
        publicationsThisMonth: 0,
        publicationsPending: 0,
        publicationsSuccess: 4,
        publicationsError: 1,
        blogPostsTotal: 0,
        linkedinAccountsActive: 0,
        linkedinAccountsExpired: 0,
        linkedinAccountsTotal: 0,
        twitterAccountsActive: 0,
        twitterAccountsExpired: 0,
        twitterAccountsTotal: 0,
        facebookAccountsActive: 0,
        facebookAccountsExpired: 0,
        facebookAccountsTotal: 0,
        instagramAccountsActive: 0,
        instagramAccountsExpired: 0,
        instagramAccountsTotal: 0,
        blueskyAccountsActive: 0,
        blueskyAccountsExpired: 0,
        blueskyAccountsTotal: 0,
        tiktokAccountsActive: 0,
        tiktokAccountsExpired: 0,
        tiktokAccountsTotal: 0,
        pinterestAccountsActive: 0,
        pinterestAccountsExpired: 0,
        pinterestAccountsTotal: 0,
        googleBusinessAccountsActive: 0,
        googleBusinessAccountsExpired: 0,
        googleBusinessAccountsTotal: 0,
        youtubeAccountsActive: 0,
        youtubeAccountsExpired: 0,
        youtubeAccountsTotal: 0,
        whatsappAccountsActive: 0,
        whatsappAccountsExpired: 0,
        whatsappAccountsTotal: 0,
        notificationsUnread: 0,
        avgFeedbackRating: null,
        scheduledPending: 0,
        publicationsWithMetrics: 0,
        publicationsByChannel: {},
        recent7DaysSuccess: 0,
        recent7DaysError: 1,
        lastPublications: [],
        upcomingPublications: [],
        linkedinLikes: 0,
        linkedinComments: 0,
        linkedinShares: 0,
        linkedinImpressions: 0,
        linkedinClicks: 0,
      } as DashboardMetrics;

      const alerts = getDashboardAlerts(metrics);
      const failed = alerts.find((a) => a.type === 'publish');
      expect(failed).toBeDefined();
      expect(failed!.priority).toBe('high');
      expect(failed!.link).toBe('/admin/publications');
    });

    it('creates KPI alert when out of goal', () => {
      upsertKpiGoal('publication_error_rate', 5, 'fixed', true);
      const metrics: DashboardMetrics = {
        draftsTotal: 0,
        draftsPending: 0,
        draftsApproved: 0,
        draftsPublished: 0,
        draftsRejected: 0,
        publicationsTotal: 10,
        publicationsThisMonth: 0,
        publicationsPending: 0,
        publicationsSuccess: 8,
        publicationsError: 2,
        blogPostsTotal: 0,
        linkedinAccountsActive: 0,
        linkedinAccountsExpired: 0,
        linkedinAccountsTotal: 0,
        twitterAccountsActive: 0,
        twitterAccountsExpired: 0,
        twitterAccountsTotal: 0,
        facebookAccountsActive: 0,
        facebookAccountsExpired: 0,
        facebookAccountsTotal: 0,
        instagramAccountsActive: 0,
        instagramAccountsExpired: 0,
        instagramAccountsTotal: 0,
        blueskyAccountsActive: 0,
        blueskyAccountsExpired: 0,
        blueskyAccountsTotal: 0,
        tiktokAccountsActive: 0,
        tiktokAccountsExpired: 0,
        tiktokAccountsTotal: 0,
        pinterestAccountsActive: 0,
        pinterestAccountsExpired: 0,
        pinterestAccountsTotal: 0,
        googleBusinessAccountsActive: 0,
        googleBusinessAccountsExpired: 0,
        googleBusinessAccountsTotal: 0,
        youtubeAccountsActive: 0,
        youtubeAccountsExpired: 0,
        youtubeAccountsTotal: 0,
        whatsappAccountsActive: 0,
        whatsappAccountsExpired: 0,
        whatsappAccountsTotal: 0,
        notificationsUnread: 0,
        avgFeedbackRating: null,
        scheduledPending: 0,
        publicationsWithMetrics: 0,
        publicationsByChannel: {},
        recent7DaysSuccess: 0,
        recent7DaysError: 2,
        lastPublications: [],
        upcomingPublications: [],
        linkedinLikes: 0,
        linkedinComments: 0,
        linkedinShares: 0,
        linkedinImpressions: 0,
        linkedinClicks: 0,
      } as DashboardMetrics;

      const alerts = getDashboardAlerts(metrics);
      const kpi = alerts.find((a) => a.type === 'kpi');
      expect(kpi).toBeDefined();
      expect(kpi!.priority).toBe('medium');
    });

    it('creates notification alert for unread notifications', () => {
      createNotification('warning', 'Test warning', 'Test message', '/admin/test');
      const metrics: DashboardMetrics = {
        draftsTotal: 0,
        draftsPending: 0,
        draftsApproved: 0,
        draftsPublished: 0,
        draftsRejected: 0,
        publicationsTotal: 0,
        publicationsThisMonth: 0,
        publicationsPending: 0,
        publicationsSuccess: 0,
        publicationsError: 0,
        blogPostsTotal: 0,
        linkedinAccountsActive: 0,
        linkedinAccountsExpired: 0,
        linkedinAccountsTotal: 0,
        twitterAccountsActive: 0,
        twitterAccountsExpired: 0,
        twitterAccountsTotal: 0,
        facebookAccountsActive: 0,
        facebookAccountsExpired: 0,
        facebookAccountsTotal: 0,
        instagramAccountsActive: 0,
        instagramAccountsExpired: 0,
        instagramAccountsTotal: 0,
        blueskyAccountsActive: 0,
        blueskyAccountsExpired: 0,
        blueskyAccountsTotal: 0,
        tiktokAccountsActive: 0,
        tiktokAccountsExpired: 0,
        tiktokAccountsTotal: 0,
        pinterestAccountsActive: 0,
        pinterestAccountsExpired: 0,
        pinterestAccountsTotal: 0,
        googleBusinessAccountsActive: 0,
        googleBusinessAccountsExpired: 0,
        googleBusinessAccountsTotal: 0,
        youtubeAccountsActive: 0,
        youtubeAccountsExpired: 0,
        youtubeAccountsTotal: 0,
        whatsappAccountsActive: 0,
        whatsappAccountsExpired: 0,
        whatsappAccountsTotal: 0,
        notificationsUnread: 1,
        avgFeedbackRating: null,
        scheduledPending: 0,
        publicationsWithMetrics: 0,
        publicationsByChannel: {},
        recent7DaysSuccess: 0,
        recent7DaysError: 0,
        lastPublications: [],
        upcomingPublications: [],
        linkedinLikes: 0,
        linkedinComments: 0,
        linkedinShares: 0,
        linkedinImpressions: 0,
        linkedinClicks: 0,
      } as DashboardMetrics;

      const alerts = getDashboardAlerts(metrics);
      const notificationAlert = alerts.find((a) => a.type === 'notification');
      expect(notificationAlert).toBeDefined();
      expect(notificationAlert!.title).toBe('Test warning');
    });
  });

  /**
   * buildDashboardAiContext
   *
   * Ensures the context string built for the dashboard AI assistant contains
   * key metrics and upcoming post titles.
   */
  describe('buildDashboardAiContext', () => {
    it('includes key metrics and upcoming posts', () => {
      const metrics: DashboardMetrics = {
        draftsTotal: 10,
        draftsPending: 3,
        draftsApproved: 2,
        draftsPublished: 5,
        draftsRejected: 0,
        publicationsTotal: 20,
        publicationsThisMonth: 5,
        publicationsPending: 1,
        publicationsSuccess: 18,
        publicationsError: 2,
        blogPostsTotal: 4,
        linkedinAccountsActive: 1,
        linkedinAccountsExpired: 0,
        linkedinAccountsTotal: 1,
        twitterAccountsActive: 0,
        twitterAccountsExpired: 0,
        twitterAccountsTotal: 0,
        facebookAccountsActive: 0,
        facebookAccountsExpired: 0,
        facebookAccountsTotal: 0,
        instagramAccountsActive: 0,
        instagramAccountsExpired: 0,
        instagramAccountsTotal: 0,
        blueskyAccountsActive: 0,
        blueskyAccountsExpired: 0,
        blueskyAccountsTotal: 0,
        tiktokAccountsActive: 0,
        tiktokAccountsExpired: 0,
        tiktokAccountsTotal: 0,
        pinterestAccountsActive: 0,
        pinterestAccountsExpired: 0,
        pinterestAccountsTotal: 0,
        googleBusinessAccountsActive: 0,
        googleBusinessAccountsExpired: 0,
        googleBusinessAccountsTotal: 0,
        youtubeAccountsActive: 0,
        youtubeAccountsExpired: 0,
        youtubeAccountsTotal: 0,
        whatsappAccountsActive: 0,
        whatsappAccountsExpired: 0,
        whatsappAccountsTotal: 0,
        notificationsUnread: 0,
        avgFeedbackRating: null,
        scheduledPending: 1,
        publicationsWithMetrics: 0,
        publicationsByChannel: {},
        recent7DaysSuccess: 0,
        recent7DaysError: 0,
        lastPublications: [],
        upcomingPublications: [],
        linkedinLikes: 0,
        linkedinComments: 0,
        linkedinShares: 0,
        linkedinImpressions: 0,
        linkedinClicks: 0,
      } as DashboardMetrics;
      const alerts: DashboardAlert[] = [];
      const health: any[] = [];
      const upcoming: any[] = [{ draft_id: 1, draft_title: 'Próximo post', channel: 'linkedin_personal', scheduled_at: new Date(Date.now() + 60 * 60 * 1000).toISOString() }];

      const context = buildDashboardAiContext(metrics, alerts, health, upcoming);
      expect(context).toContain('Borradores pendientes: 3');
      expect(context).toContain('Publicaciones agendadas pendientes: 1');
      expect(context).toContain('Próximo post');
    });
  });

  /**
   * generateDashboardFallbackSummary
   *
   * Verifies the offline fallback summary generator mentions disconnected
   * accounts and pending draft counts.
   */
  describe('generateDashboardFallbackSummary', () => {
    it('mentions disconnected accounts and pending drafts', () => {
      const metrics: DashboardMetrics = {
        draftsTotal: 0,
        draftsPending: 2,
        draftsApproved: 0,
        draftsPublished: 0,
        draftsRejected: 0,
        publicationsTotal: 0,
        publicationsThisMonth: 0,
        publicationsPending: 0,
        publicationsSuccess: 0,
        publicationsError: 0,
        blogPostsTotal: 0,
        linkedinAccountsActive: 0,
        linkedinAccountsExpired: 0,
        linkedinAccountsTotal: 0,
        twitterAccountsActive: 0,
        twitterAccountsExpired: 0,
        twitterAccountsTotal: 0,
        facebookAccountsActive: 0,
        facebookAccountsExpired: 0,
        facebookAccountsTotal: 0,
        instagramAccountsActive: 0,
        instagramAccountsExpired: 0,
        instagramAccountsTotal: 0,
        blueskyAccountsActive: 0,
        blueskyAccountsExpired: 0,
        blueskyAccountsTotal: 0,
        tiktokAccountsActive: 0,
        tiktokAccountsExpired: 0,
        tiktokAccountsTotal: 0,
        pinterestAccountsActive: 0,
        pinterestAccountsExpired: 0,
        pinterestAccountsTotal: 0,
        googleBusinessAccountsActive: 0,
        googleBusinessAccountsExpired: 0,
        googleBusinessAccountsTotal: 0,
        youtubeAccountsActive: 0,
        youtubeAccountsExpired: 0,
        youtubeAccountsTotal: 0,
        whatsappAccountsActive: 0,
        whatsappAccountsExpired: 0,
        whatsappAccountsTotal: 0,
        notificationsUnread: 0,
        avgFeedbackRating: null,
        scheduledPending: 0,
        publicationsWithMetrics: 0,
        publicationsByChannel: {},
        recent7DaysSuccess: 0,
        recent7DaysError: 0,
        lastPublications: [],
        upcomingPublications: [],
        linkedinLikes: 0,
        linkedinComments: 0,
        linkedinShares: 0,
        linkedinImpressions: 0,
        linkedinClicks: 0,
      } as DashboardMetrics;
      const health: any[] = [{ channel: 'linkedin_personal', status: 'error', name: 'Cuenta principal' }];
      const summary = generateDashboardFallbackSummary(metrics, [], health, []);
      expect(summary).toContain('desconectada');
      expect(summary).toContain('2 borradores');
    });
  });
});
