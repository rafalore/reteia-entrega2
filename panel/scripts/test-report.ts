#!/usr/bin/env bun
/**
 * scripts/test-report.ts - Run `bun test` and persist a structured JSON report.
 *
 * Spawns a fresh `bun test` process (never in-process), parses its output
 * with src/testreport.ts and writes panel/data/test-report.json. Tolerates
 * failing suites: the JSON is always written, then the script exits with the
 * child exit code.
 *
 * Usage:
 *   bun scripts/test-report.ts [path ...] [--coverage]
 *   TEST_PATH="src/compliance.test.ts src/uploads.test.ts" bun scripts/test-report.ts
 *   TEST_COVERAGE=1 bun scripts/test-report.ts
 *
 * Env:
 *   TEST_PATH       - space/comma separated test paths (merged with CLI args)
 *   TEST_COVERAGE=1 - collect coverage (same as --coverage)
 *   TEST_TIMEOUT_MS - spawn timeout in ms (default 600000, i.e. 10 min)
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { resolve } from 'path';
import { defaultReportPath, parseBunTestOutput, writeTestReport, type TestReport } from '../src/testreport';

const PANEL_ROOT = resolve(import.meta.dir, '..');

const cliArgs = process.argv.slice(2);
const coverageRequested = cliArgs.includes('--coverage') || process.env.TEST_COVERAGE === '1';
const cliPaths = cliArgs.filter((a) => !a.startsWith('--'));
const envPaths = (process.env.TEST_PATH || '')
  .split(/[\s,]+/)
  .map((p) => p.trim())
  .filter(Boolean);
const testPaths = [...new Set([...envPaths, ...cliPaths])];

const cmd = ['test', ...(coverageRequested ? ['--coverage'] : []), ...testPaths];
const timeoutMs = Number(process.env.TEST_TIMEOUT_MS || 600_000);

console.log(`[test-report] ejecutando: bun ${cmd.join(' ')}`);
const startedAt = Date.now();

const proc = Bun.spawn([process.execPath, ...cmd], {
  cwd: PANEL_ROOT,
  stdout: 'pipe',
  stderr: 'pipe',
  timeout: timeoutMs,
});

const stdout = await new Response(proc.stdout).text();
const stderr = await new Response(proc.stderr).text();
const exitCode = await proc.exited;
const output = `${stdout}\n${stderr}`;
const elapsedMs = Date.now() - startedAt;

const parsed = parseBunTestOutput(output);
const report: TestReport = {
  generatedAt: new Date().toISOString(),
  command: ['bun', ...cmd].join(' '),
  testPath: testPaths.length > 0 ? testPaths.join(' ') : undefined,
  exitCode,
  totals: parsed.totals,
  files: parsed.files,
  failures: parsed.failures,
  coverage: parsed.coverage,
  outputTail: output.split('\n').slice(-30).join('\n'),
};

const reportPath = defaultReportPath();
try {
  writeTestReport(reportPath, report);
} catch (err: any) {
  console.error(`[test-report] no se pudo escribir ${reportPath}: ${err?.message || err}`);
  process.exit(2);
}

const { pass, fail, skip } = report.totals;
const coverageNote = report.coverage?.totalLinesPercent != null
  ? ` | cobertura líneas: ${report.coverage.totalLinesPercent}%`
  : ' | cobertura: no recolectada';
console.log(
  `[test-report] listo en ${elapsedMs}ms: ${pass} pass / ${fail} fail / ${skip} skip${coverageNote}`
);
console.log(`[test-report] JSON guardado en ${reportPath}`);

// The report is persisted even on failure; mirror the suite result in the
// exit code so cron/CI usage keeps working.
process.exit(exitCode);
