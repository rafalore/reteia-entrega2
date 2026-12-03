/**
 * agent-reach.ts - Optional Agent-Reach backend for Reteia research.
 *
 * Wraps the open-source Agent-Reach CLI (https://github.com/Panniantong/Agent-Reach)
 * to read web pages, YouTube, RSS, GitHub and web search without writing custom
 * scrapers. Channels requiring login/cookies are disabled by default.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { execFileSync, execSync } from 'child_process';
import { existsSync } from 'fs';
import { join } from 'path';

/**
 * AgentReachStatus - Installation and channel availability status.
 */
export interface AgentReachStatus {
  installed: boolean;
  version?: string;
  path?: string;
  error?: string;
}

/**
 * AgentReachResult - Result of an Agent-Reach channel operation.
 */
export interface AgentReachResult {
  success: boolean;
  output?: string;
  error?: string;
}

/**
 * findAgentReach - Locate the `agent-reach` executable.
 * @returns Absolute path or null.
 */
function findAgentReach(): string | null {
  if (process.env.RETEIA_AGENT_REACH_PATH) {
    return existsSync(process.env.RETEIA_AGENT_REACH_PATH) ? process.env.RETEIA_AGENT_REACH_PATH : null;
  }
  try {
    const path = execSync('which agent-reach', { encoding: 'utf-8' }).trim();
    if (path) return path;
  } catch { /* ignore */ }
  const candidates = [
    join(process.env.HOME || '', '.local', 'bin', 'agent-reach'),
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return null;
}

/**
 * getAgentReachStatus - Detect whether Agent-Reach is installed.
 * @returns Status object.
 */
export function getAgentReachStatus(): AgentReachStatus {
  const path = findAgentReach();
  if (!path) {
    return { installed: false, error: 'Agent-Reach CLI no encontrado. Ver [[AGENT_REACH_SETUP]].' };
  }
  try {
    const version = execFileSync(path, ['--version'], { encoding: 'utf-8' }).trim();
    return { installed: true, version, path };
  } catch (err: any) {
    return { installed: false, path, error: err?.message || 'Error al ejecutar agent-reach --version' };
  }
}

/**
 * runAgentReach - Execute an Agent-Reach subcommand safely.
 * @param args - Subcommand and arguments.
 * @returns Result object.
 */
function runAgentReach(args: string[]): AgentReachResult {
  const bin = findAgentReach();
  if (!bin) return { success: false, error: 'Agent-Reach no instalado.' };
  try {
    const output = execFileSync(bin, args, { encoding: 'utf-8', timeout: 60000 }).trim();
    return { success: true, output };
  } catch (err: any) {
    return { success: false, error: err?.stderr?.toString?.() || err?.message || 'Error ejecutando Agent-Reach' };
  }
}

/**
 * readWebPage - Read any web page via Jina Reader (no login required).
 * @param url - Public URL to read.
 * @returns Markdown/plain text content.
 */
export function readWebPage(url: string): AgentReachResult {
  return runAgentReach(['format', 'web', url]);
}

/**
 * readYouTube - Extract transcript/subtitles from a YouTube video.
 * @param url - YouTube URL.
 * @returns Transcript text.
 */
export function readYouTube(url: string): AgentReachResult {
  return runAgentReach(['format', 'youtube', url]);
}

/**
 * readRss - Parse an RSS/Atom feed.
 * @param url - Feed URL.
 * @returns Feed entries in markdown.
 */
export function readRss(url: string): AgentReachResult {
  return runAgentReach(['format', 'rss', url]);
}

/**
 * readGitHubRepo - Read public GitHub repository summary.
 * @param ownerRepo - owner/repo string.
 * @returns Repo information.
 */
export function readGitHubRepo(ownerRepo: string): AgentReachResult {
  return runAgentReach(['format', 'github', ownerRepo]);
}

/**
 * webSearch - Run semantic web search via Exa (requires mcporter setup).
 * @param query - Search query.
 * @returns Search results.
 */
export function webSearch(query: string): AgentReachResult {
  return runAgentReach(['format', 'search', query]);
}
