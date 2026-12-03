/**
 * testreport.test.ts - Unit tests for the structured `bun test` report.
 *
 * Covers the Bun 1.3.x output parser (with real captured stdout as fixtures),
 * the JSON persistence helpers (missing/corrupt degradation), the run lock
 * semantics and the admin dashboard page render with data and with the empty
 * state.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { describe, it, expect } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  parseBunTestOutput,
  readTestReport,
  writeTestReport,
  isReportStale,
  acquireRunLock,
  readRunLock,
  isRunLocked,
  releaseRunLock,
  type TestReport,
} from './testreport';
import { testReportPage } from './views';

/**
 * makeTmpDir - Fresh throwaway directory for file-based tests.
 */
function makeTmpDir(): string {
  return mkdtempSync(join(tmpdir(), 'testreport-'));
}

/**
 * PASS_ONLY_OUTPUT - Real captured output of `bun test src/compliance.test.ts`
 * (Bun 1.3.14): 11 pass, 0 fail, 0 skip, 163 expect() calls, 1 file.
 */
const PASS_ONLY_OUTPUT = `bun test v1.3.14 (0d9b296a)

src/compliance.test.ts:
[test-setup] env vars set
(pass) compliance checks > cada check devuelve { id, label, ok, detail } [1.44ms]
(pass) compliance checks > privacy-contact OK cuando privacy_contact_email es un email válido [2.59ms]
(pass) compliance checks > privacy-policy-url OK solo con URL http(s) configurada [1.19ms]
(pass) compliance checks > encryption-key OK cuando PANEL_ENCRYPTION_KEY tiene 16+ caracteres [0.70ms]
(pass) compliance checks > audit-active OK cuando hay entradas de auditoría recientes [0.62ms]
(pass) compliance checks > retention-configured OK con las políticas sembradas por defecto [0.37ms]
(pass) compliance checks > rbac-active OK con roles y permisos sembrados [0.38ms]
(pass) compliance checks > deletion-workflow OK con las tablas GDPR disponibles [0.36ms]
(pass) compliancePage > renderiza los checks con estado OK/GAP y el inventario de tablas [5.73ms]
(pass) personal data inventory counts > devuelve conteos por tabla sin lanzar excepciones [4.08ms]
(pass) personal data inventory counts > incluye las categorías de datos personales documentadas [1.57ms]

 11 pass
 0 fail
 163 expect() calls
Ran 11 tests across 1 file. [283.00ms]
`;

/**
 * FAIL_SKIP_OUTPUT - Real captured output of a run with one pass, one failure
 * and one skip (Bun 1.3.14). Note the error block is emitted BEFORE the
 * (fail) line and includes source code frames that must be filtered out.
 */
const FAIL_SKIP_OUTPUT = `bun test v1.3.14 (0d9b296a)

src/__fixture-tmp.test.ts:
[test-setup] env vars set
(pass) fixture > pasa siempre [0.03ms]
4 |   it('pasa siempre', () => {
5 |     expect(1).toBe(1);
6 |   });
7 |   it('falla adrede', () => {
8 |     const value = 4;
9 |     expect(value).toBe(5)
                      ^
error: expect(received).toBe(expected)

Expected: 5
Received: 4

      at <anonymous> (/home/claude/comway-FINAL/panel/src/__fixture-tmp.test.ts:9:19)
(fail) fixture > falla adrede [0.07ms]
(skip) fixture > se salta adrede

 1 pass
 1 skip
 1 fail
 2 expect() calls
Ran 3 tests across 1 file. [19.00ms]
`;

/**
 * COVERAGE_OUTPUT - Real captured output of `bun test --coverage` on the same
 * failing fixture: coverage table with an "All files" summary row.
 */
const COVERAGE_OUTPUT = `bun test v1.3.14 (0d9b296a)

src/__fixture-tmp.test.ts:
[test-setup] env vars set
(pass) fixture > pasa siempre [0.03ms]
(fail) fixture > falla adrede [0.12ms]
(skip) fixture > se salta adrede
---------------|---------|---------|-------------------
File           | % Funcs | % Lines | Uncovered Line #s
---------------|---------|---------|-------------------
All files      |  100.00 |   91.67 |
 test-setup.ts |  100.00 |   91.67 | 16,21
---------------|---------|---------|-------------------

 1 pass
 1 skip
 1 fail
 2 expect() calls
Ran 3 tests across 1 file. [29.00ms]
`;

/**
 * sampleReport - Structured report used by the page-render tests, matching
 * the FAIL_SKIP_OUTPUT + COVERAGE_OUTPUT fixtures above.
 */
