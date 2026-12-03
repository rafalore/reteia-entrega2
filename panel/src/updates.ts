import { createHash, createPublicKey, verify } from 'crypto';
import { readFileSync, existsSync, mkdirSync, readdirSync, statSync, copyFileSync, writeFileSync, rmSync } from 'fs';
import { resolve, dirname, join, relative } from 'path';
import { execFileSync } from 'child_process';
import { db, getAppSetting, setAppSetting, createNotification } from './db';
import { config } from './config';
import { logger } from './logger';
import { compareSemver, getReleaseByVersion, listReleases, type Release, type ReleaseChannel } from './releases';

const PACKAGE_JSON_PATH = resolve(import.meta.dir, '..', 'package.json');

export type UpdateJobStatus = 'pending' | 'running' | 'success' | 'failed' | 'rolled_back';

export interface UpdateJob {
  id: number;
  instance_id: string | null;
  version: string;
  status: UpdateJobStatus;
  log: string;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
}

export interface UpdateSettings {
  channel: ReleaseChannel;
  serverUrl: string;
  publicKey: string;
}

export interface UpdateCheckResult {
  currentVersion: string;
  channel: ReleaseChannel;
  available: boolean;
  latestRelease: Release | null;
  error?: string;
}

export interface DownloadResult {
  path: string;
  release: Release;
}

export interface ApplyOptions {
  baseDir?: string;
  downloadDir?: string;
  extractDir?: string;
  noRestart?: boolean;
  instanceId?: string;
  publicKey?: string;
  /**
   * Override the database path used for backup/restore. Defaults to
   * config.databasePath. Tests pass an isolated copy because bun runs every
   * test file in the same process against one shared test DB, and restoring
   * over that shared file would wipe other tests' data.
   */
  dbPath?: string;
}

export interface RollbackOptions {
  baseDir?: string;
  noRestart?: boolean;
  /** See ApplyOptions.dbPath. */
  dbPath?: string;
}

const DEFAULT_EXCLUDES = new Set([
  '.env',
  '.env.example',
  'database',
  'public/generated',
  'node_modules',
  'dist',
  '.git',
  '.astro',
  '.cache',
]);

const BACKUP_META_RE = /\[backup\]\s*([^\n]+)/;

function nowIso(): string {
  return new Date().toISOString();
}

/**
 * Read the current panel version from package.json.
 */
export function getCurrentVersion(): string {
  try {
    const pkg = JSON.parse(readFileSync(PACKAGE_JSON_PATH, 'utf8'));
    return pkg.version || '0.0.0';
  } catch (err: any) {
    logger.warn('[updates] Could not read package.json version:', err.message);
    return '0.0.0';
  }
}

/**
 * Load update-related settings from the database.
 */
export function getUpdateSettings(): UpdateSettings {
  const channel = (getAppSetting('update_channel') || 'stable') as ReleaseChannel;
  return {
    channel,
    serverUrl: getAppSetting('release_server_url') || '',
    publicKey: getAppSetting('update_public_key') || '',
  };
}

/**
 * Create an update job record.
 */
export function createUpdateJob(version: string, instanceId?: string): UpdateJob {
  const result = db.prepare(`
    INSERT INTO update_jobs (instance_id, version, status, log, created_at)
    VALUES (?, ?, 'pending', ?, ?)
  `).run(instanceId || null, version, '', nowIso());
  return getUpdateJob(Number(result.lastInsertRowid))!;
}

/**
 * Fetch a single update job by id.
 */
export function getUpdateJob(id: number): UpdateJob | undefined {
  return db.prepare('SELECT * FROM update_jobs WHERE id = ?').get(id) as UpdateJob | undefined;
}

/**
 * Update mutable fields on an update job.
 */
export function updateUpdateJob(id: number, fields: Partial<Pick<UpdateJob, 'status' | 'log' | 'started_at' | 'completed_at'>>): void {
  db.prepare(`
    UPDATE update_jobs
    SET status = COALESCE(?, status),
        log = COALESCE(?, log),
        started_at = COALESCE(?, started_at),
        completed_at = COALESCE(?, completed_at)
    WHERE id = ?
  `).run(
    fields.status ?? null,
    fields.log ?? null,
    fields.started_at ?? null,
    fields.completed_at ?? null,
    id
  );
}

/**
 * Append a line to the job log.
 */
