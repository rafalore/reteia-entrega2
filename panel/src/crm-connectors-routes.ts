/**
 * crm-connectors-routes.ts - Admin routes for HubSpot, Salesforce, and Slack connectors.
 *
 * Registers list, create, edit, delete, test, and OAuth-callback routes under
 * /admin/integrations/:connector. All remote calls are delegated to the skeleton
 * business logic in crm-connectors.ts, which does not perform real OAuth/API calls
 * while credentials are missing.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Hono } from 'hono';
import {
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
  updateSlackConnection,
  deleteSlackConnection,
} from './db';
import {
  testHubspotConnection,
  testSalesforceConnection,
  testSlackConnection,
  getHubspotOAuthUrl,
  getSalesforceOAuthUrl,
  getSlackOAuthUrl,
  handleHubspotOAuthCallback,
  handleSalesforceOAuthCallback,
  handleSlackOAuthCallback,
  type ConnectorType,
} from './crm-connectors';
import { audit } from './rbac';
import { crmConnectorsPage, crmConnectorFormPage } from './views';

type ConnectorMeta = {
  type: ConnectorType;
  label: string;
  plural: string;
  list: () => any[];
  getById: (id: number) => any | undefined;
  create: (fields: any) => any;
  update: (id: number, fields: any) => void;
  remove: (id: number) => void;
  test: (id: number) => Promise<{ success: boolean; error?: string }>;
  getOAuthUrl: (id: number, redirectUri: string) => { url: string; state: string };
  handleOAuthCallback: (id: number, code: string, state: string) => Promise<{ success: boolean; error?: string }>;
};

const CONNECTORS: Record<ConnectorType, ConnectorMeta> = {
  hubspot: {
    type: 'hubspot',
    label: 'HubSpot',
    plural: 'HubSpot',
    list: getAllHubspotConnections,
    getById: getHubspotConnectionById,
    create: createHubspotConnection,
    update: updateHubspotConnection,
    remove: deleteHubspotConnection,
    test: testHubspotConnection,
    getOAuthUrl: getHubspotOAuthUrl,
    handleOAuthCallback: handleHubspotOAuthCallback,
  },
  salesforce: {
    type: 'salesforce',
    label: 'Salesforce',
    plural: 'Salesforce',
    list: getAllSalesforceConnections,
    getById: getSalesforceConnectionById,
    create: createSalesforceConnection,
    update: updateSalesforceConnection,
    remove: deleteSalesforceConnection,
    test: testSalesforceConnection,
    getOAuthUrl: getSalesforceOAuthUrl,
    handleOAuthCallback: handleSalesforceOAuthCallback,
  },
  slack: {
    type: 'slack',
    label: 'Slack',
    plural: 'Slack',
    list: getAllSlackConnections,
    getById: getSlackConnectionById,
    create: createSlackConnection,
    update: updateSlackConnection,
    remove: deleteSlackConnection,
    test: testSlackConnection,
    getOAuthUrl: getSlackOAuthUrl,
    handleOAuthCallback: handleSlackOAuthCallback,
  },
};

function redirectWithMessage(c: any, path: string, message: string, isError = false) {
  return c.redirect(`${path}?message=${encodeURIComponent(message)}&error=${isError ? '1' : '0'}`);
}

function parseScopes(input: string): string {
  return input
    .split(/[,\s]+/)
    .map(s => s.trim())
    .filter(Boolean)
    .join(' ');
}

function basePath(type: ConnectorType): string {
  return `/admin/integrations/${type}`;
}

export function registerCrmConnectorRoutes(
  app: Hono,
  requireAuth: any,
  renderHtml: (c: any, html: string, status?: number) => Response,
) {
  for (const meta of Object.values(CONNECTORS)) {
    const path = basePath(meta.type);

    // List
    app.get(path, requireAuth(async (c: any, user: any) => {
      const message = c.req.query('message') || undefined;
      const isError = c.req.query('error') === '1';
      return renderHtml(c, crmConnectorsPage(user, meta.type, meta.list(), message, isError));
    }, 'crm.view'));

    // New form
    app.get(`${path}/new`, requireAuth(async (c: any, user: any) => {
      return renderHtml(c, crmConnectorFormPage(user, meta.type, undefined));
    }, 'crm.manage'));

    // Edit form
    app.get(`${path}/:id/edit`, requireAuth(async (c: any, user: any) => {
      const id = parseInt(c.req.param('id'));
      const conn = meta.getById(id);
      if (!conn) return c.redirect(path);
      return renderHtml(c, crmConnectorFormPage(user, meta.type, conn));
    }, 'crm.manage'));

    // OAuth callback (skeleton)
    app.get(`${path}/oauth/callback`, requireAuth(async (c: any, user: any) => {
      const code = String(c.req.query('code') || '');
      const state = String(c.req.query('state') || '');
      const id = parseInt(String(c.req.query('id') || '0'));
      const conn = id ? meta.getById(id) : undefined;
      if (!conn) {
        return redirectWithMessage(c, path, 'Conexión no encontrada.', true);
      }
      const result = await meta.handleOAuthCallback(id, code, state);
      audit(c, result.success ? 'connect' : 'connect_error', `${meta.type}_connection`, id, `${meta.label} OAuth callback (skeleton)`);
      return redirectWithMessage(
        c,
        path,
        result.success ? `Cuenta de ${meta.label} conectada (modo esqueleto).` : `Error OAuth: ${result.error}`,
        !result.success,
      );
    }, 'crm.manage'));

    // Create
    app.post(path, requireAuth(async (c: any, user: any) => {
      const body = await c.req.parseBody();
      const name = String(body.name || '').trim();
      const clientId = String(body.client_id || '').trim();
      const clientSecret = String(body.client_secret || '').trim();
      const redirectUri = String(body.redirect_uri || '').trim() || null;
      const scopes = parseScopes(String(body.scopes || ''));
      const enabled = body.enabled !== '0';

      if (!name || !clientId || !clientSecret) {
        return renderHtml(c, crmConnectorFormPage(user, meta.type, undefined, 'Nombre, Client ID y Client Secret son obligatorios.', true), 400);
      }

      const common = { name, clientId, clientSecret, redirectUri, scopes, enabled };
      let conn: ReturnType<typeof meta.create>;
      if (meta.type === 'hubspot') {
        conn = meta.create(common);
      } else if (meta.type === 'salesforce') {
        const instanceUrl = String(body.instance_url || '').trim() || null;
        const username = String(body.username || '').trim() || null;
        const loginUrl = String(body.login_url || '').trim() || undefined;
        conn = meta.create({ ...common, instanceUrl, username, loginUrl });
      } else {
        const appId = String(body.app_id || '').trim() || null;
        const teamId = String(body.team_id || '').trim() || null;
        const teamName = String(body.team_name || '').trim() || null;
        const channelId = String(body.channel_id || '').trim() || null;
        // CW-202: el formulario ya expone signing_secret; se cifra en db.ts.
        const signingSecret = String(body.signing_secret || '').trim() || null;
        conn = meta.create({ ...common, appId, teamId, teamName, channelId, signingSecret });
      }
      audit(c, 'create', `${meta.type}_connection`, conn.id, `${meta.label} connection ${name} creada`);
      return redirectWithMessage(c, path, `Conexión "${name}" creada.`);
    }, 'crm.manage'));

    // Update
    app.post(`${path}/:id`, requireAuth(async (c: any, user: any) => {
      const id = parseInt(c.req.param('id'));
      const existing = meta.getById(id);
      if (!existing) return c.redirect(path);

      const body = await c.req.parseBody();
      const name = String(body.name || '').trim();
      const clientId = String(body.client_id || '').trim();
      const clientSecret = String(body.client_secret || '').trim();
      const redirectUri = String(body.redirect_uri || '').trim() || null;
      const scopes = parseScopes(String(body.scopes || ''));
      const enabled = body.enabled !== '0';

      if (!name || !clientId) {
        return renderHtml(c, crmConnectorFormPage(user, meta.type, existing, 'Nombre y Client ID son obligatorios.', true), 400);
      }

      const common = { name, clientId, clientSecret: clientSecret || undefined, redirectUri, scopes, enabled };
      if (meta.type === 'hubspot') {
        meta.update(id, common);
      } else if (meta.type === 'salesforce') {
        const instanceUrl = String(body.instance_url || '').trim() || null;
        const username = String(body.username || '').trim() || null;
        const loginUrl = String(body.login_url || '').trim() || undefined;
        meta.update(id, { ...common, instanceUrl, username, loginUrl });
      } else {
        const appId = String(body.app_id || '').trim() || null;
        const teamId = String(body.team_id || '').trim() || null;
        const teamName = String(body.team_name || '').trim() || null;
        const channelId = String(body.channel_id || '').trim() || null;
        // CW-202: vacío = no cambiar (updateSlackConnection hace COALESCE).
        const signingSecret = String(body.signing_secret || '').trim() || undefined;
        meta.update(id, { ...common, appId, teamId, teamName, channelId, signingSecret });
      }
      audit(c, 'update', `${meta.type}_connection`, id, `${meta.label} connection ${name} actualizada`);
      return redirectWithMessage(c, path, `Conexión "${name}" actualizada.`);
    }, 'crm.manage'));

    // Delete
    app.post(`${path}/:id/delete`, requireAuth(async (c: any, user: any) => {
      const id = parseInt(c.req.param('id'));
      meta.remove(id);
      audit(c, 'delete', `${meta.type}_connection`, id, `${meta.label} connection eliminada`);
      return redirectWithMessage(c, path, 'Conexión eliminada.');
    }, 'crm.manage'));

    // Test
    app.post(`${path}/:id/test`, requireAuth(async (c: any, user: any) => {
      const id = parseInt(c.req.param('id'));
      const result = await meta.test(id);
      audit(c, result.success ? 'test' : 'test_error', `${meta.type}_connection`, id, result.success ? 'Test OK' : `Error: ${result.error}`);
      return redirectWithMessage(
        c,
        path,
        result.success ? `Conexión con ${meta.label} verificada (modo esqueleto).` : `Error de conexión: ${result.error}`,
        !result.success,
      );
    }, 'crm.manage'));
  }
}
