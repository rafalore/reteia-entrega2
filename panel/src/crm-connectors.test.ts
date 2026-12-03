/**
 * crm-connectors.test.ts - Unit tests for CRM connector skeleton
 *
 * Verifies that HubSpot, Salesforce, and Slack connection records can be
 * created, listed, updated, and deleted through the DB helpers, and that the
 * business-logic test/OAuth functions return safe skeleton results without
 * performing any real remote calls.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'bun:test';
import {
  db,
  getAllHubspotConnections,
  getHubspotConnectionById,
  createHubspotConnection,
  updateHubspotConnection,
  deleteHubspotConnection,
  getAllSalesforceConnections,
  getSalesforceConnectionById,
  createSalesforceConnection,
  updateSalesforceConnection,
  deleteSalesforceConnection,
  getAllSlackConnections,
  getSlackConnectionById,
  createSlackConnection,
  deleteSlackConnection,
} from './db';
import {
  testHubspotConnection,
  testSalesforceConnection,
  testSlackConnection,
  getHubspotOAuthUrl,
  handleHubspotOAuthCallback,
} from './crm-connectors';

let originalFetch: typeof fetch;
let fetchCallCount: number;

beforeAll(() => {
  originalFetch = globalThis.fetch;
});

beforeEach(() => {
  db.exec('DELETE FROM hubspot_connections');
  db.exec('DELETE FROM salesforce_connections');
  db.exec('DELETE FROM slack_connections');
  fetchCallCount = 0;
  // @ts-ignore
  globalThis.fetch = async (...args: any[]) => {
    fetchCallCount++;
    return { ok: false, status: 500, json: async () => ({}), text: async () => '' } as any;
  };
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('crm-connectors DB helpers', () => {
  it('creates and retrieves a HubSpot connection', () => {
    const conn = createHubspotConnection({
      name: 'HubSpot principal',
      clientId: 'hub-client',
      clientSecret: 'hub-secret',
      redirectUri: 'https://panel.test/admin/integrations/hubspot/oauth/callback',
    });
    expect(conn.id).toBeGreaterThan(0);
    expect(conn.client_secret_encrypted).toBeTruthy();

    const found = getHubspotConnectionById(conn.id);
    expect(found).toBeDefined();
    expect(found!.name).toBe('HubSpot principal');

    const all = getAllHubspotConnections();
    expect(all.length).toBe(1);
  });

  it('updates and deletes a Salesforce connection', () => {
    const conn = createSalesforceConnection({
      name: 'Salesforce principal',
      clientId: 'sf-client',
      clientSecret: 'sf-secret',
      instanceUrl: 'https://miempresa.my.salesforce.com',
      username: 'admin@miempresa.com',
    });

    updateSalesforceConnection(conn.id, { name: 'Salesforce actualizado', status: 'connected' });
    const updated = getSalesforceConnectionById(conn.id);
    expect(updated!.name).toBe('Salesforce actualizado');
    expect(updated!.status).toBe('connected');

    deleteSalesforceConnection(conn.id);
    expect(getSalesforceConnectionById(conn.id)).toBeFalsy();
  });

  it('creates a Slack connection with all fields', () => {
    const conn = createSlackConnection({
      name: 'Slack principal',
      clientId: 'slack-client',
      clientSecret: 'slack-secret',
      appId: 'A0000000000.000000000000',
      teamId: 'T00XXXXXX',
      teamName: 'Mi empresa',
      channelId: 'C00XXXXXX',
    });
    const found = getSlackConnectionById(conn.id);
    expect(found!.team_name).toBe('Mi empresa');
    expect(found!.client_secret_encrypted).toBeTruthy();

    const all = getAllSlackConnections();
    expect(all.length).toBe(1);
  });
});

describe('crm-connectors skeleton business logic', () => {
  it('testHubspotConnection returns skeleton success without calling the API', async () => {
    const conn = createHubspotConnection({ name: 'Test HubSpot', clientId: 'c', clientSecret: 's' });
    const result = await testHubspotConnection(conn.id);
    expect(result.success).toBe(true);
    expect(result.detail).toInclude('blocked');
    expect(fetchCallCount).toBe(0);

    const updated = getHubspotConnectionById(conn.id);
    expect(updated!.status).toBe('connected');
    expect(updated!.last_tested_at).toBeTruthy();
  });

  it('testSalesforceConnection fails when connection is disabled', async () => {
    const conn = createSalesforceConnection({ name: 'Test SF', clientId: 'c', clientSecret: 's', enabled: false });
    const result = await testSalesforceConnection(conn.id);
    expect(result.success).toBe(false);
    expect(result.error).toInclude('deshabilitada');
    expect(fetchCallCount).toBe(0);
  });

  it('testSlackConnection fails for missing connection', async () => {
    const result = await testSlackConnection(999999);
    expect(result.success).toBe(false);
    expect(result.error).toInclude('no encontrada');
    expect(fetchCallCount).toBe(0);
  });

  it('OAuth helpers return skeleton results without remote calls', async () => {
    const conn = createHubspotConnection({ name: 'OAuth HubSpot', clientId: 'c', clientSecret: 's' });
    const urlResult = getHubspotOAuthUrl(conn.id, 'https://panel.test/cb');
    expect(urlResult.url).toBe('https://panel.test/cb');
    expect(urlResult.state).toBeTruthy();

    const callbackResult = await handleHubspotOAuthCallback(conn.id, 'code', urlResult.state);
    expect(callbackResult.success).toBe(true);
    expect(fetchCallCount).toBe(0);
  });
});
