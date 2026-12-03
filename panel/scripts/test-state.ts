/**
 * test-state.ts — Incremental hash marking for the panel test suite (CW-102).
 *
 * SgChat convention adapted to Bun: sha256 por sector, stored in
 * test-markers/<sector>.json. Semantics:
 *
 *   hash match  + marker exists  = FRESH  -> skip the sector
 *   hash differ / marker missing = STALE  -> retest the sector
 *   core cross-cutting file changed        = ALL STALE (retest everything)
 *
 * Never re-test unchanged code.
 *
 * Usage (from panel/):
 *   bun run scripts/test-state.ts status        FRESH/STALE report
 *   bun run scripts/test-state.ts update        write markers (after green run)
 *   bun run scripts/test-state.ts list          sector -> files summary
 *   bun run scripts/test-state.ts files <sec>   print test files of a sector
 *
 * MARKERS_DIR env overrides the markers location (used by unit tests).
 *
 * Markers ARE committed: they record "last green per sector", which is what
 * makes the skip decision reproducible across machines. (Unlike
 * docs/chat-feedback.json, which must never be committed.)
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { CORE_CROSS_CUTTING, MISC_SECTOR, SECTORS, resolveSectors } from './test-sectors';

const PANEL_ROOT = join(import.meta.dir, '..');

export interface SectorState {
  sector: string;
  hash: string;
  fileCount: number;
  testCount: number;
  markerHash: string | null;
  status: 'FRESH' | 'STALE';
}

export interface StateReport {
  sectors: SectorState[];
  /** true when a core cross-cutting file changed -> retest ALL. */
  allStale: boolean;
  changedCoreFiles: string[];
  unclaimed: string[];
  staleTestFiles: string[];
  freshTestFiles: string[];
}

function sha256(text: string): string {
  return new Bun.CryptoHasher('sha256').update(text).digest('hex');
}

/** Hash a set of files as a sorted (path, fileHash) manifest. */
export function hashFiles(root: string, relPaths: string[]): string {
  const manifest = relPaths
    .filter((p) => existsSync(join(root, p)))
    .map((p) => {
      const content = readFileSync(join(root, p));
      return `${p}:${new Bun.CryptoHasher('sha256').update(content).digest('hex')}`;
    })
    .sort()
    .join('\n');
  return sha256(manifest);
}

/** Recursively list repo-relative paths under a directory (files only). */
export function listFilesRecursive(root: string, relDir: string): string[] {
  const abs = join(root, relDir);
  if (!existsSync(abs)) return [];
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) walk(full);
      else out.push(relative(root, full));
    }
  };
  walk(abs);
  return out;
}

/** All tracked-by-tool files: src/**.ts plus scripts/migrate.ts and scripts/visual-regression.ts. */
export function collectTrackedFiles(root: string): string[] {
  const files = listFilesRecursive(root, 'src').filter((f) => f.endsWith('.ts'));
  if (existsSync(join(root, 'scripts/migrate.ts'))) files.push('scripts/migrate.ts');
  if (existsSync(join(root, 'scripts/visual-regression.ts'))) files.push('scripts/visual-regression.ts');
  return files.sort();
}

function markersDir(root: string): string {
  return process.env.MARKERS_DIR || join(root, 'test-markers');
}

function readMarker(root: string, sector: string): string | null {
  const path = join(markersDir(root), `${sector}.json`);
  if (!existsSync(path)) return null;
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    return typeof parsed.hash === 'string' ? parsed.hash : null;
  } catch {
    return null;
  }
}

