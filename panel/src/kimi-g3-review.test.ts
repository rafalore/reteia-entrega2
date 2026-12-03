/**
 * kimi-g3-review.test.ts - Regression tests for the verified kimi review of
 * crm-connectors-routes.ts, email-routes.ts and extension-routes.ts.
 *
 * - Tenant isolation of CRM connections, email configs and extension API keys is
 *   enforced by the db.ts data layer (GNORM N35/N36/N39); these tests lock it in.
 * - email endpoint SSRF guard, draft test content, scheduled_at validation and the
 *   extension ZIP download headers are real fixes.
 */
import { describe, it, expect, beforeEach, afterEach, afterAll } from 'bun:test';
import { Hono } from 'hono';
import { existsSync, writeFileSync, unlinkSync } from 'fs';
import { resolve } from 'path';
import {
  db,
  createHubspotConnection,
  getAllHubspotConnections,
  getHubspotConnectionById,
  updateHubspotConnection,
  deleteHubspotConnection,
  createEmailConfig,
  getAllEmailConfigs,
  getEmailConfigById,
  deleteEmailConfig,
} from './db';
import { createApiKey, listApiKeys } from './api-keys';
import { runWithTenantScope } from './tenant-scope';
import { sendTestEmail } from './email-sender';
import { encryptSecret } from './crypto';
import { registerEmailRoutes } from './email-routes';
import { registerExtensionRoutes } from './extension-routes';

const A = 'g3-tenant-a';
const B = 'g3-tenant-b';
const asA = <T>(fn: () => T): T => runWithTenantScope(A, fn);
const asB = <T>(fn: () => T): T => runWithTenantScope(B, fn);

describe('kimi g3: tenant isolation (data layer, FALSE positives locked in)', () => {
  afterAll(() => {
    db.prepare('DELETE FROM hubspot_connections WHERE tenant_id IN (?, ?)').run(A, B);
    db.prepare('DELETE FROM email_configs WHERE tenant_id IN (?, ?)').run(A, B);
    db.prepare('DELETE FROM api_keys WHERE tenant_id IN (?, ?)').run(A, B);
  });

  it('CRM connections: list/get/update/delete never cross tenants', () => {
    const connA = asA(() => createHubspotConnection({ name: 'g3-A', clientId: 'cid-a', clientSecret: 's-a' } as any));
    asB(() => createHubspotConnection({ name: 'g3-B', clientId: 'cid-b', clientSecret: 's-b' } as any));
    const namesB = asB(() => getAllHubspotConnections().map((c) => c.name));
    expect(namesB).toContain('g3-B');
    expect(namesB).not.toContain('g3-A');
    expect(asB(() => getHubspotConnectionById(connA.id))).toBeFalsy();
    asB(() => updateHubspotConnection(connA.id, { name: 'pwned' } as any));
    asB(() => deleteHubspotConnection(connA.id));
    expect(asA(() => getHubspotConnectionById(connA.id))?.name).toBe('g3-A');
  });

  it('email configs: list/get/delete never cross tenants', () => {
    const cfgA = asA(() => createEmailConfig({ name: 'g3-mail-A', provider: 'brevo', apiKey: 'k', fromName: 'A', fromEmail: 'a@x.com', isDefault: false, enabled: true } as any));
    expect(asB(() => getAllEmailConfigs().some((c) => c.id === cfgA.id))).toBe(false);
    expect(asB(() => getEmailConfigById(cfgA.id))).toBeFalsy();
    asB(() => deleteEmailConfig(cfgA.id));
    expect(asA(() => getEmailConfigById(cfgA.id))?.name).toBe('g3-mail-A');
  });

  it('extension API keys: a tenant only lists its own keys', () => {
    const keyA = asA(() => createApiKey('g3-ext-A', ['extension:quick-post'], null as any));
    expect(asB(() => listApiKeys().some((k) => k.id === keyA.id))).toBe(false);
    expect(asA(() => listApiKeys().some((k) => k.id === keyA.id))).toBe(true);
  });
});

function cfg(endpoint: string | null) {
  return {
    id: 999999, name: 'T', provider: 'brevo', api_key_encrypted: encryptSecret('k'), endpoint,
    from_name: 'A', from_email: 'a@x.com', is_default: 0, enabled: 1, test_sent_at: null, created_at: '', updated_at: '',
  } as any;
}

