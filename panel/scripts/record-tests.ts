#!/usr/bin/env bun
/**
 * Records the current test run result together with checksums of all test files.
 * Run this after finishing a feature or before a release to produce a tested manifest.
 */
import { readFile, writeFile, mkdir } from 'fs/promises';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { createHash } from 'crypto';
import { dirname } from 'path';
import { existsSync } from 'fs';

const execFileAsync = promisify(execFile);

const REPORT_PATH = process.env.TESTED_MANIFEST_PATH || '/home/claude/comway-FINAL/panel/database/ops/tested-manifest.json';
const TEST_PATTERN = process.env.TEST_PATTERN || 'src/**/*.test.ts';

type TestFileEntry = {
  path: string;
  md5: string;
  size: number;
};

type TestManifest = {
  generatedAt: string;
  bunVersion: string;
  testCommand: string;
  summary: {
    passed: boolean;
    passCount: number;
    failCount: number;
    files: number;
  };
  testFiles: TestFileEntry[];
  rawOutputTail: string;
};

function md5(content: string | Buffer): string {
  return createHash('md5').update(content).digest('hex');
}

async function runTests(): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await execFileAsync('bun', ['test'], {
      cwd: '/home/claude/comway-FINAL/panel',
      timeout: 300_000,
      maxBuffer: 10 * 1024 * 1024,
    });
    return { ok: true, stdout, stderr };
  } catch (err: any) {
    return { ok: false, stdout: err.stdout || '', stderr: err.stderr || err.message };
  }
}

function parseSummary(output: string): { passCount: number; failCount: number } {
  const match = output.match(/(\d+)\s+pass(?:es)?[\s\S]*?(\d+)\s+fail/i) || output.match(/(\d+) pass[\s\S]*(\d+) fail/);
  if (match) {
    return { passCount: parseInt(match[1], 10), failCount: parseInt(match[2], 10) };
  }
  // Fallback: look for bun test summary line
  const summary = output.match(/(\d+) pass\s*\/\s*(\d+) fail/);
  if (summary) {
    return { passCount: parseInt(summary[1], 10), failCount: parseInt(summary[2], 10) };
  }
  return { passCount: 0, failCount: 0 };
}

async function collectTestFiles(): Promise<TestFileEntry[]> {
  const glob = new Bun.Glob(TEST_PATTERN);
  const files: string[] = [];
  for (const file of glob.scanSync({ cwd: '/home/claude/comway-FINAL/panel' })) {
    files.push(file);
  }
  const entries: TestFileEntry[] = [];
  for (const file of files.sort()) {
    const content = await readFile(`/home/claude/comway-FINAL/panel/${file}`);
    entries.push({ path: file, md5: md5(content), size: content.length });
  }
  return entries;
}

async function main() {
  console.log('[record-tests] Running test suite...');
  const { ok, stdout, stderr } = await runTests();
  const { passCount, failCount } = parseSummary(stdout + '\n' + stderr);
  const files = await collectTestFiles();

  const bunVersion = await execFileAsync('bun', ['--version'], { encoding: 'utf8' }).then(r => r.stdout.trim()).catch(() => 'unknown');

  const manifest: TestManifest = {
    generatedAt: new Date().toISOString(),
    bunVersion,
    testCommand: 'bun test',
    summary: {
      passed: ok && failCount === 0,
      passCount,
      failCount,
      files: files.length,
    },
    testFiles: files,
    rawOutputTail: (stdout + '\n' + stderr).slice(-2000),
  };

  await mkdir(dirname(REPORT_PATH), { recursive: true });
  await writeFile(REPORT_PATH, JSON.stringify(manifest, null, 2));

  console.log(`[record-tests] Result: ${ok && failCount === 0 ? 'PASS' : 'FAIL'}`);
  console.log(`[record-tests] ${passCount} pass / ${failCount} fail across ${files.length} test files.`);
  console.log(`[record-tests] Manifest written to ${REPORT_PATH}`);

  if (!ok || failCount > 0) {
    process.exit(1);
  }
}

main().catch(err => {
  console.error('[record-tests] Fatal error:', err);
  process.exit(1);
});
