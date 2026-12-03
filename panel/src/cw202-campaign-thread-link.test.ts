/*
 * cw202-campaign-thread-link.test.ts - Regresión CW-202: acción "Generar hilo"
 * en el detalle de campaña.
 *
 * Antes del fix, la generación de hilos solo se podía disparar desde el centro
 * omnicanal sin campaña vinculada (generateCampaignThread con campaña anónima)
 * y el detalle de campaña no tenía acceso a esa acción. Cubre:
 *   - GET /admin/campaigns/:id ofrece el acceso "Generar hilo" al omnicanal con
 *     la campaña preseleccionada.
 *   - GET /admin/omni?tab=crear&campaign=<id> muestra la campaña vinculada y
 *     la envía como campaign_id oculto.
 *   - POST /admin/omni/generate con is_thread + campaign_id genera el hilo y
 *     deja los drafts vinculados a la campaña (campaign_id + campaign_order).
 *   - Scope de tenant: una campaña de otro tenant se ignora (hilo sin vínculo).
 *
 * Corre sobre la DB de test aislada por worker (test-setup.ts), con sesión y
 * CSRF reales, y el LLM mockeado a nivel de módulo (sin APIs externas).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect, beforeAll, afterAll, mock } from 'bun:test';
import * as actualLlm from './llm';
// Copy now: the namespace has live bindings, so after a mock it would point at the stub.
const __realLlm = { ...actualLlm };
import { createUser, createSession } from './auth';
import { db, createCampaign } from './db';
import { app } from './index';

const TENANT = 'cw202-thread';
const TENANT_B = 'cw202-thread-b';
const TOTP_SECRET = 'JBSWY3DPEHPK3PXP';

// === Mock del LLM: respuesta determinística para los posts del hilo ===

let llmCalls = 0;

mock.module('./llm', () => ({
  ...actualLlm,
  generateContent: async (opts: any) => {
    llmCalls++;
    return { success: true, text: `Post de hilo CW202 parte ${llmCalls}: gancho, desarrollo y cierre.` };
  },
}));

afterAll(() => {
  mock.module('./llm', () => __realLlm);
});

describe('CW-202: Generar hilo desde el detalle de campaña', () => {
  let session = '';
  let csrf = '';
  let campaignId = 0;
  let foreignCampaignId = 0;

  function authedGet(path: string) {
    return app.fetch(new Request(`http://localhost${path}`, {
      headers: { Cookie: `session=${session}` },
    }));
  }

  function authedPost(path: string, fields: Array<[string, string]>) {
    const fd = new FormData();
    for (const [k, v] of fields) fd.append(k, v);
    return app.fetch(new Request(`http://localhost${path}`, {
      method: 'POST',
      headers: {
        Cookie: `session=${session}; csrf_token=${csrf}`,
        'x-csrf-token': csrf,
      },
      body: fd,
    }));
  }

  beforeAll(async () => {
    db.prepare("INSERT INTO tenants (id, name, slug) VALUES (?, 'CW202 Thread', ?) ON CONFLICT(id) DO NOTHING").run(TENANT, TENANT);
    db.prepare("INSERT INTO tenants (id, name, slug) VALUES (?, 'CW202 Thread B', ?) ON CONFLICT(id) DO NOTHING").run(TENANT_B, TENANT_B);

    const user = await createUser('cw202-thread-user', 'TestPass1234!!!', 'admin', undefined, true, TENANT);
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP_SECRET, user.id);
    const created = await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as any);
    session = created.session;
    csrf = created.csrf;

    // Canal x activo para el tenant: sin cuenta activa el hilo no se genera.
    db.prepare(`
      INSERT INTO twitter_accounts (name, username, access_token, status, tenant_id)
      VALUES ('CW202 X', 'cw202x', 'x', 'active', ?)
    `).run(TENANT);

    const campaign = createCampaign({
      name: 'Campaña CW202 hilo',
      description: 'Campaña de prueba para el hilo CW202',
      targetAudience: 'Dueños de PyMEs',
      keywords: 'conectividad',
      desiredPosts: 5,
      status: 'active',
      tenantId: TENANT,
    });
    campaignId = campaign.id;

    const foreign = createCampaign({
      name: 'Campaña ajena CW202',
      description: 'Campaña de otro tenant',
      desiredPosts: 5,
      status: 'active',
      tenantId: TENANT_B,
    });
    foreignCampaignId = foreign.id;
  });

  afterAll(() => {
    db.prepare("DELETE FROM drafts WHERE campaign_id IN (?, ?) OR (title LIKE '[Hilo %CW202%' AND campaign_id IS NULL)").run(campaignId, foreignCampaignId);
    db.prepare('DELETE FROM campaigns WHERE id IN (?, ?)').run(campaignId, foreignCampaignId);
    db.prepare("DELETE FROM twitter_accounts WHERE name = 'CW202 X'").run();
  });

  it('el detalle de campaña ofrece "Generar hilo" con la campaña preseleccionada', async () => {
    const res = await authedGet(`/admin/campaigns/${campaignId}`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Generar hilo');
    expect(html).toContain(`/admin/omni?tab=crear&campaign=${campaignId}`);
  });

  it('el tab Crear del omnicanal muestra la campaña vinculada y la manda oculta', async () => {
    const res = await authedGet(`/admin/omni?tab=crear&campaign=${campaignId}`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Campaña vinculada');
    expect(html).toContain('Campaña CW202 hilo');
    expect(html).toContain(`name="campaign_id" value="${campaignId}"`);
  });

  it('POST /admin/omni/generate con is_thread genera el hilo vinculado a la campaña', async () => {
    llmCalls = 0;
    const res = await authedPost('/admin/omni/generate', [
      ['brief', 'Hilo CW202 sobre monitoreo de redes para PyMEs'],
      ['campaign_id', String(campaignId)],
      ['is_thread', '1'],
      ['thread_count', '3'],
      ['channels_present', '1'],
      ['ch_x', '1'],
      ['gen_text', '1'],
      ['goal', 'notoriedad'],
      ['tone', 'professional'],
    ]);
    expect(res.status).toBe(302);
    const location = res.headers.get('location') || '';
    expect(location).toContain('/admin/review');

    const drafts = db.prepare('SELECT * FROM drafts WHERE campaign_id = ? ORDER BY campaign_order').all(campaignId) as any[];
    expect(drafts.length).toBe(3);
    expect(drafts.map((d) => d.campaign_order)).toEqual([1, 2, 3]);
    for (const d of drafts) {
      expect(d.is_thread_post).toBe(1);
      expect(d.status).toBe('pending');
    }
  });

  it('una campaña de otro tenant se ignora: el hilo queda sin vínculo', async () => {
    llmCalls = 0;
    const res = await authedPost('/admin/omni/generate', [
      ['brief', 'Hilo CW202 sin campaña válida del lado del servidor'],
      ['campaign_id', String(foreignCampaignId)],
      ['is_thread', '1'],
      ['thread_count', '3'],
      ['channels_present', '1'],
      ['ch_x', '1'],
      ['gen_text', '1'],
    ]);
    expect(res.status).toBe(302);
    // La campaña ajena se ignora y el hilo se genera igual, pero sin vínculo.
    const linked = db.prepare('SELECT COUNT(*) AS n FROM drafts WHERE campaign_id = ?').get(foreignCampaignId) as any;
    expect(linked.n).toBe(0);
    expect(llmCalls).toBe(3);
  });
});
