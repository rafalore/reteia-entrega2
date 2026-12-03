/**
 * asset-relations.test.ts - Unit tests for asset relation helpers.
 *
 * Validates creation, deduplication, and detail resolution of relations
 * between drafts and media assets. Relations track provenance (e.g.
 * generated_from, used_in) for content produced within the panel.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, afterAll } from 'bun:test';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  db,
  createAssetRelation,
  getRelatedAssets,
  getRelatedSources,
  deleteAssetRelation,
  findMediaAssetByFilename,
  registerGeneratedMediaAsset,
  getRelatedAssetDetails,
  getRelatedSourceDetails,
  createMediaAsset,
} from './db';

/**
 * tmpDir - Temporary directory created for this test file.
 *
 * Used as a scratch location by asset helpers; removed during afterAll.
 */
const tmpDir = mkdtempSync(join(tmpdir(), 'comway-panel-asset-relations-'));

// Bootstrap the in-memory SQLite schema with the tables and indexes required by these tests.
db.exec(`
  CREATE TABLE IF NOT EXISTS drafts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL DEFAULT 'Test',
    content TEXT NOT NULL DEFAULT '',
    content_type TEXT NOT NULL DEFAULT 'post',
    hero_image TEXT
  );

  CREATE TABLE IF NOT EXISTS media_assets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    filename TEXT NOT NULL,
    original_name TEXT,
    folder TEXT NOT NULL DEFAULT 'general',
    tags TEXT NOT NULL DEFAULT '[]',
    description TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS asset_relations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source_type TEXT NOT NULL,
    source_id INTEGER NOT NULL,
    target_type TEXT NOT NULL,
    target_id INTEGER NOT NULL,
    relation_type TEXT NOT NULL DEFAULT 'generated_from',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(source_type, source_id, target_type, target_id, relation_type)
  );
  CREATE INDEX IF NOT EXISTS idx_asset_relations_source ON asset_relations(source_type, source_id);
  CREATE INDEX IF NOT EXISTS idx_asset_relations_target ON asset_relations(target_type, target_id);
`);

/**
 * TEST_FILENAMES - Filenames of media assets registered during these tests.
 *
 * Used in afterAll to delete generated rows from the media_assets table.
 */
const TEST_FILENAMES = ['rel-test-1.webp', 'rel-test-2.mp4', 'rel-test-3.wav'];

/**
 * describe - Validates asset-relation helper functions.
 *
 * Covers relation CRUD, upsert deduplication, generated-asset registration,
 * and detail lookups that join relations to media_assets.
 */
describe('Asset relations — helpers', () => {
  it('crea y recupera relaciones', () => {
    const rel = createAssetRelation('draft', 1, 'media_asset', 10, 'generated_from');
    expect(rel.source_type).toBe('draft');
    expect(rel.source_id).toBe(1);
    expect(rel.target_id).toBe(10);

    const fromDraft = getRelatedAssets('draft', 1);
    expect(fromDraft.length).toBeGreaterThanOrEqual(1);
    expect(fromDraft.some((r) => r.target_id === 10)).toBe(true);

    const fromAsset = getRelatedSources('media_asset', 10);
    expect(fromAsset.some((r) => r.source_id === 1)).toBe(true);

    deleteAssetRelation(rel.id);
    expect(getRelatedAssets('draft', 1).some((r) => r.id === rel.id)).toBe(false);
  });

  it('evita duplicados con ON CONFLICT', () => {
    // Creating the same relation twice must return the existing row due to the unique constraint.
    const a = createAssetRelation('draft', 2, 'media_asset', 20, 'used_in');
    const b = createAssetRelation('draft', 2, 'media_asset', 20, 'used_in');
    expect(a.id).toBe(b.id);
    deleteAssetRelation(a.id);
  });

  it('registra un media_asset a partir de un path público', () => {
    const asset = registerGeneratedMediaAsset('/generated/rel-test-1.webp', 'image', 'Test image', 'generated');
    expect(asset).toBeDefined();
    expect(asset!.filename).toBe('rel-test-1.webp');
    expect(asset!.type).toBe('image');

    const found = findMediaAssetByFilename('/generated/rel-test-1.webp');
    expect(found?.id).toBe(asset!.id);
  });

  it('devuelve detalles de relaciones con nombres y urls', () => {
    const asset = registerGeneratedMediaAsset('/generated/rel-test-2.mp4', 'video', 'Test video', 'generated');
    createAssetRelation('draft', 3, 'media_asset', asset!.id, 'generated_from');

    const details = getRelatedAssetDetails('draft', 3);
    expect(details.length).toBeGreaterThanOrEqual(1);
    expect(details.some((d) => d.targetType === 'media_asset' && d.targetId === asset!.id)).toBe(true);

    const sourceDetails = getRelatedSourceDetails('media_asset', asset!.id);
    expect(sourceDetails.some((d) => d.targetType === 'draft' && d.targetId === 3)).toBe(true);
  });
});

/**
 * afterAll - Cleans up test rows and the temporary directory.
 *
 * Removes seeded asset relations and media-asset rows, then deletes the
 * OS temporary directory created at the start of the test file.
 */
afterAll(() => {
  db.prepare(`DELETE FROM asset_relations WHERE source_id IN (1,2,3) OR target_id IN (10,20)`).run();
  for (const name of TEST_FILENAMES) {
    db.prepare(`DELETE FROM media_assets WHERE filename = ?`).run(name);
  }
  try { rmSync(tmpDir, { recursive: true, force: true }); } catch {}
});
