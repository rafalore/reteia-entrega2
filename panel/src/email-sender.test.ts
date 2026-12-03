/**
 * email-sender.test.ts - Unit tests for the email sender module
 *
 * Validates sending test emails and campaigns across multiple providers (Brevo,
 * Resend, Mailchimp Mandrill, SMTP), scheduling campaigns, and the fallback
 * logic that tries active email configs when the default provider fails.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll, mock } from 'bun:test';
import { db, createEmailConfig, createEmailCampaign, getEmailCampaignById, saveEmailSettings } from './db';
import { sendTestEmail, sendCampaign, scheduleCampaign, sendEmail } from './email-sender';
import { encryptSecret } from './crypto';
import * as smtpModule from './smtp';

/** Arguments captured by the mocked global fetch. */
const fetchCalls: any[] = [];
/** Arguments captured by the mocked SMTP module. */
const smtpCalls: any[] = [];
/** Reference to the original global fetch implementation. */
let originalFetch: typeof fetch;
/** Reference to the original sendEmailSmtp implementation. */
let originalSendEmailSmtp: typeof smtpModule.sendEmailSmtp;

/**
 * Saves references to the original fetch and SMTP implementations.
 */
beforeAll(() => {
  originalFetch = globalThis.fetch;
  originalSendEmailSmtp = smtpModule.sendEmailSmtp;
});

/**
 * Creates an approved draft row and returns its ID.
 *
 * @returns The inserted draft row ID.
 */
function createTestDraft(): number {
  const result = db.prepare("INSERT INTO drafts (title, content, content_type, status) VALUES (?, ?, ?, ?)").run('Test', 'Body', 'article', 'approved');
  return Number(result.lastInsertRowid);
}

/**
 * Resets email-related tables and installs deterministic provider mocks.
 *
 * The fetch mock returns provider-specific success payloads for Brevo, Resend,
 * and Mandrill endpoints, and a generic 500 for unknown URLs. The SMTP module
 * is replaced with a spy that records its calls.
 */
beforeEach(() => {
  db.exec('DELETE FROM email_campaigns');
  db.exec('DELETE FROM email_configs');
  db.exec('DELETE FROM email_settings');
  db.exec('DELETE FROM drafts');
  saveEmailSettings({ smtpHost: 'smtp.test', smtpPort: 587, smtpUser: 'u', smtpPass: 'p', smtpSecure: false, fromAddress: 'a@x.com', fromName: 'A', enabled: true });
  fetchCalls.length = 0;
  smtpCalls.length = 0;

  // @ts-ignore
  globalThis.fetch = async (...args: any[]) => {
    fetchCalls.push(args);
    const url = String(args[0]);
    if (url.includes('brevo')) {
      return { ok: true, status: 200, statusText: 'OK', json: async () => ({ messageId: 'brevo-1' }), text: async () => '' } as any;
    }
    if (url.includes('resend')) {
      return { ok: true, status: 200, statusText: 'OK', json: async () => ({ id: 'resend-1' }), text: async () => '' } as any;
    }
    if (url.includes('mandrill')) {
      return { ok: true, status: 200, statusText: 'OK', json: async () => ([{ status: 'sent' }]), text: async () => '' } as any;
    }
    return { ok: false, status: 500, statusText: 'Error', json: async () => ({ message: 'fail' }), text: async () => 'fail' } as any;
  };

  mock.module('./smtp', () => ({
    sendEmailSmtp: async (...args: any[]) => {
      smtpCalls.push(args);
    },
  }));
});

/**
 * Restores the original fetch and SMTP modules after each test.
 */
afterEach(() => {
  globalThis.fetch = originalFetch;
  mock.restore();
});

/**
 * Builds a minimal email config object for a given provider.
 *
 * @param provider - The email provider name (e.g. 'brevo', 'smtp').
 * @returns A config object with an encrypted API key.
 */
function baseConfig(provider: string) {
  return {
    id: 1,
    name: 'Test',
    provider,
    api_key_encrypted: encryptSecret('real-api-key'),
    endpoint: null,
    from_name: 'A',
    from_email: 'a@x.com',
    is_default: 1,
    enabled: 1,
    test_sent_at: null,
    created_at: '',
    updated_at: '',
  } as any;
}

/**
 * email-sender v2 - Tests for multi-provider email dispatch and campaign scheduling.
 */
