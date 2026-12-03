/**
 * repurposing-integration.test.ts - Integration tests for the content repurposing workflow.
 *
 * This file exercises the admin repurposing endpoints that take a source draft,
 * generate network-specific variants through a mocked LLM, and let operators approve
 * or reject the generated output. Child drafts and their asset_relations records are
 * verified against the local SQLite database used by the Reteia panel.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach, afterAll, mock } from 'bun:test';
import * as actualLlm from './llm';
// Copy now: the namespace has live bindings, so after a mock it would point at the stub.
const __realLlm = { ...actualLlm };
import { db } from './db';
import { createUser, createSession, generateTOTPSecret } from './auth';

// GNORM CW9: these tests cover the ORIGINAL handler logic; the HITL gate in front of it has its own
// tests (src/cowork/legacy-gate.test.ts). COWORK_STRICT=0 lets the request reach the handler directly.
import { beforeAll as __cwBefore, afterAll as __cwAfter } from 'bun:test';
const __cwStrict = process.env.COWORK_STRICT;
__cwBefore(() => { process.env.COWORK_STRICT = '0'; });
__cwAfter(() => { if (__cwStrict === undefined) delete process.env.COWORK_STRICT; else process.env.COWORK_STRICT = __cwStrict; });

let app: any;
let adminUser: Awaited<ReturnType<typeof createUser>>;
let sessionToken: string;
let csrfToken: string;

/** Shared LLM response text injected by individual tests to control generated variants. */
let llmResponse = '';

/**
 * mock.module - Replace the LLM module with deterministic stubs for the test suite.
 *
 * `generateContent` returns `llmResponse` so tests can supply canned variants.
 * `buildSystemPrompt` and `analyzeImageForEditing` provide safe defaults for any
 * code paths that call them.
 */
mock.module('./llm', () => ({
  generateContent: async () => ({ success: true, text: llmResponse }),
  buildSystemPrompt: (content: string) => content || 'Sos un asistente de prueba.',
  analyzeImageForEditing: async () => ({ success: true, text: 'Imagen de prueba analizada.', provider: 'test', model: 'test' }),
}));

/**
 * afterAll - Restore the real LLM module after all repurposing tests complete.
 */
afterAll(() => {
  mock.module('./llm', () => __realLlm);
});

/**
 * beforeAll - Configure the test environment and import the Hono app instance.
 *
 * Runs once before the suite. Sets a random port, forces `NODE_ENV=test`, and
 * ensures the session and encryption secrets meet minimum length requirements
 * so session creation and encryption helpers do not fail.
 */
beforeAll(async () => {
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET = 'test-session-secret-32chars-long!!';
  if (!process.env.PANEL_ENCRYPTION_KEY || process.env.PANEL_ENCRYPTION_KEY.length < 16) {
    process.env.PANEL_ENCRYPTION_KEY = 'test-encryption-key-32chars-long!!';
  }
  // Import the app only after environment variables are in place.
  app = (await import('./index')).app;
});

/**
 * cleanupTestData - Remove rows created by repurposing tests.
 *
 * Deletes draft-to-draft relations, repurposed drafts, and the admin test user
 * so each test starts from a clean database state.
 */
function cleanupTestData() {
  db.exec("DELETE FROM asset_relations WHERE source_type = 'draft' AND target_type = 'draft'");
  db.exec("DELETE FROM drafts WHERE title LIKE 'repurpose-%' OR title LIKE 'Test repurposing%' OR title LIKE 'LinkedIn variant'");
  db.exec("DELETE FROM users WHERE username LIKE 'repurpose-%'");
}

/**
 * beforeEach - Reset the database and create an authenticated admin session.
 *
 * Cleans leftover data, creates a fresh admin user, binds a TOTP secret, and
 * stores the session and CSRF tokens needed by `authRequest`.
 */
beforeEach(async () => {
  cleanupTestData();
  adminUser = await createUser('repurpose-admin', 'TestPass123!', 'admin');
  const secret = generateTOTPSecret('repurpose-admin');
  // Persist the TOTP secret so session creation treats the user as fully enrolled.
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(secret.base32, adminUser.id);
  const session = await createSession(adminUser);
  sessionToken = session.session;
  csrfToken = session.csrf;
});