export function appendJobLog(id: number, line: string): void {
  const job = getUpdateJob(id);
  if (!job) return;
  const log = job.log ? `${job.log}\n${line}` : line;
  updateUpdateJob(id, { log });
}

/**
 * List recent update jobs.
 */
export function listUpdateJobs(limit = 50): UpdateJob[] {
  return db.prepare('SELECT * FROM update_jobs ORDER BY created_at DESC LIMIT ?').all(limit) as UpdateJob[];
}

/**
 * Get the most recent update job.
 */
export function getLatestUpdateJob(): UpdateJob | undefined {
  return db.prepare('SELECT * FROM update_jobs ORDER BY created_at DESC LIMIT 1').get() as UpdateJob | undefined;
}

/**
 * Verify an Ed25519 signature over a checksum string.
 */
export function verifyReleaseSignature(checksum: string, signatureHex: string, publicKeyPem: string): boolean {
  if (!publicKeyPem) return false;
  try {
    const publicKey = createPublicKey(publicKeyPem);
    return verify(null, Buffer.from(checksum, 'utf8'), publicKey, Buffer.from(signatureHex, 'hex'));
  } catch (err: any) {
    logger.warn('[updates] Signature verification failed:', err.message);
    return false;
  }
}

/**
 * Compute the SHA-256 checksum of a file.
 */
export function sha256File(path: string): string {
  const buffer = readFileSync(path);
  return createHash('sha256').update(buffer).digest('hex');
}

/**
 * Check the release server for a newer version.
 */
export async function checkForUpdates(): Promise<UpdateCheckResult> {
  const currentVersion = getCurrentVersion();
  const settings = getUpdateSettings();
  setAppSetting('update_last_check_at', nowIso());

  if (!settings.serverUrl) {
    // Offline mode: check releases stored in the local database.
    const localReleases = listReleases(settings.channel);
    if (!localReleases.length) {
      setAppSetting('update_available_version', '');
      return { currentVersion, channel: settings.channel, available: false, latestRelease: null };
    }
    const latest = localReleases.reduce((best: Release, current: Release) =>
      compareSemver(current.version, best.version) > 0 ? current : best
    );
    const available = compareSemver(latest.version, currentVersion) > 0;
    setAppSetting('update_available_version', available ? latest.version : '');
    return { currentVersion, channel: settings.channel, available, latestRelease: latest };
  }

  try {
    const url = `${settings.serverUrl.replace(/\/$/, '')}/api/v1/releases?channel=${encodeURIComponent(settings.channel)}`;
    const response = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!response.ok) {
      throw new Error(`Release server returned HTTP ${response.status}`);
    }
    const releases = (await response.json()) as Release[];
    const candidates = releases.filter(r => r.channel === settings.channel && r.is_active !== 0);
    if (!candidates.length) {
      setAppSetting('update_available_version', '');
      return { currentVersion, channel: settings.channel, available: false, latestRelease: null };
    }

    const latest = candidates.reduce((best, current) =>
      compareSemver(current.version, best.version) > 0 ? current : best
    );

    const available = compareSemver(latest.version, currentVersion) > 0;
    setAppSetting('update_available_version', available ? latest.version : '');

    if (available) {
      createNotification(
        'info',
        'Actualización disponible',
        `La versión ${latest.version} (${settings.channel}) está disponible.`,
        '/admin/settings/updates'
      );
    }

    return { currentVersion, channel: settings.channel, available, latestRelease: latest };
  } catch (err: any) {
    logger.warn('[updates] Update check failed:', err.message);
    return { currentVersion, channel: settings.channel, available: false, latestRelease: null, error: err.message };
  }
}

/**
 * Force an update check and store the result.
 */
export async function forceUpdateCheck(): Promise<UpdateCheckResult> {
  return checkForUpdates();
}

/**
 * Download a release tarball, verify checksum and Ed25519 signature.
 */
