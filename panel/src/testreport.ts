/**
 * testreport.ts - Structured parsing and persistence for `bun test` runs.
 *
 * Pure helpers shared by the CLI runner (scripts/test-report.ts), the admin
 * dashboard routes (src/testreport-routes.ts) and the unit tests
 * (src/testreport.test.ts). No DB access here on purpose: the last run is
 * persisted as a JSON document under panel/data/.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { dirname, resolve } from 'path';

/**
 * @summary Per-file aggregated result of a `bun test` run.
 */
export interface TestFileResult {
  file: string;
  pass: number;
  fail: number;
  skip: number;
  durationMs: number;
}

/**
 * @summary A single failed test with its captured error message.
 */
export interface TestFailure {
  file: string;
  test: string;
  message: string;
}

/**
 * @summary Coverage entry parsed from the `bun test --coverage` table.
 */
export interface CoverageEntry {
  file: string;
  funcsPercent: number | null;
  linesPercent: number | null;
}

/**
 * @summary Coverage summary of a run (null when coverage was not collected).
 */
export interface CoverageSummary {
  totalFuncsPercent: number | null;
  totalLinesPercent: number | null;
  files: CoverageEntry[];
}

/**
 * @summary Structured result of one `bun test` execution.
 */
export interface TestReport {
  generatedAt: string;
  command: string;
  testPath?: string;
  exitCode: number;
  totals: {
    pass: number;
    fail: number;
    skip: number;
    expects: number;
    files: number;
    durationMs: number;
  };
  files: TestFileResult[];
  failures: TestFailure[];
  coverage: CoverageSummary | null;
  outputTail: string;
}

/**
 * @summary Result of parsing raw `bun test` stdout/stderr.
 */
export interface ParsedTestOutput {
  totals: TestReport['totals'];
  files: TestFileResult[];
  failures: TestFailure[];
  coverage: CoverageSummary | null;
}

const FILE_HEADER_RE = /^(\S.*?\.test\.tsx?):\s*$/;
const TEST_LINE_RE = /^\((pass|fail|skip)\)\s+(.+?)(?:\s+\[([\d.]+)(m?s)\])?\s*$/;
const PASS_RE = /^\s*(\d+)\s+pass\s*$/;
const FAIL_RE = /^\s*(\d+)\s+fail\s*$/;
const SKIP_RE = /^\s*(\d+)\s+skip\s*$/;
const EXPECTS_RE = /(\d+)\s+expect\(\)\s+calls/;
const RAN_RE = /Ran\s+(\d+)\s+tests?\s+across\s+(\d+)\s+files?\.?\s*\[([\d.]+)(m?s)\]/;
const COVERAGE_HEADER_RE = /%\s*Funcs\s*\|\s*%\s*Lines/;
const COVERAGE_ROW_RE = /^\s*(.+?)\s*\|\s*([\d.]+)?\s*\|\s*([\d.]+)?\s*\|/;
// Lines that are source frames of a bun failure report, not the message.
const CODE_FRAME_RE = /^\s*(\d+)\s*\||^\s*\^\s*$|\|(\d+)\s*\||^\s+at\s/;

/**
 * @summary Parse the duration of a single test line into milliseconds.
 */
function durationToMs(value: string, unit: string): number {
  const n = Number(value);
  if (Number.isNaN(n)) return 0;
  return unit === 's' ? Math.round(n * 1000) : Math.round(n);
}

/**
 * @summary Parse raw `bun test` output into a structured summary.
 *
 * Understands the real Bun 1.3.x reporter format: per-file sections with
 * `(pass) describe > test [Nms]` lines, error blocks emitted before the
 * `(fail)` line, aggregate counters (`N pass`, `N fail`, `N skip`,
 * `N expect() calls`) and the `Ran N tests across M files. [Xms]` trailer,
 * plus the optional `--coverage` table (`File | % Funcs | % Lines`).
 *
 * @param output - Combined stdout/stderr of the `bun test` process.
 * @returns Structured totals, per-file results, failures and coverage.
 */
