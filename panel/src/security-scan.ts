import { resolve, dirname } from 'path';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { logger } from './logger';

export type VulnerabilitySeverity = 'critical' | 'high' | 'moderate' | 'low' | 'info';

export interface Vulnerability {
  packageName: string;
  packageVersion?: string;
  id: string | number;
  title: string;
  severity: VulnerabilitySeverity;
  url?: string;
  vulnerableVersions?: string;
  cwe?: string[];
  cvssScore?: number;
}

export interface DependencyAuditReport {
  generatedAt: string;
  scanner: 'bun-audit' | 'osv-fallback' | 'mixed';
  summary: {
    total: number;
    critical: number;
    high: number;
    moderate: number;
    low: number;
    info: number;
    fixApplied: boolean;
  };
  vulnerabilities: Vulnerability[];
  raw?: unknown;
}

export const DEFAULT_AUDIT_REPORT_PATH = resolve(
  import.meta.dir,
  '..',
  'database',
  'security',
  'dependency-audit.json'
);

const OSV_QUERY_URL = 'https://api.osv.dev/v1/query';

/**
 * Rank severity for sorting and filtering. Higher is more severe.
 */
export function severityRank(severity: string): number {
  switch (severity.toLowerCase()) {
    case 'critical':
      return 4;
    case 'high':
      return 3;
    case 'moderate':
    case 'medium':
      return 2;
    case 'low':
      return 1;
    default:
      return 0;
  }
}

/**
 * Normalize a severity string to the internal severity union.
 */
function normalizeSeverity(severity: string): VulnerabilitySeverity {
  const s = severity.toLowerCase();
  if (s === 'critical' || s === 'high' || s === 'moderate' || s === 'low' || s === 'info') {
    return s;
  }
  if (s === 'medium') return 'moderate';
  return 'info';
}

/**
 * Ensure the directory for the report exists.
 */
function ensureReportDir(reportPath: string): void {
  const dir = dirname(reportPath);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
}

/**
 * Read package.json dependencies and devDependencies.
 */
export function readPackageDependencies(): Record<string, string> {
  const packagePath = resolve(import.meta.dir, '..', 'package.json');
  const raw = readFileSync(packagePath, 'utf-8');
  const pkg = JSON.parse(raw);
  return {
    ...(pkg.dependencies || {}),
    ...(pkg.devDependencies || {}),
  };
}

interface BunAuditAdvisory {
  id: number;
  url: string;
  title: string;
  severity: string;
  vulnerable_versions: string;
  cwe?: string[];
  cvss?: { score?: number; vectorString?: string };
}

type BunAuditOutput = Record<string, BunAuditAdvisory[]>;

/**
 * Spawn a child process and return its stdout as a string.
 */
function spawnForOutput(
  command: string[],
  options?: { cwd?: string; env?: Record<string, string> }
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  return new Promise((resolve, reject) => {
    const proc = Bun.spawn(command, {
      cwd: options?.cwd,
      env: { ...process.env, ...(options?.env || {}) },
      stdout: 'pipe',
      stderr: 'pipe',
    });

    const stdoutChunks: Uint8Array[] = [];
    const stderrChunks: Uint8Array[] = [];

    proc.stdout.pipeTo(
      new WritableStream({
        write(chunk) {
          stdoutChunks.push(chunk);
        },
      })
    );
    proc.stderr.pipeTo(
      new WritableStream({
        write(chunk) {
          stderrChunks.push(chunk);
        },
      })
    );

    proc.exited
      .then((exitCode) => {
        const decoder = new TextDecoder();
        const stdout = decoder.decode(Buffer.concat(stdoutChunks));
        const stderr = decoder.decode(Buffer.concat(stderrChunks));
        resolve({ stdout, stderr, exitCode });
      })
      .catch(reject);
  });
}

/**
 * Run `bun audit --json` and parse the JSON payload. Bun prints a banner before
 * the JSON, so we look for the first line that starts with `{`.
 */
export async function runBunAudit(): Promise<Vulnerability[]> {
  const projectRoot = resolve(import.meta.dir, '..');
  const { stdout, stderr, exitCode } = await spawnForOutput(
    ['bun', 'audit', '--json'],
    { cwd: projectRoot }
  );

  // bun audit exits with code 1 when vulnerabilities are found but still prints
  // valid JSON. Codes > 1 indicate a real execution error.
  if (exitCode > 1) {
    throw new Error(`bun audit failed (${exitCode}): ${stderr || stdout}`);
  }

  const jsonLine = stdout
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line.startsWith('{'));

  if (!jsonLine) {
    if (stdout.trim() === '{}') return [];
    throw new Error('bun audit did not return JSON');
  }

  const parsed: BunAuditOutput = JSON.parse(jsonLine);
  const vulnerabilities: Vulnerability[] = [];

  for (const [packageName, advisories] of Object.entries(parsed)) {
    for (const adv of advisories) {
      vulnerabilities.push({
        packageName,
        id: adv.id,
        title: adv.title,
        severity: normalizeSeverity(adv.severity),
        url: adv.url,
        vulnerableVersions: adv.vulnerable_versions,
        cwe: adv.cwe,
        cvssScore: adv.cvss?.score,
      });
    }
  }

  return vulnerabilities;
}

interface OsvVulnerability {
  id: string;
  summary?: string;
  details?: string;
  aliases?: string[];
  severity?: Array<{ type: string; score: string }>;
  references?: Array<{ type: string; url: string }>;
}

