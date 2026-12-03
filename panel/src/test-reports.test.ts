/**
 * test-reports.test.ts - Unit tests for the test-reports module.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } from 'fs';
import { tmpdir } from 'os';
import { resolve } from 'path';
import { db } from './db';
import {
  REPORTS_DIR,
  type TestRunResult,
  runTestsAndCollectCoverage,
  saveTestReport,
  listTestReports,
  getTestReportById,
  deleteTestReport,
  detectFlakyTests,
  getCoverageTrend,
} from './test-reports';

function makeStdout(opts: {
  passed?: number;
  failed?: number;
  skipped?: number;
  files?: number;
  duration?: number;
  tests?: { name: string; status: 'pass' | 'fail' | 'skip'; durationMs: number }[];
} = {}): string {
  const passed = opts.passed ?? 1;
  const failed = opts.failed ?? 0;
  const skipped = opts.skipped ?? 0;
  const files = opts.files ?? 1;
  const duration = opts.duration ?? 120;
  const tests = opts.tests ?? [{ name: 'sample test', status: 'pass' as const, durationMs: 10 }];

  const lines: string[] = [
    `Ran ${passed + failed + skipped} tests across ${files} files. [${duration}.00ms]`,
    `${passed} pass`,
    `${failed} fail`,
    `${skipped} skip`,
    '',
    'File | % Funcs | % Lines | Uncovered Lines',
    '---|---|---|---',
    'src/sample.ts | 80.00 | 75.00 | 10-12',
    'src/other.ts | 90.00 | 85.00 |',
    `All files | 85.00 | 80.00 |`,
    '',
    ...tests.map((t) => `(${t.status}) ${t.name} [${t.durationMs}.00ms]`),
  ];
  return lines.join('\n');
}

function mockRunner(result: {
  stdout: string;
  stderr?: string;
  exitCode?: number;
}): (
  command: string[],
  options?: { cwd?: string; env?: Record<string, string> }
) => Promise<{ stdout: string; stderr: string; exitCode: number }> {
  return async () => ({
    stdout: result.stdout,
    stderr: result.stderr ?? '',
    exitCode: result.exitCode ?? 0,
  });
}

describe('test-reports module', () => {
  const createdIds: number[] = [];
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const id of createdIds) {
      deleteTestReport(id);
      for (const ext of ['.html', '.lcov']) {
        const p = resolve(REPORTS_DIR, `test-report-${id}${ext}`);
        if (existsSync(p)) rmSync(p);
      }
    }
    createdIds.length = 0;
    for (const dir of tempDirs) {
      if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
    }
    tempDirs.length = 0;
    db.prepare('DELETE FROM test_reports').run();
  });

  it('parses coverage and test output from a mocked runner', async () => {
    const coverageDir = mkdtempSync(resolve(tmpdir(), 'tr-cov-'));
    tempDirs.push(coverageDir);
    const lcov = 'TN:\nSF:src/sample.ts\nend_of_record\n';
    writeFileSync(resolve(coverageDir, 'lcov.info'), lcov, 'utf-8');

    const result = await runTestsAndCollectCoverage({
      coverageDir,
      spawnRunner: mockRunner({ stdout: makeStdout({ passed: 3, failed: 1, skipped: 1, files: 2, duration: 150 }) }),
    });

    expect(result.status).toBe('failure');
    expect(result.passed).toBe(3);
    expect(result.failed).toBe(1);
    expect(result.skipped).toBe(1);
    expect(result.durationMs).toBe(150);
    expect(result.filesTested).toBe(2);
    expect(result.filesTotal).toBe(2);
    expect(result.coveragePercent).toBe(82.5);
    expect(result.functionsCoveragePercent).toBe(85);
    expect(result.linesCoveragePercent).toBe(80);
    expect(result.files.length).toBe(2);
    expect(result.files.find((f) => f.path === 'src/sample.ts')?.linesPercent).toBe(75);
    expect(result.lcovReport).toBe(lcov);
  });

  it('returns error status when the runner exits nonzero without reported failures', async () => {
    const coverageDir = mkdtempSync(resolve(tmpdir(), 'tr-cov-'));
    tempDirs.push(coverageDir);

    const result = await runTestsAndCollectCoverage({
      coverageDir,
      spawnRunner: mockRunner({
        stdout: makeStdout({ passed: 2, failed: 0, skipped: 0, files: 1 }),
        stderr: 'coverage provider failed',
        exitCode: 1,
      }),
    });

    expect(result.status).toBe('error');
    expect(result.passed).toBe(2);
    expect(result.failed).toBe(0);
    expect(result.summary.message).toContain('coverage provider failed');
  });

  it('saves a report and writes html/lcov files', async () => {
    const coverageDir = mkdtempSync(resolve(tmpdir(), 'tr-cov-'));
    tempDirs.push(coverageDir);
    const lcov = 'TN:\nSF:src/sample.ts\nend_of_record\n';
    writeFileSync(resolve(coverageDir, 'lcov.info'), lcov, 'utf-8');

    const result = await runTestsAndCollectCoverage({
      coverageDir,
      spawnRunner: mockRunner({ stdout: makeStdout({ passed: 3, failed: 0, skipped: 0, files: 2 }) }),
    });

    const report = await saveTestReport(result);
    createdIds.push(report.id);

    expect(report.status).toBe('success');
    expect(report.passed).toBe(3);
    expect(report.html_report).toMatch(/^\/reports\/test-report-\d+\.html$/);
    expect(report.lcov_report).toMatch(/^\/reports\/test-report-\d+\.lcov$/);

    const htmlPath = resolve(REPORTS_DIR, `test-report-${report.id}.html`);
    const lcovPath = resolve(REPORTS_DIR, `test-report-${report.id}.lcov`);
    expect(existsSync(htmlPath)).toBe(true);
    expect(existsSync(lcovPath)).toBe(true);
    expect(readFileSyncUtf8(htmlPath)).toContain('Reporte de tests');
    expect(readFileSyncUtf8(lcovPath)).toBe(lcov);

    const fromDb = getTestReportById(report.id);
    expect(fromDb).toBeDefined();
    expect(fromDb!.id).toBe(report.id);
  });

  it('lists, retrieves and deletes reports', async () => {
    const coverageDir = mkdtempSync(resolve(tmpdir(), 'tr-cov-'));
    tempDirs.push(coverageDir);
    writeFileSync(resolve(coverageDir, 'lcov.info'), '', 'utf-8');

    const result = await runTestsAndCollectCoverage({
      coverageDir,
      spawnRunner: mockRunner({ stdout: makeStdout() }),
    });
    const report = await saveTestReport(result);
    createdIds.push(report.id);

    const list = listTestReports(10);
    expect(list.some((r) => r.id === report.id)).toBe(true);

    const found = getTestReportById(report.id);
    expect(found?.status).toBe('success');

    const deleted = deleteTestReport(report.id);
    expect(deleted).toBe(true);
    createdIds.splice(createdIds.indexOf(report.id), 1);

    expect(getTestReportById(report.id)).toBeUndefined();
    expect(deleteTestReport(report.id)).toBe(false);
  });

  it('detects flaky tests from recent reports', async () => {
    const coverageDir = mkdtempSync(resolve(tmpdir(), 'tr-cov-'));
    tempDirs.push(coverageDir);
    writeFileSync(resolve(coverageDir, 'lcov.info'), '', 'utf-8');

    const run1 = await runTestsAndCollectCoverage({
      coverageDir,
      spawnRunner: mockRunner({
        stdout: makeStdout({
          passed: 1,
          failed: 0,
          skipped: 0,
          files: 1,
          tests: [{ name: 'auth login', status: 'pass', durationMs: 5 }],
        }),
      }),
    });
    const report1 = await saveTestReport(run1);
    createdIds.push(report1.id);

    const run2 = await runTestsAndCollectCoverage({
      coverageDir,
      spawnRunner: mockRunner({
        stdout: makeStdout({
          passed: 0,
          failed: 1,
          skipped: 0,
          files: 1,
          tests: [{ name: 'auth login', status: 'fail', durationMs: 5 }],
        }),
      }),
    });
    const report2 = await saveTestReport(run2);
    createdIds.push(report2.id);

    const flaky = detectFlakyTests(10);
    expect(flaky.length).toBe(1);
    expect(flaky[0].name).toBe('auth login');
    expect(flaky[0].passes).toBe(1);
    expect(flaky[0].failures).toBe(1);
    expect(flaky[0].lastStatus).toBe('fail');
  });

  it('returns a coverage trend', async () => {
    const coverageDir = mkdtempSync(resolve(tmpdir(), 'tr-cov-'));
    tempDirs.push(coverageDir);
    writeFileSync(resolve(coverageDir, 'lcov.info'), '', 'utf-8');

    const run1 = await runTestsAndCollectCoverage({
      coverageDir,
      spawnRunner: mockRunner({
        stdout: makeStdout({
          passed: 1,
          failed: 0,
          skipped: 0,
          files: 1,
          tests: [{ name: 'a', status: 'pass', durationMs: 1 }],
        }),
      }),
    });
    const report1 = await saveTestReport(run1);
    createdIds.push(report1.id);

    // Second run uses a different coverage table so percentages change.
    const run2 = await runTestsAndCollectCoverage({
      coverageDir,
      spawnRunner: mockRunner({
        stdout: [
          'Ran 1 tests across 1 files. [80.00ms]',
          '1 pass',
          '0 fail',
          '0 skip',
          '',
          'File | % Funcs | % Lines | Uncovered Lines',
          'src/a.ts | 100.00 | 100.00 |',
          'All files | 100.00 | 100.00 |',
          '',
          '(pass) a [1.00ms]',
        ].join('\n'),
      }),
    });
    const report2 = await saveTestReport(run2);
    createdIds.push(report2.id);

    const trend = getCoverageTrend(20);
    expect(trend.length).toBe(2);
    expect(trend[0].startedAt).toBe(report1.started_at);
    expect(trend[1].startedAt).toBe(report2.started_at);
    expect(trend[1].coveragePercent).toBe(100);
  });
});

function readFileSyncUtf8(path: string): string {
  return readFileSync(path, 'utf-8');
}
