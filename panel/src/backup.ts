/**
 * backup.ts - Upload panel database backups to SFTP or S3 targets
 *
 * Reads the active SQLite database path, copies it to a timestamped file, and
 * pushes that file to a configured remote provider. Each run updates the
 * backup configuration row with the last successful timestamp or the latest
 * error message.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { existsSync } from 'fs';
import { execFileSync } from 'child_process';
import { type BackupConfig, updateBackupConfig } from './db';
import { config } from './config';

/**
 * Test seam for the connection probe: bun test files must NOT
 * mock.module('child_process') (that registry is process-wide and leaks into
 * unrelated suites). Tests inject a stub via __setBackupExecForTests and
 * restore it passing null.
 */
type ExecFileSyncFn = typeof execFileSync;
let backupExecFileSync: ExecFileSyncFn = execFileSync;
export function __setBackupExecForTests(fn: ExecFileSyncFn | null): void {
  backupExecFileSync = fn ?? execFileSync;
}

/**
 * BackupResult - Outcome of a single backup attempt.
 */
export interface BackupResult {
  success: boolean;
  path?: string;
  error?: string;
}

/**
 * runBackup - Execute a backup for a single enabled configuration.
 * @param configRow - Backup configuration row from the database.
 * @returns Result describing success, remote path, or error message.
 */
export async function runBackup(configRow: BackupConfig): Promise<BackupResult> {
  const dbPath = config.databasePath;
  if (!existsSync(dbPath)) {
    return { success: false, error: 'Base de datos no encontrada.' };
  }

  // Build a filesystem-safe timestamp for the backup filename.
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `panel-${timestamp}.db`;

  try {
    if (configRow.provider === 'sftp') {
      return backupSftp(configRow, dbPath, filename);
    }
    if (configRow.provider === 's3') {
      return backupS3(configRow, dbPath, filename);
    }
    return { success: false, error: 'Provider no soportado.' };
  } catch (err: any) {
    const error = err.message || String(err);
    updateBackupConfig(configRow.id, { last_error: error });
    return { success: false, error };
  }
}

/**
 * backupSftp - Upload the database file to an SFTP server.
 * @param cfg - Backup configuration with SFTP credentials.
 * @param dbPath - Absolute path to the local SQLite database.
 * @param filename - Generated backup filename.
 * @returns Backup result with remote path or error details.
 */
function backupSftp(cfg: BackupConfig, dbPath: string, filename: string): BackupResult {
  if (!cfg.host || !cfg.username) {
    return { success: false, error: 'Faltan host o username para SFTP.' };
  }

  const remotePath = `${cfg.path || '/backups'}/${filename}`.replace(/\/+/g, '/');
  const port = cfg.port || 22;

  // Feed batch commands to the sftp CLI via stdin.
  const batchCmds = [`put "${dbPath}" "${remotePath}"`, 'bye'];
  // Allow password auth and accept unknown host keys automatically.
  const args = ['-oBatchMode=no', '-oStrictHostKeyChecking=accept-new', '-P', String(port)];
  if (cfg.password) {
    args.push('-oPreferredAuthentications=password');
  } else if (cfg.private_key) {
    args.push('-i', cfg.private_key);
  }
  args.push(`${cfg.username}@${cfg.host}`);

  try {
    execFileSync('sftp', args, {
      input: batchCmds.join('\n'),
      timeout: 120000,
      // Pass the password through the SSHPASS environment variable for non-interactive auth.
      env: cfg.password ? { ...process.env, SSHPASS: cfg.password } : process.env,
    });
    updateBackupConfig(cfg.id, { last_backup_at: new Date().toISOString(), last_error: null });
    return { success: true, path: remotePath };
  } catch (err: any) {
    const error = err.stderr?.toString() || err.message || String(err);
    updateBackupConfig(cfg.id, { last_error: error });
    return { success: false, error };
  }
}

/**
 * backupS3 - Upload the database file to an S3 bucket.
 * @param cfg - Backup configuration with S3 credentials.
 * @param dbPath - Absolute path to the local SQLite database.
 * @param filename - Generated backup filename.
 * @returns Backup result with S3 URI or error details.
 */
