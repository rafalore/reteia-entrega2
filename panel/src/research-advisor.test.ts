/**
 * research-advisor.test.ts - Test suite for the AI research advisor module.
 *
 * Tests research request CRUD, LLM-driven report generation, JSON and
 * markdown action extraction, proposal approval, and idempotent deletion.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

// Test framework imports from Bun's built-in test runner.
import { describe, it, expect, beforeEach, beforeAll, afterAll, mock } from 'bun:test';
// Import the real LLM module so it can be restored after mocking.
import * as actualLlm from './llm';
// Copy now: the namespace has live bindings, so after a mock it would point at the stub.
const __realLlm = { ...actualLlm };

/**
 * beforeAll - Bootstrap the test environment with deterministic secrets.
 *
 * Ensures encryption and session secrets are present and meet the minimum
 * length expected by the panel before any database or LLM code runs.
 */
beforeAll(() => {
  // Fall back to a long test key when the real secret is missing or too short.
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  // Fall back to a long test session secret to satisfy session middleware.
  if (!process.env.SESSION_SECRET) {
    process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  }
});

// Mutable buffer that holds the next LLM response returned by the stub.
let llmResponse = '';

/**
 * mock.module('./llm') - Stub the LLM module for deterministic tests.
 *
 * Replaces generateContent and buildSystemPrompt with test doubles that
 * read from the mutable llmResponse buffer.
 */
mock.module('./llm', () => ({
  // Always succeed and return the current test payload as LLM text.
  generateContent: async () => ({ success: true, text: llmResponse }),
  // Pass the prompt through unchanged, or return a default Spanish test prompt.
  buildSystemPrompt: (content: string) => content || 'Sos un asistente de prueba.',
}));

/**
 * afterAll - Restore the real LLM module after the suite finishes.
 *
 * Removes the test double so subsequent test files use actual LLM behavior.
 */
afterAll(() => {
  mock.module('./llm', () => __realLlm);
});

// Database handle and research-advisor persistence helpers.
import { db } from './db';
import {
  createResearchRequest,
  getResearchRequest,
  listResearchRequests,
  updateResearchRequest,
  deleteResearchRequest,
  parseProposedActions,
  parseApprovedActions,
} from './db';
// Research advisor functions under test.
import { conductResearch, generateProposedActions, approveAction } from './research-advisor';

// Counter used to generate unique test usernames across calls.
let userCounter = 0;

/**
 * createTestUser - Create a disposable admin user in the test database.
 *
 * Uses a timestamp + counter suffix to avoid unique-constraint collisions
 * during parallel or repeated test runs.
 *
 * @returns The numeric user id assigned by SQLite.
 */
function createTestUser() {
  userCounter++;
  const result = db.prepare(`
    INSERT INTO users (username, password_hash, totp_secret, role)
    VALUES (?, ?, ?, 'admin')
  `).run(`testuser_${Date.now()}_${userCounter}`, 'hash', 'secret');
  return Number(result.lastInsertRowid);
}

/**
 * describe('AI Research Advisor') - End-to-end tests for the research advisor.
 *
 * Covers request creation, user-scoped listing, LLM-driven research,
 * action extraction/approval, and idempotent deletion.
 */