/**
 * afterAll - Final cleanup of test rows once the suite finishes.
 */
afterAll(() => {
  cleanupTestData();
});

/**
 * authRequest - Build an authenticated Request object for the Hono app.
 * @param method - HTTP method (e.g., 'GET', 'POST').
 * @param path - URL path appended to `http://localhost`.
 * @param body - Optional request body for POST/PATCH requests.
 * @returns A `Request` carrying the session cookie and CSRF token headers.
 */
function authRequest(method: string, path: string, body?: BodyInit | null) {
  return new Request(`http://localhost${path}`, {
    method,
    headers: {
      Cookie: `session=${sessionToken}; csrf_token=${csrfToken}`,
      'x-csrf-token': csrfToken,
    },
    body,
  });
}

/**
 * createDraft - Insert a test draft into the database and return its id.
 * @param title - Draft title used by assertions.
 * @param content - Draft body content; defaults to Spanish test text.
 * @param contentType - Either 'post' or 'article'; defaults to 'article'.
 * @returns The numeric id of the newly inserted draft.
 */
function createDraft(title: string, content = 'Contenido de prueba para repurposing.', contentType: 'post' | 'article' = 'article') {
  return Number(
    db
      .prepare('INSERT INTO drafts (title, content, content_type, status, category, country) VALUES (?, ?, ?, ?, ?, ?)')
      .run(title, content, contentType, 'pending', 'ia', 'ar').lastInsertRowid,
  );
}

/**
 * Repurposing integration - End-to-end tests for the repurposing wizard.
 *
 * Covers rendering the repurposing form, generating network variants through
 * the mocked LLM, approving a variant into a child draft linked by
 * `asset_relations`, validating empty content rejection, and discarding variants.
 */
