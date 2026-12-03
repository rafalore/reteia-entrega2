/**
 * redteam2-classic-webhooks.test.ts - RED TEAM audit, INVERTED after remediation.
 *
 * Inbound automation webhooks (public route POST /api/webhooks/:provider):
 *
 *  (a) FAIL-OPEN (fixed): an integration without signing_secret now FAILS
 *      CLOSED — the forged unsigned body is rejected with 400 {ok:false} and
 *      never processed. (Legacy opt-out only via WEBHOOK_LEGACY_UNSIGNED_TS=1.)
 *  (b) REPLAY (fixed): the HMAC now covers `${timestamp}.${rawBody}`, so a
 *      captured signature cannot be replayed with a fresh timestamp (the
 *      signature no longer verifies). And the exact (signature, timestamp)
 *      pair is remembered for 24h, so even an identical retry of the same
 *      delivery is flagged duplicated:true and not processed again — even
 *      when the body carries no id/event_id.
 *
 * Expected result: (a) unsigned rejected -> BLOCKED; (b) replay flagged
 * duplicated and re-signed-with-new-timestamp rejected -> BLOCKED.
 */

import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { db, createWebhookIntegration, deleteWebhookIntegration } from './db';
import { signAutomationBody } from './automation-webhooks';
import { resetWebhookDedupe } from './webhook-dedupe';

const RUN = Date.now();
const SECRET = 'rt2-webhook-secret';
const PROVIDER = 'custom';

let app: any;
let integrationOpen = 0;
let integrationSigned = 0;

function postWebhook(body: string, headers: Record<string, string>) {
  return app.fetch(new Request(`http://localhost/api/webhooks/${PROVIDER}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body,
  }));
}

function successLogCount(integrationId: number): number {
  const row = db.prepare(
    "SELECT COUNT(*) AS n FROM webhook_logs WHERE integration_id = ? AND direction = 'inbound' AND status = 'success'"
  ).get(integrationId) as { n: number };
  return row.n;
}

describe('RED TEAM: inbound webhooks fail-open + replay (remediated)', () => {
  beforeAll(async () => {
    process.env.PORT = '0';
    app = (await import('./index')).app;
    // Only one integration per provider is matched (most recent); create and
    // destroy them sequentially to isolate the two scenarios.
  });

  afterAll(() => {
    db.prepare('DELETE FROM webhook_logs WHERE integration_id IN (?, ?)').run(integrationOpen, integrationSigned);
  });

  it('BLOCKED: unsigned forged body rejected when integration has no signing secret', async () => {
    resetWebhookDedupe();
    const integration = createWebhookIntegration({
      name: `rt2-open-${RUN}`,
      provider: PROVIDER,
      direction: 'inbound',
      signingSecret: undefined,
      events: ['lead.created'],
    });
    integrationOpen = integration.id;

    const body = JSON.stringify({ event: 'lead.created', evil: true, marker: `rt2-open-${RUN}` });
    const res = await postWebhook(body, {});
    // Fail closed: no secret = no verification possible = rejected.
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.ok).toBe(false);
    expect(json.verified).not.toBe(true);
    expect(successLogCount(integration.id)).toBe(0);

    deleteWebhookIntegration(integration.id);
  });

  it('control: same unsigned body rejected once a signing secret exists', async () => {
    resetWebhookDedupe();
    const integration = createWebhookIntegration({
      name: `rt2-signed-${RUN}`,
      provider: PROVIDER,
      direction: 'inbound',
      signingSecret: SECRET,
      events: ['lead.created'],
    });
    integrationSigned = integration.id;

    const body = JSON.stringify({ event: 'lead.created', marker: `rt2-signed-${RUN}` });
    const res = await postWebhook(body, {});
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.ok).toBe(false);
  });

  it('BLOCKED: captured signed body cannot be replayed (timestamp signed + (sig, ts) dedupe)', async () => {
    resetWebhookDedupe();
    // No id/event_id in the body -> the 24h id-based dedupe key never engages;
    // only the (signature, timestamp) anti-replay pair protects this delivery.
    const body = JSON.stringify({ event: 'lead.created', replayable: true, marker: `rt2-replay-${RUN}` });

    const t1 = String(Math.floor(Date.now() / 1000));
    // The HMAC now covers `${timestamp}.${body}`.
    const signature = signAutomationBody(SECRET, `${t1}.${body}`);

    const first = await postWebhook(body, {
      'x-webhook-signature': signature,
      'x-webhook-timestamp': t1,
    });
    expect(first.status).toBe(200);
    const firstJson = await first.json();
    expect(firstJson.verified).toBe(true);
    expect(firstJson.duplicated).toBeUndefined();
    expect(successLogCount(integrationSigned)).toBe(1);

    // Exact retry of the same delivery: same body, same signature, same
    // timestamp -> flagged duplicated and NOT processed again.
    const second = await postWebhook(body, {
      'x-webhook-signature': signature,
      'x-webhook-timestamp': t1,
    });
    expect(second.status).toBe(200);
    const secondJson = await second.json();
    expect(secondJson.verified).toBe(true);
    expect(secondJson.duplicated).toBe(true);
    expect(successLogCount(integrationSigned)).toBe(1);

    // Classic replay with a fresh timestamp: the captured signature no longer
    // verifies because the timestamp is part of the signed payload.
    const t2 = String(Math.floor(Date.now() / 1000) + 30);
    const third = await postWebhook(body, {
      'x-webhook-signature': signature,
      'x-webhook-timestamp': t2,
    });
    expect(third.status).toBe(400);
    const thirdJson = await third.json();
    expect(thirdJson.ok).toBe(false);
    expect(thirdJson.verified).not.toBe(true);
    expect(successLogCount(integrationSigned)).toBe(1);

    deleteWebhookIntegration(integrationSigned);
  });
});
