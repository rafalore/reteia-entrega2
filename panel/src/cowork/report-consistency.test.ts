// C19-d4c315 / C19-d1d2e4 (R-REPORT): the report's census adds up, matches the ratchet tiers, and names every skill.
import { describe, it, expect } from 'bun:test';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dir, '..', '..');
const report = readFileSync(join(ROOT, 'docs/cowork/INFORME_ENTREGA2.md'), 'utf8');

describe('INFORME_ENTREGA2 numbers are consistent', () => {
  it('the census total equals the sum of its tiers', () => {
    const total = Number(report.match(/clasifica \*\*(\d+) entradas\*\*/)![1]);
    const line = report.slice(report.indexOf('clasifica **'), report.indexOf('clasifica **') + 1500);
    const tiers = [...line.matchAll(/\b(migrated|gated|human_decision|mediated|hitl_gated|machine_public|exempt)=(\d+)/g)];
    const seen = new Map(tiers.map((m) => [m[1]!, Number(m[2])]));
    expect(seen.size).toBe(7);
    expect([...seen.values()].reduce((a, b) => a + b, 0)).toBe(total);
    // C19-d4c315 (again): the tier TABLE rows must match the census line too.
    for (const [k, v] of seen) {
      const row = report.match(new RegExp('^\\| `' + k + '` \\| (?:\\*\\*)?(\\d+)', 'm'));
      if (row) expect(Number(row[1]), `table row ${k}`).toBe(v);
    }
  });
  it('every delivered skill is described in the report and the stated count matches', () => {
    const skills = readdirSync(join(ROOT, 'skills')).filter((d) => existsSync(join(ROOT, 'skills', d, 'SKILL.md')));
    for (const s of skills) expect(report, s).toContain(`\`${s}\``);
    const words: Record<number, string> = { 2: 'dos', 3: 'tres', 4: 'cuatro', 5: 'cinco' };
    expect(report).toContain(`Las ${words[skills.length]} skills entregadas`);
    expect(report).toContain(`${skills.length} skills progresivas`);
  });
});
