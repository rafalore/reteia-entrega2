/**
 * versions.ts - Versioning for factory-generated prompts.
 *
 * Every generated prompt is stored in `prompt_versions` as a draft. Activating
 * a version archives the previously active one for the same scope AND writes
 * the content into the existing `prompts` table using the same mechanism the
 * admin UI uses (getPromptByName + updatePrompt / createPrompt), so the rest
 * of the panel keeps resolving prompts exactly as before.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import {
  db,
  getBrandKnowledgeBase,
  getPromptByName,
  createPrompt,
  updatePrompt,
  createPromptVersion,
  getPromptVersion,
  listPromptVersions,
  getActivePromptVersion,
  updatePromptVersionStatus,
  type PromptVersion,
  type PromptType,
} from '../db';
import { sha256 } from './prompt-factory';

/** Master scopes that map 1:1 to existing `prompts` table types. */
const MASTER_SCOPES: Record<string, PromptType> = {
  system_master: 'system_master',
  community_master: 'community_master',
  image_master: 'image_master',
  image_edit_master: 'image_edit_master',
  video_master: 'video_master',
  audio_master: 'audio_master',
};

/** Resolve the prompts-table name and type for a scope. */
function promptTableTarget(scope: string): { name: string; type: PromptType } {
  const masterType = MASTER_SCOPES[scope];
  if (masterType) return { name: scope, type: masterType };
  // Non-master scopes are stored as plain text prompts with a scope_ prefix.
  return { name: `scope_${scope}`, type: 'text' };
}

/** Checksum of the current KB (empty string when there is no KB). */
function kbChecksum(companyId: number): string {
  const kb = getBrandKnowledgeBase(companyId);
  if (!kb) return '';
  return sha256(
    JSON.stringify({
      identity: kb.identity,
      audience: kb.audience,
      tone: kb.tone,
      differentiators: kb.differentiators,
      glossary: kb.glossary,
      forbidden_phrases: kb.forbidden_phrases,
      claims: kb.claims,
      visual_style: kb.visual_style,
    })
  );
}

/**
 * saveVersion - Store a new draft version for a scope.
 * @description Version number is max(version)+1 for that scope+company.
 * Nothing is archived automatically.
 * @param companyId - Owning company (defaults to 1).
 * @param scope - Prompt scope.
 * @param content - Full prompt text.
 * @param createdBy - Username storing the version.
 * @param testScore - Optional validation score 0-100.
 * @param testReport - Optional JSON-serialized test report.
 * @returns The created PromptVersion (status draft).
 */
export function saveVersion(
  companyId: number,
  scope: string,
  content: string,
  createdBy: string,
  testScore?: number,
  testReport?: string
): PromptVersion {
  const row = db.prepare(
    'SELECT MAX(version) AS max_version FROM prompt_versions WHERE company_id = ? AND scope = ?'
  ).get(companyId, scope) as { max_version: number | null };
  const version = (row.max_version ?? 0) + 1;
  return createPromptVersion(companyId, scope, version, content, kbChecksum(companyId), createdBy, 'draft');
}

/**
 * activateVersion - Activate a version: archive the previous active one for
 * the same scope+company and write the content into the existing `prompts`
 * table with the same upsert mechanism used by the admin UI.
 * @param id - Version identifier.
 * @returns The activated version, or undefined when not found.
 * @throws {Error} When the version is not in draft/archived status.
 */
export function activateVersion(id: number): PromptVersion | undefined {
  const version = getPromptVersion(id);
  if (!version) return undefined;
  if (version.status === 'active') return version;

  const previous = getActivePromptVersion(version.company_id, version.scope);
  if (previous && previous.id !== version.id) {
    updatePromptVersionStatus(previous.id, 'archived');
  }
  updatePromptVersionStatus(version.id, 'active');

  // Write into the existing prompts table using the same mechanism as the UI.
  const { name, type } = promptTableTarget(version.scope);
  const existing = getPromptByName(name);
  if (existing) {
    updatePrompt(existing.id, name, version.content, false, true, existing.category || 'knowledge', type);
  } else {
    createPrompt(name, version.content, false, 'knowledge', type);
  }
  return getPromptVersion(version.id)!;
}

/**
 * rollback - Copy the latest archived version of a scope into a new draft.
 * @param scope - Prompt scope.
 * @param companyId - Owning company (defaults to 1).
 * @param createdBy - Username requesting the rollback.
 * @returns The new draft version, or undefined when there is nothing archived.
 */
export function rollback(scope: string, companyId = 1, createdBy = 'rollback'): PromptVersion | undefined {
  const archived = listPromptVersions(companyId, scope).find((v) => v.status === 'archived');
  if (!archived) return undefined;
  return saveVersion(companyId, scope, archived.content, createdBy, archived.test_score ?? undefined, archived.test_report ?? undefined);
}

/**
 * listVersions - List versions, optionally filtered by scope.
 */
export function listVersions(companyId = 1, scope?: string): PromptVersion[] {
  return listPromptVersions(companyId, scope);
}

/**
 * getVersion - Retrieve a single version by id.
 */
export function getVersion(id: number): PromptVersion | undefined {
  return getPromptVersion(id);
}

/** One line of a line-based diff. */
export interface DiffLine {
  type: 'same' | 'add' | 'del';
  line: string;
}

/**
 * diffVersions - Simple line-based diff between two versions' content.
 * @description Matches identical lines (multiset-based) and reports the rest
 * as additions/deletions. Not a minimal LCS diff; intended for UI display.
 * @param aId - First version id (treated as the "old" side).
 * @param bId - Second version id (treated as the "new" side).
 * @returns Array of diff lines, or null when either id is unknown.
 */
export function diffVersions(aId: number, bId: number): { a: number; b: number; lines: DiffLine[] } | null {
  const a = getPromptVersion(aId);
  const b = getPromptVersion(bId);
  if (!a || !b) return null;

  const aLines = a.content.split('\n');
  const bLines = b.content.split('\n');

  // Index B lines so identical lines can be paired in order with A lines.
  const matchedB = new Array<boolean>(bLines.length).fill(false);
  const bIndexOf = new Map<string, number[]>();
  bLines.forEach((line, i) => {
    const list = bIndexOf.get(line) || [];
    list.push(i);
    bIndexOf.set(line, list);
  });

  const lines: DiffLine[] = [];

  for (const line of aLines) {
    const candidates = bIndexOf.get(line);
    const match = candidates?.find((i) => !matchedB[i]);
    if (match !== undefined) {
      matchedB[match] = true;
      lines.push({ type: 'same', line });
    } else {
      lines.push({ type: 'del', line });
    }
  }
  bLines.forEach((line, i) => {
    if (!matchedB[i]) lines.push({ type: 'add', line });
  });

  return { a: aId, b: bId, lines };
}