export async function downloadUpdate(version: string, opts?: ApplyOptions): Promise<DownloadResult> {
  const settings = getUpdateSettings();
  const publicKey = opts?.publicKey || settings.publicKey;
  const downloadDir = opts?.downloadDir || '/tmp';
  mkdirSync(downloadDir, { recursive: true });

  // Prefer the local DB copy of the release; otherwise query the server.
  let release = getReleaseByVersion(version);
  if (!release) {
    const serverUrl = settings.serverUrl;
    if (!serverUrl) throw new Error('No release server configured and release not found locally');
    const response = await fetch(`${serverUrl.replace(/\/$/, '')}/api/v1/releases?channel=${encodeURIComponent(settings.channel)}`);
    if (!response.ok) throw new Error(`Release server returned HTTP ${response.status}`);
    const releases = (await response.json()) as Release[];
    release = releases.find(r => r.version === version);
    if (!release) throw new Error(`Release ${version} not found`);
  }

  const destPath = resolve(downloadDir, `reteia-update-${version}.tar.gz`);

  if (release.download_url.startsWith('http://') || release.download_url.startsWith('https://')) {
    const response = await fetch(release.download_url);
    if (!response.ok) throw new Error(`Download failed: HTTP ${response.status}`);
    const buffer = Buffer.from(await response.arrayBuffer());
    writeFileSync(destPath, buffer);
  } else {
    const source = release.download_url.startsWith('/')
      ? release.download_url
      : resolve(config.siteRoot, release.download_url);
    if (!existsSync(source)) throw new Error(`Download file not found: ${source}`);
    copyFileSync(source, destPath);
  }

  const checksum = sha256File(destPath);
  if (checksum !== release.checksum) {
    rmSync(destPath, { force: true });
    throw new Error(`Checksum mismatch: expected ${release.checksum}, got ${checksum}`);
  }

  if (!verifyReleaseSignature(release.checksum, release.signature, publicKey)) {
    rmSync(destPath, { force: true });
    throw new Error('Release signature verification failed');
  }

  return { path: destPath, release };
}

function copyDirectorySync(src: string, dest: string, excludes: Set<string>): void {
  mkdirSync(dest, { recursive: true });
  for (const entry of readdirSync(src, { withFileTypes: true })) {
    const srcPath = join(src, entry.name);
    const destPath = join(dest, entry.name);
    if (excludes.has(entry.name) || excludes.has(relative(src, srcPath))) continue;
    if (entry.isDirectory()) {
      copyDirectorySync(srcPath, destPath, excludes);
    } else if (entry.isFile()) {
      copyFileSync(srcPath, destPath);
    }
  }
}

function removeDirectorySync(dir: string): void {
  if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
}

export function getBackupFromLog(log: string): { dbPath: string; filesPath: string; baseDir: string; version: string } | null {
  const match = log.match(BACKUP_META_RE);
  if (!match) return null;
  try {
    return JSON.parse(match[1]);
  } catch {
    return null;
  }
}

/**
 * Apply an update: backup DB, extract tarball, run migrations, replace files, restart service.
 */
export async function applyUpdate(version: string, opts: ApplyOptions = {}): Promise<UpdateJob> {
  const job = createUpdateJob(version, opts.instanceId);
  const baseDir = opts.baseDir || config.siteRoot;
  const extractDir = opts.extractDir || `/tmp/reteia-update-${version}-extracted`;
  const excludes = new Set(DEFAULT_EXCLUDES);

  const log = (line: string) => appendJobLog(job.id, line);
  const fail = (err: Error) => {
    log(`ERROR: ${err.message}`);
    updateUpdateJob(job.id, { status: 'failed', completed_at: nowIso() });
    return err;
  };

  try {
    updateUpdateJob(job.id, { status: 'running', started_at: nowIso() });
    log(`Starting update to ${version}`);
    log(`Base directory: ${baseDir}`);

    const { path: tarballPath, release } = await downloadUpdate(version, opts);
    log(`Downloaded tarball: ${tarballPath}`);

    // Backup database.
    // WAL-safety: a raw file copy of a WAL-mode SQLite DB loses any content
    // still in the -wal sidecar, so use VACUUM INTO (online, consistent copy)
    // and fall back to the file copy only if the SQLite build rejects it.
    const dbPath = opts.dbPath || config.databasePath;
    const dbBackupPath = resolve(dirname(dbPath), `panel-backup-pre-update-${version}-${Date.now()}.db`);
    if (existsSync(dbPath)) {
      let backedUp = false;
      try {
        db.exec(`VACUUM INTO '${dbBackupPath.replace(/'/g, "''")}'`);
        backedUp = true;
        log(`Database backed up to ${dbBackupPath} (VACUUM INTO, WAL-consistent)`);
      } catch {
        backedUp = false;
      }
      if (!backedUp) {
        copyFileSync(dbPath, dbBackupPath);
        log(`Database backed up to ${dbBackupPath} (file copy fallback)`);
      }
    } else {
      log(`Database not found at ${dbPath}; skipping DB backup`);
    }

    // Extract tarball
    removeDirectorySync(extractDir);
    mkdirSync(extractDir, { recursive: true });
    execFileSync('tar', ['-xzf', tarballPath, '-C', extractDir]);
    log(`Extracted tarball to ${extractDir}`);

    // File backup before replacement
    const filesBackupPath = `/tmp/reteia-file-backup-${version}-${Date.now()}`;
    copyDirectorySync(baseDir, filesBackupPath, excludes);
    log(`File backup created at ${filesBackupPath}`);

    // Persist backup metadata in the log so rollback can find it later
    const backupMeta = JSON.stringify({ dbPath: dbBackupPath, filesPath: filesBackupPath, baseDir, version });
    log(`[backup] ${backupMeta}`);

    // Run required migrations
    const migrations: string[] = JSON.parse(release.required_migration_scripts || '[]');
    if (migrations.length) {
      log(`Running ${migrations.length} required migration(s)`);
      for (const script of migrations) {
        const scriptPath = join(extractDir, 'migrations', script);
        if (!existsSync(scriptPath)) {
          log(`Migration script not found: ${scriptPath}`);
          continue;
        }
        const sql = readFileSync(scriptPath, 'utf8');
        db.exec(sql);
        log(`Executed migration: ${script}`);
      }
    }

    // Replace files
    log('Replacing application files');
    copyDirectorySync(extractDir, baseDir, excludes);
    log('Files replaced successfully');

    updateUpdateJob(job.id, { status: 'success', completed_at: nowIso() });
    log('Update applied successfully');

    if (!opts.noRestart && !opts.dbPath) {
      restartService();
    } else {
      log('Service restart skipped (noRestart=true)');
    }

    return getUpdateJob(job.id)!;
  } catch (err: any) {
    throw fail(err);
  }
}

