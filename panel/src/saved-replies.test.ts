/**
 * saved-replies.test.ts - Unit tests for saved reply CRUD operations.
 *
 * Verifies create, read, update, delete, and usage-counter behavior of the
 * saved-replies module against the local SQLite database. These reusable
 * message templates are consumed by the social-publishing pipeline.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeAll, beforeEach } from 'bun:test';
import { db } from './db';
import {
  createSavedReply,
  getSavedReplies,
  getSavedReplyById,
  updateSavedReply,
  deleteSavedReply,
  incrementSavedReplyUsage,
} from './db';

/**
 * beforeAll - Ensures required panel secrets are present for tests.
 *
 * Sets PANEL_ENCRYPTION_KEY and SESSION_SECRET to deterministic test values
 * whenever they are missing or too short, so downstream encryption and session
 * code does not fail during the test run.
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
 * describe - Validates saved-reply CRUD and usage counting.
 *
 * Each test creates rows through the public DB helpers and cleans the
 * saved_replies table before every case to avoid cross-test interference.
 */
describe('Saved replies CRUD', () => {
  /**
   * beforeEach - Truncates the saved_replies table.
   */
  beforeEach(() => {
    db.prepare('DELETE FROM saved_replies').run();
  });

  it('crea y recupera una respuesta guardada', () => {
    const reply = createSavedReply({
      name: 'Agradecimiento',
      network: 'all',
      content: 'Gracias {{first_name}} por tu mensaje.',
      placeholders: ['first_name'],
      tags: ['agradecimiento'],
      createdBy: 1,
    });

    expect(reply.name).toBe('Agradecimiento');
    expect(reply.network).toBe('all');
    expect(reply.content).toBe('Gracias {{first_name}} por tu mensaje.');
    expect(reply.usage_count).toBe(0);

    const found = getSavedReplyById(reply.id);
    expect(found).not.toBeUndefined();
    expect(found?.name).toBe('Agradecimiento');
  });

  it('lista respuestas filtradas por red incluyendo plantillas all', () => {
    createSavedReply({ name: 'Universal', network: 'all', content: 'Hola' });
    createSavedReply({ name: 'LinkedIn only', network: 'linkedin', content: 'Saludos' });
    createSavedReply({ name: 'Twitter only', network: 'twitter', content: 'Hey' });

    const linkedin = getSavedReplies({ network: 'linkedin' });
    expect(linkedin.length).toBe(2);
    expect(linkedin.some(r => r.name === 'Universal')).toBe(true);
    expect(linkedin.some(r => r.name === 'LinkedIn only')).toBe(true);
  });

  it('actualiza una respuesta guardada', () => {
    const reply = createSavedReply({ name: 'Original', network: 'all', content: 'Hola' });
    updateSavedReply(reply.id, { name: 'Actualizado', content: 'Hola {{name}}', placeholders: ['name'] });

    const updated = getSavedReplyById(reply.id);
    expect(updated?.name).toBe('Actualizado');
    expect(updated?.content).toBe('Hola {{name}}');
    expect(updated?.placeholders).toContain('name');
  });

  it('incrementa el contador de uso', () => {
    const reply = createSavedReply({ name: 'Usada', network: 'all', content: 'Hola' });
    incrementSavedReplyUsage(reply.id);
    incrementSavedReplyUsage(reply.id);

    const updated = getSavedReplyById(reply.id);
    expect(updated?.usage_count).toBe(2);
  });

  it('elimina una respuesta guardada', () => {
    const reply = createSavedReply({ name: 'Borrar', network: 'all', content: 'Hola' });
    deleteSavedReply(reply.id);

    const found = getSavedReplyById(reply.id);
    expect(found).toBeFalsy();
  });
});