function sampleReport(): TestReport {
  return {
    generatedAt: new Date().toISOString(),
    command: 'bun test',
    exitCode: 1,
    totals: { pass: 1, fail: 1, skip: 1, expects: 2, files: 1, durationMs: 29 },
    files: [{ file: 'src/__fixture-tmp.test.ts', pass: 1, fail: 1, skip: 1, durationMs: 22 }],
    failures: [
      {
        file: 'src/__fixture-tmp.test.ts',
        test: 'fixture > falla adrede',
        message: 'error: expect(received).toBe(expected)\n\nExpected: 5\nReceived: 4',
      },
    ],
    coverage: {
      totalFuncsPercent: 100,
      totalLinesPercent: 91.67,
      files: [{ file: 'test-setup.ts', funcsPercent: 100, linesPercent: 91.67 }],
    },
    outputTail: ' 1 pass\n 1 skip\n 1 fail\n',
  };
}

describe('parseBunTestOutput', () => {
  it('parsea una corrida exitosa real (compliance)', () => {
    const parsed = parseBunTestOutput(PASS_ONLY_OUTPUT);
    expect(parsed.totals).toEqual({ pass: 11, fail: 0, skip: 0, expects: 163, files: 1, durationMs: 283 });
    expect(parsed.files).toHaveLength(1);
    const file = parsed.files[0];
    expect(file.file).toBe('src/compliance.test.ts');
    expect(file.pass).toBe(11);
    expect(file.fail).toBe(0);
    expect(file.skip).toBe(0);
    expect(file.durationMs).toBeGreaterThan(0);
    expect(parsed.failures).toHaveLength(0);
    expect(parsed.coverage).toBeNull();
  });

  it('parsea fallos capturando el mensaje y filtrando los code frames', () => {
    const parsed = parseBunTestOutput(FAIL_SKIP_OUTPUT);
    expect(parsed.totals).toEqual({ pass: 1, fail: 1, skip: 1, expects: 2, files: 1, durationMs: 19 });
    expect(parsed.failures).toHaveLength(1);
    const failure = parsed.failures[0];
    expect(failure.file).toBe('src/__fixture-tmp.test.ts');
    expect(failure.test).toBe('fixture > falla adrede');
    expect(failure.message).toContain('Expected: 5');
    expect(failure.message).toContain('Received: 4');
    expect(failure.message).not.toContain('|');
    expect(failure.message).not.toContain('^');
    expect(failure.message).not.toContain('at <anonymous>');
  });

  it('cuenta los skips aunque no tengan duración', () => {
    const parsed = parseBunTestOutput(FAIL_SKIP_OUTPUT);
    const file = parsed.files[0];
    expect(file.skip).toBe(1);
    expect(file.pass).toBe(1);
    expect(file.fail).toBe(1);
  });

  it('parsea la tabla de cobertura con su fila "All files"', () => {
    const parsed = parseBunTestOutput(COVERAGE_OUTPUT);
    expect(parsed.coverage).not.toBeNull();
    expect(parsed.coverage!.totalFuncsPercent).toBe(100);
    expect(parsed.coverage!.totalLinesPercent).toBe(91.67);
    expect(parsed.coverage!.files).toHaveLength(1);
    expect(parsed.coverage!.files[0].file).toBe('test-setup.ts');
    expect(parsed.coverage!.files[0].linesPercent).toBe(91.67);
  });

  it('devuelve totales en cero con salida vacía o ajena', () => {
    const parsed = parseBunTestOutput('');
    expect(parsed.totals.pass).toBe(0);
    expect(parsed.totals.fail).toBe(0);
    expect(parsed.files).toHaveLength(0);
    expect(parsed.failures).toHaveLength(0);
    expect(parsed.coverage).toBeNull();
  });
});

