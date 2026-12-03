import { execFileSync } from 'child_process';
import { getAppSetting, setAppSetting } from '../src/db';
import {
  getCurrentVersion,
  getUpdateSettings,
  checkForUpdates,
  applyUpdate,
  rollbackUpdate,
} from '../src/updates';

function parseArgs(argv: string[]) {
  const args: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        args[key] = next;
        i++;
      } else {
        args[key] = true;
      }
    }
  }
  return args;
}

function runMigrations() {
  console.log('[update] Running database migrations...');
  execFileSync('bun', ['run', 'scripts/migrate.ts'], { stdio: 'inherit' });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  runMigrations();

  if (args.rollback) {
    console.log('[update] Rolling back last update...');
    const job = await rollbackUpdate();
    console.log(`[update] Rollback completed: job #${job.id} status=${job.status}`);
    return;
  }

  if (args.channel && typeof args.channel === 'string') {
    setAppSetting('update_channel', args.channel);
    console.log(`[update] Channel set to ${args.channel}`);
  }

  let targetVersion: string | undefined;
  if (args.version && typeof args.version === 'string') {
    targetVersion = args.version;
  } else {
    console.log(`[update] Current version: ${getCurrentVersion()}`);
    const check = await checkForUpdates();
    if (check.error) {
      console.error(`[update] Check failed: ${check.error}`);
      process.exit(1);
    }
    if (!check.available || !check.latestRelease) {
      console.log('[update] No update available.');
      return;
    }
    targetVersion = check.latestRelease.version;
    console.log(`[update] Latest version available: ${targetVersion}`);
  }

  console.log(`[update] Applying update to ${targetVersion}...`);
  const job = await applyUpdate(targetVersion, { noRestart: args['no-restart'] === true });
  console.log(`[update] Job #${job.id} finished with status ${job.status}`);
  if (job.status === 'success') {
    console.log('[update] Update applied successfully.');
  } else {
    console.error('[update] Update failed. Check logs with:');
    console.error(`  bun -e "console.log(require('./src/db').getUpdateJob(${job.id}).log)"`);
    process.exit(1);
  }
}

main().catch(err => {
  console.error('[update] Fatal error:', err.message);
  process.exit(1);
});
