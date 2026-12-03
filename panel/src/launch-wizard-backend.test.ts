/**
 * launch-wizard-backend.test.ts - Backend del wizard de lanzamiento unificado.
 *
 * Cubre el contrato API de la ventana "Lanzar" (CW-172):
 *   - Migración idempotente: publications.image_path y
 *     email_campaigns.header_image existen y no rompen datos existentes.
 *   - POST /admin/api/launch/confirm: image_path de cada variante persiste en
 *     publications.image_path y como hero_image del borrador hijo;
 *     email.header_image persiste en email_campaigns.
 *   - renderCampaignBody: inyecta el header_image al tope del HTML cuando
 *     existe y no inyecta nada cuando no.
 *   - getCalendarItems: incluye las campañas de email agendadas como items
 *     channel='email' (título = subject, type 'scheduled').
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'bun:test';

import {
  db,
  createEmailConfig,
  createEmailCampaign,
  getEmailCampaignById,
  createManualDraft,
  getDraftById,
  createPublication,
  getPublicationById,
} from './db';
import { renderCampaignBody, resolveCampaignHeaderImageUrl } from './email-sender';
import { getCalendarItems } from './social-intel/calendar';
import { launchConfirmSchema } from './crosspost';
import { createUser, createSession } from './auth';
import { app } from './index';

// Handler-logic tests: the HITL gate in front of these routes is covered by src/cowork/legacy-gate.test.ts;
// here the original handler is exercised directly (COWORK_STRICT=0 is honored only under NODE_ENV=test).
const __strictPrev = process.env.COWORK_STRICT;
beforeAll(() => { process.env.COWORK_STRICT = '0'; });
afterAll(() => { if (__strictPrev === undefined) delete process.env.COWORK_STRICT; else process.env.COWORK_STRICT = __strictPrev; });


const TOTP_SECRET = 'JBSWY3DPEHPK3PXP'; // base32 de ejemplo, evita el redirect a setup-2fa

function createTestConfig(): number {
  return createEmailConfig({
    name: 'LW Proveedor de prueba',
    provider: 'smtp',
    apiKey: 'test-key',
    fromName: 'Test',
    fromEmail: 'test@x.com',
    enabled: true,
  }).id;
}

/**
 * Migración - Columnas del wizard de lanzamiento.
 */
describe('migración launch wizard (image_path / header_image)', () => {
  it('agrega publications.image_path y email_campaigns.header_image', () => {
    const pubCols = db.prepare('PRAGMA table_info(publications)').all() as { name: string }[];
    expect(pubCols.some(c => c.name === 'image_path')).toBe(true);
    const emailCols = db.prepare('PRAGMA table_info(email_campaigns)').all() as { name: string }[];
    expect(emailCols.some(c => c.name === 'header_image')).toBe(true);
  });

  it('es idempotente y no rompe datos existentes', () => {
    // Re-ejecutar las ALTER debe fallar con "duplicate column" (mismo catch
    // idempotente que usa scripts/migrate.ts), nunca perder datos.
    for (const ddl of [
      'ALTER TABLE publications ADD COLUMN image_path TEXT;',
      'ALTER TABLE email_campaigns ADD COLUMN header_image TEXT;',
    ]) {
      try {
        db.exec(ddl);
      } catch (e: any) {
        expect(e.message).toContain('duplicate column');
      }
    }

    // Filas creadas sin las columnas nuevas quedan en NULL y siguen legibles.
    const draft = createManualDraft({ title: 'LW legacy draft', content: 'Body', content_type: 'post', status: 'approved' });
    const pub = createPublication({ draftId: draft.id, channel: 'twitter', status: 'pending' }, true);
    expect(pub.image_path).toBeNull();
    const cfgId = createTestConfig();
    const campaign = createEmailCampaign({
      draftId: draft.id,
      subject: 'LW legacy campaign',
      audience: [{ email: 'a@x.com' }],
      providerId: cfgId,
      status: 'draft',
    });
    expect(campaign.header_image).toBeNull();
  });
});

/**
 * launchConfirmSchema - Los nuevos campos opcionales del contrato API.
 */
