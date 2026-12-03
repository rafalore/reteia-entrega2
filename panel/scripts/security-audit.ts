/**
 * security-audit.ts - Continuous OWASP-oriented static security audit (CW-44).
 *
 * Runs dependency-free static checks over panel/src plus a dependency
 * vulnerability scan (bun audit via src/security-scan.ts):
 *
 *   secrets          Hardcoded secrets assigned to string literals.
 *   sql-injection    Template-literal SQL interpolated into db.prepare/db.query
 *                    instead of bound parameters (review findings).
 *   xss              innerHTML assignments with unsanitized-looking
 *                    interpolation (review findings, never gate-failing alone).
 *   security-headers CSP/HSTS/X-Frame-Options/etc. present and wired in index.ts.
 *   dependencies     Known vulnerabilities via `bun audit` (reuse security-scan).
 *   auth-routes      /admin routes registered without requireAuth (allowlist
 *                    for the few intentionally public ones) + public surface
 *                    inventory as INFO notes.
 *
 * Exit code: 0 when no CRITICAL/HIGH findings, 1 otherwise. MEDIUM/LOW/INFO
 * findings can be suppressed via the baseline (docs/security/audit-baseline.md)
 * so accepted debt does not repeat on every run.
 *
 * Usage:
 *   bun run scripts/security-audit.ts [--no-deps] [--update-baseline] [--quiet]
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { createHash } from 'crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'fs';
import { dirname, join, relative, resolve, sep } from 'path';
import { runBunAudit } from '../src/security-scan';

export type Severity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'INFO';

export interface AuditFinding {
  rule: string;
  severity: Severity;
  file: string;
  line: number;
  message: string;
  snippet: string;
  recommendation: string;
}

export interface AuditNote {
  rule: string;
  message: string;
}

export interface AuditOptions {
  /** Panel root (contains src/ and docs/). Defaults to the parent of scripts/. */
  root?: string;
  /** Run the dependency vulnerability scan (default true). */
  includeDependencies?: boolean;
  /** Override the baseline path (defaults to docs/security/audit-baseline.md). */
  baselinePath?: string;
}

export interface AuditResult {
  generatedAt: string;
  findings: AuditFinding[];
  /** Findings suppressed by the baseline (accepted debt). */
  suppressed: AuditFinding[];
  notes: AuditNote[];
  gateFailed: boolean;
}

const SEVERITY_ORDER: Severity[] = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO'];
const GATE_SEVERITIES: Severity[] = ['CRITICAL', 'HIGH'];

const PANEL_ROOT = resolve(import.meta.dir, '..');
const SRC_DIR = join(PANEL_ROOT, 'src');
const DEFAULT_BASELINE = join(PANEL_ROOT, 'docs', 'security', 'audit-baseline.md');

/** Admin routes intentionally public (alternative auth or entry points). */
const PUBLIC_ADMIN_ROUTES: Record<string, string> = {
  '/admin/login': 'Authentication entry point.',
  '/admin/logout': 'Session termination, safe to call unauthenticated.',
  '/admin/health-cooldown': 'Protected by X-Watchdog-Token header check.',
  '/admin/review/:id/client-preview': 'Public signed preview link (HMAC token verified per request).',
};

/** Non-admin route prefixes that are static file serving or public by design. */
const PUBLIC_NON_ADMIN_PREFIXES = [
  '/static', '/blog', '/generated', '/icons', '/css', '/manifest.json', '/sw.js',
  '/tour.js', '/confirm-dialog.js', '/health', '/api/v1/usage', '/api/v1/instance-info',
  '/webhooks', '/mcp', '/embed', '/linkinbio', '/docs', '/gdpr',
];

// --------------------------------------------------------------------------
// File walking
// --------------------------------------------------------------------------

/** Recursively list .ts source files under dir, excluding tests and d.ts. */
function walkTsFiles(dir: string): string[] {
  const out: string[] = [];
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (name.startsWith('.')) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walkTsFiles(full));
    else if (name.endsWith('.ts') && !name.endsWith('.test.ts') && !name.endsWith('.d.ts')) out.push(full);
  }
  return out;
}

