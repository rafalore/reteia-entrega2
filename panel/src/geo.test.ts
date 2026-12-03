/**
 * geo.test.ts - Unit tests for the E-GEO adapter.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, it, expect } from 'bun:test';
import { mkdtempSync, writeFileSync, chmodSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { getEgeoStatus, optimizeContent } from './geo';
import { geoOptimizerPage } from './geo-views';

describe('GEO adapter', () => {
  it('returns not installed when egeo is missing', () => {
    const original = process.env.RETEIA_EGEO_PATH;
    process.env.RETEIA_EGEO_PATH = '/nonexistent/egeo/bin';
    try {
      const status = getEgeoStatus();
      expect(status.installed).toBe(false);
      expect(status.error).toContain('no encontrado');
    } finally {
      if (original === undefined) delete process.env.RETEIA_EGEO_PATH;
      else process.env.RETEIA_EGEO_PATH = original;
    }
  });

  it('optimizes content using a mock egeo binary', () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'egeo-mock-'));
    const egeoBin = join(tmpDir, 'egeo');
    const script = `#!/bin/bash
# mock egeo optimize
input="$2"
outDir="$4"
mkdir -p "$outDir/optimized" "$outDir/schema"
base=$(basename "$input" .md)
echo "optimized text" > "$outDir/optimized/\${base}.md"
echo '{"@context":"https://schema.org"}' > "$outDir/schema/\${base}.json"
echo '{"geo_score":85,"rank_before":5,"rank_after":1,"rank_improvement":4,"query":"test query","written_files":["'"$outDir/optimized/\${base}.md"'","'"$outDir/schema/\${base}.json"'"]}'
`;
    writeFileSync(egeoBin, script, { mode: 0o755 });
    chmodSync(egeoBin, 0o755);

    const original = process.env.RETEIA_EGEO_PATH;
    process.env.RETEIA_EGEO_PATH = egeoBin;
    try {
      const result = optimizeContent('Test content', { query: 'test query', schemaType: 'Article' });
      expect(result.success).toBe(true);
      expect(result.score).toBe(85);
      expect(result.rankAfter).toBe(1);
      expect(result.optimizedText).toContain('optimized text');
      expect(result.schemaJson).toContain('@context');
    } finally {
      if (original === undefined) delete process.env.RETEIA_EGEO_PATH;
      else process.env.RETEIA_EGEO_PATH = original;
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('returns error when optimize fails', () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'egeo-fail-'));
    const egeoBin = join(tmpDir, 'egeo');
    writeFileSync(egeoBin, '#!/bin/bash\nexit 1\n', { mode: 0o755 });

    const original = process.env.RETEIA_EGEO_PATH;
    process.env.RETEIA_EGEO_PATH = egeoBin;
    try {
      const result = optimizeContent('Test content');
      expect(result.success).toBe(false);
      expect(result.error).toBeTruthy();
    } finally {
      if (original === undefined) delete process.env.RETEIA_EGEO_PATH;
      else process.env.RETEIA_EGEO_PATH = original;
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

const XSS_G6 = '<img src=x onerror=alert(1)>';

describe('geoOptimizerPage escaping (kimi review)', () => {
  it('escapes status.error and status.version', () => {
    expect(geoOptimizerPage({}, undefined, { installed: false, error: XSS_G6 })).not.toContain(XSS_G6);
    const ok = geoOptimizerPage({}, undefined, { installed: true, version: XSS_G6 });
    expect(ok).not.toContain(XSS_G6);
    expect(ok).toContain('&lt;img');
  });
});
