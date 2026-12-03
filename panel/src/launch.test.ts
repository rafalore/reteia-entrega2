/**
 * launch.test.ts - Tests for the unified campaign launch (CW-172)
 *
 * Covers the launch page rendering (destination groups, email provider
 * selector with closed-choice options, empty-state notices), the
 * launchConfirmSchema payload validation, and the scheduled email campaign
 * processor that closes the gap where scheduled campaigns were never sent.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, beforeAll } from 'bun:test';

// Ensure minimum-length secrets exist before modules load cryptography.
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

import { db, createEmailConfig, createEmailCampaign, getEmailCampaignById } from './db';
import { processDueEmailCampaigns } from './email-sender';
import { launchConfirmSchema } from './crosspost';
import { launchPage } from './views';

const USER = { username: 'tester', role: 'admin' };

/**
 * launchPage - Rendering of the unified launch window.
 */
describe('launchPage', () => {
  it('renders destination groups and draft options', () => {
    const html = launchPage(USER, [{ id: 1, title: 'Borrador A' }], [
      { channel: 'twitter', label: 'Redes sociales', items: [{ channel: 'twitter', id: 5, label: '@comway' }] },
      { channel: 'blog', label: 'Websites', items: [{ channel: 'blog', id: 2, label: 'comway.com.ar' }] },
    ], [], undefined, false);
    expect(html).toContain('Lanzar campaña');
    expect(html).toContain('Borrador A');
    expect(html).toContain('data-channel="twitter"');
    expect(html).toContain('data-channel="blog"');
    expect(html).toContain('/admin/api/launch/confirm');
  });

  it('lists enabled email providers as a closed-choice selector', () => {
    const html = launchPage(USER, [], [], [
      { id: 1, name: 'SMTP principal', enabled: true, provider: 'smtp' },
      { id: 2, name: 'Brevo backup', enabled: false, provider: 'brevo' },
    ]);
    expect(html).toContain('launch-email-config');
    expect(html).toContain('SMTP principal');
    // El proveedor deshabilitado no debe aparecer como opción seleccionable.
    expect(html).not.toContain('>Brevo backup</option>');
  });

  it('shows a notice when no email provider is enabled', () => {
    const html = launchPage(USER, [], [], [{ id: 1, name: 'X', enabled: false, provider: 'smtp' }]);
    expect(html).toContain('No hay proveedores de email habilitados');
  });

  it('includes scheduling controls (now / schedule with date and time)', () => {
    const html = launchPage(USER, [], [], []);
    expect(html).toContain('name="launch-when" value="now"');
    expect(html).toContain('name="launch-when" value="schedule"');
    expect(html).toContain('id="launch-date"');
    expect(html).toContain('id="launch-time"');
  });
});

/**
 * launchConfirmSchema - Payload validation for /admin/api/launch/confirm.
 */
describe('launchConfirmSchema', () => {
  const validPayload = {
    draft_id: 1,
    when: 'now',
    variants: [{ network: 'twitter', content: 'Hola mundo' }],
    email: null,
  };

  it('accepts a valid payload', () => {
    const parsed = launchConfirmSchema.parse(validPayload);
    expect(parsed.draft_id).toBe(1);
    expect(parsed.when).toBe('now');
    expect(parsed.variants).toHaveLength(1);
    expect(parsed.email).toBeNull();
  });

  it('rejects an empty payload', () => {
    expect(() => launchConfirmSchema.parse({})).toThrow();
  });

  it('rejects a missing when value', () => {
    expect(() => launchConfirmSchema.parse({ ...validPayload, when: '' })).toThrow();
  });

  it('rejects empty variant content', () => {
    expect(() => launchConfirmSchema.parse({ ...validPayload, variants: [{ network: 'twitter', content: '' }] })).toThrow();
  });

  it('rejects email block without subject or audience', () => {
    expect(() => launchConfirmSchema.parse({
      ...validPayload,
      email: { enabled: true, config_id: 1, subject: '', subject_variants: '', audience: '' },
    })).toThrow();
  });

  it('accepts a full email block and normalizes config_id', () => {
    const parsed = launchConfirmSchema.parse({
      ...validPayload,
      email: { enabled: true, config_id: '3', subject: 'Asunto', subject_variants: '', audience: 'a@x.com' },
    });
    expect(parsed.email?.config_id).toBe(3);
  });
});

/**
 * processDueEmailCampaigns - Scheduled email campaigns actually get sent.
 */
describe('processDueEmailCampaigns', () => {
  beforeEach(() => {
    db.exec('DELETE FROM email_campaigns');
    db.exec('DELETE FROM email_configs');
    db.exec('DELETE FROM drafts');
  });

  /** Config deshabilitado: sendCampaign lo marca como error sin enviar nada. */
  function createDisabledProvider(): number {
    return createEmailConfig({
      name: 'Proveedor de prueba',
      provider: 'resend',
      apiKey: 'test-key',
      fromName: 'Test',
      fromEmail: 'test@x.com',
      enabled: false,
    }).id;
  }

  function createTestDraft(): number {
    const result = db.prepare("INSERT INTO drafts (title, content, content_type, status) VALUES (?, ?, ?, ?)").run('Test', 'Body', 'article', 'approved');
    return Number(result.lastInsertRowid);
  }

  it('marks an overdue campaign with a disabled provider as error', async () => {
    const draftId = createTestDraft();
    const providerId = createDisabledProvider();
    const past = new Date(Date.now() - 60_000).toISOString().slice(0, 19).replace('T', ' ');
    const campaign = createEmailCampaign({
      draftId,
      subject: 'Campaña vencida',
      audience: [{ email: 'a@x.com' }],
      providerId,
      status: 'scheduled',
      scheduledAt: past,
    });

    const result = await processDueEmailCampaigns();
    expect(result.processed).toBe(1);
    expect(result.errors).toBe(1);
    expect(getEmailCampaignById(campaign.id)?.status).toBe('error');
  });

  it('leaves a future campaign scheduled', async () => {
    const draftId = createTestDraft();
    const providerId = createDisabledProvider();
    const future = new Date(Date.now() + 3600_000).toISOString().slice(0, 19).replace('T', ' ');
    const campaign = createEmailCampaign({
      draftId,
      subject: 'Campaña futura',
      audience: [{ email: 'a@x.com' }],
      providerId,
      status: 'scheduled',
      scheduledAt: future,
    });

    const result = await processDueEmailCampaigns();
    expect(result.processed).toBe(0);
    expect(getEmailCampaignById(campaign.id)?.status).toBe('scheduled');
  });

  it('ignores campaigns in non-scheduled statuses', async () => {
    const draftId = createTestDraft();
    const providerId = createDisabledProvider();
    const past = new Date(Date.now() - 60_000).toISOString().slice(0, 19).replace('T', ' ');
    const campaign = createEmailCampaign({
      draftId,
      subject: 'Borrador de campaña',
      audience: [{ email: 'a@x.com' }],
      providerId,
      status: 'draft',
      scheduledAt: past,
    });

    const result = await processDueEmailCampaigns();
    expect(result.processed).toBe(0);
    expect(getEmailCampaignById(campaign.id)?.status).toBe('draft');
  });
});