function readLines(file: string): string[] {
  return readFileSync(file, 'utf-8').split('\n');
}

function rel(panelRoot: string, file: string): string {
  return relative(panelRoot, file).split(sep).join('/');
}

function clip(text: string, max = 160): string {
  const t = text.trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/** Stable fingerprint for baseline matching: rule + file + hashed line content. */
export function findingFingerprint(panelRoot: string, finding: AuditFinding): string {
  const hash = createHash('sha1').update(finding.snippet.trim()).digest('hex').slice(0, 12);
  return `${finding.rule}|${rel(panelRoot, finding.file)}|${hash}`;
}

// --------------------------------------------------------------------------
// Check: hardcoded secrets
// --------------------------------------------------------------------------

const SECRET_ASSIGN_RE =
  /\b(api[_-]?key|apikey|client[_-]?secret|secret|token|password|passwd|pwd|access[_-]?key)\b\s*[:=]\s*['"`]([^'"`\n]{4,})['"`]/i;
// Matches both `Bearer 'value'` and quoted `'Bearer value'` forms. Real
// tokens never contain whitespace or quotes, which filters out UI labels
// like 'Bearer token (API v2, opcional)'.
const BEARER_LITERAL_RE =
  /\bbearer\s+['"`]([^'"`\s]{6,})['"`]|['"`]\s*bearer\s+([^'"`\s]{6,})['"`]/i;

/** Values that are obviously placeholders or mocks, not real secrets. */
const PLACEHOLDER_VALUE_RE =
  /^(x{3,}|\.{3}|•+|\*+|your[-_ ].*|placeholder.*|changeme|change_me|example.*|sample.*|dummy.*|test.*|fake.*|mock.*|redacted|null|none|undefined)$/i;

/**
 * Scan a single line for hardcoded secret literals. Exported for unit tests.
 * Returns a finding message or null.
 */
export function findSecretInLine(line: string): { message: string; severity: Severity } | null {
  if (line.includes('process.env')) return null;

  let match = SECRET_ASSIGN_RE.exec(line);
  let value: string | null = null;
  let kind = 'secret';
  if (match) {
    value = match[2];
    kind = match[1];
  } else {
    const bearer = BEARER_LITERAL_RE.exec(line);
    if (bearer) {
      value = bearer[1] ?? bearer[2];
      kind = 'bearer token';
    }
  }
  if (value === null) return null;
  // Interpolated templates are computed values, not hardcoded literals.
  if (value.includes('${')) return null;
  if (PLACEHOLDER_VALUE_RE.test(value.trim())) return null;
  // All-caps snake identifiers are config keys, not values.
  if (/^[A-Z][A-Z0-9_]*$/.test(value.trim())) return null;

  const looksReal = value.length >= 20 && /[a-zA-Z]/.test(value) && /[0-9]/.test(value);
  return {
    message: `Possible hardcoded ${kind} literal.`,
    severity: looksReal ? 'CRITICAL' : 'HIGH',
  };
}

export function checkHardcodedSecrets(panelRoot: string, files: string[]): AuditFinding[] {
  const findings: AuditFinding[] = [];
  for (const file of files) {
    const lines = readLines(file);
    for (let i = 0; i < lines.length; i++) {
      const hit = findSecretInLine(lines[i]);
      if (hit) {
        findings.push({
          rule: 'secrets',
          severity: hit.severity,
          file,
          line: i + 1,
          message: hit.message,
          snippet: clip(lines[i]),
          recommendation:
            'Move the value to an environment variable or the encrypted settings vault; never commit real credentials.',
        });
      }
    }
  }
  return findings;
}

// --------------------------------------------------------------------------
// Check: SQL injection (template literals interpolated into SQL)
// --------------------------------------------------------------------------

const SQL_CALL_RE = /\b(db\.prepare|db\.query|dbAllTenant|dbGetTenant|dbRunTenant)\(\s*`/;

export function checkSqlInjection(panelRoot: string, files: string[]): AuditFinding[] {
  const findings: AuditFinding[] = [];
  for (const file of files) {
    const lines = readLines(file);
    for (let i = 0; i < lines.length; i++) {
      if (!SQL_CALL_RE.test(lines[i])) continue;
      // Collect the template literal body (may span a few lines).
      let body = '';
      let closed = false;
      for (let j = i; j < Math.min(i + 8, lines.length); j++) {
        const startIdx = j === i ? lines[j].indexOf('`') : 0;
        const chunk = lines[j].slice(startIdx);
        const endIdx = chunk.indexOf('`', 1);
        if (endIdx !== -1) {
          body += chunk.slice(0, endIdx + 1);
          closed = true;
          break;
        }
        body += chunk;
      }
      if (!closed) continue;
      if (!body.includes('${')) continue;
      findings.push({
        rule: 'sql-injection',
        severity: 'MEDIUM',
        file,
        line: i + 1,
        message: 'SQL statement built with template-literal interpolation (${...}).',
        snippet: clip(lines[i]),
        recommendation:
          'Verify every interpolated fragment comes from a hardcoded whitelist / typed number; user input must use bound parameters (?).',
      });
    }
  }
  return findings;
}

