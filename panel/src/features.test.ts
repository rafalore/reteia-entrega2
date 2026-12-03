/**
 * features.test.ts - Tests for DB creation helpers without license limits.
 *
 * The license-server system was removed, so there are no plan limits anymore:
 * social accounts, users, publications, video renders and image generations
 * can be created without any cap. These tests pin that behavior.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach } from 'bun:test';
import {
  createLinkedInAccount,
  createPublication,
  createVideoJob,
  createImageGeneration,
  createManualDraft,
  db,
} from './db';
import { createUser } from './auth';

/**
 * Creation without limits - Ensures the DB layer never blocks creation.
 */
describe('Creation without license limits', () => {
  beforeEach(() => {
    // Clean tables that affect counts.
    db.prepare('DELETE FROM linkedin_accounts').run();
    db.prepare('DELETE FROM publications').run();
    db.prepare('DELETE FROM video_jobs').run();
    db.prepare('DELETE FROM image_generations').run();
    db.prepare('DELETE FROM users WHERE username LIKE ?').run('limit-test-%');
  });

  /**
   * allows creating as many social accounts as needed.
   */
  it('permite crear múltiples cuentas sociales sin tope', () => {
    createLinkedInAccount('First', 'personal', 'li-1', 'http://example.com', 'token', 'refresh', undefined, undefined, null, 'active', false);
    createLinkedInAccount('Second', 'personal', 'li-2', 'http://example.com', 'token', 'refresh', undefined, undefined, null, 'active', false);
    createLinkedInAccount('Third', 'personal', 'li-3', 'http://example.com', 'token', 'refresh', undefined, undefined, null, 'active', false);
  });

  /**
   * allows creating users without a team member cap.
   */
  it('permite crear usuarios sin tope de miembros', async () => {
    await createUser('limit-test-user-1', 'TestPass123!', 'editor', [], false);
    await createUser('limit-test-user-2', 'TestPass123!', 'editor', [], false);
  });

  /**
   * allows creating publications without a monthly post cap.
   */
  it('permite crear publicaciones sin tope mensual', () => {
    const draft = createManualDraft({ title: 'Test', content: 'Test', content_type: 'post' });
    createPublication({ draftId: draft.id, channel: 'linkedin_personal', status: 'pending' }, false);
    createPublication({ draftId: draft.id, channel: 'linkedin_personal', status: 'pending' }, false);
  });

  /**
   * allows creating video jobs without a monthly render cap.
   */
  it('permite crear video jobs sin tope mensual', async () => {
    const user = await createUser('limit-test-video', 'TestPass123!', 'editor', [], false);
    createVideoJob(user.id, { test: true }, 5, false);
    createVideoJob(user.id, { test: true }, 5, false);
  });

  /**
   * allows recording image generations without a monthly cap.
   */
  it('permite registrar generaciones de imágenes sin tope mensual', async () => {
    const user = await createUser('limit-test-image', 'TestPass123!', 'editor', [], false);
    createImageGeneration({ userId: user.id, prompt: 'test', resultPath: '/generated/test.png' }, false);
    createImageGeneration({ userId: user.id, prompt: 'test 2', resultPath: '/generated/test2.png' }, false);
  });
});
