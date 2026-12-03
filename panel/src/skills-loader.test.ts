/**
 * skills-loader.test.ts - Unit tests for the formal skill loader.
 *
 * Covers frontmatter parsing (simple YAML subset), progressive disclosure
 * (index carries only name/description/version; body arrives only via
 * activateSkill), legacy files without frontmatter, old-format content
 * skills with partial frontmatter, and the migrated SKILL-reteia-* docs.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  activateSkill,
  loadSkills,
  skillIndexForPrompt,
  FALLBACK_VERSION,
} from './skills-loader';

const FIXTURES: Record<string, string> = {
  // Full formal skill: all required fields plus both list styles.
  'SKILL-reteia-full.md': `---
name: reteia-full
description: Full skill with every field.
version: 2.1.0
triggers:
  - "ahora desarrolla"
  - implementá
tools: [read_file, run_tests]
---
# Full Skill Body

SECRET-BODY-MARKER-FULL
`,
  // Legacy skill: no frontmatter at all.
  'SKILL-legacy.md': `# Legacy Skill

SECRET-BODY-MARKER-LEGACY
`,
  // Old content skill: frontmatter without the required name/version fields.
  'SKILL-old-content.md': `---
title: Old Content Skill
description: Old-format content skill description.
audience: internal
tags: [project, skill]
---
Old body first line.

SECRET-BODY-MARKER-OLD
`,
  // Frontmatter with an unterminated block: treated as body, must not break.
  'SKILL-broken.md': `---
name: never-closed
This is not a skill file, just prose with an opening delimiter.

SECRET-BODY-MARKER-BROKEN
`,
};

let dir: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'skills-loader-test-'));
  for (const [name, content] of Object.entries(FIXTURES)) {
    writeFileSync(join(dir, name), content);
  }
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('loadSkills', () => {
  it('parses frontmatter name, description, version, triggers and tools', () => {
    const metas = loadSkills(dir);
    const full = metas.find((m) => m.name === 'reteia-full');
    expect(full).toBeDefined();
    expect(full!.description).toBe('Full skill with every field.');
    expect(full!.version).toBe('2.1.0');
    expect(full!.triggers).toEqual(['ahora desarrolla', 'implementá']);
    expect(full!.tools).toEqual(['read_file', 'run_tests']);
    expect(full!.path.endsWith('SKILL-reteia-full.md')).toBe(true);
  });

  it('exposes the body lazily without frontmatter', () => {
    const full = loadSkills(dir).find((m) => m.name === 'reteia-full')!;
    const body = full.bodyLoader();
    expect(body).toContain('SECRET-BODY-MARKER-FULL');
    expect(body).not.toContain('name: reteia-full');
    expect(body.startsWith('# Full Skill Body')).toBe(true);
  });

  it('falls back to file name and first non-empty line for skills without frontmatter', () => {
    const legacy = loadSkills(dir).find((m) => m.name === 'SKILL-legacy')!;
    expect(legacy.description).toBe('# Legacy Skill');
    expect(legacy.version).toBe(FALLBACK_VERSION);
    expect(legacy.triggers).toEqual([]);
    expect(legacy.tools).toEqual([]);
    expect(legacy.bodyLoader()).toContain('SECRET-BODY-MARKER-LEGACY');
  });

  it('does not break old-format content skills with partial frontmatter', () => {
    const old = loadSkills(dir).find((m) => m.path.endsWith('SKILL-old-content.md'))!;
    expect(old.name).toBe('SKILL-old-content');
    expect(old.description).toBe('Old-format content skill description.');
    expect(old.version).toBe(FALLBACK_VERSION);
    expect(old.bodyLoader()).toContain('SECRET-BODY-MARKER-OLD');
    expect(old.bodyLoader()).not.toContain('title: Old Content Skill');
  });

  it('treats an unterminated frontmatter block as plain body', () => {
    const broken = loadSkills(dir).find((m) => m.name === 'SKILL-broken')!;
    expect(broken.version).toBe(FALLBACK_VERSION);
    expect(broken.bodyLoader()).toContain('SECRET-BODY-MARKER-BROKEN');
  });

  it('returns an empty list for a missing directory', () => {
    expect(loadSkills(join(dir, 'does-not-exist'))).toEqual([]);
  });
});

describe('skillIndexForPrompt', () => {
  it('contains only name, version and description — never the body', () => {
    const metas = loadSkills(dir);
    const index = skillIndexForPrompt(metas);
    expect(index).toContain('reteia-full (v2.1.0): Full skill with every field.');
    expect(index).not.toContain('SECRET-BODY-MARKER-FULL');
    expect(index).not.toContain('SECRET-BODY-MARKER-LEGACY');
    expect(index).not.toContain('SECRET-BODY-MARKER-OLD');
    expect(index).not.toContain('ahora desarrolla');
    expect(index).not.toContain('run_tests');
  });
});

describe('activateSkill', () => {
  it('returns the full body only after activation', () => {
    const metas = loadSkills(dir);
    const body = activateSkill('reteia-full', metas);
    expect(body).toContain('SECRET-BODY-MARKER-FULL');
    expect(body).toContain('# Full Skill Body');
  });

  it('returns null for an unknown skill', () => {
    expect(activateSkill('no-such-skill', loadSkills(dir))).toBeNull();
  });

  it('reloads from the default directory when metas are omitted', () => {
    expect(activateSkill('definitely-not-a-skill')).toBeNull();
  });
});

describe('migrated SKILL-reteia-* docs', () => {
  it('load with name, description and version from the default directory', () => {
    const metas = loadSkills();
    const names = metas.map((m) => m.name);
    for (const expected of [
      'reteia-auto-dev',
      'reteia-cowork',
      'reteia-docs',
      'reteia-project',
      'reteia-pwa',
      'reteia-quality-guardrails',
      'reteia-sota',
      'reteia-test',
      'reteia-watchdog',
    ]) {
      expect(names).toContain(expected);
    }
    for (const meta of metas) {
      expect(meta.name).toBeTruthy();
      expect(meta.description).toBeTruthy();
      expect(meta.version).toBeTruthy();
    }
    // Only the migrated SKILL-reteia-* docs carry the standard 1.0.0 version;
    // non-migrated files (SKILL-design-system, SKILLS_AND_MEMORY) use the
    // fallback and still load.
    for (const meta of metas.filter((m) => m.name.startsWith('reteia-'))) {
      expect(meta.version).toBe('1.0.0');
    }
  });
});