// --------------------------------------------------------------------------
// Check: XSS (innerHTML assignments for human review)
// --------------------------------------------------------------------------

const INNERHTML_ASSIGN_RE = /\.[A-Za-z_$]*innerHTML\s*=[^=]/;
const XSS_SAFE_LINE_RE = /escapeHtml|escapeHtmlClient|sanitize|DOMPurify|\.replace\(\/\^?</;

export function checkXss(panelRoot: string, files: string[]): AuditFinding[] {
  const findings: AuditFinding[] = [];
  for (const file of files) {
    const lines = readLines(file);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!INNERHTML_ASSIGN_RE.test(line)) continue;
      const rhs = line.slice(line.indexOf('innerHTML') + 'innerHTML'.length);
      const interpolates = rhs.includes('${') || /\+\s*[A-Za-z_$][\w$]*(\.|\[|$)/.test(rhs) || rhs.includes('`');
      if (!interpolates) continue;
      if (XSS_SAFE_LINE_RE.test(line)) continue;
      // Template starting on this line: look inside its body for escaping.
      if (rhs.includes('`') && !rhs.includes('${')) {
        let safe = false;
        for (let j = i + 1; j < Math.min(i + 12, lines.length); j++) {
          const bodyLine = lines[j];
          if (/\$\{[^}]*(?:escapeHtml|escapeHtmlClient|\besc\(|sanitize)/.test(bodyLine)) {
            safe = true;
            break;
          }
          if (bodyLine.includes('`')) break;
        }
        if (safe) continue;
      }
      findings.push({
        rule: 'xss',
        severity: 'MEDIUM',
        file,
        line: i + 1,
        message: 'innerHTML assignment with interpolation and no visible escaping on this line.',
        snippet: clip(line),
        recommendation:
          'Confirm the interpolated values are server-escaped (escapeHtml) or constant; otherwise use textContent or escape before insertion.',
      });
    }
  }
  return findings;
}

// --------------------------------------------------------------------------
// Check: security headers
// --------------------------------------------------------------------------

const REQUIRED_HEADERS: Array<{ header: string; recommendation: string }> = [
  { header: 'Content-Security-Policy', recommendation: 'Set a strict CSP in securityHeadersMiddleware().' },
  { header: 'Strict-Transport-Security', recommendation: 'Set HSTS in securityHeadersMiddleware() (production).' },
  { header: 'X-Frame-Options', recommendation: "Set X-Frame-Options: DENY (or CSP frame-ancestors 'none')." },
  { header: 'X-Content-Type-Options', recommendation: 'Set X-Content-Type-Options: nosniff.' },
  { header: 'Referrer-Policy', recommendation: 'Set Referrer-Policy: strict-origin-when-cross-origin.' },
];

export function checkSecurityHeaders(panelRoot: string): AuditFinding[] {
  const findings: AuditFinding[] = [];
  const securityTs = join(panelRoot, 'src', 'security.ts');
  const indexTs = join(panelRoot, 'src', 'index.ts');
  if (!existsSync(securityTs) || !existsSync(indexTs)) return findings;

  const securitySrc = readFileSync(securityTs, 'utf-8');
  for (const { header, recommendation } of REQUIRED_HEADERS) {
    if (!securitySrc.includes(header)) {
      findings.push({
        rule: 'security-headers',
        severity: 'HIGH',
        file: securityTs,
        line: 1,
        message: `${header} not set by securityHeadersMiddleware().`,
        snippet: `missing header: ${header}`,
        recommendation,
      });
    }
  }

  const indexSrc = readFileSync(indexTs, 'utf-8');
  if (!indexSrc.includes('app.use(') || !/app\.use\(\s*['"]\*/.test(indexSrc)) {
    findings.push({
      rule: 'security-headers',
      severity: 'HIGH',
      file: indexTs,
      line: 1,
      message: 'No global app.use middleware registration found in index.ts.',
      snippet: 'app.use(...) not found',
      recommendation: 'Apply securityHeadersMiddleware() globally via app.use().',
    });
  } else if (!indexSrc.includes('securityHeadersMiddleware()')) {
    findings.push({
      rule: 'security-headers',
      severity: 'HIGH',
      file: indexTs,
      line: 1,
      message: 'securityHeadersMiddleware() not wired into the Hono app.',
      snippet: 'securityHeadersMiddleware() not referenced',
      recommendation: "Add app.use('*', securityHeadersMiddleware()) in index.ts.",
    });
  }
  return findings;
}

// --------------------------------------------------------------------------
// Check: dependency vulnerabilities (bun audit)
// --------------------------------------------------------------------------

export async function checkDependencies(panelRoot: string): Promise<{ findings: AuditFinding[]; notes: AuditNote[] }> {
  const findings: AuditFinding[] = [];
  const notes: AuditNote[] = [];
  try {
    const vulnerabilities = await runBunAudit();
    for (const vuln of vulnerabilities) {
      const sev = vuln.severity.toLowerCase();
      const severity: Severity =
        sev === 'critical' ? 'CRITICAL'
        : sev === 'high' ? 'HIGH'
        : sev === 'moderate' || sev === 'medium' ? 'MEDIUM'
        : sev === 'low' ? 'LOW'
        : 'INFO';
      findings.push({
        rule: 'dependencies',
        severity,
        file: join(panelRoot, 'package.json'),
        line: 1,
        message: `${vuln.title} (${vuln.packageName}${vuln.packageVersion ? `@${vuln.packageVersion}` : ''}) [${String(vuln.id)}]`,
        snippet: clip(`${vuln.title} — ${vuln.url ?? ''}`),
        recommendation: `Update ${vuln.packageName} to a non-vulnerable version (${vuln.vulnerableVersions ?? 'see advisory'}).`,
      });
    }
    if (vulnerabilities.length === 0) {
      notes.push({ rule: 'dependencies', message: '`bun audit`: no known vulnerabilities.' });
    }
  } catch (err: any) {
    notes.push({
      rule: 'dependencies',
      message: `Dependency scan unavailable (${err?.message ?? err}). Run \`bun audit\` manually.`,
    });
  }
  return { findings, notes };
}

// --------------------------------------------------------------------------
// Check: auth route coverage
// --------------------------------------------------------------------------

const ROUTE_REG_RE = /app\.(get|post|put|delete|patch)\(\s*'([^']+)'/;

export function checkAuthRoutes(panelRoot: string): { findings: AuditFinding[]; notes: AuditNote[] } {
  const findings: AuditFinding[] = [];
  const notes: AuditNote[] = [];
  const indexTs = join(panelRoot, 'src', 'index.ts');
  if (!existsSync(indexTs)) return { findings, notes };
  const lines = readLines(indexTs);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const routeMatch = ROUTE_REG_RE.exec(line);
    if (routeMatch) {
      const path = routeMatch[2];
      const isAdmin = path === '/admin' || path.startsWith('/admin/');
      if (isAdmin) {
        // requireOwner wraps requireAuth (owner-only variant), so it counts as
        // an auth wrapper too (post-audit hardening).
        if (line.includes('requireAuth') || line.includes('requireOwner')) continue;
        const reason = PUBLIC_ADMIN_ROUTES[path];
        if (reason) {
          notes.push({ rule: 'auth-routes', message: `Public admin route (by design): ${path} — ${reason}` });
        } else {
          findings.push({
            rule: 'auth-routes',
            severity: 'HIGH',
            file: indexTs,
            line: i + 1,
            message: `Admin route registered without requireAuth: ${routeMatch[1].toUpperCase()} ${path}`,
            snippet: clip(line),
            recommendation: 'Wrap the handler in requireAuth(...) or document it in PUBLIC_ADMIN_ROUTES with a reason.',
          });
        }
      } else if (!PUBLIC_NON_ADMIN_PREFIXES.some((p) => path === p || path.startsWith(p))) {
        notes.push({ rule: 'auth-routes', message: `Public (non-admin) route: ${routeMatch[1].toUpperCase()} ${path}` });
      }
      continue;
    }

    const mountMatch = /app\.route\(\s*'([^']+)'/.exec(line);
    if (mountMatch) {
      const path = mountMatch[1];
      if (path === '/admin' || path.startsWith('/admin/')) {
        if (line.includes('requireAuth')) {
          notes.push({ rule: 'auth-routes', message: `Mounted module with requireAuth: ${path}` });
        } else {
          notes.push({
            rule: 'auth-routes',
            message: `Mounted module WITHOUT requireAuth on the mount line (verify internal auth): ${path} — ${clip(line, 100)}`,
          });
        }
      }
    }
  }
  return { findings, notes };
}