describe('AI Research Advisor', () => {
  /**
   * beforeEach - Reset state before every test.
   *
   * Removes research requests and test users, and clears the LLM stub
   * payload so each test starts from a known state.
   */
  beforeEach(() => {
    // Truncate the research_requests table.
    db.exec('DELETE FROM research_requests');
    // Remove any users created by createTestUser in previous tests.
    db.exec("DELETE FROM users WHERE username LIKE 'testuser_%'");
    // Reset the LLM stub response.
    llmResponse = '';
  });

  /**
   * it('createResearchRequest crea una investigación pendiente') - Verify request creation.
   *
   * Ensures createResearchRequest persists a pending research request
   * linked to the creating user.
   */
  it('createResearchRequest crea una investigación pendiente', () => {
    const userId = createTestUser();
    const request = createResearchRequest('Edge caching con Bun', 'Evaluar opciones de cache en panel', userId);

    expect(request.topic).toBe('Edge caching con Bun');
    expect(request.scope).toBe('Evaluar opciones de cache en panel');
    expect(request.status).toBe('pending');
    expect(request.created_by).toBe(userId);
  });

  /**
   * it('listResearchRequests filtra por usuario') - Verify user-scoped listing.
   *
   * Confirms that listResearchRequests only returns requests owned by
   * the queried user.
   */
  it('listResearchRequests filtra por usuario', () => {
    const userA = createTestUser();
    const userB = createTestUser();
    createResearchRequest('Tema A', '', userA);
    createResearchRequest('Tema B', '', userB);

    const listA = listResearchRequests(userA);
    expect(listA.length).toBe(1);
    expect(listA[0].topic).toBe('Tema A');
  });

  /**
   * it('conductResearch genera un informe y propuestas usando el LLM') - Full LLM workflow.
   *
   * Stubs a JSON LLM response and verifies that conductResearch marks the
   * request completed, stores the report, and parses proposed actions.
   */
  it('conductResearch genera un informe y propuestas usando el LLM', async () => {
    const userId = createTestUser();
    // Provide a well-formed JSON report as the LLM output.
    llmResponse = JSON.stringify({
      summary: 'El edge caching mejora la latencia del panel.',
      sources: [{ title: 'Bun Docs', url: 'https://bun.sh/docs', year: '2026', note: 'Referencia oficial' }],
      proposed_actions: [
        { title: 'Agregar cache en memoria', description: 'Implementar un cache TTL para endpoints de lectura.', priority: 'high', risk: 'low', files: ['src/cache.ts'] },
        { title: 'Invalidar cache al publicar', description: 'Limpiar entradas relevantes tras publicar contenido.', priority: 'medium', risk: 'medium' },
      ],
    });

    const request = createResearchRequest('Edge caching', '', userId);
    const updated = await conductResearch(request.id);

    expect(updated.status).toBe('completed');
    expect(updated.report).toContain('El edge caching mejora la latencia del panel.');
    const proposed = parseProposedActions(updated);
    expect(proposed.length).toBe(2);
    expect(proposed[0].priority).toBe('high');
    expect(proposed[0].files).toContain('src/cache.ts');
  });

  /**
   * it('conductResearch maneja respuesta no-JSON del LLM') - Verify non-JSON fallback.
   *
   * Ensures conductResearch completes gracefully when the LLM returns
   * plain text instead of parseable JSON.
   */
  it('conductResearch maneja respuesta no-JSON del LLM', async () => {
    const userId = createTestUser();
    // Simulate an LLM that returns plain markdown text.
    llmResponse = 'Respuesta en markdown sin bloque JSON.';

    const request = createResearchRequest('Tema fallido', '', userId);
    const updated = await conductResearch(request.id);

    expect(updated.status).toBe('completed');
    expect(updated.report).toContain('Respuesta en markdown sin bloque JSON.');
    expect(parseProposedActions(updated).length).toBe(0);
  });

  /**
   * it('generateProposedActions extrae acciones de un bloque JSON') - Parse JSON action blocks.
   *
   * Verifies that generateProposedActions extracts proposed actions from
   * a markdown report that contains a fenced JSON block.
   */
  it('generateProposedActions extrae acciones de un bloque JSON', () => {
    // Report with a fenced JSON array containing one proposed action.
    const report = `# Resumen\n\nTest.\n\n\`\`\`json\n[{"title":"Acción 1","description":"Desc","priority":"medium","risk":"low"}]\n\`\`\`\n`;
    const actions = generateProposedActions(report);
    expect(actions.length).toBe(1);
    expect(actions[0].title).toBe('Acción 1');
  });

  /**
   * it('approveAction marca una propuesta como aprobada sin ejecutar cambios') - Approve workflow.
   *
   * Confirms approveAction moves a proposal to the approved list, records
   * an approval timestamp, and rejects duplicate or out-of-range indices.
   */
  it('approveAction marca una propuesta como aprobada sin ejecutar cambios', () => {
    const userId = createTestUser();
    const request = createResearchRequest('Tema', '', userId);
    // Seed a completed request with two proposed actions.
    updateResearchRequest(request.id, {
      status: 'completed',
      proposedActions: [
        { title: 'Acción A', description: 'Desc A', priority: 'high', risk: 'low' },
        { title: 'Acción B', description: 'Desc B', priority: 'medium', risk: 'medium' },
      ],
    });

    const updated = approveAction(request.id, 0);
    const approved = parseApprovedActions(updated);
    expect(approved.length).toBe(1);
    expect(approved[0].title).toBe('Acción A');
    expect(approved[0].approved_at).toBeString();

    // Approving the same index twice must throw.
    expect(() => approveAction(request.id, 0)).toThrow('La propuesta ya fue aprobada');
    // An out-of-bounds index must throw.
    expect(() => approveAction(request.id, 99)).toThrow('Índice de propuesta inválido');
  });

  /**
   * it('deleteResearchRequest elimina una investigación') - Verify idempotent deletion.
   *
   * Ensures deleteResearchRequest removes the research request and that
   * subsequent lookups return null.
   */
  it('deleteResearchRequest elimina una investigación', () => {
    const userId = createTestUser();
    const request = createResearchRequest('Tema', '', userId);
    // Delete the request and confirm it can no longer be retrieved.
    deleteResearchRequest(request.id);
    expect(getResearchRequest(request.id)).toBeNull();
  });
});
