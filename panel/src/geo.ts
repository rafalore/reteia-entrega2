/**
 * geo.ts - Generative Engine Optimization (GEO) adapter for Reteia.
 *
 * Provides a thin TypeScript wrapper around the open-source E-GEO CLI
 * (https://github.com/mverab/eGEOagents). It detects the local installation,
 * runs the optimize pipeline on content, and parses the JSON summary plus the
 * generated report, optimized text and schema files.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { execFileSync, execSync } from 'child_process';
import { existsSync, readFileSync, mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

/**
 * EgeoStatus - Result of checking whether the E-GEO CLI is available.
 */
export interface EgeoStatus {
  installed: boolean;
  version?: string;
  path?: string;
  error?: string;
}

/**
 * GeoOptimizeOptions - Options passed to the E-GEO optimize pipeline.
 */
export interface GeoOptimizeOptions {
  /** Search query to rank the content against. */
  query?: string;
  /** JSON-LD schema template to emit. */
  schemaType?: 'Organization' | 'Product' | 'Service' | 'Article' | 'FAQPage';
  /** OpenAI model (or compatible) used for ranking. */
  rankerModel?: string;
  /** OpenAI model (or compatible) used for rewriting. */
  rewriterModel?: string;
  /** Run offline mock mode (no API key required). */
  mock?: boolean;
}

/**
 * GeoOptimizeResult - Aggregated output of a GEO optimization run.
 */
export interface GeoOptimizeResult {
  success: boolean;
  score?: number;
  rankBefore?: number;
  rankAfter?: number;
  rankImprovement?: number;
  query?: string;
  optimizedText?: string;
  schemaJson?: string;
  reportMarkdown?: string;
  outputDir?: string;
  error?: string;
}

/**
 * findEgeo - Locate the `egeo` executable in PATH or common user locations.
 * @returns The absolute path to the executable, or null if not found.
 */
function findEgeo(): string | null {
  if (process.env.RETEIA_EGEO_PATH) {
    return existsSync(process.env.RETEIA_EGEO_PATH) ? process.env.RETEIA_EGEO_PATH : null;
  }
  try {
    const path = execSync('which egeo', { encoding: 'utf-8' }).trim();
    if (path) return path;
  } catch { /* ignore */ }
  const candidates = [
    join(process.env.HOME || '', '.local', 'bin', 'egeo'),
    join(process.cwd(), 'third-party', 'egeo-venv', 'bin', 'egeo'),
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return null;
}

/**
 * getEgeoStatus - Detect whether E-GEO is installed and report its version.
 * @returns Status object with installation details.
 */
export function getEgeoStatus(): EgeoStatus {
  const path = findEgeo();
  if (!path) {
    return { installed: false, error: 'E-GEO CLI no encontrado. Ver [[GEO_SETUP]].' };
  }
  try {
    const version = execFileSync(path, ['--version'], { encoding: 'utf-8' }).trim();
    return { installed: true, version, path };
  } catch (err: any) {
    return { installed: false, path, error: err?.message || 'Error al ejecutar egeo --version' };
  }
}

/**
 * optimizeContent - Run the E-GEO pipeline on plain text or markdown.
 *
 * Writes the input to a temp file, invokes `egeo optimize`, reads the
 * generated artifacts and returns them in a structured object.
 *
 * @param content - Source text/markdown to optimize.
 * @param options - Optional query, schema type, models and mock flag.
 * @returns Structured GEO result or error payload.
 */
export function optimizeContent(content: string, options: GeoOptimizeOptions = {}): GeoOptimizeResult {
  const egeoPath = findEgeo();
  if (!egeoPath) {
    return { success: false, error: 'E-GEO CLI no instalado. Seguí la guía [[GEO_SETUP]].' };
  }

  const tmpDir = mkdtempSync(join(tmpdir(), 'reteia-geo-'));
  const inputFile = join(tmpDir, 'input.md');
  const outputDir = join(tmpDir, 'geo-output');
  writeFileSync(inputFile, content, 'utf-8');

  const args = [
    'optimize',
    inputFile,
    '--out-dir', outputDir,
    '--json',
    '--schema-type', options.schemaType || 'Article',
  ];
  if (options.query) args.push('--query', options.query);
  if (options.rankerModel) args.push('--ranker-model', options.rankerModel);
  if (options.rewriterModel) args.push('--rewriter-model', options.rewriterModel);

  const env = { ...process.env } as Record<string, string>;
  if (options.mock) env.GEO_EVAL_MOCK = '1';

  try {
    const summaryJson = execFileSync(egeoPath, args, { encoding: 'utf-8', env }).trim();
    const summary = JSON.parse(summaryJson);

    const optimizedFile = summary.written_files?.find((f: string) => f.includes('/optimized/'));
    const schemaFile = summary.written_files?.find((f: string) => f.includes('/schema/'));
    const reportFile = summary.written_files?.find((f: string) => f.endsWith('/report.md'));

    return {
      success: true,
      score: summary.geo_score,
      rankBefore: summary.rank_before,
      rankAfter: summary.rank_after,
      rankImprovement: summary.rank_improvement,
      query: summary.query,
      optimizedText: optimizedFile && existsSync(optimizedFile) ? readFileSync(optimizedFile, 'utf-8') : undefined,
      schemaJson: schemaFile && existsSync(schemaFile) ? readFileSync(schemaFile, 'utf-8') : undefined,
      reportMarkdown: reportFile && existsSync(reportFile) ? readFileSync(reportFile, 'utf-8') : undefined,
      outputDir,
    };
  } catch (err: any) {
    return { success: false, error: err?.stderr?.toString?.() || err?.message || 'Error ejecutando E-GEO' };
  }
}
