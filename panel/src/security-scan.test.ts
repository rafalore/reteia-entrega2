/**
 * security-scan.test.ts - Tests dependency vulnerability scan helpers
 *
 * Covers severity ranking, report aggregation with summary counts,
 * sorting by severity, reading project dependencies from package.json,
 * and persisting/loading audit reports to and from the filesystem.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { resolve } from 'path';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import {
  buildReport,
  severityRank,
  writeAuditReport,
  loadLastAuditReport,
  readPackageDependencies,
  type Vulnerability,
} from './security-scan';

/**
 * security-scan helpers - Unit tests for report building and I/O.
 */
describe('security-scan helpers', () => {
  // Verifies severity strings are mapped to stable numeric ranks.
  it('ranks severities from critical to info', () => {
    expect(severityRank('critical')).toBe(4);
    expect(severityRank('high')).toBe(3);
    expect(severityRank('moderate')).toBe(2);
    expect(severityRank('medium')).toBe(2);
    expect(severityRank('low')).toBe(1);
    expect(severityRank('info')).toBe(0);
    expect(severityRank('unknown')).toBe(0);
  });

  // Verifies buildReport aggregates counts and sorts vulnerabilities descending by severity.
  it('builds a report with sorted vulnerabilities and summary counts', () => {
    const vulns: Vulnerability[] = [
      { packageName: 'a', id: '1', title: 'Low one', severity: 'low' },
      { packageName: 'b', id: '2', title: 'Critical one', severity: 'critical' },
      { packageName: 'c', id: '3', title: 'High one', severity: 'high' },
    ];

    const report = buildReport(vulns, 'bun-audit', false);

    expect(report.scanner).toBe('bun-audit');
    expect(report.summary.total).toBe(3);
    expect(report.summary.critical).toBe(1);
    expect(report.summary.high).toBe(1);
    expect(report.summary.moderate).toBe(0);
    expect(report.summary.low).toBe(1);
    expect(report.summary.fixApplied).toBe(false);

    // Sorted by severity desc.
    expect(report.vulnerabilities[0].severity).toBe('critical');
    expect(report.vulnerabilities[1].severity).toBe('high');
    expect(report.vulnerabilities[2].severity).toBe('low');
  });

  // Verifies the project's package.json dependencies are read successfully.
  it('reads package dependencies from package.json', () => {
    const deps = readPackageDependencies();
    expect(Object.keys(deps).length).toBeGreaterThan(0);
    expect(deps.hono).toBeString();
    expect(deps.zod).toBeString();
  });

  /**
   * report persistence - Filesystem round-trips for audit reports.
   */
  describe('report persistence', () => {
    // Temporary directory created for each persistence test.
    let tmpDir: string;

    // Full path to the written audit report.
    let reportPath: string;

    beforeEach(() => {
      tmpDir = mkdtempSync(resolve(tmpdir(), 'security-scan-test-'));
      reportPath = resolve(tmpDir, 'dependency-audit.json');
    });

    afterEach(() => {
      rmSync(tmpDir, { recursive: true, force: true });
    });

    // Verifies a report can be serialized and deserialized intact.
    it('writes and loads a report', () => {
      const report = buildReport(
        [
          { packageName: 'x', id: 'GHSA-1', title: 'X', severity: 'high' },
        ],
        'bun-audit',
        false
      );

      writeAuditReport(report, reportPath);
      const loaded = loadLastAuditReport(reportPath);

      expect(loaded).not.toBeNull();
      expect(loaded!.summary.total).toBe(1);
      expect(loaded!.summary.high).toBe(1);
      expect(loaded!.vulnerabilities[0].packageName).toBe('x');
    });

    // Verifies loading a missing report file returns null instead of throwing.
    it('returns null when report does not exist', () => {
      const loaded = loadLastAuditReport(resolve(tmpDir, 'missing.json'));
      expect(loaded).toBeNull();
    });
  });
});