// --------------------------------------------------------------------------
// Baseline
// --------------------------------------------------------------------------

const BASELINE_BEGIN = '<!-- FINGERPRINTS:BEGIN -->';
const BASELINE_END = '<!-- FINGERPRINTS:END -->';

/** Load accepted fingerprints from the baseline file. */
export function loadBaseline(baselinePath: string): Set<string> {
  const set = new Set<string>();
  if (!existsSync(baselinePath)) return set;
  const content = readFileSync(baselinePath, 'utf-8');
  const begin = content.indexOf(BASELINE_BEGIN);
  const end = content.indexOf(BASELINE_END);
  if (begin === -1 || end === -1 || end <= begin) return set;
  for (const line of content.slice(begin + BASELINE_BEGIN.length, end).split('\n')) {
    const trimmed = line.trim();
    if (trimmed && !trimmed.startsWith('#')) set.add(trimmed);
  }
  return set;
}

/** Rewrite the fingerprint block of the baseline file in place. */
export function updateBaseline(baselinePath: string, fingerprints: string[]): void {
  const sorted = [...fingerprints].sort();
  const block = `${BASELINE_BEGIN}\n# Generated by scripts/security-audit.ts --update-baseline. Do not edit hashes by hand.\n${sorted.join('\n')}\n${BASELINE_END}`;
  const existing = existsSync(baselinePath) ? readFileSync(baselinePath, 'utf-8') : baselineTemplate();
  let next: string;
  if (existing.includes(BASELINE_BEGIN) && existing.includes(BASELINE_END)) {
    next =
      existing.slice(0, existing.indexOf(BASELINE_BEGIN)) +
      block +
      existing.slice(existing.indexOf(BASELINE_END) + BASELINE_END.length);
  } else {
    next = `${existing.trimEnd()}\n\n${block}\n`;
  }
  mkdirSync(dirname(baselinePath), { recursive: true });
  writeFileSync(baselinePath, next);
}

