/**
 * workflows.test.ts - Test suite for autonomous agent campaign workflows.
 *
 * Verifies the full campaign workflow lifecycle: creation, step approval,
 * rejection and completion. The suite runs against an in-memory SQLite
 * database and mocks the LLM module to keep tests deterministic and fast.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll, mock } from 'bun:test';
import * as actualLlm from '../llm';
// Copy now: the namespace has live bindings, so after a mock it would point at the stub.
const __realLlm = { ...actualLlm };

/**
 * beforeAll - Bootstrap deterministic test environment.
 *
 * Ensures required secrets are present with sufficient length before any
 * module that depends on them is evaluated. Uses fixed values so tests
 * remain reproducible across environments.
 */
beforeAll(() => {
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

/**
 * Mock the LLM module to avoid external API calls during tests.
 *
 * Replaces generateContent with a deterministic success response and
 * buildSystemPrompt with a simple passthrough so workflow logic can run
 * without network dependencies.
 */
mock.module('../llm', () => ({
  generateContent: async () => ({ success: true, text: 'Mocked agent response' }),
  buildSystemPrompt: (domain?: string) => domain || '',
}));

/**
 * afterAll - Restore the real LLM module after the suite finishes.
 *
 * Prevents the mock from leaking into other test suites that may be
 * executed in the same process.
 */
afterAll(() => {
  mock.module('../llm', () => __realLlm);
});

import { db, getAgentWorkflow, createCampaign } from '../db';
import { createUser, deleteUser } from '../auth';
import { runFullCampaignWorkflow, advanceWorkflow, rejectWorkflow } from './workflows';

/**
 * Agent workflows - Validate the autonomous campaign workflow lifecycle.
 *
 * Each test creates a fresh campaign and user, runs the workflow engine,
 * and asserts state transitions persisted to the in-memory database.
 */
describe('Agent workflows', () => {
  let userId: number;
  let campaignId: number;

  /**
   * beforeEach - Reset test state and create a fresh user and campaign.
   *
   * Cleans all tables touched by workflow tests so every case starts from a
   * known baseline, then inserts the admin user and campaign required by
   * runFullCampaignWorkflow.
   */
  beforeEach(async () => {
    db.exec('DELETE FROM agent_workflows');
    db.exec("DELETE FROM drafts WHERE campaign_id IS NOT NULL");
    db.exec('DELETE FROM campaigns');
    db.exec("DELETE FROM users WHERE username LIKE 'agent-workflow-%'");

    const user = await createUser('agent-workflow-test', 'TestPass123!', 'admin');
    userId = user.id;

    const campaign = createCampaign({
      name: 'Agent Workflow Campaign',
      description: 'Campaña para pruebas de workflow autónomo',
      objective: 'Awareness',
      desiredPosts: 3,
    });
    campaignId = campaign.id;
  });

  /**
   * afterEach - Remove rows created during the test.
   *
   * Keeps the in-memory database clean and avoids cross-test contamination
   * from campaigns, workflows or drafts created in individual cases.
   */
  afterEach(() => {
    db.exec('DELETE FROM agent_workflows');
    db.exec("DELETE FROM drafts WHERE campaign_id IS NOT NULL");
    db.exec('DELETE FROM campaigns');
    db.exec("DELETE FROM users WHERE username LIKE 'agent-workflow-%'");
  });

  /**
   * it - Verify workflow creation lands in pending_approval_strategy.
   *
   * Confirms runFullCampaignWorkflow returns a valid id, persists a workflow
   * with status running, and seeds the first strategy step as pending.
   */
  it('crea un workflow en pending_approval_strategy', () => {
    const workflowId = runFullCampaignWorkflow(campaignId, userId);
    expect(workflowId).toBeGreaterThan(0);

    const workflow = getAgentWorkflow(workflowId);
    expect(workflow).not.toBeUndefined();
    expect(workflow?.current_step).toBe('pending_approval_strategy');
    expect(workflow?.status).toBe('running');

    const steps = JSON.parse(workflow?.steps_json || '[]');
    expect(steps).toHaveLength(1);
    expect(steps[0].step).toBe('strategy');
    expect(steps[0].status).toBe('pending');
  });

  /**
   * it - Confirm approving strategy advances to pending_approval_content.
   *
   * Validates that advanceWorkflow records the approver, stores the payload,
   * marks the strategy step approved, and generates the next content step.
   */
  it('aprueba strategy y avanza a pending_approval_content', () => {
    const workflowId = runFullCampaignWorkflow(campaignId, userId);

    const advance = advanceWorkflow(workflowId, 'test-approver', { strategy: 'plan de contenido' });
    expect(advance.success).toBe(true);
    expect(advance.currentStep).toBe('pending_approval_content');

    const workflow = getAgentWorkflow(workflowId);
    expect(workflow?.current_step).toBe('pending_approval_content');
    expect(workflow?.status).toBe('running');

    const steps = JSON.parse(workflow?.steps_json || '[]');
    expect(steps).toHaveLength(2);
    expect(steps[0].step).toBe('strategy');
    expect(steps[0].status).toBe('approved');
    expect(steps[0].approved_by).toBe('test-approver');
    expect(steps[0].result).toEqual({ strategy: 'plan de contenido' });
    expect(steps[1].step).toBe('content');
    expect(steps[1].status).toBe('pending');
  });

  /**
   * it - Verify rejecting a workflow marks it as cancelled.
   *
   * Ensures rejectWorkflow transitions status to cancelled, leaves the
   * current step unchanged, and records the rejection with the rejector id.
   */
  it('rechaza un workflow y lo marca como cancelado', () => {
    const workflowId = runFullCampaignWorkflow(campaignId, userId);

    const reject = rejectWorkflow(workflowId, 'test-rejector', { reason: 'No alineado con la marca' });
    expect(reject.success).toBe(true);
    expect(reject.status).toBe('cancelled');

    const workflow = getAgentWorkflow(workflowId);
    expect(workflow?.status).toBe('cancelled');
    expect(workflow?.current_step).toBe('pending_approval_strategy');

    const steps = JSON.parse(workflow?.steps_json || '[]');
    expect(steps).toHaveLength(1);
    expect(steps[0].step).toBe('strategy');
    expect(steps[0].status).toBe('rejected');
    expect(steps[0].approved_by).toBe('test-rejector');
  });

  /**
   * it - Confirm the workflow completes after all steps are approved.
   *
   * Advances every workflow stage (strategy, content, media, community,
   * analyst, reporting) and asserts the final status becomes completed.
   */
  it('completa el workflow luego de aprobar todos los pasos', () => {
    const workflowId = runFullCampaignWorkflow(campaignId, userId);

    advanceWorkflow(workflowId, 'test-approver', { strategy: 'plan' });
    advanceWorkflow(workflowId, 'test-approver', { content: 'borrador' });
    advanceWorkflow(workflowId, 'test-approver', { media: 'imagen' });
    advanceWorkflow(workflowId, 'test-approver', { community: 'calendario' });
    advanceWorkflow(workflowId, 'test-approver', { analyst: 'métricas' });

    const beforeFinal = getAgentWorkflow(workflowId);
    expect(beforeFinal?.current_step).toBe('reporting');
    expect(beforeFinal?.status).toBe('running');

    const final = advanceWorkflow(workflowId, 'test-approver', { report: 'reporte final' });
    expect(final.success).toBe(true);
    expect(final.status).toBe('completed');

    const workflow = getAgentWorkflow(workflowId);
    expect(workflow?.status).toBe('completed');

    const steps = JSON.parse(workflow?.steps_json || '[]');
    const completedSteps = steps.filter((s: any) => s.status === 'approved');
    expect(completedSteps).toHaveLength(6);
  });
});
