// GNORM N29: coverage ratchet on the TOTAL ("All files" row). Bun's coverageThreshold is per file, which
// fails today on many small files, so the gate reads the aggregate instead. Baseline 2026-11-28:
// functions 72.18 %, lines 73.36 %. Raise the floor when coverage grows; never lower it.
// Usage: bun run test:coverage   (plain `bun test` is unaffected)
const FLOOR = { functions: 72, lines: 73 };

const proc = Bun.spawn(['bun', 'test', '--coverage', '--coverage-reporter=text'], { stdout: 'pipe', stderr: 'pipe', env: process.env });
const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
const code = await proc.exited;
const text = `${out}\n${err}`;
// Bun prints the real table LAST: take the last row so test output can never spoof the numbers.
const row = text.split('\n').findLast((l) => l.startsWith('All files'));
const cols = row?.split('|').map((c) => c.trim()) ?? [];
const functions = Number(cols[1]);
const lines = Number(cols[2]);
const summary = text.split('\n').filter((l) => /^\s*\d+ (pass|fail)$/.test(l)).slice(-2).join(' ');
// Any non-zero exit fails the gate (uncaught errors / load failures can still print "0 fail").
if (code !== 0) {
  console.error(`COVERAGE_GATE FAIL: bun test exited ${code} (${summary.trim()})`);
  process.exit(1);
}
if (!Number.isFinite(functions) || !Number.isFinite(lines)) {
  console.error('COVERAGE_GATE FAIL: no "All files" row in bun coverage output');
  process.exit(1);
}
const ok = functions >= FLOOR.functions && lines >= FLOOR.lines;
console.log(`COVERAGE_GATE ${ok ? 'OK' : 'FAIL'} functions=${functions}% (floor ${FLOOR.functions}) lines=${lines}% (floor ${FLOOR.lines}) ${summary.trim()}`);
process.exit(ok ? 0 : 1);
export {};