function baselineTemplate(): string {
  return [
    '---',
    'title: Security audit baseline',
    'description: Known and accepted security-audit findings (fingerprints) that must not fail the gate.',
    'audience: internal',
    'tags: [security, audit, owasp]',
    `last_verified: ${new Date().toISOString().slice(0, 10)}`,
    'status: draft',
    '---',
    '',
    '# Security audit baseline (CW-44)',
    '',
    'Findings listed here are accepted debt: they were reviewed by a human,',
    'justified below, and are suppressed from the audit gate. CRITICAL/HIGH',
    'findings are never baselined — fix them instead.',
    '',
  ].join('\n');
}

// --------------------------------------------------------------------------
// Report
// --------------------------------------------------------------------------

function renderReport(result: AuditResult, panelRoot: string, baselinePath: string): string {
  const date = result.generatedAt.slice(0, 10);
  const counts = new Map<Severity, number>();
  for (const s of SEVERITY_ORDER) counts.set(s, 0);
  for (const f of result.findings) counts.set(f.severity, (counts.get(f.severity) ?? 0) + 1);

  const lines: string[] = [];
  lines.push('---');
  lines.push(`title: Security audit ${date}`);
  lines.push('description: Continuous OWASP-oriented audit report (CW-44). Generated by scripts/security-audit.ts — do not edit by hand.');
  lines.push('audience: internal');
  lines.push('tags: [security, audit, owasp]');
  lines.push(`last_verified: ${date}`);
  lines.push('status: draft');
  lines.push('---');
  lines.push('');
  lines.push(`# Security audit — ${date}`);
  lines.push('');
  lines.push(`- Generated: ${result.generatedAt}`);
  lines.push(`- Gate (CRITICAL/HIGH): ${result.gateFailed ? '❌ FAILED' : '✅ PASSED'}`);
  lines.push(`- Findings: ${result.findings.length} active, ${result.suppressed.length} suppressed by baseline`);
  lines.push('');
  lines.push('## Summary');
  lines.push('');
  lines.push('| Severity | Count |');
  lines.push('|---|---|');
  for (const s of SEVERITY_ORDER) lines.push(`| ${s} | ${counts.get(s) ?? 0} |`);
  lines.push('');

  if (result.findings.length > 0) {
    lines.push('## Active findings');
    lines.push('');
    for (const s of SEVERITY_ORDER) {
      const group = result.findings.filter((f) => f.severity === s);
      if (group.length === 0) continue;
      lines.push(`### ${s}`);
      lines.push('');
      for (const f of group) {
        lines.push(`- **${f.rule}** — \`${rel(panelRoot, f.file)}:${f.line}\``);
        lines.push(`  - ${f.message}`);
        lines.push(`  - Snippet: \`${f.snippet.replace(/`/g, 'ˋ')}\``);
        lines.push(`  - Recommendation: ${f.recommendation}`);
      }
      lines.push('');
    }
  }

  if (result.suppressed.length > 0) {
    lines.push('## Suppressed by baseline (accepted debt)');
    lines.push('');
    lines.push(`See \`${rel(panelRoot, baselinePath)}\`.`);
    lines.push('');
    const byRule = new Map<string, number>();
    for (const f of result.suppressed) byRule.set(f.rule, (byRule.get(f.rule) ?? 0) + 1);
    for (const [rule, count] of byRule) lines.push(`- ${rule}: ${count} finding(s)`);
    lines.push('');
  }

  if (result.notes.length > 0) {
    lines.push('## Notes (public surface & inventory — informational)');
    lines.push('');
    for (const note of result.notes) lines.push(`- **${note.rule}** — ${note.message}`);
    lines.push('');
  }

  lines.push('## How to re-run');
  lines.push('');
  lines.push('```bash');
  lines.push('bun run security:audit');
  lines.push('```');
  lines.push('');
  return lines.join('\n');
}

