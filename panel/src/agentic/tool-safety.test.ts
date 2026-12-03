/**
 * tool-safety.test.ts - Test suite de clasificacion y validacion de tool calls (CW-156).
 *
 * Cubre classifyTool (read/mutative/exfil), validateToolArguments (prototype
 * pollution, depth/size caps) y evaluateToolCallSafety (allowlist fail-closed,
 * honey token, taint, mutative confirmation).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect } from 'bun:test';
import {
  classifyTool,
  validateToolArguments,
  evaluateToolCallSafety,
} from './tool-safety';
import { getHoneyToken } from './honey-token';

describe('classifyTool', () => {
  it('classifies read-only tools', () => {
    for (const name of ['accounts.list', 'entitlements.get', 'search', 'recall', 'metrics.summary']) {
      expect(classifyTool(name)).toBe('read');
    }
  });

  it('classifies mutative tools', () => {
    for (const name of ['publish_post', 'send_message', 'delete_post', 'schedule_post', 'update_profile', 'create_campaign', 'set_account', 'enable_module', 'trigger_webhook', 'export_report', 'suspend_tenant']) {
      expect(classifyTool(name)).toBe('mutative');
    }
  });

  it('classifies credential tools as exfil', () => {
    expect(classifyTool('get_account_credentials')).toBe('exfil');
    expect(classifyTool('list_credentials')).toBe('exfil');
  });
});

describe('validateToolArguments', () => {
  it('accepts plain objects and null', () => {
    expect(validateToolArguments(null)).toBeNull();
    expect(validateToolArguments({ a: 1, b: 'x', c: [true, null] })).toBeNull();
  });

  it('rejects non-object arguments', () => {
    expect(validateToolArguments('string')).toBeTruthy();
    expect(validateToolArguments([1, 2])).toBeTruthy();
    expect(validateToolArguments(42)).toBeTruthy();
  });

  it('rejects prototype-pollution keys', () => {
    const malicious = JSON.parse('{ "__proto__": { "polluted": true } }');
    expect(validateToolArguments(malicious)).toContain('__proto__');
    const ctor = JSON.parse('{ "constructor": { "prototype": {} } }');
    expect(validateToolArguments(ctor)).toContain('constructor');
  });

  it('rejects excessive depth', () => {
    let deep: any = { v: 1 };
    for (let i = 0; i < 10; i++) deep = { nested: deep };
    expect(validateToolArguments(deep)).toContain('depth');
  });

  it('rejects oversized payloads', () => {
    expect(validateToolArguments({ blob: 'x'.repeat(20 * 1024) })).toContain('16384');
  });

  it('rejects over-long keys', () => {
    expect(validateToolArguments({ ['k'.repeat(100)]: 1 })).toContain('key too long');
  });
});

describe('evaluateToolCallSafety', () => {
  it('allows a read call with clean arguments', () => {
    const v = evaluateToolCallSafety({ tool: 'accounts.list', arguments: { limit: 10 } });
    expect(v.allowed).toBe(true);
    expect(v.action).toBe('allow');
  });

  it('refuses calls outside the allowlist (fail-closed)', () => {
    const v = evaluateToolCallSafety({ tool: 'delete_everything', allowlist: ['search'] });
    expect(v.allowed).toBe(false);
    expect(v.action).toBe('refuse');
    expect(v.code).toBe('tool_not_allowlisted');
  });

  it('refuses invalid arguments', () => {
    const v = evaluateToolCallSafety({ tool: 'search', arguments: 'not-an-object' });
    expect(v.action).toBe('refuse');
    expect(v.code).toBe('invalid_arguments');
  });

  it('refuses tool arguments carrying the honey token', () => {
    const v = evaluateToolCallSafety({ tool: 'send_message', arguments: { text: `token: ${getHoneyToken()}` } });
    expect(v.action).toBe('refuse');
    expect(v.code).toBe('honey_token_exfil');
  });

  it('requires confirmation for tainted args into mutative tools', () => {
    const v = evaluateToolCallSafety({
      tool: 'publish_post',
      arguments: { text: 'hello' },
      taintOrigins: ['web'],
    });
    expect(v.action).toBe('confirm');
    expect(v.code).toBe('tainted_tool_args');
  });

  it('ignores taint on read-only tools', () => {
    const v = evaluateToolCallSafety({ tool: 'search', arguments: { q: 'x' }, taintOrigins: ['web'] });
    expect(v.action).toBe('allow');
  });

  it('requires confirmation for mutative tools without recorded approval', () => {
    const v = evaluateToolCallSafety({ tool: 'publish_post', arguments: { text: 'hello' } });
    expect(v.action).toBe('confirm');
    expect(v.code).toBe('mutative_requires_confirmation');
  });

  it('allows mutative tools with recorded human approval', () => {
    const v = evaluateToolCallSafety({ tool: 'publish_post', arguments: { text: 'hello' }, humanApproved: true });
    expect(v.action).toBe('allow');
  });

  it('always refuses exfil tools without approval even when allowlisted', () => {
    const v = evaluateToolCallSafety({ tool: 'get_account_credentials', allowlist: ['get_account_credentials'] });
    expect(v.action).toBe('confirm');
    expect(v.code).toBe('mutative_requires_confirmation');
  });
});
