/**
 * test-reports.ts - Coverage/test report runner and persistence.
 *
 * Runs the Bun test suite, parses coverage output, persists JSON/HTML/LCOV
 * reports, and exposes helpers to list, delete and compare historical runs.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { resolve, basename } from 'path';
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'fs';
import { db } from './db';
import { logger } from './logger';

export interface SingleTestResult {
  name: string;
  status: 'pass' | 'fail' | 'skip';
  durationMs?: number;
}

export interface CoverageFile {
  path: string;
  functionsPercent: number;
  linesPercent: number;
  uncoveredLines?: string;
}

export interface TestRunResult {
  status: 'success' | 'failure' | 'error';
  passed: number;
  failed: number;
  skipped: number;
  durationMs: number;
  tests: SingleTestResult[];
  coveragePercent?: number;
  functionsCoveragePercent?: number;
  linesCoveragePercent?: number;
  filesTested: number;
  filesTotal: number;
  files: CoverageFile[];
  rawStdout: string;
  rawStderr: string;
  lcovReport?: string;
  startedAt: string;
  finishedAt: string;
  summary: {
    totalTests: number;
    totalFiles: number;
    message?: string;
  };
}

export interface TestReportRecord {
  id: number;
  status: string;
  passed: number;
  failed: number;
  skipped: number;
  duration_ms: number;
  coverage_percent: number | null;
  coverage_functions_percent: number | null;
  coverage_lines_percent: number | null;
  files_tested: number | null;
  files_total: number | null;
  summary_json: string;
  files_json: string;
  tests_json: string;
  flaky_tests_json: string;
  html_report: string | null;
  lcov_report: string | null;
  raw_stdout: string | null;
  raw_stderr: string | null;
  started_at: string;
  finished_at: string;
}

export interface FlakyTest {
  name: string;
  passes: number;
  failures: number;
  lastStatus: 'pass' | 'fail';
}

export interface CoverageTrendPoint {
  startedAt: string;
  coveragePercent: number | null;
  linesCoveragePercent: number | null;
}

export const REPORTS_DIR = resolve(import.meta.dir, '..', 'reports');

function ensureReportsDir(): void {
  if (!existsSync(REPORTS_DIR)) mkdirSync(REPORTS_DIR, { recursive: true });
}

function parseCoverageTable(stdout: string): { files: CoverageFile[]; totals?: { functionsPercent: number; linesPercent: number } } {
  const files: CoverageFile[] = [];
  let totals: { functionsPercent: number; linesPercent: number } | undefined;
  const lines = stdout.split('\n');
  let inTable = false;
  for (const line of lines) {
    if (line.startsWith('File')) {
      inTable = true;
      continue;
    }
    if (inTable && line.startsWith('---')) continue;
    if (inTable && line.trim() === '') {
      inTable = false;
      continue;
    }
    if (!inTable) continue;
    const parts = line.split('|').map(s => s.trim());
    if (parts.length < 3) continue;
    const filePath = parts[0];
    const funcs = parseFloat(parts[1]) || 0;
    const linesPct = parseFloat(parts[2]) || 0;
    const uncovered = parts[3];
    if (filePath === 'All files') {
      totals = { functionsPercent: funcs, linesPercent: linesPct };
    } else {
      files.push({
        path: filePath.replace(/^\s+/, ''),
        functionsPercent: funcs,
        linesPercent: linesPct,
        uncoveredLines: uncovered && uncovered !== '' ? uncovered : undefined,
      });
    }
  }
  return { files, totals };
}

function parseTestResults(stdout: string): {
  passed: number;
  failed: number;
  skipped: number;
  durationMs: number;
  filesTested: number;
  filesTotal: number;
  tests: SingleTestResult[];
} {
  let passed = 0;
  let failed = 0;
  let skipped = 0;
  let durationMs = 0;
  let filesTested = 0;
  let filesTotal = 0;
  const tests: SingleTestResult[] = [];

  for (const line of stdout.split('\n')) {
    const passMatch = line.match(/(\d+)\s+pass/i);
    if (passMatch) passed = parseInt(passMatch[1], 10);
    const failMatch = line.match(/(\d+)\s+fail/i);
    if (failMatch) failed = parseInt(failMatch[1], 10);
    const skipMatch = line.match(/(\d+)\s+skip/i);
    if (skipMatch) skipped = parseInt(skipMatch[1], 10);
    const ranMatch = line.match(/Ran\s+(\d+)\s+tests?\s+across\s+(\d+)\s+files?\.?\s*\[([\d.]+)ms\]/i);
    if (ranMatch) {
      filesTested = parseInt(ranMatch[2], 10);
      filesTotal = parseInt(ranMatch[2], 10);
      durationMs = Math.round(parseFloat(ranMatch[3]));
    }
    const singleMatch = line.match(/^\((pass|fail|skip)\)\s+(.+?)\s+\[([\d.]+)ms\]$/i);
    if (singleMatch) {
      tests.push({
        name: singleMatch[2].trim(),
        status: singleMatch[1].toLowerCase() as 'pass' | 'fail' | 'skip',
        durationMs: Math.round(parseFloat(singleMatch[3])),
      });
    }
  }

  // Fallback: if per-test parsing did not match but totals are present, synthesize a suite entry.
  if (tests.length === 0 && (passed || failed || skipped)) {
    tests.push({ name: 'Suite total', status: failed > 0 ? 'fail' : 'pass' });
  }

  return { passed, failed, skipped, durationMs, filesTested, filesTotal, tests };
}

async function defaultSpawnRunner(
  command: string[],
  options?: { cwd?: string; env?: Record<string, string> }
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  return new Promise((resolve, reject) => {
    const proc = Bun.spawn(command, {
      cwd: options?.cwd,
      env: { ...process.env, ...(options?.env || {}) },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const stdoutChunks: Uint8Array[] = [];
    const stderrChunks: Uint8Array[] = [];
    proc.stdout.pipeTo(
      new WritableStream({
        write(chunk) {
          stdoutChunks.push(chunk);
        },
      })
    );
    proc.stderr.pipeTo(
      new WritableStream({
        write(chunk) {
          stderrChunks.push(chunk);
        },
      })
    );
    proc.exited
      .then((exitCode) => {
        const decoder = new TextDecoder();
        const stdout = decoder.decode(Buffer.concat(stdoutChunks));
        const stderr = decoder.decode(Buffer.concat(stderrChunks));
        resolve({ stdout, stderr, exitCode });
      })
      .catch(reject);
  });
}

export async function runTestsAndCollectCoverage(options?: {
  command?: string[];
  coverageDir?: string;
  env?: Record<string, string>;
  spawnRunner?: (
    command: string[],
    options?: { cwd?: string; env?: Record<string, string> }
  ) => Promise<{ stdout: string; stderr: string; exitCode: number }>;
}): Promise<TestRunResult> {
  ensureReportsDir();
  const startedAt = new Date().toISOString();
  const coverageDir = options?.coverageDir || resolve(REPORTS_DIR, `coverage-${Date.now()}`);
  if (!existsSync(coverageDir)) mkdirSync(coverageDir, { recursive: true });

  const command =
    options?.command ||
    [
      'bun',
      'test',
      '--coverage',
      '--coverage-reporter=lcov',
      '--coverage-reporter=text',
      `--coverage-dir=${coverageDir}`,
    ];
  const projectRoot = resolve(import.meta.dir, '..');

  const run = options?.spawnRunner || defaultSpawnRunner;
  const { stdout, stderr, exitCode } = await run(command, {
    cwd: projectRoot,
    env: { ...process.env, ...(options?.env || {}), NODE_ENV: 'test' },
  });

  const lcovPath = resolve(coverageDir, 'lcov.info');
  const lcovReport = existsSync(lcovPath) ? readFileSync(lcovPath, 'utf-8') : undefined;

  const { passed, failed, skipped, durationMs, filesTested, filesTotal, tests } = parseTestResults(stdout);
  const { files, totals } = parseCoverageTable(stdout);

  const finishedAt = new Date().toISOString();

  let status: TestRunResult['status'] = failed > 0 ? 'failure' : 'success';
  if (exitCode !== 0 && failed === 0) status = 'error';

  return {
    status,
    passed,
    failed,
    skipped,
    durationMs,
    tests,
    coveragePercent: totals ? Number(((totals.functionsPercent + totals.linesPercent) / 2).toFixed(2)) : undefined,
    functionsCoveragePercent: totals?.functionsPercent,
    linesCoveragePercent: totals?.linesPercent,
    filesTested,
    filesTotal,
    files,
    rawStdout: stdout,
    rawStderr: stderr,
    lcovReport,
    startedAt,
    finishedAt,
    summary: {
      totalTests: passed + failed + skipped,
      totalFiles: filesTotal,
      message: exitCode !== 0 && failed === 0 ? (stderr || stdout).slice(0, 500) : undefined,
    },
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function generateHtmlReport(result: TestRunResult, id: number): string {
  const coverageFiles = result.files
    .map(
      (f) => `
    <tr>
      <td>${escapeHtml(f.path)}</td>
      <td>${f.functionsPercent.toFixed(2)}%</td>
      <td>${f.linesPercent.toFixed(2)}%</td>
      <td>${f.uncoveredLines ? escapeHtml(f.uncoveredLines) : '-'}</td>
    </tr>
  `
    )
    .join('');

  const statusLabel = result.status === 'success' ? 'OK' : result.status === 'failure' ? 'Fallas' : 'Error';
  const statusClass = result.status === 'success' ? 'success' : result.status === 'failure' ? 'failure' : 'error';

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <title>Reporte de tests #${id}</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 960px; margin: 2rem auto; padding: 0 1rem; color: #111; }
    h1 { font-size: 1.5rem; }
    .summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 1rem; margin: 1rem 0; }
    .card { border: 1px solid #ddd; border-radius: 8px; padding: 1rem; text-align: center; }
    .card strong { display: block; font-size: 1.5rem; }
    .success { color: #16a34a; }
    .failure { color: #dc2626; }
    .error { color: #ea580c; }
    table { width: 100%; border-collapse: collapse; margin-top: 1rem; }
    th, td { text-align: left; padding: .5rem; border-bottom: 1px solid #eee; }
    th { background: #f8f8f8; }
    pre { background: #f4f4f4; padding: 1rem; overflow-x: auto; border-radius: 6px; }
  </style>
</head>
<body>
  <h1>Reporte de tests #${id}</h1>
  <p>Generado: ${escapeHtml(result.finishedAt)}</p>
  <div class="summary">
    <div class="card"><strong class="${statusClass}">${statusLabel}</strong>Estado</div>
    <div class="card"><strong>${result.passed}</strong>Pass</div>
    <div class="card"><strong>${result.failed}</strong>Fail</div>
    <div class="card"><strong>${result.skipped}</strong>Skip</div>
    <div class="card"><strong>${result.coveragePercent?.toFixed(2) ?? '-'}%</strong>Cobertura</div>
    <div class="card"><strong>${(result.durationMs / 1000).toFixed(2)}s</strong>Duraci&oacute;n</div>
  </div>
  <h2>Cobertura por archivo</h2>
  <table>
    <thead><tr><th>Archivo</th><th>% Funcs</th><th>% Lines</th><th>L&iacute;neas sin cubrir</th></tr></thead>
    <tbody>${coverageFiles}</tbody>
  </table>
  <h2>Salida</h2>
  <pre>${escapeHtml(result.rawStdout)}</pre>
  ${result.rawStderr ? `<h2>Stderr</h2><pre>${escapeHtml(result.rawStderr)}</pre>` : ''}
</body>
</html>`;
}

export async function saveTestReport(result: TestRunResult): Promise<TestReportRecord> {
  ensureReportsDir();
  const flakyTests = detectFlakyTests(10);

  const summary = {
    ...result.summary,
    status: result.status,
  };

  const stmt = db.prepare(`
    INSERT INTO test_reports (
      status, passed, failed, skipped, duration_ms,
      coverage_percent, coverage_functions_percent, coverage_lines_percent,
      files_tested, files_total, summary_json, files_json, tests_json, flaky_tests_json,
      raw_stdout, raw_stderr, started_at, finished_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const info = stmt.run(
    result.status,
    result.passed,
    result.failed,
    result.skipped,
    result.durationMs,
    result.coveragePercent ?? null,
    result.functionsCoveragePercent ?? null,
    result.linesCoveragePercent ?? null,
    result.filesTested,
    result.filesTotal,
    JSON.stringify(summary),
    JSON.stringify(result.files),
    JSON.stringify(result.tests),
    JSON.stringify(flakyTests),
    result.rawStdout,
    result.rawStderr,
    result.startedAt,
    result.finishedAt
  );

  const id = Number(info.lastInsertRowid);
  const htmlReport = generateHtmlReport(result, id);
  const htmlPath = resolve(REPORTS_DIR, `test-report-${id}.html`);
  writeFileSync(htmlPath, htmlReport, 'utf-8');

  let lcovPublicPath: string | null = null;
  if (result.lcovReport) {
    const lcovPath = resolve(REPORTS_DIR, `test-report-${id}.lcov`);
    writeFileSync(lcovPath, result.lcovReport, 'utf-8');
    lcovPublicPath = `/reports/test-report-${id}.lcov`;
  }

  db.prepare('UPDATE test_reports SET html_report = ?, lcov_report = ? WHERE id = ?').run(
    `/reports/test-report-${id}.html`,
    lcovPublicPath,
    id
  );

  return getTestReportById(id)!;
}

export function listTestReports(limit = 50, offset = 0): TestReportRecord[] {
  return db.prepare('SELECT * FROM test_reports ORDER BY started_at DESC LIMIT ? OFFSET ?').all(limit, offset) as TestReportRecord[];
}

export function getTestReportById(id: number): TestReportRecord | undefined {
  return (db.prepare('SELECT * FROM test_reports WHERE id = ?').get(id) as TestReportRecord | null) ?? undefined;
}

export function deleteTestReport(id: number): boolean {
  const report = getTestReportById(id);
  if (!report) return false;
  db.prepare('DELETE FROM test_reports WHERE id = ?').run(id);
  try {
    const htmlPath = resolve(REPORTS_DIR, basename(report.html_report || ''));
    if (existsSync(htmlPath)) rmSync(htmlPath);
    const lcovPath = resolve(REPORTS_DIR, `test-report-${id}.lcov`);
    if (existsSync(lcovPath)) rmSync(lcovPath);
  } catch (err) {
    logger.error(`Failed to clean up test report files for ${id}: ${err}`);
  }
  return true;
}

export function detectFlakyTests(recentCount = 10): FlakyTest[] {
  // Process reports in chronological order so lastStatus reflects the most recent run.
  // Secondary sort by id breaks ties when multiple runs share the same started_at timestamp.
  const reports = listTestReports(recentCount).sort(
    (a, b) => a.started_at.localeCompare(b.started_at) || a.id - b.id
  );
  const counts = new Map<string, { passes: number; failures: number; lastStatus: 'pass' | 'fail' }>();

  for (const report of reports) {
    try {
      const tests = JSON.parse(report.tests_json) as SingleTestResult[];
      if (!Array.isArray(tests)) continue;
      for (const test of tests) {
        if (!test.name || typeof test.name !== 'string') continue;
        const current = counts.get(test.name) || { passes: 0, failures: 0, lastStatus: 'pass' };
        if (test.status === 'pass') current.passes += 1;
        else if (test.status === 'fail') current.failures += 1;
        current.lastStatus = test.status === 'pass' ? 'pass' : 'fail';
        counts.set(test.name, current);
      }
    } catch {
      continue;
    }
  }

  return Array.from(counts.entries())
    .map(([name, { passes, failures, lastStatus }]) => ({ name, passes, failures, lastStatus }))
    .filter((t) => t.passes > 0 && t.failures > 0)
    .sort((a, b) => b.failures - a.failures);
}

export function getCoverageTrend(points = 20): { startedAt: string; coveragePercent: number | null; linesCoveragePercent: number | null }[] {
  const rows = db
    .prepare(
      'SELECT started_at, coverage_percent, coverage_lines_percent FROM test_reports ORDER BY started_at DESC, id DESC LIMIT ?'
    )
    .all(points) as TestReportRecord[];
  return rows.reverse().map((r) => ({
    startedAt: r.started_at,
    coveragePercent: r.coverage_percent,
    linesCoveragePercent: r.coverage_lines_percent,
  }));
}
