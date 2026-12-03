/**
 * versions.test.ts - Tests for prompt version management.
 *
 * Covers version increment, activation (archives the previous active
 * version AND writes into the existing prompts table), rollback (new draft
 * from the latest archived version) and the line-based diff.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterAll } from 'bun:test';
import { db, getPromptByName } from '../db';
import {
  saveVersion,
  activateVersion,
  rollback,
  listVersions,
  getVersion,
  diffVersions,
} from './versions';

const COMPANY = 9401;

describe('prompt versions', () => {
  beforeEach(() => {
    db.prepare('DELETE FROM prompt_versions WHERE company_id = ?').run(COMPANY);
  });

  afterAll(() => {
    db.prepare('DELETE FROM prompt_versions WHERE company_id = ?').run(COMPANY);
    db.prepare("DELETE FROM prompts WHERE name IN ('scope_linkedin', 'scope_newsletter')").run();
  });

  it('increments version numbers per scope', () => {
    const v1 = saveVersion(COMPANY, 'linkedin', 'prompt v1', 'tester');
    const v2 = saveVersion(COMPANY, 'linkedin', 'prompt v2', 'tester');
    const v3 = saveVersion(COMPANY, 'x', 'otro scope v1', 'tester');
    expect(v1.version).toBe(1);
    expect(v2.version).toBe(2);
    expect(v3.version).toBe(1);
    expect(v1.status).toBe('draft');
    expect(v2.status).toBe('draft');
  });

  it('activation archives the previous active version of the same scope', () => {
    const v1 = saveVersion(COMPANY, 'linkedin', 'prompt v1', 'tester');
    const v2 = saveVersion(COMPANY, 'linkedin', 'prompt v2', 'tester');
    activateVersion(v1.id);
    let current = getVersion(v1.id)!;
    expect(current.status).toBe('active');

    activateVersion(v2.id);
    current = getVersion(v2.id)!;
    expect(current.status).toBe('active');
    expect(getVersion(v1.id)!.status).toBe('archived');
  });

  it('activation writes master scopes into the prompts table by scope name', () => {
    // audio_master exists in the seeded test DB; save and restore its content.
    const original = getPromptByName('audio_master');
    const version = saveVersion(COMPANY, 'audio_master', 'prompt audio master v1', 'tester');
    activateVersion(version.id);
    const prompt = getPromptByName('audio_master');
    expect(prompt).toBeDefined();
    expect(prompt!.content).toBe('prompt audio master v1');
    expect(prompt!.type).toBe('audio_master');
    // Restore the seeded prompt so other suites keep their fixture intact.
    db.prepare('DELETE FROM prompts WHERE name = ?').run('audio_master');
    if (original) {
      db.prepare(
        "INSERT INTO prompts (name, content, category, type, is_default, is_active, quality_options) VALUES (?, ?, ?, ?, ?, ?, '{}')"
      ).run(original.name, original.content, original.category, original.type, original.is_default, original.is_active);
    }
  });

  it('activation writes non-master scopes as scope_<name> text prompts', () => {
    const version = saveVersion(COMPANY, 'newsletter', 'prompt newsletter v1', 'tester');
    activateVersion(version.id);
    const prompt = getPromptByName('scope_newsletter');
    expect(prompt).toBeDefined();
    expect(prompt!.content).toBe('prompt newsletter v1');
    expect(prompt!.type).toBe('text');
    expect(prompt!.is_active).toBe(1);

    // Re-activating a newer version must update the same prompts row.
    const v2 = saveVersion(COMPANY, 'newsletter', 'prompt newsletter v2', 'tester');
    activateVersion(v2.id);
    const updated = getPromptByName('scope_newsletter')!;
    expect(updated.content).toBe('prompt newsletter v2');
    const rows = db.prepare("SELECT COUNT(*) AS c FROM prompts WHERE name = 'scope_newsletter'").get() as { c: number };
    expect(rows.c).toBe(1);
    expect(getVersion(version.id)!.status).toBe('archived');
  });

  it('activation is idempotent for an already active version', () => {
    const v1 = saveVersion(COMPANY, 'linkedin', 'prompt v1', 'tester');
    activateVersion(v1.id);
    const again = activateVersion(v1.id)!;
    expect(again.status).toBe('active');
    expect(getVersion(v1.id)!.status).toBe('active');
  });

  it('rollback copies the latest archived version into a new draft', () => {
    const v1 = saveVersion(COMPANY, 'linkedin', 'prompt original', 'tester');
    const v2 = saveVersion(COMPANY, 'linkedin', 'prompt nuevo', 'tester');
    activateVersion(v1.id);
    activateVersion(v2.id);
    expect(getVersion(v1.id)!.status).toBe('archived');

    const draft = rollback('linkedin', COMPANY, 'tester')!;
    expect(draft.status).toBe('draft');
    expect(draft.content).toBe('prompt original');
    expect(draft.version).toBe(3);

    const versions = listVersions(COMPANY, 'linkedin');
    expect(versions.length).toBe(3);
  });

  it('rollback returns undefined when nothing is archived', () => {
    saveVersion(COMPANY, 'gbp', 'prompt gbp', 'tester');
    expect(rollback('gbp', COMPANY)).toBeUndefined();
  });

  it('listVersions filters by scope', () => {
    saveVersion(COMPANY, 'linkedin', 'a', 'tester');
    saveVersion(COMPANY, 'x', 'b', 'tester');
    expect(listVersions(COMPANY, 'linkedin').length).toBe(1);
    expect(listVersions(COMPANY).length).toBe(2);
  });

  it('diffVersions reports same/add/del lines', () => {
    const v1 = saveVersion(COMPANY, 'linkedin', 'línea uno\nlínea dos\nlínea tres', 'tester');
    const v2 = saveVersion(COMPANY, 'linkedin', 'línea uno\nlínea modificada\nlínea tres\nlínea cuatro', 'tester');
    const diff = diffVersions(v1.id, v2.id)!;
    expect(diff.a).toBe(v1.id);
    expect(diff.b).toBe(v2.id);
    expect(diff.lines.find((l) => l.line === 'línea uno')?.type).toBe('same');
    expect(diff.lines.find((l) => l.line === 'línea dos')?.type).toBe('del');
    expect(diff.lines.find((l) => l.line === 'línea modificada')?.type).toBe('add');
    expect(diff.lines.find((l) => l.line === 'línea cuatro')?.type).toBe('add');
  });

  it('diffVersions returns null for unknown ids', () => {
    expect(diffVersions(999999, 999998)).toBeNull();
  });

  it('stores a kb_checksum on saved versions', () => {
    db.prepare('DELETE FROM brand_knowledge_base WHERE company_id = ?').run(COMPANY);
    const version = saveVersion(COMPANY, 'x', 'prompt', 'tester');
    expect(version.kb_checksum).toBe('');
    db.prepare('DELETE FROM brand_knowledge_base WHERE company_id = ?').run(COMPANY);
  });

  it('getVersion returns undefined for unknown id', () => {
    expect(getVersion(999999)).toBeUndefined();
  });
});
