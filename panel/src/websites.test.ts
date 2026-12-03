/**
 * websites.test.ts - Unit tests for website management and deployment helpers.
 *
 * Covers CRUD of website records, default-site resolution, mocked connection
 * tests, build/deploy orchestration, and blog publishing endpoints used by
 * the multi-site publishing stack.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, afterAll } from 'bun:test';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { db, createWebsite, getWebsite, getWebsiteBySlug, listWebsites, updateWebsite, deleteWebsite, getDefaultWebsite } from './db';
import { testConnection, deployToWebsite, publishBlogToWebsite, getWebsiteByIdOrSlug } from './websites';

/**
 * tmpDir - Temporary directory used as a local website source path.
 *
 * Serves as the local_source_path for mocked website connection, deploy,
 * and blog-publishing tests; removed in afterAll.
 */
const tmpDir = mkdtempSync(join(tmpdir(), 'comway-panel-websites-'));

// Force the mocked build/deploy path so tests never perform real SSH or rsync operations.
process.env.MOCK_BUILD_DEPLOY = '1';

db.exec(`
  CREATE TABLE IF NOT EXISTS websites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    url TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    is_default INTEGER NOT NULL DEFAULT 0,
    deploy_method TEXT NOT NULL DEFAULT 'ssh_rsync',
    ssh_host TEXT,
    ssh_user TEXT,
    ssh_key_path TEXT,
    ssh_opts_extra TEXT,
    remote_path TEXT,
    local_source_path TEXT,
    verify_url TEXT,
    api_endpoint TEXT,
    api_key TEXT,
    webhook_url TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_websites_slug ON websites(slug);
  CREATE INDEX IF NOT EXISTS idx_websites_active ON websites(is_active);
`);

/**
 * TEST_SLUGS - Website slugs inserted during these tests.
 *
 * Seeded before the suite and deleted in afterAll to keep the database clean.
 */
const TEST_SLUGS = [
  'test-ar', 'test-py', 'update-me', 'resolver', 'mock-site', 'deploy-site', 'blog-site',
  'first-default', 'second-default', 'delete-me'
];

// Remove any leftover rows from previous interrupted runs before starting the suite.
db.prepare(`DELETE FROM websites WHERE slug IN (${TEST_SLUGS.map(() => '?').join(',')})`).run(...TEST_SLUGS);

/**
 * describe - Validates website record CRUD operations.
 *
 * Tests creation, retrieval by id/slug, ordered listing, active-only
 * filtering, default-site switching, and deletion.
 */
describe('Websites — CRUD', () => {
  it('crea y recupera un sitio web', () => {
    const website = createWebsite({ name: 'Test AR', slug: 'test-ar', url: 'https://test-ar.com' });
    expect(website.id).toBeGreaterThan(0);
    expect(website.name).toBe('Test AR');

    const byId = getWebsite(website.id);
    expect(byId?.slug).toBe('test-ar');

    const bySlug = getWebsiteBySlug('test-ar');
    expect(bySlug?.name).toBe('Test AR');
  });

  it('lista sitios web ordenados', () => {
    createWebsite({ name: 'Test PY', slug: 'test-py', url: 'https://test-py.com' });
    const all = listWebsites();
    expect(all.length).toBeGreaterThanOrEqual(2);
    expect(all.some(w => w.slug === 'test-ar')).toBe(true);
    expect(all.some(w => w.slug === 'test-py')).toBe(true);

    const active = listWebsites(true);
    expect(active.every(w => w.is_active === 1)).toBe(true);
  });

  it('actualiza un sitio web', () => {
    const website = createWebsite({ name: 'Update Me', slug: 'update-me' });
    updateWebsite(website.id, { name: 'Updated', url: 'https://updated.com' });
    const updated = getWebsite(website.id);
    expect(updated?.name).toBe('Updated');
    expect(updated?.url).toBe('https://updated.com');
  });

  it('marca default correctamente', () => {
    const first = createWebsite({ name: 'First Default', slug: 'first-default', isDefault: true });
    expect(getDefaultWebsite()?.id).toBe(first.id);

    // Setting a new default should demote the previous default to is_default=0.
    const second = createWebsite({ name: 'Second Default', slug: 'second-default', isDefault: true });
    expect(getDefaultWebsite()?.id).toBe(second.id);
    expect(getWebsite(first.id)?.is_default).toBe(0);
  });

  it('elimina un sitio web', () => {
    const website = createWebsite({ name: 'Delete Me', slug: 'delete-me' });
    deleteWebsite(website.id);
    expect(getWebsite(website.id)).toBeUndefined();
  });
});

/**
 * describe - Validates website business-logic helpers.
 *
 * Covers id-or-slug resolution and mocked connection, deploy, and blog
 * publishing flows against a temporary local source path.
 */
describe('Websites — lógica de negocio', () => {
  it('resuelve por id o slug', () => {
    const website = createWebsite({ name: 'Resolver', slug: 'resolver' });
    expect(getWebsiteByIdOrSlug(website.id)?.slug).toBe('resolver');
    expect(getWebsiteByIdOrSlug('resolver')?.id).toBe(website.id);
    expect(getWebsiteByIdOrSlug('no-existe')).toBeUndefined();
  });

  it('testConnection simulado responde OK', async () => {
    const website = createWebsite({ name: 'Mock Site', slug: 'mock-site', deployMethod: 'local', localSourcePath: tmpDir });
    const result = await testConnection(website.id);
    expect(result.ok).toBe(true);
    expect(result.message).toContain('[MOCK]');
  });

  it('deployToWebsite simulado funciona', async () => {
    const website = createWebsite({ name: 'Deploy Site', slug: 'deploy-site', deployMethod: 'local', localSourcePath: tmpDir });
    const result = await deployToWebsite(website.id);
    expect(result.success).toBe(true);
    expect(result.output).toContain('[MOCK]');
  });

  it('publishBlogToWebsite publica en el path del sitio', async () => {
    const website = createWebsite({
      name: 'Blog Site',
      slug: 'blog-site',
      deployMethod: 'local',
      localSourcePath: tmpDir,
    });
    const result = await publishBlogToWebsite(website.id, {
      title: 'Artículo de prueba',
      content: 'Contenido de prueba.',
      description: 'Descripción',
      keywords: 'test, blog',
    });
    expect(result.success).toBe(true);
    expect(result.path).toBeString();
  });
});

/**
 * afterAll - Removes test websites and the temporary directory.
 *
 * Deletes all rows with the known test slugs and cleans up the scratch
 * directory used as local_source_path during the suite.
 */
afterAll(() => {
  db.prepare(`DELETE FROM websites WHERE slug IN (${TEST_SLUGS.map(() => '?').join(',')})`).run(...TEST_SLUGS);
  rmSync(tmpDir, { recursive: true, force: true });
});
