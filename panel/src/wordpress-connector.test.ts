/**
 * wordpress-connector.test.ts - Unit tests for WordPress publishing integration
 *
 * Exercises the publishToWordPress and testWordPressConnection functions against
 * a mocked global fetch, verifying successful post creation, error handling,
 * missing/disabled site checks, and mapping of draft categories/tags to WordPress
 * REST API payloads.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'bun:test';
import { db, createWordPressSite, deleteWordPressSite } from './db';
import { publishToWordPress, testWordPressConnection } from './wordpress-connector';

/** Array of arguments captured by the global fetch mock. */
const fetchCalls: any[] = [];
/** Reference to the original global fetch implementation. */
let originalFetch: typeof fetch;

/**
 * Stores the original fetch reference before all tests run.
 */
beforeAll(() => {
  originalFetch = globalThis.fetch;
});

/**
 * Resets the wordpress_sites table and installs a deterministic fetch mock.
 *
 * The mock simulates the WordPress REST API endpoints used by the connector:
 * - /users/me for connection tests.
 * - /posts for post creation, returning 400 when the body contains 'FAIL'.
 * - wp-fail.test always returns a 500 server error.
 */
beforeEach(() => {
  db.exec('DELETE FROM wordpress_sites');
  fetchCalls.length = 0;
  // @ts-ignore
  globalThis.fetch = async (...args: any[]) => {
    fetchCalls.push(args);
    const url = String(args[0]);
    if (url.includes('wp-fail.test')) {
      return { ok: false, status: 500, json: async () => ({ message: 'server error' }), text: async () => 'server error' } as any;
    }
    if (url.includes('/users/me')) {
      return { ok: true, status: 200, json: async () => ({ id: 1, name: 'Admin' }), text: async () => '' } as any;
    }
    if (url.includes('/posts')) {
      const init = args[1] || {};
      if (init.body && init.body.includes('FAIL')) {
        return { ok: false, status: 400, json: async () => ({ message: 'Invalid post' }), text: async () => 'Invalid post' } as any;
      }
      return { ok: true, status: 201, json: async () => ({ id: 42, link: 'https://wp.test/?p=42' }), text: async () => '' } as any;
    }
    return { ok: false, status: 500, json: async () => ({ message: 'server error' }), text: async () => 'server error' } as any;
  };
});

/**
 * Restores the original global fetch implementation after each test.
 */
afterEach(() => {
  globalThis.fetch = originalFetch;
});

/**
 * wordpress-connector - Tests for WordPress publishing and connection checks.
 */
describe('wordpress-connector', () => {
  /**
   * Verifies that publishToWordPress returns the created post URL and ID on success.
   */
  it('publishToWordPress returns post URL on success', async () => {
    const site = createWordPressSite({ name: 'Test WP', url: 'https://wp.test', username: 'admin', appPassword: 'pass', defaultCategory: 5, defaultTags: ['7', '8'] });
    const result = await publishToWordPress(site.id, { title: 'Hello', content: '<p>World</p>' });
    expect(result.success).toBe(true);
    expect(result.postUrl).toBe('https://wp.test/?p=42');
    expect(result.postId).toBe(42);
  });

  /**
   * Verifies that publishToWordPress surfaces a 400 response as a failure.
   */
  it('publishToWordPress returns error on failure', async () => {
    const site = createWordPressSite({ name: 'Test WP', url: 'https://wp.test', username: 'admin', appPassword: 'pass' });
    const result = await publishToWordPress(site.id, { title: 'FAIL', content: '<p>World</p>' });
    expect(result.success).toBe(false);
    expect(result.error).toInclude('Invalid post');
  });

  /**
   * Verifies that testWordPressConnection returns the current user on success.
   */
  it('testWordPressConnection succeeds', async () => {
    const site = createWordPressSite({ name: 'Test WP', url: 'https://wp.test', username: 'admin', appPassword: 'pass' });
    const result = await testWordPressConnection(site.id);
    expect(result.success).toBe(true);
    expect(result.user).toEqual({ id: 1, name: 'Admin' });
  });

  /**
   * Verifies that testWordPressConnection reports an error for a 500 response.
   */
  it('testWordPressConnection fails with HTTP error', async () => {
    const site = createWordPressSite({ name: 'Failing WP', url: 'https://wp-fail.test', username: 'admin', appPassword: 'pass' });
    const result = await testWordPressConnection(site.id);
    expect(result.success).toBe(false);
    expect(result.error).toBeTruthy();
  });

  /**
   * Verifies that publishToWordPress fails when the requested site does not exist.
   */
  it('publishToWordPress fails when site is missing', async () => {
    const result = await publishToWordPress(999999, { title: 'Hello', content: '<p>World</p>' });
    expect(result.success).toBe(false);
    expect(result.error).toInclude('no encontrado');
  });

  /**
   * Verifies that publishToWordPress fails when the requested site is disabled.
   */
  it('publishToWordPress fails when site is disabled', async () => {
    const site = createWordPressSite({ name: 'Disabled', url: 'https://disabled.test', username: 'u', appPassword: 'p', enabled: false });
    const result = await publishToWordPress(site.id, { title: 'Hello', content: '<p>World</p>' });
    expect(result.success).toBe(false);
    expect(result.error).toInclude('deshabilitado');
  });

  /**
   * Verifies that default site categories and tags are mapped into the REST payload.
   */
  it('publishToWordPress maps draft categories and tags to defaults', async () => {
    const site = createWordPressSite({ name: 'Test WP', url: 'https://wp.test', username: 'admin', appPassword: 'pass', defaultCategory: 5, defaultTags: ['7', '8'] });
    await publishToWordPress(site.id, { title: 'Hello', content: '<p>World</p>' });
    const init = fetchCalls[0][1];
    const body = JSON.parse(init.body);
    expect(body.categories).toEqual([5]);
    expect(body.tags).toEqual([7, 8]);
    expect(body.status).toBe('publish');
  });

  /**
   * Verifies that draft-provided categories and tags override site defaults.
   */
  it('publishToWordPress uses draft-specific categories and tags when provided', async () => {
    const site = createWordPressSite({ name: 'Test WP', url: 'https://wp.test', username: 'admin', appPassword: 'pass' });
    await publishToWordPress(site.id, { title: 'Hello', content: '<p>World</p>', categories: [10], tags: [20, 21] });
    const init = fetchCalls[0][1];
    const body = JSON.parse(init.body);
    expect(body.categories).toEqual([10]);
    expect(body.tags).toEqual([20, 21]);
  });

  /**
   * Verifies that publishToWordPress rejects drafts with whitespace-only content.
   */
  it('publishToWordPress fails when draft content is empty', async () => {
    const site = createWordPressSite({ name: 'Test WP', url: 'https://wp.test', username: 'admin', appPassword: 'pass' });
    const result = await publishToWordPress(site.id, { title: 'Hello', content: '   ' });
    expect(result.success).toBe(false);
    expect(result.error).toInclude('contenido');
  });
});