export function computeState(root: string = PANEL_ROOT): StateReport {
  const tracked = collectTrackedFiles(root);
  const coreSet = new Set(CORE_CROSS_CUTTING);
  const nonCore = tracked.filter((f) => !coreSet.has(f));
  const { files, unclaimed } = resolveSectors(nonCore);

  const coreChanged: string[] = [];
  if (existsSync(join(markersDir(root), '_core.json'))) {
    const prevCore = readMarker(root, '_core');
    const nowCore = hashFiles(root, CORE_CROSS_CUTTING.filter((f) => existsSync(join(root, f))));
    if (prevCore !== nowCore) coreChanged.push(...CORE_CROSS_CUTTING);
  }

  const sectors: SectorState[] = [];
  const staleTestFiles: string[] = [];
  const freshTestFiles: string[] = [];

  const sectorNames = [...Object.keys(SECTORS), MISC_SECTOR];
  for (const name of sectorNames) {
    const sectorFiles = files[name] ?? [];
    if (name !== MISC_SECTOR && sectorFiles.length === 0) continue;
    const hash = hashFiles(root, sectorFiles);
    const markerHash = readMarker(root, name);
    const status: SectorState['status'] = markerHash !== null && markerHash === hash && coreChanged.length === 0 ? 'FRESH' : 'STALE';
    const testFiles = sectorFiles.filter((f) => f.endsWith('.test.ts'));
    sectors.push({ sector: name, hash, fileCount: sectorFiles.length, testCount: testFiles.length, markerHash, status });
    (status === 'STALE' ? staleTestFiles : freshTestFiles).push(...testFiles);
  }

  return {
    sectors,
    allStale: coreChanged.length > 0,
    changedCoreFiles: coreChanged,
    unclaimed,
    staleTestFiles: staleTestFiles.sort(),
    freshTestFiles: freshTestFiles.sort(),
  };
}

export function writeMarkers(root: string = PANEL_ROOT): void {
  const report = computeState(root);
  const dir = markersDir(root);
  mkdirSync(dir, { recursive: true });
  for (const s of report.sectors) {
    writeFileSync(
      join(dir, `${s.sector}.json`),
      JSON.stringify({ hash: s.hash, files: s.fileCount, tests: s.testCount, updated_at: new Date().toISOString() }, null, 2) + '\n',
    );
  }
  const coreHash = hashFiles(root, CORE_CROSS_CUTTING.filter((f) => existsSync(join(root, f))));
  writeFileSync(
    join(dir, '_core.json'),
    JSON.stringify({ hash: coreHash, updated_at: new Date().toISOString() }, null, 2) + '\n',
  );
}

function main(): void {
  const cmd = process.argv[2] ?? 'status';
  const root = PANEL_ROOT;

  if (cmd === 'update') {
    writeMarkers(root);
    console.log('[test-state] markers updated in test-markers/');
    return;
  }

  if (cmd === 'list') {
    const report = computeState(root);
    for (const s of report.sectors) {
      console.log(`${s.status.padEnd(5)} ${s.sector.padEnd(14)} ${String(s.testCount).padStart(3)} tests, ${String(s.fileCount).padStart(3)} files`);
    }
    if (report.unclaimed.length) {
      console.log(`\n[warn] ${report.unclaimed.length} unclaimed file(s) in misc sector:`);
      for (const f of report.unclaimed.slice(0, 20)) console.log(`  - ${f}`);
    }
    return;
  }

  if (cmd === 'files') {
    const sector = process.argv[3];
    const report = computeState(root);
    const s = report.sectors.find((x) => x.sector === sector);
    if (!s) { console.error(`unknown sector: ${sector}`); process.exit(1); }
    const tracked = collectTrackedFiles(root);
    const coreSet = new Set(CORE_CROSS_CUTTING);
    const { files } = resolveSectors(tracked.filter((f) => !coreSet.has(f)));
    for (const f of (files[sector] ?? []).filter((f) => f.endsWith('.test.ts'))) console.log(f);
    return;
  }

  // status (default)
  const report = computeState(root);
  const stale = report.sectors.filter((s) => s.status === 'STALE');
  console.log(`[test-state] ${report.sectors.length - stale.length} FRESH, ${stale.length} STALE sector(s)`);
  for (const s of report.sectors) {
    console.log(`  ${s.status.padEnd(5)} ${s.sector.padEnd(14)} ${s.testCount} tests`);
  }
  if (report.allStale) {
    console.log('\n[core] cross-cutting change detected -> retest ALL sectors');
    for (const f of report.changedCoreFiles) console.log(`  - ${f}`);
  }
  if (report.unclaimed.length) {
    console.log(`\n[warn] ${report.unclaimed.length} unclaimed file(s) land in misc:`);
    for (const f of report.unclaimed.slice(0, 20)) console.log(`  - ${f}`);
  }
}

if (import.meta.main) main();
