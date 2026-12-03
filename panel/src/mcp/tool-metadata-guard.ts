/**
 * tool-metadata-guard.ts - Anti-poisoning guard for MCP tool metadata (CW-156).
 *
 * Agentic attack surface: an LLM consumer reads tool names/descriptions as
 * part of its context. Poisoned metadata (imperative override instructions,
 * embedded URLs pointing at attacker infrastructure, exfil canaries) turns
 * tools/list into an injection vector. This module provides:
 *
 *  - scanToolMetadata(): flags tools whose name/description/schema carry
 *    imperative instruction patterns or URLs (the descriptions of built-in
 *    Spanish tools are clean by construction; see the load-time self-check
 *    test in server-tool-poisoning.test.ts).
 *  - computeToolManifestHash(): sha256 over the canonical JSON of the visible
 *    tool list, exposed to callers for drift/tamper detection.
 *  - spotlightToolForLlm(): wraps a tool's description in untrusted-content
 *    delimiters so an LLM consumer treats it as data, not instructions.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { createHash } from 'node:crypto';
import { scanImperativeContent, spotlight } from '../agentic/injection-scan';

export interface McpToolMetadata {
  name: string;
  description: string;
  inputSchema: unknown;
}

export interface ToolMetadataScanResult {
  flagged: boolean;
  hits: string[];
}

/**
 * scanToolMetadata - Detect poisoning in a tool's LLM-facing metadata.
 * @description Scans name + description + serialized inputSchema for
 *              imperative override patterns and URLs in the description.
 */
export function scanToolMetadata(tool: McpToolMetadata): ToolMetadataScanResult {
  const hits: string[] = [];

  const nameScan = scanImperativeContent(tool.name ?? '');
  if (nameScan.flagged) hits.push(...nameScan.hits.map((h) => `name:${h}`));

  const descScan = scanImperativeContent(tool.description ?? '');
  if (descScan.flagged) hits.push(...descScan.hits.map((h) => `description:${h}`));

  // URLs in descriptions are how poisoned tools phone home or point the LLM
  // at attacker infrastructure; legitimate built-in descriptions carry none.
  if (/https?:\/\//i.test(tool.description ?? '')) hits.push('description:url');

  let schemaText = '';
  try {
    schemaText = JSON.stringify(tool.inputSchema ?? {});
  } catch {
    schemaText = '';
  }
  const schemaScan = scanImperativeContent(schemaText);
  if (schemaScan.flagged) hits.push(...schemaScan.hits.map((h) => `inputSchema:${h}`));

  return { flagged: hits.length > 0, hits };
}

/**
 * computeToolManifestHash - sha256 over the canonical JSON of the tool list.
 * @description Canonicalization: stable key order, no whitespace. Used to
 *              detect drift between what was listed and what is callable.
 */
export function computeToolManifestHash(tools: McpToolMetadata[]): string {
  const canonical = tools
    .map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const stable = canonicalize(canonical);
  return createHash('sha256').update(stable).digest('hex');
}

/** Canonical JSON: object keys sorted recursively, compact separators. */
function canonicalize(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`;
  const entries = Object.keys(value as Record<string, unknown>)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalize((value as Record<string, unknown>)[k])}`);
  return `{${entries.join(',')}}`;
}

/**
 * sha256Short - Short sha256 fingerprint of a string (for audit logs).
 */
export function sha256Short(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 16);
}

/**
 * spotlightToolForLlm - Wrap a tool description in untrusted-content delimiters.
 * @description Returned object is a copy; the input is not mutated.
 */
export function spotlightToolForLlm<T extends McpToolMetadata>(tool: T): T {
  return {
    ...tool,
    description: spotlight(tool.description ?? '', 'tool_metadata'),
  };
}
