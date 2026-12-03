/**
 * agent-reach.test.ts - Unit tests for the Agent-Reach adapter.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect } from 'bun:test';
import { mkdtempSync, writeFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { getAgentReachStatus, readWebPage, readYouTube } from './agent-reach';
import { agentReachPage } from './agent-reach-views';

describe('Agent-Reach adapter', () => {
  it('returns not installed when agent-reach is missing', () => {
    const original = process.env.RETEIA_AGENT_REACH_PATH;
    process.env.RETEIA_AGENT_REACH_PATH = '/nonexistent/agent-reach/bin';
    try {
      const status = getAgentReachStatus();
      expect(status.installed).toBe(false);
      expect(status.error).toContain('no encontrado');
    } finally {
      if (original === undefined) delete process.env.RETEIA_AGENT_REACH_PATH;
      else process.env.RETEIA_AGENT_REACH_PATH = original;
    }
  });

  it('reads web page using mock agent-reach binary', () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'ar-mock-'));
    const arBin = join(tmpDir, 'agent-reach');
    writeFileSync(arBin, '#!/bin/bash\necho "Mock output: $2 $3"\n', { mode: 0o755 });

    const original = process.env.RETEIA_AGENT_REACH_PATH;
    process.env.RETEIA_AGENT_REACH_PATH = arBin;
    try {
      const result = readWebPage('https://example.com');
      expect(result.success).toBe(true);
      expect(result.output).toContain('https://example.com');
    } finally {
      if (original === undefined) delete process.env.RETEIA_AGENT_REACH_PATH;
      else process.env.RETEIA_AGENT_REACH_PATH = original;
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('returns error when agent-reach command fails', () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'ar-fail-'));
    const arBin = join(tmpDir, 'agent-reach');
    writeFileSync(arBin, '#!/bin/bash\nexit 1\n', { mode: 0o755 });

    const original = process.env.RETEIA_AGENT_REACH_PATH;
    process.env.RETEIA_AGENT_REACH_PATH = arBin;
    try {
      const result = readYouTube('https://youtube.com/watch?v=123');
      expect(result.success).toBe(false);
      expect(result.error).toBeTruthy();
    } finally {
      if (original === undefined) delete process.env.RETEIA_AGENT_REACH_PATH;
      else process.env.RETEIA_AGENT_REACH_PATH = original;
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

const XSS_G6 = '<img src=x onerror=alert(1)>';

describe('agentReachPage escaping (kimi review)', () => {
  it('escapes status.error and status.version', () => {
    expect(agentReachPage({}, { installed: false, error: XSS_G6 })).not.toContain(XSS_G6);
    const ok = agentReachPage({}, { installed: true, version: XSS_G6 });
    expect(ok).not.toContain(XSS_G6);
    expect(ok).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });
});
