#!/usr/bin/env bun
/**
 * Package the browser extension into a ZIP ready for side-loading.
 *
 * Usage:
 *   bun run scripts/package-extension.ts
 *   bun run scripts/package-extension.ts --output /tmp/reteia-extension.zip
 */

import { resolve, relative } from 'path';
import { existsSync, readdirSync, statSync } from 'fs';
import { spawn } from 'child_process';

const DEFAULT_SOURCE = resolve(import.meta.dir, '../browser-extension');
const DEFAULT_OUTPUT = resolve(import.meta.dir, '../browser-extension.zip');

function parseArgs(): { source: string; output: string } {
  const args = process.argv.slice(2);
  let output = DEFAULT_OUTPUT;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--output' && args[i + 1]) {
      output = resolve(args[i + 1]);
      i++;
    }
  }
  return { source: DEFAULT_SOURCE, output };
}

function collectFiles(dir: string): string[] {
  const result: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === '.DS_Store') continue;
    const fullPath = resolve(dir, entry);
    const stat = statSync(fullPath);
    if (stat.isDirectory()) {
      result.push(...collectFiles(fullPath));
    } else {
      result.push(fullPath);
    }
  }
  return result;
}

function buildPythonScript(sourceDir: string, outputPath: string, files: string[]): string {
  const fileList = files.map(f => relative(sourceDir, f).replace(/\\/g, '/'));
  const jsonList = JSON.stringify(fileList);
  return `
import zipfile
import os
source = ${JSON.stringify(sourceDir)}
output = ${JSON.stringify(outputPath)}
files = ${jsonList}
with zipfile.ZipFile(output, 'w', zipfile.ZIP_DEFLATED) as zf:
    for f in files:
        full = os.path.join(source, f)
        zf.write(full, f)
print('Created', output, 'with', len(files), 'files')
`;
}

function runPython(script: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn('python3', ['-c', script], { stdio: 'inherit' });
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Python exited with code ${code}`));
    });
    proc.on('error', reject);
  });
}

async function main() {
  const { source, output } = parseArgs();

  if (!existsSync(source)) {
    console.error(`Source directory not found: ${source}`);
    process.exit(1);
  }

  const files = collectFiles(source);
  if (files.length === 0) {
    console.error(`No files found in ${source}`);
    process.exit(1);
  }

  const script = buildPythonScript(source, output, files);
  await runPython(script);

  if (!existsSync(output)) {
    console.error(`Output ZIP was not created: ${output}`);
    process.exit(1);
  }

  const stats = statSync(output);
  console.log(`Output: ${output} (${(stats.size / 1024).toFixed(1)} KB)`);
}

main().catch((err) => {
  console.error('Packaging failed:', err.message);
  process.exit(1);
});