/**
 * Restart the panel systemd service.
 */
export function restartService(): void {
  const serviceName = process.env.PANEL_SERVICE_NAME || 'comway-panel';
  try {
    execFileSync('systemctl', ['--user', 'restart', serviceName], { stdio: 'ignore' });
    logger.info(`[updates] Service ${serviceName} restarted`);
  } catch (err: any) {
    logger.warn(`[updates] Could not restart service ${serviceName}:`, err.message);
  }
}

/**
 * Roll back the most recent update job or a specific one.
 */
export async function rollbackUpdate(jobId?: number, opts: RollbackOptions = {}): Promise<UpdateJob> {
  const job = jobId ? getUpdateJob(jobId) : getLatestUpdateJob();
  if (!job) throw new Error('No update job found to rollback');

  const meta = getBackupFromLog(job.log);
  if (!meta) throw new Error('Could not find backup metadata in job log');

  const baseDir = opts.baseDir || meta.baseDir;

  const log = (line: string) => appendJobLog(job.id, line);
  log(`Rolling back update ${job.version} (job ${job.id})`);

  // Restore database backup.
  // The restored file is a complete standalone image (VACUUM INTO output has
  // no sidecars), so any stale -wal/-shm from the live connection must go or
  // the old WAL content would shadow the restored data.
  const targetDbPath = opts.dbPath || config.databasePath;
  if (existsSync(meta.dbPath)) {
    copyFileSync(meta.dbPath, targetDbPath);
    for (const sidecar of ['-wal', '-shm']) {
      const sidecarPath = `${targetDbPath}${sidecar}`;
      if (existsSync(sidecarPath)) {
        try { rmSync(sidecarPath, { force: true }); } catch {}
      }
    }
    log(`Restored database backup from ${meta.dbPath} (stale WAL sidecars removed)`);
  } else {
    log(`Database backup not found at ${meta.dbPath}`);
  }

  // Restore file backup
  if (existsSync(meta.filesPath)) {
    copyDirectorySync(meta.filesPath, baseDir, DEFAULT_EXCLUDES);
    log(`Restored file backup from ${meta.filesPath}`);
  } else {
    log(`File backup not found at ${meta.filesPath}`);
  }

  updateUpdateJob(job.id, { status: 'rolled_back', completed_at: nowIso() });
  log('Rollback completed');

  if (!opts.noRestart && !opts.dbPath) {
    restartService();
  } else {
    log('Service restart skipped (noRestart=true)');
  }

  return getUpdateJob(job.id)!;
}
