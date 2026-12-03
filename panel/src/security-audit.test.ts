/**
 * security-audit.test.ts - Unit tests for the continuous security audit (CW-44).
 *
 * Runs the static checks (no dependency scan, no network) against the real
 * panel/src and asserts the audit gate holds: no CRITICAL/HIGH finding may be
 * active outside the baseline. Also unit-tests the secret-line heuristic and
 * the baseline fingerprint round-trip so regressions in the scanner itself
 * are caught without a full audit run.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  findSecretInLine,
  findingFingerprint,
  loadBaseline,
  runSecurityAudit,
  updateBaseline,
  type AuditFinding,
} from '../scripts/security-audit';

const PANEL_ROOT = join(import.meta.dir, '..');

describe('secret line heuristic', () => {
  test('flags realistic hardcoded secrets as CRITICAL', () => {
    const hit = findSecretInLine(`const apiKey = '${'sk-live-9f8e7d' + '6c5b4a3210fedc'}';`);
    expect(hit).not.toBeNull();
    expect(hit!.severity).toBe('CRITICAL');
  });

  test('flags short hardcoded secrets as HIGH', () => {
    const hit = findSecretInLine(`const token = 'abc123secret';`);
    expect(hit).not.toBeNull();
    expect(hit!.severity).toBe('HIGH');
  });

  test('flags hardcoded bearer literals', () => {
    const hit = findSecretInLine(`headers: { authorization: '${'Bearer ghp_16C7e42F292c' + '6912E7710c838347Ae178B4a'}' }`);
    expect(hit).not.toBeNull();
  });

  test('ignores env vars, placeholders, mocks and config keys', () => {
    expect(findSecretInLine(`const key = process.env.API_KEY;`)).toBeNull();
    expect(findSecretInLine(`const key = 'xxxxxxxxxxxx';`)).toBeNull();
    expect(findSecretInLine(`const password = 'test';`)).toBeNull();
    expect(findSecretInLine(`const token = 'placeholder-token';`)).toBeNull();
    expect(findSecretInLine(`const secret = 'YOUR_SECRET_HERE';`)).toBeNull();
    expect(findSecretInLine(`const mode = 'SESSION_SECRET_ENV_NAME';`)).toBeNull();
    // UI labels/placeholders mentioning "Bearer" are not credentials.
    expect(findSecretInLine(`{ name: 'bearer_token', label: 'Bearer token (API v2, opcional)', type: 'password' }`)).toBeNull();
    expect(findSecretInLine(`placeholder="Bearer token, sk-or-..., sk-..."`)).toBeNull();
  });
});

describe('baseline round-trip', () => {
  test('updateBaseline writes fingerprints that loadBaseline reads back', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sec-audit-'));
    const baselinePath = join(dir, 'audit-baseline.md');
    try {
      const finding: AuditFinding = {
        rule: 'xss',
        severity: 'MEDIUM',
        file: join(PANEL_ROOT, 'src', 'views.ts'),
        line: 1,
        message: 'm',
        snippet: 'a.innerHTML = `${b}`;',
        recommendation: 'r',
      };
      const fp = findingFingerprint(PANEL_ROOT, finding);
      updateBaseline(baselinePath, [fp]);
      const loaded = loadBaseline(baselinePath);
      expect(loaded.has(fp)).toBe(true);
      const content = readFileSync(baselinePath, 'utf-8');
      expect(content).toContain(fp);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('continuous audit gate', () => {
  test('no CRITICAL/HIGH finding is active outside the baseline', async () => {
    const result = await runSecurityAudit({
      root: PANEL_ROOT,
      includeDependencies: false,
    });
    const gateFailures = result.findings.filter(
      (f) => f.severity === 'CRITICAL' || f.severity === 'HIGH'
    );
    expect(gateFailures).toEqual([]);
  }, 60_000);

  test('security-headers check passes (CSP/HSTS wired)', async () => {
    const result = await runSecurityAudit({
      root: PANEL_ROOT,
      includeDependencies: false,
    });
    expect(result.findings.filter((f) => f.rule === 'security-headers')).toEqual([]);
  }, 60_000);

  test('every public admin route is a documented intentional exception', async () => {
    const result = await runSecurityAudit({
      root: PANEL_ROOT,
      includeDependencies: false,
    });
    const authFindings = result.findings.filter((f) => f.rule === 'auth-routes');
    expect(authFindings).toEqual([]);
    // The only public admin routes are the documented ones (notes, not findings).
    const publicAdminNotes = result.notes.filter(
      (n) => n.rule === 'auth-routes' && n.message.startsWith('Public admin route')
    );
    expect(publicAdminNotes.length).toBeGreaterThan(0);
  }, 60_000);
});
