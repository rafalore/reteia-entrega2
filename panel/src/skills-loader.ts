/**
 * skills-loader.ts - Formal skill loader with progressive disclosure.
 *
 * Parses SKILL*.md files with a simple YAML frontmatter block (delimited by
 * `---` on the first line). Required frontmatter fields: name, description,
 * version. Optional fields: triggers (list), tools (list).
 *
 * Progressive disclosure: `skillIndexForPrompt()` injects ONLY name +
 * description + version into the agent context. The full body is read lazily
 * via `SkillMeta.bodyLoader` and only enters the context when the agent
 * declares the skill active through `activateSkill(name)`.
 *
 * Backward compatibility: files without frontmatter (or with a partial
 * frontmatter) still load — name falls back to the file name, description to
 * the first non-empty body line, version to '0.0.0'.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

/**
 * Metadata of a loaded skill. `bodyLoader` is the progressive-disclosure
 * gate: it reads the full skill body from disk on demand, so the body never
 * sits in the prompt unless the agent activates the skill.
 */
export interface SkillMeta {
  name: string;
  description: string;
  version: string;
  path: string;
  triggers: string[];
  tools: string[];
  /** GNORM CW6: screens (current_view) where this skill applies; empty = any view. */
  views: string[];
  /** Consigna §4.1: MCP resources the skill may read (progressive disclosure of state). */
  resources: string[];
  /** Consigna §4.1: true = every tool call of this skill must pass the HITL brake. */
  requiresHitl: boolean;
  bodyLoader: () => string;
}

/** Version assigned to skills whose frontmatter does not declare one. */
export const FALLBACK_VERSION = '0.0.0';

/** Default skill directory: docs/project relative to this file (src/). */
export const DEFAULT_SKILLS_DIR = join(import.meta.dir, '..', 'docs', 'project');

/** Matches every SKILL*.md file, e.g. SKILL-reteia-test.md, SKILL-design-system.md. */
const SKILL_FILE_RE = /^SKILL.*\.md$/i;

interface ParsedSkillFile {
  frontmatter: Record<string, string | string[]> | null;
  body: string;
}

/**
 * Splits a raw markdown file into frontmatter fields and body. Returns a null
 * frontmatter when the file does not start with a `---` delimiter line or the
 * block is never closed — both cases are treated as legacy content.
 */
function parseSkillFile(raw: string): ParsedSkillFile {
  const normalized = raw.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  if (lines[0]?.trim() !== '---') {
    return { frontmatter: null, body: normalized };
  }
  let end = -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].trim() === '---') {
      end = i;
      break;
    }
  }
  if (end === -1) {
    return { frontmatter: null, body: normalized };
  }
  return {
    frontmatter: parseSimpleYaml(lines.slice(1, end)),
    body: lines
      .slice(end + 1)
      .join('\n')
      .replace(/^\s+/, ''),
  };
}

/**
 * Minimal YAML subset parser for frontmatter: `key: value` scalars, inline
 * lists (`key: [a, b]`) and block lists (`key:` followed by `- item` lines).
 * Covers the repo's own SKILL files; anything else degrades to raw strings.
 */
function parseSimpleYaml(lines: string[]): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  let currentKey: string | null = null;
  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+$/, '');
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const listMatch = line.match(/^\s*-\s+(.*)$/);
    if (listMatch && currentKey) {
      const item = stripQuotes(listMatch[1].trim());
      const prev = out[currentKey];
      if (Array.isArray(prev)) prev.push(item);
      else out[currentKey] = [item];
      continue;
    }
    const kvMatch = line.match(/^([A-Za-z0-9_]+):\s*(.*)$/);
    if (kvMatch) {
      currentKey = kvMatch[1];
      const value = kvMatch[2].trim();
      out[currentKey] = value ? parseScalar(value) : [];
    }
  }
  return out;
}

function parseScalar(value: string): string | string[] {
  if (value.startsWith('[') && value.endsWith(']')) {
    const inner = value.slice(1, -1).trim();
    if (!inner) return [];
    return inner.split(',').map((item) => stripQuotes(item.trim()));
  }
  return stripQuotes(value);
}

function stripQuotes(value: string): string {
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }
  return value;
}

function toStringList(value: string | string[] | undefined): string[] {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string' && value) return [value];
  return [];
}

function asString(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function firstNonEmptyLine(body: string): string {
  for (const line of body.split('\n')) {
    const trimmed = line.trim();
    if (trimmed) return trimmed;
  }
  return '';
}

/**
 * Loads every SKILL*.md file in `dir` (default: docs/project) into SkillMeta.
 * Results are sorted by file name for deterministic prompts. Missing required
 * frontmatter fields fall back per field, so legacy files keep working.
 */
export function loadSkills(dir: string = DEFAULT_SKILLS_DIR): SkillMeta[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return [];
  }
  const metas: SkillMeta[] = [];
  for (const entry of entries.sort()) {
    if (!SKILL_FILE_RE.test(entry)) continue;
    const path = join(dir, entry);
    // Un archivo ilegible (borrado entre readdir y lectura, permisos) no debe
    // tumbar la carga de todo el resto de los skills.
    let raw: string;
    try {
      raw = readFileSync(path, 'utf8');
    } catch {
      continue;
    }
    const { frontmatter, body } = parseSkillFile(raw);
    const fallbackName = basename(entry, '.md');
    metas.push({
      name: asString(frontmatter?.name) ?? fallbackName,
      description:
        asString(frontmatter?.description) ?? firstNonEmptyLine(body),
      version: asString(frontmatter?.version) ?? FALLBACK_VERSION,
      path,
      triggers: toStringList(frontmatter?.triggers),
      tools: toStringList(frontmatter?.allowed_mcp_tools ?? frontmatter?.tools), // consigna §4.1 key, legacy `tools` still read
      views: toStringList(frontmatter?.views),
      resources: toStringList(frontmatter?.allowed_mcp_resources),
      requiresHitl: String(frontmatter?.requires_hitl ?? 'true').trim().toLowerCase() !== 'false',
      // Lazy on purpose: the body only hits the context after activation.
      bodyLoader: () =>
        parseSkillFile(readFileSync(path, 'utf8').replace(/\r\n/g, '\n')).body,
    });
  }
  return metas;
}

/**
 * Builds the context block injected into the agent prompt. Progressive
 * disclosure: only name, version and description per skill — never the body,
 * triggers or tool lists.
 */
export function skillIndexForPrompt(metas: SkillMeta[]): string {
  const lines = metas.map(
    (meta) => `- ${meta.name} (v${meta.version}): ${meta.description}`
  );
  return [
    '## Available skills',
    ...lines,
    '',
    'Declare a skill active (activateSkill) to load its full body.',
  ].join('\n');
}

/**
 * Activates a skill: returns its full body via the lazy loader, or null when
 * no loaded skill matches `name`. With no `metas` argument it (re)loads the
 * default skill directory.
 */
export function activateSkill(
  name: string,
  metas: SkillMeta[] = loadSkills()
): string | null {
  const meta = metas.find((m) => m.name === name);
  return meta ? meta.bodyLoader() : null;
}