// --------------------------------------------------------------------------
// Orchestration
// --------------------------------------------------------------------------

/** Run the full audit. Static checks always run; dependencies are optional. */
export async function runSecurityAudit(options: AuditOptions = {}): Promise<AuditResult> {
  const panelRoot = options.root ?? PANEL_ROOT;
  const includeDeps = options.includeDependencies ?? true;
  const baselinePath = options.baselinePath ?? DEFAULT_BASELINE;

  const files = walkTsFiles(join(panelRoot, 'src'));
  const findings: AuditFinding[] = [
    ...checkHardcodedSecrets(panelRoot, files),
    ...checkSqlInjection(panelRoot, files),
    ...checkXss(panelRoot, files),
    ...checkSecurityHeaders(panelRoot),
  ];
  const notes: AuditNote[] = [];

  const auth = checkAuthRoutes(panelRoot);
  findings.push(...auth.findings);
  notes.push(...auth.notes);

  if (includeDeps) {
    const deps = await checkDependencies(panelRoot);
    findings.push(...deps.findings);
    notes.push(...deps.notes);
  } else {
    notes.push({ rule: 'dependencies', message: 'Dependency scan skipped (--no-deps / test mode).' });
  }

  // Baseline suppression: only sub-gate severities can be accepted as debt.
  const baseline = loadBaseline(baselinePath);
  const suppressed: AuditFinding[] = [];
  const active: AuditFinding[] = [];
  for (const finding of findings) {
    if (GATE_SEVERITIES.includes(finding.severity)) {
      active.push(finding);
      continue;
    }
    if (baseline.has(findingFingerprint(panelRoot, finding))) suppressed.push(finding);
    else active.push(finding);
  }

  const bySeverity = (a: AuditFinding, b: AuditFinding) =>
    SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity);
  active.sort(bySeverity);
  suppressed.sort(bySeverity);

  return {
    generatedAt: new Date().toISOString(),
    findings: active,
    suppressed,
    notes,
    gateFailed: active.some((f) => GATE_SEVERITIES.includes(f.severity)),
  };
}