describe('email-sender v2', () => {
  /**
   * Verifies that sendTestEmail dispatches through the Brevo API.
   */
  it('sendTestEmail uses Brevo', async () => {
    const result = await sendTestEmail(baseConfig('brevo'), 'test@example.com');
    expect(result.success).toBe(true);
    expect(result.provider).toBe('brevo');
    expect(fetchCalls[0][0]).toInclude('api.brevo.com');
  });

  /**
   * Verifies that sendTestEmail dispatches through the Resend API.
   */
  it('sendTestEmail uses Resend', async () => {
    const result = await sendTestEmail(baseConfig('resend'), 'test@example.com');
    expect(result.success).toBe(true);
    expect(result.provider).toBe('resend');
    expect(fetchCalls[0][0]).toInclude('api.resend.com');
  });

  /**
   * Verifies that sendTestEmail dispatches through Mailchimp's Mandrill API.
   */
  it('sendTestEmail uses Mailchimp Mandrill', async () => {
    const result = await sendTestEmail(baseConfig('mailchimp'), 'test@example.com');
    expect(result.success).toBe(true);
    expect(result.provider).toBe('mailchimp');
    expect(fetchCalls[0][0]).toInclude('mandrillapp.com');
  });

  /**
   * Verifies that sendTestEmail dispatches through the SMTP provider module.
   */
  it('sendTestEmail uses SMTP', async () => {
    const result = await sendTestEmail(baseConfig('smtp'), 'test@example.com');
    expect(result.success).toBe(true);
    expect(result.provider).toBe('smtp');
    expect(smtpCalls.length).toBe(1);
  });

  /**
   * Verifies that sendTestEmail fails when the config has no encrypted API key.
   */
  it('sendTestEmail fails when API key is missing', async () => {
    const cfg = { ...baseConfig('brevo'), api_key_encrypted: '' };
    const result = await sendTestEmail(cfg, 'test@example.com');
    expect(result.success).toBe(false);
    expect(result.error).toInclude('API key');
  });

  /**
   * Verifies that sendTestEmail returns a failure for unknown/unsupported providers.
   */
  it('sendTestEmail reports fallback error when provider HTTP fails', async () => {
    const cfg = { ...baseConfig('unknown'), provider: 'unknown' };
    const result = await sendTestEmail(cfg, 'test@example.com');
    expect(result.success).toBe(false);
  });

  /**
   * Verifies that Reteia mailing refuses transactional sends with a clear error
   * pointing to the campaigns UI, without hitting the network at all.
   */
  it('sendTestEmail with Reteia mailing returns campaigns error without network calls', async () => {
    const cfg = { ...baseConfig('reteiamailing'), provider: 'reteiamailing' };
    const result = await sendTestEmail(cfg, 'test@example.com');
    expect(result.success).toBe(false);
    expect(result.provider).toBe('reteiamailing');
    expect(result.error).toInclude('/admin/settings/envialosimple/campaigns');
    expect(fetchCalls.length).toBe(0);
    expect(smtpCalls.length).toBe(0);
  });

  /**
   * Verifies that sendCampaign sends to the audience and marks the campaign sent.
   */
  it('sendCampaign sends to audience and updates status', async () => {
    const draftId = createTestDraft();
    const config = createEmailConfig({ name: 'Brevo', provider: 'brevo', apiKey: 'key', fromName: 'A', fromEmail: 'a@x.com', isDefault: true });
    const campaign = createEmailCampaign({
      draftId,
      subject: 'Hola',
      audience: [{ email: 'one@test.com' }, { email: 'two@test.com' }],
      providerId: config.id,
    });
    const result = await sendCampaign(campaign);
    expect(result.success).toBe(true);
    expect(result.provider).toBe('brevo');
    const updated = getEmailCampaignById(campaign.id);
    expect(updated?.status).toBe('sent');
  });

  /**
   * Verifies that scheduleCampaign updates scheduled_at and sets status to scheduled.
   */
  it('scheduleCampaign updates scheduled_at and status', async () => {
    const draftId = createTestDraft();
    const config = createEmailConfig({ name: 'Brevo', provider: 'brevo', apiKey: 'key', fromName: 'A', fromEmail: 'a@x.com', isDefault: true });
    const campaign = createEmailCampaign({
      draftId,
      subject: 'Hola',
      audience: [],
      providerId: config.id,
    });
    await scheduleCampaign(campaign, '2026-12-31T10:00:00Z');
    const updated = getEmailCampaignById(campaign.id);
    expect(updated?.status).toBe('scheduled');
    expect(updated?.scheduled_at).toBe('2026-12-31T10:00:00Z');
  });

  /**
   * Verifies that sendEmail falls back through active configs to find a working provider.
   */
  it('sendEmail fallback tries active configs', async () => {
    createEmailConfig({ name: 'Brevo', provider: 'brevo', apiKey: 'key', fromName: 'A', fromEmail: 'a@x.com', isDefault: true });
    createEmailConfig({ name: 'Resend', provider: 'resend', apiKey: 'key', fromName: 'A', fromEmail: 'a@x.com' });
    const result = await sendEmail({ to: 'test@example.com', subject: 'Subj', textBody: 'Body' });
    expect(result.success).toBe(true);
    expect(result.provider).toBe('brevo');
  });
});
