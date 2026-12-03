/**
 * run-tests-marked.ts — Wrapper de corrida incremental (CW-102).
 *
 * Equivalente al nav_suite.sh de SgChat: corre SOLO los sectores STALE y,
 * si terminan verdes, actualiza los markers (test-markers/<sector>.json).
 *
 *   bun run scripts/run-tests-marked.ts           # stale only
 *   bun run scripts/run-tests-marked.ts --all     # full suite + update
 *
 * Semántica (twin parity con SgChat):
 *   FRESH sector  -> skip (hash match + last green)
 *   STALE sector  -> run its test files
 *   core cross-cutting change -> run EVERYTHING
 *
 * Los markers se commitean (estado de "último verde por sector").
 */
import { join } from 'node:path';
import { computeState, writeMarkers } from './test-state';

const PANEL_ROOT = join(import.meta.dir, '..');

const TEST_ENV = {
  ...process.env,
  NODE_ENV: 'test',
  DATABASE_PATH: 'database/panel-test.db',
  YOUTUBE_CLIENT_ID: 'test-client-id',
  YOUTUBE_CLIENT_SECRET: 'test-client-secret',
  YOUTUBE_REDIRECT_URI: 'http://localhost:4322/admin/youtube/callback',
};

function run(cmd: string[], env: NodeJS.ProcessEnv): number {
  const result = Bun.spawnSync({ cmd, cwd: PANEL_ROOT, env, stdout: 'inherit', stderr: 'inherit' });
  return result.exitCode;
}

function main(): void {
  const forceAll = process.argv.includes('--all');
  const report = computeState(PANEL_ROOT);
  const staleSectors = report.sectors.filter((s) => s.status === 'STALE');

  console.log(`[run-tests-marked] ${report.sectors.length - staleSectors.length} FRESH, ${staleSectors.length} STALE`);

  if (forceAll || report.allStale || staleSectors.length === report.sectors.length) {
    console.log('[run-tests-marked] running FULL suite');
    let code = run(['bun', 'run', 'migrate'], TEST_ENV);
    if (code !== 0) process.exit(code);
    code = run(['bun', 'test'], TEST_ENV);
    if (code !== 0) process.exit(code);
    writeMarkers(PANEL_ROOT);
    console.log('[run-tests-marked] suite green -> markers updated');
    return;
  }

  if (staleSectors.length === 0) {
    console.log('[run-tests-marked] nothing stale, nothing to do');
    return;
  }

  const files = report.staleTestFiles;
  if (files.length === 0) {
    // Sectors stale but without test files (e.g. misc): refresh markers only.
    writeMarkers(PANEL_ROOT);
    console.log('[run-tests-marked] stale sectors have no test files -> markers refreshed');
    return;
  }

  for (const s of staleSectors) console.log(`  STALE ${s.sector.padEnd(14)} ${s.testCount} tests`);
  console.log(`[run-tests-marked] running ${files.length} test file(s) from ${staleSectors.length} stale sector(s)`);

  let code = run(['bun', 'run', 'migrate'], TEST_ENV);
  if (code !== 0) process.exit(code);
  code = run(['bun', 'test', ...files], TEST_ENV);
  if (code !== 0) {
    console.error('[run-tests-marked] stale run FAILED -> markers NOT updated');
    process.exit(code);
  }
  writeMarkers(PANEL_ROOT);
  console.log('[run-tests-marked] stale run green -> markers updated');
}

main();