describe('launchConfirmSchema (image_path / header_image)', () => {
  it('acepta image_path en variantes y header_image en email', () => {
    const parsed = launchConfirmSchema.parse({
      draft_id: 1,
      when: 'now',
      variants: [{ network: 'twitter', content: 'Hola', image_path: '/public/uploads/v.png' }],
      email: {
        enabled: true,
        config_id: 1,
        subject: 'Asunto',
        subject_variants: '',
        audience: 'a@x.com',
        header_image: '/public/uploads/h.png',
      },
    });
    expect(parsed.variants[0].image_path).toBe('/public/uploads/v.png');
    expect(parsed.email?.header_image).toBe('/public/uploads/h.png');
  });

  it('sigue aceptando payloads sin las columnas nuevas (backward compatible)', () => {
    const parsed = launchConfirmSchema.parse({
      draft_id: 1,
      when: 'now',
      variants: [{ network: 'twitter', content: 'Hola' }],
      email: null,
    });
    expect(parsed.variants[0].image_path).toBeUndefined();
    expect(parsed.email).toBeNull();
  });
});

/**
 * POST /admin/api/launch/confirm - Persistencia de image_path / header_image.
 */
describe('POST /admin/api/launch/confirm (wizard de lanzamiento)', () => {
  let session = '';
  let csrf = '';

  function authedJson(method: string, path: string, payload: unknown) {
    return app.fetch(new Request(`http://localhost${path}`, {
      method,
      headers: {
        Cookie: `session=${session}; csrf_token=${csrf}`,
        'x-csrf-token': csrf,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    }));
  }

  beforeAll(async () => {
    const user = await createUser('lw-wizard-tester', 'TestPass1234!!!', 'admin', undefined, true);
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP_SECRET, user.id);
    const created = await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as any);
    session = created.session;
    csrf = created.csrf;
  });

  beforeEach(() => {
    db.exec('DELETE FROM publications');
    db.exec('DELETE FROM email_campaigns');
    db.exec('DELETE FROM drafts WHERE title LIKE \'LW %\'');
  });

  it('persiste image_path en publication y en hero_image del draft hijo; header_image en la campaña', async () => {
    const parent = createManualDraft({
      title: 'LW parent',
      content: 'Contenido del padre',
      content_type: 'post',
      status: 'approved',
      hero_image: '/public/uploads/padre.png',
    });
    const cfgId = createTestConfig();
    const when = new Date(Date.now() + 3600_000).toISOString();

    const res = await authedJson('POST', '/admin/api/launch/confirm', {
      draft_id: parent.id,
      when,
      variants: [
        { network: 'twitter', content: 'Texto adaptado para X', image_path: '/public/uploads/variante.png' },
        { network: 'linkedin_personal', content: 'Texto adaptado para LinkedIn' },
      ],
      email: {
        enabled: true,
        config_id: cfgId,
        subject: 'Asunto LW',
        subject_variants: '',
        audience: 'a@x.com',
        header_image: '/public/uploads/header.png',
      },
    });

    expect(res.status).toBe(200);
    const body = await res.json();

    // Variante con image_path: la publicación y el draft hijo la usan.
    const twResult = body.results.find((r: any) => r.destination === 'twitter');
    expect(twResult.success).toBe(true);
    const twPub = getPublicationById(twResult.publicationId)!;
    expect(twPub.image_path).toBe('/public/uploads/variante.png');
    const twChild = getDraftById(twPub.draft_id)!;
    expect(twChild.hero_image).toBe('/public/uploads/variante.png');

    // Variante sin image_path: hereda la imagen del padre y queda NULL.
    const liResult = body.results.find((r: any) => r.destination === 'linkedin_personal');
    expect(liResult.success).toBe(true);
    const liPub = getPublicationById(liResult.publicationId)!;
    expect(liPub.image_path).toBeNull();
    const liChild = getDraftById(liPub.draft_id)!;
    expect(liChild.hero_image).toBe('/public/uploads/padre.png');

    // Email: header_image persiste en la campaña.
    expect(body.email.success).toBe(true);
    const campaign = getEmailCampaignById(body.email.campaignId)!;
    expect(campaign.header_image).toBe('/public/uploads/header.png');
    expect(campaign.status).toBe('scheduled');
  });
});

/**
 * renderCampaignBody - Header visual de la campaña.
 */
