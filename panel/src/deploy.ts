/**
 * deploy.ts - Build and deploy orchestration for the Reteia panel.
 *
 * This module drives the Astro site build process and copies the resulting
 * assets to one or more configured website destinations. It supports a mock
 * mode for safe local testing and truncates long command outputs so they can
 * be shown in the admin UI without overwhelming the logs.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { execSync } from 'child_process';
import { config } from './config';
import { deployToWebsite, getWebsiteByIdOrSlug } from './websites';

/**
 * DeployResult - Outcome of a build or deploy operation.
 */
export interface DeployResult {
  success: boolean;
  output: string;
  error?: string;
}

/**
 * DeployTarget - Static destination definition (not currently used by runDeploy).
 */
export interface DeployTarget {
  name: string;
  source: string;
  remotePath: string;
  verifyUrl?: string;
}

/* Root directory of the site to build; taken from central config. */
const ROOT = config.siteRoot;

/**
 * isMock - Check whether build/deploy should be simulated.
 * @returns True when MOCK_BUILD_DEPLOY is set to "1".
 */
function isMock(): boolean {
  return process.env.MOCK_BUILD_DEPLOY === '1';
}

/**
 * runBuild - Execute the site build and post-processing pipeline.
 * @returns A DeployResult with the last 4000 characters of command output.
 */
export function runBuild(): DeployResult {
  if (isMock()) {
    return { success: true, output: '[MOCK] Build simulado completado.\n' };
  }
  try {
    /* Build the Astro site and rewrite URL structure for the target host. */
    const output = execSync('bun run build && python3 scripts/restructure-urls.py', {
      cwd: ROOT,
      encoding: 'utf-8',
      timeout: 300_000, /* 5 minutes to tolerate large static builds. */
      stdio: 'pipe',
    });
    /* Keep only the tail so the UI stays readable on success. */
    return { success: true, output: output.slice(-4000) };
  } catch (err: any) {
    return {
      success: false,
      output: err.stdout?.slice(-4000) || '',
      error: err.message,
    };
  }
}

/**
 * runDeploy - Deploy the built site to a list of website targets.
 * @param targets - Array of website ids or slugs to deploy to.
 * @returns Aggregated DeployResult across all destinations.
 */
export async function runDeploy(targets: (number | string)[]): Promise<DeployResult> {
  if (isMock()) {
    const names = targets.map(t => String(t)).join(', ') || 'ningún destino';
    return { success: true, output: `[MOCK] Deploy simulado completado para: ${names}.\n` };
  }

  if (!targets.length) {
    return { success: false, output: '', error: 'No seleccionaste ningún destino de deploy.' };
  }

  const logs: string[] = [];
  let anyDeployed = false;
  let anyError: string | undefined;

  /* Deploy to each target sequentially; collect outputs and first error. */
  for (const idOrSlug of targets) {
    const website = getWebsiteByIdOrSlug(idOrSlug);
    if (!website) {
      logs.push(`Destino no encontrado: ${idOrSlug}`);
      anyError = anyError || `Destino no encontrado: ${idOrSlug}`;
      continue;
    }
    anyDeployed = true;
    const result = await deployToWebsite(website.id);
    logs.push(result.output);
    if (!result.success) {
      anyError = result.error || `Deploy fallido para ${website.name}`;
    }
  }

  if (!anyDeployed) {
    return { success: false, output: logs.join('\n'), error: anyError || 'No se encontró ningún destino válido.' };
  }

  if (anyError) {
    return { success: false, output: logs.join('\n'), error: anyError };
  }

  return { success: true, output: logs.join('\n') };
}