describe('readTestReport / writeTestReport', () => {
  it('devuelve null cuando el archivo no existe', () => {
    const dir = makeTmpDir();
    try {
      expect(readTestReport(join(dir, 'nada.json'))).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('devuelve null cuando el JSON está corrupto', () => {
    const dir = makeTmpDir();
    try {
      const corruptPath = join(dir, 'test-report.json');
      writeFileSync(corruptPath, '{ esto no es json');
      expect(readTestReport(corruptPath)).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('devuelve null cuando el JSON no tiene shape de reporte', () => {
    const dir = makeTmpDir();
    try {
      const path = join(dir, 'test-report.json');
      writeFileSync(path, JSON.stringify({ hola: 'mundo' }));
      expect(readTestReport(path)).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('persiste y relee un reporte completo (roundtrip)', () => {
    const dir = makeTmpDir();
    try {
      const path = join(dir, 'test-report.json');
      const report = sampleReport();
      writeTestReport(path, report);
      const read = readTestReport(path);
      expect(read).not.toBeNull();
      expect(read!.totals).toEqual(report.totals);
      expect(read!.files).toEqual(report.files);
      expect(read!.failures).toEqual(report.failures);
      expect(read!.coverage).toEqual(report.coverage);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('isReportStale', () => {
  it('marca como fresco un reporte recién generado', () => {
    expect(isReportStale(sampleReport())).toBe(false);
  });

  it('marca como desactualizado un reporte de más de 24 h', () => {
    const report = sampleReport();
    report.generatedAt = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
    expect(isReportStale(report)).toBe(true);
  });

  it('marca como desactualizado un reporte con fecha inválida', () => {
    const report = sampleReport();
    report.generatedAt = 'no-es-fecha';
    expect(isReportStale(report)).toBe(true);
  });
});

describe('run lock', () => {
  it('acquire exclusivo: segundo acquire falla hasta release', () => {
    const dir = makeTmpDir();
    const lockPath = join(dir, 'test-report.lock');
    try {
      expect(isRunLocked(lockPath)).toBe(false);
      expect(acquireRunLock(lockPath, 'admin')).toBe(true);
      expect(isRunLocked(lockPath)).toBe(true);
      expect(acquireRunLock(lockPath, 'otro')).toBe(false);

      const lock = readRunLock(lockPath);
      expect(lock).not.toBeNull();
      expect(lock!.owner).toBe('admin');
      expect(lock!.pid).toBe(process.pid);
      expect(Date.parse(lock!.since)).not.toBeNaN();

      releaseRunLock(lockPath);
      expect(isRunLocked(lockPath)).toBe(false);
      expect(readRunLock(lockPath)).toBeNull();
    } finally {
      releaseRunLock(lockPath);
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('release no lanza cuando el lock no existe', () => {
    const dir = makeTmpDir();
    try {
      expect(() => releaseRunLock(join(dir, 'test-report.lock'))).not.toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('testReportPage', () => {
  const user = { username: 'admin', role: 'admin' };

  it('renderiza totales, pass rate, cobertura y fallos con datos', () => {
    const html = testReportPage(user, { report: sampleReport(), stale: false, locked: false, canRun: true });
    expect(html).toContain('Reporte de tests');
    expect(html).toContain('Pass rate');
    expect(html).toContain('1 pass');
    expect(html).toContain('1 fail');
    expect(html).toContain('50%');
    expect(html).toContain('91.67% líneas');
    expect(html).toContain('src/__fixture-tmp.test.ts');
    expect(html).toContain('fixture &gt; falla adrede');
    expect(html).toContain('Expected: 5');
    expect(html).toContain('/admin/test-report/run');
    expect(html).toContain('fresco');
  });

  it('muestra el badge de desactualizado cuando el reporte es viejo', () => {
    const html = testReportPage(user, { report: sampleReport(), stale: true, locked: false, canRun: true });
    expect(html).toContain('desactualizado (+24 h)');
  });

  it('renderiza el estado vacío cuando no hay corridas', () => {
    const html = testReportPage(user, { report: null, stale: false, locked: false, canRun: true });
    expect(html).toContain('Todavía no hay corridas registradas');
    expect(html).toContain('/admin/test-report/run');
  });

  it('avisa cuando ya hay una corrida en curso (lock)', () => {
    const html = testReportPage(user, { report: sampleReport(), stale: false, locked: true, canRun: true });
    expect(html).toContain('Ya hay una corrida en curso');
  });

  it('muestra el permiso requerido cuando el usuario no puede ejecutar', () => {
    const html = testReportPage(user, { report: sampleReport(), stale: false, locked: false, canRun: false });
    expect(html).toContain('test_reports.manage');
    expect(html).not.toContain('action="/admin/test-report/run"');
  });
});

// kimi review (verified): the run lock must be released even if the 'run'
// audit write throws, so that audit call has to live inside the try/finally.
describe('test-report run route lock release', () => {
  it('audits the run inside the try that releases the lock', () => {
    const src = require('fs').readFileSync(require('path').join(import.meta.dir, 'testreport-routes.ts'), 'utf8');
    const tryIdx = src.indexOf('try {', src.indexOf('acquireRunLock(lockPath'));
    const runAudit = src.indexOf("audit(c, 'run', 'test_reports'");
    const release = src.indexOf('releaseRunLock(lockPath)');
    expect(tryIdx).toBeGreaterThan(0);
    expect(runAudit).toBeGreaterThan(tryIdx);
    expect(release).toBeGreaterThan(runAudit);
  });
});