function backupS3(cfg: BackupConfig, dbPath: string, filename: string): BackupResult {
  if (!cfg.bucket) {
    return { success: false, error: 'Falta bucket para S3.' };
  }
  const key = `${cfg.path || 'backups'}/${filename}`.replace(/^\//, '');
  const region = cfg.region || 'us-east-1';

  // Propagate AWS credentials to the aws CLI through the environment.
  const env: Record<string, string> = { ...process.env as any, AWS_REGION: region };
  if (cfg.username) env.AWS_ACCESS_KEY_ID = cfg.username;
  if (cfg.password) env.AWS_SECRET_ACCESS_KEY = cfg.password;

  try {
    execFileSync('aws', ['s3', 'cp', dbPath, `s3://${cfg.bucket}/${key}`], {
      env,
      timeout: 120000,
    });
    updateBackupConfig(cfg.id, { last_backup_at: new Date().toISOString(), last_error: null });
    return { success: true, path: `s3://${cfg.bucket}/${key}` };
  } catch (err: any) {
    const error = err.stderr?.toString() || err.message || String(err);
    updateBackupConfig(cfg.id, { last_error: error });
    return { success: false, error };
  }
}

/**
 * runAllBackups - Run every enabled backup configuration sequentially.
 * @returns Array of results, one per configuration.
 */
export async function runAllBackups(): Promise<BackupResult[]> {
  const { getEnabledBackupConfigs } = await import('./db');
  const configs = getEnabledBackupConfigs();
  const results: BackupResult[] = [];
  for (const cfg of configs) {
    results.push(await runBackup(cfg));
  }
  return results;
}

/**
 * TEST_CONNECTION_TIMEOUT_MS - Hard cap for a read-only destination probe.
 * Kept well below the 120s backup upload timeout: a test only lists, it never
 * transfers the database file.
 */
const TEST_CONNECTION_TIMEOUT_MS = 30_000;

/**
 * testBackupConnection - Read-only probe of a configured backup destination.
 *
 * SFTP: opens a session and runs `pwd` + `ls <path>` via the sftp CLI batch
 * mode. S3: runs `aws s3 ls s3://<bucket>/<path>`. Nothing is uploaded,
 * written or deleted, so the probe is safe to run at any time. Credentials
 * are passed through the environment exactly like the upload path and are
 * never logged.
 *
 * @param cfg - Backup configuration row from the database.
 * @returns Result describing destination reachability or error message.
 */
export async function testBackupConnection(configRow: BackupConfig): Promise<BackupResult> {
  try {
    if (configRow.provider === 'sftp') {
      return testBackupSftp(configRow);
    }
    if (configRow.provider === 's3') {
      return testBackupS3(configRow);
    }
    return { success: false, error: 'Provider no soportado.' };
  } catch (err: any) {
    return { success: false, error: err.message || String(err) };
  }
}

/**
 * testBackupSftp - Probe an SFTP destination with read-only batch commands.
 */
function testBackupSftp(cfg: BackupConfig): BackupResult {
  if (!cfg.host || !cfg.username) {
    return { success: false, error: 'Faltan host o username para SFTP.' };
  }

  const remoteDir = (cfg.path || '/backups').replace(/\/+$/, '');
  const port = cfg.port || 22;

  const batchCmds = ['pwd', `ls "${remoteDir}"`, 'bye'];
  const args = ['-oBatchMode=no', '-oStrictHostKeyChecking=accept-new', '-P', String(port)];
  if (cfg.password) {
    args.push('-oPreferredAuthentications=password');
  } else if (cfg.private_key) {
    args.push('-i', cfg.private_key);
  }
  args.push(`${cfg.username}@${cfg.host}`);

  try {
    backupExecFileSync('sftp', args, {
      input: batchCmds.join('\n'),
      timeout: TEST_CONNECTION_TIMEOUT_MS,
      env: cfg.password ? { ...process.env, SSHPASS: cfg.password } : process.env,
    });
    return { success: true, path: `sftp://${cfg.host}:${port}${remoteDir}/` };
  } catch (err: any) {
    const error = err.stderr?.toString() || err.message || String(err);
    return { success: false, error };
  }
}

/**
 * testBackupS3 - Probe an S3 destination with a read-only bucket listing.
 */
function testBackupS3(cfg: BackupConfig): BackupResult {
  if (!cfg.bucket) {
    return { success: false, error: 'Falta bucket para S3.' };
  }
  const prefix = (cfg.path || 'backups').replace(/^\/+|\/+$/g, '');
  const region = cfg.region || 'us-east-1';

  const env: Record<string, string> = { ...process.env as any, AWS_REGION: region };
  if (cfg.username) env.AWS_ACCESS_KEY_ID = cfg.username;
  if (cfg.password) env.AWS_SECRET_ACCESS_KEY = cfg.password;

  try {
    backupExecFileSync('aws', ['s3', 'ls', `s3://${cfg.bucket}/${prefix}`], {
      env,
      timeout: TEST_CONNECTION_TIMEOUT_MS,
    });
    return { success: true, path: `s3://${cfg.bucket}/${prefix}` };
  } catch (err: any) {
    const error = err.stderr?.toString() || err.message || String(err);
    return { success: false, error };
  }
}