describe('kimi g3: email-sender fixes', () => {
  const calls: any[] = [];
  const origFetch = globalThis.fetch;
  const origEnv = process.env.NODE_ENV;
  beforeEach(() => {
    calls.length = 0;
    // @ts-ignore deterministic fetch stub
    globalThis.fetch = async (...args: any[]) => { calls.push(args); return { ok: true, status: 200, json: async () => ({ messageId: 'x' }), text: async () => '' } as any; };
  });
  afterEach(() => { globalThis.fetch = origFetch; process.env.NODE_ENV = origEnv; });

  it('blocks a private/loopback custom endpoint (SSRF) without calling fetch', async () => {
    process.env.NODE_ENV = 'production';
    const r = await sendTestEmail(cfg('http://127.0.0.1:8080/internal'), 't@example.com');
    expect(r.success).toBe(false);
    expect(r.error).toContain('URL no permitida');
    expect(calls.length).toBe(0);
  });

  for (const status of [301, 302, 307, 308]) {
    it(`1013: custom endpoint send never follows a ${status} and treats it as an error`, async () => {
      // @ts-ignore stub: provider answers a redirect (e.g. to the metadata address)
      globalThis.fetch = async (...args: any[]) => { calls.push(args); return { ok: false, status, headers: new Headers({ location: 'http://169.254.169.254/latest/meta-data/' }), json: async () => ({}), text: async () => '' } as any; };
      const r = await sendTestEmail(cfg('https://mail-relay.example.com/v3/send'), 't@example.com');
      expect(r.success).toBe(false);
      expect(calls.length).toBe(1);
      expect(calls[0][1].redirect).toBe('manual');
    });
  }

  it('draft test sends the draft subject and html', async () => {
    const r = await sendTestEmail(cfg(null), 't@example.com', { subject: 'Draft subject', html: '<p>Draft body</p>' });
    expect(r.success).toBe(true);
    const payload = JSON.parse(calls[0][1].body);
    expect(payload.subject).toBe('Draft subject');
    expect(payload.htmlContent).toContain('Draft body');
  });
});

describe('kimi g3: route fixes', () => {
  const requireAuth = (h: any) => (c: any) => h(c, { id: 1, username: 'g3@example.com' });
  const renderHtml = (c: any, html: string, status = 200) => c.html(html, status);

  it('schedule without send_now rejects a missing/invalid scheduled_at (400, no campaign)', async () => {
    const app = new Hono();
    registerEmailRoutes(app as any, requireAuth, renderHtml, () => undefined);
    const draftId = Number(db.prepare("INSERT INTO drafts (title, content, content_type, status) VALUES ('g3', 'b', 'article', 'approved')").run().lastInsertRowid);
    const before = (db.prepare('SELECT COUNT(*) AS n FROM email_campaigns').get() as any).n;
    for (const scheduled of ['', 'not-a-date']) {
      const fd = new FormData();
      fd.set('audience', 'x@example.com');
      fd.set('scheduled_at', scheduled);
      const res = await app.request(`/admin/api/drafts/${draftId}/email/schedule`, { method: 'POST', body: fd });
      expect(res.status).toBe(400);
    }
    expect((db.prepare('SELECT COUNT(*) AS n FROM email_campaigns').get() as any).n).toBe(before);
    db.prepare('DELETE FROM drafts WHERE id = ?').run(draftId);
  });

  it('create email config rejects a private endpoint (SSRF) in production', async () => {
    const app = new Hono();
    registerEmailRoutes(app as any, requireAuth, renderHtml, () => undefined);
    const orig = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const fd = new FormData();
      for (const [k, v] of Object.entries({ name: 'g3-ssrf', provider: 'brevo', api_key: 'k', from_email: 'a@x.com', endpoint: 'http://169.254.169.254/latest' })) fd.set(k, v);
      const res = await app.request('/admin/email-configs', { method: 'POST', body: fd });
      expect(res.status).toBe(400);
      expect(db.prepare("SELECT COUNT(*) AS n FROM email_configs WHERE name = 'g3-ssrf'").get()).toEqual({ n: 0 });
    } finally {
      process.env.NODE_ENV = orig;
    }
  });

  it('extension ZIP download carries Content-Disposition and Content-Type', async () => {
    const zip = resolve(import.meta.dir, '../browser-extension.zip');
    const created = !existsSync(zip);
    if (created) writeFileSync(zip, 'PK');
    try {
      const app = new Hono();
      registerExtensionRoutes(app as any, requireAuth, renderHtml as any);
      const res = await app.request('/admin/extension/download');
      expect(res.status).toBe(200);
      expect(res.headers.get('content-disposition')).toBe('attachment; filename="browser-extension.zip"');
      expect(res.headers.get('content-type')).toBe('application/zip');
    } finally {
      if (created) unlinkSync(zip);
    }
  });
});
