import { runDependencyAudit } from '../src/security-scan';
import { createNotification } from '../src/db';

/**
 * CLI entry point for dependency vulnerability scanning.
 *
 * Usage:
 *   bun run scripts/audit-dependencies.ts
 *   bun run scripts/audit-dependencies.ts --fix
 *
 * Exit codes:
 *   0 - no vulnerabilities or only low/moderate severity.
 *   1 - high/critical vulnerabilities found (useful for CI gates).
 */
async function main() {
  const fix = process.argv.includes('--fix');

  console.log(`[audit] Running dependency vulnerability scan${fix ? ' with --fix' : ''}...`);

  const report = await runDependencyAudit({ fix });

  console.log(`[audit] Scanner: ${report.scanner}`);
  console.log(`[audit] Generated at: ${report.generatedAt}`);
  console.log(`[audit] Total vulnerabilities: ${report.summary.total}`);
  console.log(
    `  critical=${report.summary.critical} high=${report.summary.high} moderate=${report.summary.moderate} low=${report.summary.low} info=${report.summary.info}`
  );

  if (report.summary.fixApplied) {
    console.log('[audit] Dependency update (bun update) was attempted.');
  }

  for (const vuln of report.vulnerabilities) {
    console.log(
      `  [${vuln.severity.toUpperCase()}] ${vuln.packageName}${vuln.packageVersion ? `@${vuln.packageVersion}` : ''} - ${vuln.title} (${vuln.id})`
    );
  }

  // Create notifications for high/critical findings.
  const severeCount = report.summary.critical + report.summary.high;
  if (severeCount > 0) {
    createNotification(
      'error',
      'Vulnerabilidades críticas en dependencias',
      `Se detectaron ${report.summary.critical} críticas y ${report.summary.high} altas en el escaneo de dependencias. Revisá /admin/security/scan.`,
      '/admin/security/scan'
    );
  }

  console.log(`[audit] Report written to database/security/dependency-audit.json`);

  if (severeCount > 0) {
    console.error('[audit] HIGH/CRITICAL vulnerabilities found. Failing CI gate.');
    process.exit(1);
  }

  console.log('[audit] No high/critical vulnerabilities found.');
  process.exit(0);
}

main().catch((err) => {
  console.error('[audit] Unexpected error:', err);
  process.exit(2);
});