describe('Repurposing integration', () => {
  it('GET /admin/review/:id/repurpose muestra el formulario con el borrador fuente', async () => {
    const draftId = createDraft('repurpose-source-1');
    const res = await app.fetch(authRequest('GET', `/admin/review/${draftId}/repurpose`));
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('Reutilizar');
    expect(text).toContain('Borrador fuente');
    expect(text).toContain('repurpose-source-1');
    expect(text).toContain('Redes objetivo');
    expect(text).toContain('Generar variantes');
  });

  it('POST /admin/review/:id/repurpose/generate genera variantes y muestra score por red', async () => {
    const draftId = createDraft('Test repurposing source');
    llmResponse = JSON.stringify([
      {
        network: 'linkedin_personal',
        angle: 'Profesional',
        title: 'LinkedIn variant',
        content: 'Descubrí las claves para escalar tu operación. #Productividad #Negocios',
      },
      {
        network: 'twitter',
        angle: 'Conciso',
        title: 'X variant',
        content: '3 claves para escalar tu operación sin perder calidad. 🧵',
      },
    ]);

    const res = await app.fetch(
      authRequest(
        'POST',
        `/admin/review/${draftId}/repurpose/generate`,
        new URLSearchParams({ networks: 'linkedin_personal,twitter', tone: 'professional', length: 'medium' }),
      ),
    );

    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('Variantes generadas');
    expect(text).toContain('LinkedIn');
    expect(text).toContain('X / Twitter');
    expect(text).toContain('LinkedIn variant');
    expect(text).toContain('Descubrí las claves para escalar tu operación');
    expect(text).toMatch(/\d+\/100/);
  });

  it('POST /admin/review/:id/repurpose/approve crea un borrador hijo vinculado por asset_relations', async () => {
    const draftId = createDraft('repurpose-source-approve');
    const approveBody = new URLSearchParams({
      title: 'LinkedIn variant',
      content: 'Contenido aprobado para LinkedIn. #Productividad',
      network: 'linkedin_personal',
      angle: 'Profesional',
    });

    const res = await app.fetch(authRequest('POST', `/admin/review/${draftId}/repurpose/approve`, approveBody));
    expect(res.status).toBe(302);
    const location = res.headers.get('location') || '';
    expect(location).toContain('/admin/review/');
    expect(location).toContain('error=0');

    // Verify the approved variant became a child draft with the expected network and content.
    const child = db.prepare('SELECT * FROM drafts WHERE title = ?').get('LinkedIn variant') as { id: number; network: string; content: string } | undefined;
    expect(child).toBeDefined();
    expect(child!.network).toBe('linkedin_personal');
    expect(child!.content).toContain('Contenido aprobado para LinkedIn');

    // Verify the source-to-child relationship was recorded in asset_relations.
    const relation = db
      .prepare('SELECT * FROM asset_relations WHERE source_type = ? AND source_id = ? AND target_type = ? AND target_id = ? AND relation_type = ?')
      .get('draft', draftId, 'draft', child!.id, 'repurposed_from') as { id: number } | undefined;
    expect(relation).toBeDefined();
  });

  it('POST /admin/review/:id/repurpose/approve rechaza contenido vacío', async () => {
    const draftId = createDraft('repurpose-source-empty');
    const approveBody = new URLSearchParams({
      title: 'Empty variant',
      content: '   ',
      network: 'twitter',
      angle: 'Conciso',
    });

    const res = await app.fetch(authRequest('POST', `/admin/review/${draftId}/repurpose/approve`, approveBody));
    expect(res.status).toBe(302);
    const location = res.headers.get('location') || '';
    expect(location).toContain('error=1');
  });

  it('POST /admin/review/:id/repurpose/reject redirige al wizard sin crear borrador', async () => {
    const draftId = createDraft('repurpose-source-reject');
    const res = await app.fetch(authRequest('POST', `/admin/review/${draftId}/repurpose/reject`));
    expect(res.status).toBe(302);
    const location = res.headers.get('location') || '';
    expect(location).toContain(`/admin/review/${draftId}/repurpose`);
  });

  it('POST /admin/api/repurpose/preview devuelve borradores y scores en JSON', async () => {
    llmResponse = JSON.stringify([
      {
        network: 'linkedin_personal',
        angle: 'Profesional',
        title: 'LinkedIn API variant',
        content: 'Descubrí las claves para escalar tu operación. #Productividad #Negocios',
      },
    ]);

    const res = await app.fetch(
      authRequest(
        'POST',
        '/admin/api/repurpose/preview',
        JSON.stringify({ type: 'text', text: 'Contenido fuente', networks: ['linkedin_personal'], tone: 'professional', length: 'medium' }),
      ),
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.drafts).toBeDefined();
    expect(data.drafts.length).toBeGreaterThan(0);
    expect(data.scores).toBeDefined();
    expect(typeof data.scores[0]).toBe('number');
  });

  it('POST /admin/api/repurpose/save vincula borradores hijos vía asset_relations cuando hay fuente', async () => {
    const draftId = createDraft('repurpose-api-source');
    const saveBody = JSON.stringify({
      sourceType: 'draft',
      sourceId: draftId,
      drafts: [
        { title: 'API child 1', content: 'Contenido hijo 1 #Productividad', network: 'linkedin_personal', angle: 'Profesional' },
      ],
    });

    const res = await app.fetch(authRequest('POST', '/admin/api/repurpose/save', saveBody));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.saved).toBe(1);
    expect(data.childIds).toBeDefined();
    expect(data.childIds.length).toBe(1);

    const childId = data.childIds[0];
    const relation = db
      .prepare('SELECT * FROM asset_relations WHERE source_type = ? AND source_id = ? AND target_type = ? AND target_id = ? AND relation_type = ?')
      .get('draft', draftId, 'draft', childId, 'repurposed_from') as { id: number } | undefined;
    expect(relation).toBeDefined();
  });

  it('POST /admin/api/repurpose/save guarda borradores sin asset_relations cuando no hay fuente', async () => {
    const saveBody = JSON.stringify({
      drafts: [{ title: 'Orphan variant', content: 'Contenido sin fuente #Negocios', network: 'twitter' }],
    });

    const res = await app.fetch(authRequest('POST', '/admin/api/repurpose/save', saveBody));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.saved).toBe(1);
    expect(data.childIds).toBeDefined();

    const relation = db
      .prepare('SELECT * FROM asset_relations WHERE target_type = ? AND target_id = ?')
      .get('draft', data.childIds[0]) as { id: number } | undefined;
    expect(relation).toBeFalsy();
  });
});
