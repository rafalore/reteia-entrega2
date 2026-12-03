/**
 * workflows-api.test.ts - Tests for the agent workflow approval HTTP API.
 *
 * Validates that admins can approve or reject workflow steps via the REST
 * endpoints and that the workflow detail page renders enriched preview data.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'bun:test';
import { db, createCampaign } from '../db';
import { createUser, createSession, generateTOTPSecret } from '../auth';
import { runFullCampaignWorkflow } from './workflows';

/**
 * cleanupTestData - Remove workflow-related test rows.
 *
 * Deletes agent workflows, drafts linked to test campaigns, campaigns, and the
 * test admin user so each test starts from a clean state.
 */
const cleanupTestData = () => {
  db.exec('DELETE FROM agent_workflows');
  db.exec('DELETE FROM drafts WHERE campaign_id IS NOT NULL');
  db.exec('DELETE FROM campaigns');
  db.exec("DELETE FROM users WHERE username = 'wf-admin'");
};

let app: any;
let adminUser: Awaited<ReturnType<typeof createUser>>;
let sessionToken: string;
let csrfToken: string;

/**
 * beforeAll - Bootstrap the test HTTP server and seed required secrets.
 */
beforeAll(async () => {
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  app = (await import('../index')).app;
});

/**
 * beforeEach - Create a fresh admin session for every test.
 */
beforeEach(async () => {
  cleanupTestData();
  adminUser = await createUser('wf-admin', 'TestPass123!', 'admin');
  const secret = generateTOTPSecret('wf-admin');
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(secret.base32, adminUser.id);
  const session = await createSession(adminUser);
  sessionToken = session.session;
  csrfToken = session.csrf;
});

afterAll(() => {
  cleanupTestData();
});

/**
 * authRequest - Build an authenticated JSON request against the test app.
 * @param method - HTTP method.
 * @param path - URL path (without host).
 * @param body - Optional JSON-encoded request body.
 * @returns The Response returned by app.fetch().
 */
function authRequest(method: string, path: string, body?: BodyInit | null) {
  return app.fetch(new Request(`http://localhost${path}`, {
    method,
    headers: {
      Cookie: `session=${sessionToken}; csrf_token=${csrfToken}`,
      'x-csrf-token': csrfToken,
      'Content-Type': 'application/json',
    },
    body,
  }));
}

/**
 * Agent workflow approval API - Tests for workflow approve/reject endpoints.
 *
 * Covers step approval with a comment, step rejection with a comment, and
 * rendering the workflow detail page with draft preview content.
 */
describe('Agent workflow approval API', () => {
  /**
   * createWorkflow - Create a campaign and start its full agent workflow.
   * @returns Object containing the campaign and generated workflow id.
   */
  function createWorkflow() {
    const campaign = createCampaign({
      name: 'Workflow API campaign',
      description: 'Test',
      objective: 'Awareness',
      desiredPosts: 1,
    });
    const workflowId = runFullCampaignWorkflow(campaign.id, adminUser.id);
    return { campaign, workflowId };
  }

  it('aprueba un paso con comentario', async () => {
    const { workflowId } = createWorkflow();

    const res = await authRequest('POST', `/admin/api/agents/workflows/${workflowId}/approve`, JSON.stringify({ comment: 'Aprobado sin cambios' }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.currentStep).toBe('pending_approval_content');

    const workflow = db.prepare('SELECT * FROM agent_workflows WHERE id = ?').get(workflowId) as any;
    // Parse the serialized workflow steps to inspect approval metadata.
    const steps = JSON.parse(workflow.steps_json);
    expect(steps[0].status).toBe('approved');
    expect(steps[0].approved_by).toBe('wf-admin');
    expect(steps[0].result.comment).toBe('Aprobado sin cambios');
  });

  it('rechaza un paso con comentario', async () => {
    const { workflowId } = createWorkflow();

    const res = await authRequest('POST', `/admin/api/agents/workflows/${workflowId}/reject`, JSON.stringify({ comment: 'No alineado' }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.status).toBe('cancelled');

    const workflow = db.prepare('SELECT * FROM agent_workflows WHERE id = ?').get(workflowId) as any;
    // Parse the serialized workflow steps to inspect rejection metadata.
    const steps = JSON.parse(workflow.steps_json);
    expect(steps[0].status).toBe('rejected');
    expect(steps[0].result.comment).toBe('No alineado');
  });

  it('renderiza el detalle del workflow con preview enriquecido', async () => {
    const { campaign, workflowId } = createWorkflow();
    // Seed a draft linked to the campaign so the detail page has content to preview.
    db.prepare('INSERT INTO drafts (title, content, content_type, status, campaign_id, network, hero_image) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run('Draft aprobación', 'Contenido del post', 'post', 'pending', campaign.id, 'linkedin_personal', '/img/hero.jpg');

    const res = await authRequest('GET', `/admin/agents/workflows/${workflowId}`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Aprobación: strategy');
    expect(html).toContain('Draft aprobación');
    expect(html).toContain('/img/hero.jpg');
    expect(html).toContain('workflow-approve-btn');
    expect(html).toContain('workflow-reject-btn');
  });
});
