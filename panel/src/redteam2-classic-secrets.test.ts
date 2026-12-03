/**
 * redteam2-classic-secrets.test.ts - RED TEAM audit, INVERTED after remediation.
 *
 * Secret disclosure (fixed): GET /admin/settings/llm?edit=<id> is now guarded
 * by requireOwner(..., 'llm.edit'), so a tenant admin gets 403 and the page —
 * which decrypts the stored API key server-side — is never rendered to them.
 * Independently, the settings form no longer echoes the key back: every
 * api_key input renders value="" with autocomplete="new-password" (write-only
 * field; blank = keep current), so the plaintext key cannot appear in page
 * source even for the owner.
 *
 * Expected result: the tenant admin's GET returns 403 and the response body
 * does not contain the key -> BLOCKED.
 */

import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { db, createLlmConfig, deleteLlmConfig } from './db';
import { createUser, createSession } from './auth';
import { resetRateLimits } from './security';

const TOTP = 'JBSWY3DPEHPK3PXP';
const RUN = Date.now();
const TENANT = `rt2s-${RUN}`;
const USER = `rt2s-user-${RUN}`;
const LEAKED_KEY = 'sk-redteam-LEAKED-LLM-KEY-0001';

let app: any;
let session = '', csrf = '';
let configId = 0;

describe('RED TEAM: LLM API key disclosure to tenant admin (remediated)', () => {
  beforeAll(async () => {
    process.env.PORT = '0';
    resetRateLimits();
    db.prepare('INSERT INTO tenants (id, name, slug) VALUES (?, ?, ?)').run(TENANT, TENANT, TENANT);
    const user = await createUser(USER, 'TestPass1234!!!', 'admin', undefined, true, TENANT);
    db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(TOTP, user.id);
    const s = await createSession(db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as any);
    session = s.session; csrf = s.csrf;
    app = (await import('./index')).app;

    // Owner's global LLM config (ollama + dead endpoint so the handler's
    // listOllamaModels call fails fast offline and the page still renders).
    const cfg = createLlmConfig('ollama', 'RT2 RedTeam Owner Config', 'llama3', 'http://127.0.0.1:1', LEAKED_KEY);
    configId = cfg.id;
  });

  afterAll(() => {
    deleteLlmConfig(configId);
    db.prepare('DELETE FROM users WHERE username = ?').run(USER);
    db.prepare('DELETE FROM tenants WHERE id = ?').run(TENANT);
  });

  it('BLOCKED: tenant admin gets 403 and the decrypted key is not in the body', async () => {
    const res = await app.fetch(new Request(`http://localhost/admin/settings/llm?edit=${configId}`, {
      headers: {
        Cookie: `session=${session}; csrf_token=${csrf}`,
        'x-csrf-token': csrf,
      },
    }));
    // requireOwner denies non-owner users before the handler decrypts anything.
    expect(res.status).toBe(403);
    const html = await res.text();
    expect(html).not.toContain(LEAKED_KEY);
    expect(html).not.toContain('name="api_key"');
  });
});