interface OsvQueryResponse {
  vulns?: OsvVulnerability[];
}

/**
 * Query OSV.dev for a single package/version.
 */
export async function queryOsvForPackage(
  name: string,
  version: string
): Promise<Vulnerability[]> {
  try {
    const response = await fetch(OSV_QUERY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ package: { name, ecosystem: 'npm' }, version }),
    });

    if (!response.ok) {
      throw new Error(`OSV query failed for ${name}@${version}: ${response.status}`);
    }

    const data = (await response.json()) as OsvQueryResponse;
    const vulnerabilities: Vulnerability[] = [];

    for (const vuln of data.vulns || []) {
      const severityEntry = (vuln.severity || []).find(
        (s) => s.type === 'CVSS_V3' || s.type === 'CVSS_V4'
      );
      const score = severityEntry?.score
        ? parseFloat(severityEntry.score)
        : undefined;
      const normalized = score
        ? score >= 9
          ? 'critical'
          : score >= 7
            ? 'high'
            : score >= 4
              ? 'moderate'
              : 'low'
        : 'info';

      vulnerabilities.push({
        packageName: name,
        packageVersion: version,
        id: vuln.id,
        title: vuln.summary || vuln.details || vuln.id,
        severity: normalizeSeverity(normalized),
        url: vuln.references?.find((r) => r.url)?.url,
      });
    }

    return vulnerabilities;
  } catch (err: any) {
    logger.warn(`[security-scan] OSV query failed for ${name}@${version}:`, err.message);
    return [];
  }
}

/**
 * Fallback audit using OSV.dev per-package queries.
 */
export async function runOsvAudit(): Promise<Vulnerability[]> {
  const deps = readPackageDependencies();
  const vulnerabilities: Vulnerability[] = [];

  for (const [name, rawVersion] of Object.entries(deps)) {
    const version = rawVersion.replace(/^[^0-9]*/, '');
    if (!version) continue;
    const found = await queryOsvForPackage(name, version);
    vulnerabilities.push(...found);
  }

  return vulnerabilities;
}

/**
 * Run `bun update` to attempt fixing vulnerable dependencies.
 */
export async function runBunUpdate(): Promise<{ success: boolean; output: string }> {
  const projectRoot = resolve(import.meta.dir, '..');
  const { stdout, stderr, exitCode } = await spawnForOutput(
    ['bun', 'update'],
    { cwd: projectRoot }
  );
  return {
    success: exitCode === 0,
    output: stdout + (stderr ? `\n${stderr}` : ''),
  };
}

/**
 * Build the dependency audit report from a list of vulnerabilities.
 */
export function buildReport(
  vulnerabilities: Vulnerability[],
  scanner: DependencyAuditReport['scanner'],
  fixApplied: boolean
): DependencyAuditReport {
  const sorted = [...vulnerabilities].sort(
    (a, b) => severityRank(b.severity) - severityRank(a.severity)
  );

  const summary = {
    total: sorted.length,
    critical: sorted.filter((v) => v.severity === 'critical').length,
    high: sorted.filter((v) => v.severity === 'high').length,
    moderate: sorted.filter((v) => v.severity === 'moderate').length,
    low: sorted.filter((v) => v.severity === 'low').length,
    info: sorted.filter((v) => v.severity === 'info').length,
    fixApplied,
  };

  return {
    generatedAt: new Date().toISOString(),
    scanner,
    summary,
    vulnerabilities: sorted,
  };
}

/**
 * Persist the report to disk.
 */
export function writeAuditReport(
  report: DependencyAuditReport,
  reportPath = DEFAULT_AUDIT_REPORT_PATH
): void {
  ensureReportDir(reportPath);
  writeFileSync(reportPath, JSON.stringify(report, null, 2));
}

/**
 * Load the last audit report from disk if it exists.
 */
export function loadLastAuditReport(
  reportPath = DEFAULT_AUDIT_REPORT_PATH
): DependencyAuditReport | null {
  if (!existsSync(reportPath)) return null;
  try {
    const raw = readFileSync(reportPath, 'utf-8');
    return JSON.parse(raw) as DependencyAuditReport;
  } catch (err: any) {
    logger.warn('[security-scan] Failed to load last audit report:', err.message);
    return null;
  }
}

/**
 * Run the dependency vulnerability audit.
 *
 * @param options.fix - If true, attempt to update dependencies after auditing.
 * @param options.reportPath - Override the default report path.
 * @returns The audit report, persisted to disk.
 */
export async function runDependencyAudit(options?: {
  fix?: boolean;
  reportPath?: string;
}): Promise<DependencyAuditReport> {
  const reportPath = options?.reportPath ?? DEFAULT_AUDIT_REPORT_PATH;
  let vulnerabilities: Vulnerability[] = [];
  let scanner: DependencyAuditReport['scanner'] = 'bun-audit';

  try {
    vulnerabilities = await runBunAudit();
  } catch (err: any) {
    logger.warn('[security-scan] bun audit failed, falling back to OSV:', err.message);
    vulnerabilities = await runOsvAudit();
    scanner = 'osv-fallback';
  }

  let fixApplied = false;
  if (options?.fix) {
    const updateResult = await runBunUpdate();
    fixApplied = updateResult.success;
    if (!updateResult.success) {
      logger.warn('[security-scan] bun update failed:', updateResult.output);
    }
  }

  const report = buildReport(vulnerabilities, scanner, fixApplied);
  writeAuditReport(report, reportPath);
  return report;
}