// --------------------------------------------------------------------------
// CLI
// --------------------------------------------------------------------------

function parseArgs(argv: string[]): { noDeps: boolean; updateBaseline: boolean; quiet: boolean } {
  return {
    noDeps: argv.includes('--no-deps'),
    updateBaseline: argv.includes('--update-baseline'),
    quiet: argv.includes('--quiet'),
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const result = await runSecurityAudit({ includeDependencies: !args.noDeps });

  if (args.updateBaseline) {
    // Baselinable = every non-gate finding, active or already suppressed.
    const fps = [...result.findings, ...result.suppressed]
      .filter((f) => !GATE_SEVERITIES.includes(f.severity))
      .map((f) => findingFingerprint(PANEL_ROOT, f));
    updateBaseline(DEFAULT_BASELINE, fps);
    console.log(`[security-audit] Baseline updated: ${fps.length} fingerprints in docs/security/audit-baseline.md`);
  }

  const date = result.generatedAt.slice(0, 10);
  const reportPath = join(PANEL_ROOT, 'docs', 'security', `audit-${date}.md`);
  mkdirSync(dirname(reportPath), { recursive: true });
  writeFileSync(reportPath, renderReport(result, PANEL_ROOT, DEFAULT_BASELINE));

  if (!args.quiet) {
    const counts = new Map<string, number>();
    for (const f of result.findings) counts.set(f.severity, (counts.get(f.severity) ?? 0) + 1);
    console.log(`[security-audit] Report: docs/security/audit-${date}.md`);
    console.log(
      `[security-audit] Active findings: ${result.findings.length}` +
        ` (CRITICAL=${counts.get('CRITICAL') ?? 0} HIGH=${counts.get('HIGH') ?? 0}` +
        ` MEDIUM=${counts.get('MEDIUM') ?? 0} LOW=${counts.get('LOW') ?? 0} INFO=${counts.get('INFO') ?? 0})` +
        ` | suppressed: ${result.suppressed.length}`
    );
    for (const f of result.findings) {
      console.log(`  [${f.severity}] ${f.rule} ${rel(PANEL_ROOT, f.file)}:${f.line} — ${f.message}`);
    }
    if (result.notes.length) {
      console.log(`[security-audit] Notes: ${result.notes.length} (public surface & inventory)`);
    }
  }

  if (result.gateFailed) {
    console.error('[security-audit] CRITICAL/HIGH findings present — gate FAILED.');
    process.exit(1);
  }
  console.log('[security-audit] Gate PASSED (no CRITICAL/HIGH findings).');
  process.exit(0);
}

if (import.meta.main) {
  main().catch((err) => {
    console.error('[security-audit] Unexpected error:', err);
    process.exit(2);
  });
}
