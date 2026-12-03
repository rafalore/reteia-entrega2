/**
 * Root entry for `bun test` from a clean clone: installs the panel deps if
 * needed and runs the documented delivery suite (panel `bun run test:entrega2`:
 * contracts, tenant-scope audit, Co-Work unit tests and e2e). The full panel
 * suite is `cd panel && bun test` (it needs the panel preload, so it cannot
 * run from the repo root).
 */
import { describe, it, expect } from 'bun:test';
import { existsSync } from 'fs';
import { join } from 'path';

const panel = join(import.meta.dir, '..', 'panel');
const run = (cmd: string[]) => Bun.spawnSync(cmd, { cwd: panel, stdout: 'inherit', stderr: 'inherit', env: process.env });

describe('Entrega 2 delivery check (panel)', () => {
  it('panel deps installed and `bun run test:entrega2` exits 0', () => {
    if (!existsSync(join(panel, 'node_modules'))) expect(run(['bun', 'install', '--frozen-lockfile']).exitCode).toBe(0);
    expect(run(['bun', 'run', 'test:entrega2']).exitCode).toBe(0);
  }, 1_500_000);
});