export function parseBunTestOutput(output: string): ParsedTestOutput {
  const files = new Map<string, TestFileResult>();
  const failures: TestFailure[] = [];
  const coverageFiles: CoverageEntry[] = [];
  let coverageTotal: CoverageEntry | null = null;
  let currentFile = '';
  let contextLines: string[] = [];
  let coverageMode = false;
  const totals = { pass: 0, fail: 0, skip: 0, expects: 0, files: 0, durationMs: 0 };

  const fileEntry = (name: string): TestFileResult => {
    let entry = files.get(name);
    if (!entry) {
      entry = { file: name, pass: 0, fail: 0, skip: 0, durationMs: 0 };
      files.set(name, entry);
    }
    return entry;
  };

  for (const rawLine of output.split('\n')) {
    const line = rawLine.replace(/\r$/, '');

    const header = line.match(FILE_HEADER_RE);
    if (header) {
      currentFile = header[1];
      fileEntry(currentFile);
      contextLines = [];
      continue;
    }

    const testLine = line.match(TEST_LINE_RE);
    if (testLine) {
      const status = testLine[1] as 'pass' | 'fail' | 'skip';
      const name = testLine[2];
      const durationMs = testLine[3] ? durationToMs(testLine[3], testLine[4]) : 0;
      const entry = fileEntry(currentFile || '(sin archivo)');
      entry[status] += 1;
      entry.durationMs += durationMs;
      if (status === 'fail') {
        const message = contextLines
          .filter((l) => !CODE_FRAME_RE.test(l))
          .join('\n')
          .trim()
          .slice(0, 2000);
        failures.push({ file: entry.file, test: name, message: message || '(sin mensaje de error)' });
      }
      contextLines = [];
      continue;
    }

    const pass = line.match(PASS_RE);
    if (pass) {
      totals.pass = Number(pass[1]);
      coverageMode = false;
      contextLines = [];
      continue;
    }
    const fail = line.match(FAIL_RE);
    if (fail) {
      totals.fail = Number(fail[1]);
      contextLines = [];
      continue;
    }
    const skip = line.match(SKIP_RE);
    if (skip) {
      totals.skip = Number(skip[1]);
      contextLines = [];
      continue;
    }
    const expects = line.match(EXPECTS_RE);
    if (expects) {
      totals.expects = Number(expects[1]);
      contextLines = [];
      continue;
    }
    const ran = line.match(RAN_RE);
    if (ran) {
      totals.files = Number(ran[2]);
      totals.durationMs = durationToMs(ran[3], ran[4]);
      contextLines = [];
      continue;
    }

    if (COVERAGE_HEADER_RE.test(line)) {
      coverageMode = true;
      contextLines = [];
      continue;
    }
    if (coverageMode) {
      const row = line.match(COVERAGE_ROW_RE);
      if (row && !/^\s*-+/.test(line)) {
        const entry: CoverageEntry = {
          file: row[1].trim(),
          funcsPercent: row[2] !== undefined && row[2] !== '' ? Number(row[2]) : null,
          linesPercent: row[3] !== undefined && row[3] !== '' ? Number(row[3]) : null,
        };
        if (entry.file === 'All files') coverageTotal = entry;
        else coverageFiles.push(entry);
        continue;
      }
      if (line.trim() !== '' && !/^\s*-+/.test(line)) coverageMode = false;
    }

    if (line.trim() !== '' && !line.startsWith('bun test v')) {
      contextLines.push(line);
      if (contextLines.length > 40) contextLines.shift();
    }
  }

  const coverage: CoverageSummary | null =
    coverageTotal || coverageFiles.length > 0
      ? {
          totalFuncsPercent: coverageTotal?.funcsPercent ?? null,
          totalLinesPercent: coverageTotal?.linesPercent ?? null,
          files: coverageFiles,
        }
      : null;

  return { totals, files: Array.from(files.values()), failures, coverage };
}

/**
 * @summary Read the last persisted test report, degrading to null.
 *
 * Missing file or invalid JSON both yield null so the dashboard can render
 * its empty state instead of crashing.
 *
 * @param jsonPath - Absolute path to the report JSON.
 * @returns The parsed report, or null when absent/corrupt.
 */
export function readTestReport(jsonPath: string): TestReport | null {
  try {
    if (!existsSync(jsonPath)) return null;
    const raw = readFileSync(jsonPath, 'utf-8');
    const parsed = JSON.parse(raw) as TestReport;
    if (!parsed || typeof parsed !== 'object' || !parsed.totals) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * @summary Persist a test report as JSON, creating the directory if needed.
 *
 * @param jsonPath - Absolute path to the report JSON.
 * @param report - Structured report to persist.
 */
export function writeTestReport(jsonPath: string, report: TestReport): void {
  mkdirSync(dirname(jsonPath), { recursive: true });
  writeFileSync(jsonPath, JSON.stringify(report, null, 2));
}

/**
 * @summary Whether a report is older than the given age (default 24 h).
 *
 * @param report - The report to check.
 * @param maxAgeMs - Maximum age in milliseconds (default 24 h).
 * @param now - Reference timestamp (default Date.now()).
 */
export function isReportStale(report: TestReport, maxAgeMs = 24 * 60 * 60 * 1000, now = Date.now()): boolean {
  const generated = Date.parse(report.generatedAt);
  if (Number.isNaN(generated)) return true;
  return now - generated > maxAgeMs;
}

/**
 * @summary Metadata stored inside the run lock file.
 */
export interface RunLock {
  owner: string;
  pid: number;
  since: string;
}

/**
 * @summary Try to acquire the run lock (fails when another run holds it).
 *
 * @param lockPath - Absolute path of the lock file.
 * @param owner - Human-readable owner (username) for diagnostics.
 * @returns True when the lock was acquired.
 */
export function acquireRunLock(lockPath: string, owner: string): boolean {
  try {
    mkdirSync(dirname(lockPath), { recursive: true });
    const payload = JSON.stringify({ owner, pid: process.pid, since: new Date().toISOString() } satisfies RunLock);
    writeFileSync(lockPath, payload, { flag: 'wx' });
    return true;
  } catch {
    return false;
  }
}

/**
 * @summary Read the current lock, or null when nobody holds it.
 */
export function readRunLock(lockPath: string): RunLock | null {
  try {
    if (!existsSync(lockPath)) return null;
    return JSON.parse(readFileSync(lockPath, 'utf-8')) as RunLock;
  } catch {
    return null;
  }
}

/**
 * @summary Whether the run lock is currently held.
 */
export function isRunLocked(lockPath: string): boolean {
  return existsSync(lockPath);
}

/**
 * @summary Release the run lock (never throws).
 */
export function releaseRunLock(lockPath: string): void {
  try {
    rmSync(lockPath, { force: true });
  } catch {
    // Best effort: a stale lock is surfaced by the dashboard.
  }
}

/**
 * @summary Default path of the persisted report JSON (panel/data/).
 */
export function defaultReportPath(): string {
  return resolve(import.meta.dir, '..', 'data', 'test-report.json');
}

/**
 * @summary Default path of the run lock file (panel/data/).
 */
export function defaultLockPath(): string {
  return resolve(import.meta.dir, '..', 'data', 'test-report.lock');
}