describe('renderCampaignBody (header_image)', () => {
  it('inyecta el header al tope del HTML cuando existe', () => {
    const { html, text } = renderCampaignBody(
      { title: 'T', content: 'Cuerpo del email' },
      '/public/uploads/header.png'
    );
    expect(html.startsWith('<img')).toBe(true);
    // El src es URL absoluta servida por el panel (config.panelUrl + path).
    const expectedSrc = resolveCampaignHeaderImageUrl('/public/uploads/header.png');
    expect(expectedSrc.startsWith('http')).toBe(true);
    expect(html).toContain(`src="${expectedSrc}"`);
    expect(html).toContain('max-width:600px');
    expect(html).toContain('Cuerpo del email');
    // El texto plano se genera sin el header (la imagen no aporta texto).
    expect(text).not.toContain('<img');
  });

  it('respeta URLs absolutas sin anteponer el panel', () => {
    const { html } = renderCampaignBody(
      { title: 'T', content: 'Cuerpo' },
      'https://cdn.example.com/header.png'
    );
    expect(html).toContain('src="https://cdn.example.com/header.png"');
  });

  it('no inyecta nada cuando no hay header_image (o es null)', () => {
    const without = renderCampaignBody({ title: 'T', content: 'Cuerpo' });
    expect(without.html).not.toContain('<img');
    const withNull = renderCampaignBody({ title: 'T', content: 'Cuerpo' }, null);
    expect(withNull.html).not.toContain('<img');
  });
});

/**
 * getCalendarItems - Campañas de email agendadas en el calendario.
 */
describe('getCalendarItems (campañas de email)', () => {
  beforeEach(() => {
    db.exec('DELETE FROM email_campaigns');
    db.exec('DELETE FROM publications');
    db.exec('DELETE FROM drafts WHERE title LIKE \'LW %\'');
  });

  it('incluye campañas email agendadas como items channel=email', () => {
    const draft = createManualDraft({ title: 'LW cal email', content: 'Body', content_type: 'post', status: 'approved' });
    const cfgId = createTestConfig();
    const future = new Date(Date.now() + 3600_000).toISOString().slice(0, 19).replace('T', ' ');
    createEmailCampaign({
      draftId: draft.id,
      subject: 'LW Campaña calendario',
      audience: [{ email: 'a@x.com' }],
      providerId: cfgId,
      status: 'scheduled',
      scheduledAt: future,
    });

    const items = getCalendarItems();
    const emailItem = items.find(i => i.channel === 'email' && i.title === 'LW Campaña calendario');
    expect(emailItem).toBeTruthy();
    expect(emailItem?.type).toBe('scheduled');
    expect(emailItem?.status).toBe('pending');
    expect(emailItem?.item_kind).toBe('email');
  });

  it('no incluye campañas en otros estados ni sin agenda', () => {
    const draft = createManualDraft({ title: 'LW cal email estados', content: 'Body', content_type: 'post', status: 'approved' });
    const cfgId = createTestConfig();
    createEmailCampaign({
      draftId: draft.id,
      subject: 'LW Borrador sin agenda',
      audience: [{ email: 'a@x.com' }],
      providerId: cfgId,
      status: 'draft',
    });
    createEmailCampaign({
      draftId: draft.id,
      subject: 'LW Ya enviada',
      audience: [{ email: 'a@x.com' }],
      providerId: cfgId,
      status: 'sent',
      scheduledAt: '2026-01-01 09:00:00',
    });

    const items = getCalendarItems();
    expect(items.some(i => i.channel === 'email')).toBe(false);
  });
});

/**
 * GET /admin/wizards - La tarjeta del wizard unificado de Lanzar aparece en el
 * índice de Asistentes, como paso 16 (el último del orden sugerido).
 */
describe('GET /admin/wizards (tarjeta del wizard Lanzar)', () => {
  let session = '';

  beforeAll(async () => {
    const user = await createUser('lw-wizards-viewer', 'TestPass1234!!!', 'admin', undefined, true);
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP_SECRET, user.id);
    const created = await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as any);
    session = created.session;
  });

  it('incluye la tarjeta Lanzar con orden 16, después del wizard 15', async () => {
    const res = await app.fetch(new Request('http://localhost/admin/wizards', {
      headers: { Cookie: `session=${session}` },
    }));
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('data-hub-card="launch"');
    expect(html).toContain('href="/admin/launch"');
    expect(html).toContain('Lanzar campaña');
    expect(html).toContain('wizard-order">17<');
    const idx15 = html.indexOf('/admin/wizard/home-agentico');
    // El menú lateral también enlaza a /admin/launch; la posición relevante es
    // la de la TARJETA del wizard en el grid.
    const idxLaunch = html.indexOf('data-hub-card="launch"');
    expect(idx15).toBeGreaterThan(-1);
    expect(idxLaunch).toBeGreaterThan(idx15);
  });
});
