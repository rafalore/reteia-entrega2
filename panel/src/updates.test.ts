/**
 * updates.test.ts - Unit tests for the over-the-air update system
 *
 * Validates release metadata management, update checking against a remote server
 * and local catalog, release download with checksum/signature verification,
 * tarball extraction, migration execution, rollback via database backup, and
 * current version reading from package.json.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { describe, beforeAll, beforeEach, afterEach, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { execFileSync } from 'child_process';
import { createHash, generateKeyPairSync, sign, createPrivateKey } from 'crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { db, setAppSetting } from './db';
import {
  createRelease,
  listReleases,
  getLatestRelease,
  getReleaseByVersion,
  validateSemver,
} from './releases';
import {
  getCurrentVersion,
  checkForUpdates,
  downloadUpdate,
  applyUpdate,
  rollbackUpdate,
  sha256File,
  verifyReleaseSignature,
  listUpdateJobs,
  getBackupFromLog,
} from './updates';

/** PEM-encoded Ed25519 public key used to verify release signatures. */
let publicKeyPem: string;
/** PEM-encoded Ed25519 private key used to sign release checksums. */
let privateKeyPem: string;
/** Stack of temporary directories to clean up after each test. */
const tempDirs: string[] = [];

/**
 * Creates a temporary directory and registers it for cleanup.
 *
 * @param prefix - Prefix for the temp directory name.
 * @returns The absolute path of the created directory.
 */
function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

/**
 * Computes the SHA-256 hex digest of a buffer or string.
 *
 * @param data - Input data to hash.
 * @returns Hex-encoded SHA-256 digest.
 */
function sha256(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

/**
 * Signs a checksum with the test Ed25519 private key.
 *
 * @param checksum - The checksum string to sign.
 * @returns Hex-encoded signature.
 */
function signChecksum(checksum: string): string {
  const key = createPrivateKey(privateKeyPem);
  return sign(null, Buffer.from(checksum, 'utf8'), key).toString('hex');
}

/**
 * Creates a gzipped tarball from the contents of a directory.
 *
 * @param sourceDir - Directory whose contents will be archived.
 * @param outputPath - Destination tarball path.
 */
function createTarball(sourceDir: string, outputPath: string): void {
  execFileSync('tar', ['-czf', outputPath, '-C', sourceDir, '.']);
}

/**
 * Migrates the test database and generates an Ed25519 key pair for release signing.
 */
beforeAll(() => {
  // Ensure the test database schema is up to date before any update tests run.
  execFileSync('bun', ['run', 'scripts/migrate.ts'], { cwd: resolve(import.meta.dir, '..'), env: { ...process.env, NODE_ENV: 'test', SESSION_SECRET: process.env.SESSION_SECRET || 'test-session-secret-32chars-long!!', PANEL_ENCRYPTION_KEY: process.env.PANEL_ENCRYPTION_KEY || 'test-encryption-key-32chars-long!!' } });

  const keys = generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  publicKeyPem = keys.publicKey;
  privateKeyPem = keys.privateKey;
});

/**
 * Resets release tables and app settings before each test.
 */
beforeEach(() => {
  db.prepare('DELETE FROM releases').run();
  db.prepare('DELETE FROM update_jobs').run();
  try { db.prepare('DROP TABLE IF EXISTS _update_test').run(); } catch {}
  for (const key of ['update_channel', 'release_server_url', 'update_public_key', 'update_available_version', 'update_last_check_at']) {
    setAppSetting(key, '');
  }
});

/**
 * Removes temporary directories after each test.
 */
afterEach(() => {
  for (const dir of tempDirs.splice(0, tempDirs.length)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/**
 * Releases module - Tests for release catalog management and semver validation.
 */
describe('Releases module', () => {
  /**
   * Verifies that validateSemver accepts valid versions and rejects invalid ones.
   */
  test('validates semver versions', () => {
    expect(() => validateSemver('1.2.3')).not.toThrow();
    expect(() => validateSemver('1.2.3-beta.1')).not.toThrow();
    expect(() => validateSemver('not-a-version')).toThrow();
    expect(() => validateSemver('1.2')).toThrow();
  });

  /**
   * Verifies that createRelease, listReleases, getLatestRelease, and getReleaseByVersion work together.
   */
  test('creates and lists releases', () => {
    const release = createRelease({
      version: '1.0.0',
      channel: 'stable',
      download_url: 'https://releases.example.com/1.0.0.tar.gz',
      checksum: 'abc123',
      signature: 'sig',
      required_migration_scripts: ['001.sql'],
    });
    expect(release.version).toBe('1.0.0');
    expect(release.channel).toBe('stable');

    const all = listReleases();
    expect(all.length).toBe(1);
    expect(all[0].version).toBe('1.0.0');

    const stableLatest = getLatestRelease('stable');
    expect(stableLatest?.version).toBe('1.0.0');

    expect(getReleaseByVersion('1.0.0')).toBeDefined();
    expect(getReleaseByVersion('9.9.9')).toBeFalsy();
  });

  /**
   * Verifies that getLatestRelease selects the highest semver version, not the newest row.
   */
  test('picks the highest semver release as latest', () => {
    createRelease({ version: '1.0.0', channel: 'stable', download_url: 'a', checksum: 'a', signature: 'a' });
    createRelease({ version: '1.10.0', channel: 'stable', download_url: 'b', checksum: 'b', signature: 'b' });
    createRelease({ version: '1.2.0', channel: 'stable', download_url: 'c', checksum: 'c', signature: 'c' });
    expect(getLatestRelease('stable')?.version).toBe('1.10.0');
  });
});

/**
 * Update checker - Tests for detecting available updates from remote or local catalogs.
 */
describe('Update checker', () => {
  /**
   * Verifies that checkForUpdates queries a configured release server and reports availability.
   */
  test('finds an available update from a mock release server', async () => {
    setAppSetting('release_server_url', 'https://releases.example.com');
    setAppSetting('update_channel', 'stable');

    const serverRelease = {
      id: 1,
      version: '999.0.0',
      channel: 'stable',
      changelog: 'Big update',
      download_url: 'https://releases.example.com/999.0.0.tar.gz',
      checksum: 'abc',
      signature: 'sig',
      required_migration_scripts: '[]',
      created_at: new Date().toISOString(),
      is_active: 1,
    };

    const originalFetch = global.fetch;
    (global.fetch as any) = async () =>
      new Response(JSON.stringify([serverRelease]), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });

    try {
      const result = await checkForUpdates();
      expect(result.available).toBe(true);
      expect(result.latestRelease?.version).toBe('999.0.0');
    } finally {
      global.fetch = originalFetch as any;
    }
  });

  /**
   * Verifies that checkForUpdates falls back to the local release catalog when no server is set.
   */
  test('falls back to local releases when no server is configured', async () => {
    setAppSetting('update_channel', 'stable');
    createRelease({
      version: '999.0.0',
      channel: 'stable',
      download_url: 'a',
      checksum: 'a',
      signature: 'a',
    });

    const result = await checkForUpdates();
    expect(result.available).toBe(true);
    expect(result.latestRelease?.version).toBe('999.0.0');
  });

  /**
   * Verifies that checkForUpdates reports no update when the local release is older than the current version.
   */
  test('reports no update when local release is older', async () => {
    setAppSetting('update_channel', 'stable');
    createRelease({
      version: '0.0.1',
      channel: 'stable',
      download_url: 'a',
      checksum: 'a',
      signature: 'a',
    });

    const result = await checkForUpdates();
    expect(result.available).toBe(false);
  });
});

/**
 * Download and verification - Tests for secure release download and signature checks.
 */
describe('Download and verification', () => {
  /**
   * Verifies that downloadUpdate fetches the tarball and that signatures verify with the configured public key.
   */
  test('downloads a release and verifies checksum and signature', async () => {
    const tmpDir = makeTempDir('reteia-download-');
    const tarballPath = join(tmpDir, 'update.tar.gz');
    const content = Buffer.from('fake tarball content');
    writeFileSync(tarballPath, content);

    const checksum = sha256(content);
    const signature = signChecksum(checksum);

    createRelease({
      version: '2.0.0',
      channel: 'stable',
      download_url: tarballPath,
      checksum,
      signature,
    });
    setAppSetting('update_public_key', publicKeyPem);

    const result = await downloadUpdate('2.0.0', { downloadDir: tmpDir });
    expect(result.release.version).toBe('2.0.0');
    expect(readFileSync(result.path).toString()).toBe(content.toString());
    expect(verifyReleaseSignature(checksum, signature, publicKeyPem)).toBe(true);
  });

  /**
   * Verifies that downloadUpdate rejects a release whose signature does not match.
   */
  test('rejects a release with an invalid signature', async () => {
    const tmpDir = makeTempDir('reteia-download-');
    const tarballPath = join(tmpDir, 'update.tar.gz');
    writeFileSync(tarballPath, 'content');

    createRelease({
      version: '2.0.1',
      channel: 'stable',
      download_url: tarballPath,
      checksum: sha256('content'),
      signature: 'deadbeef',
    });
    setAppSetting('update_public_key', publicKeyPem);

    await expect(downloadUpdate('2.0.1', { downloadDir: tmpDir })).rejects.toThrow('signature');
  });
});

/**
 * Apply and rollback - Tests for release extraction, migration execution, and rollback.
 */
describe('Apply and rollback', () => {
  /**
   * Verifies that applyUpdate extracts files, runs migrations, and that rollbackUpdate restores the prior state.
   */
  test('applies a release and rolls it back', async () => {
    const baseDir = makeTempDir('reteia-base-');
    const extractDir = makeTempDir('reteia-extract-');
    const tmpDir = makeTempDir('reteia-work-');

    // Isolated DB copy for backup/restore: bun runs every test file in the
    // same process against one shared test DB, so restoring over the real
    // DATABASE_PATH would wipe other tests' data. VACUUM INTO gives us a
    // complete WAL-consistent snapshot to exercise the update system against.
    const dbCopyPath = join(tmpDir, 'panel-copy.db');
    db.exec(`VACUUM INTO '${dbCopyPath.replace(/'/g, "''")}'`);

    writeFileSync(join(baseDir, 'app.txt'), 'old');
    mkdirSync(join(extractDir, 'migrations'), { recursive: true });
    writeFileSync(join(extractDir, 'app.txt'), 'new');
    writeFileSync(
      join(extractDir, 'migrations', '001.sql'),
      "CREATE TABLE IF NOT EXISTS _update_test (id INTEGER PRIMARY KEY); INSERT INTO _update_test (id) VALUES (1);"
    );

    const tarballPath = join(tmpDir, 'update.tar.gz');
    createTarball(extractDir, tarballPath);
    const checksum = sha256File(tarballPath);
    const signature = signChecksum(checksum);

    createRelease({
      version: '3.0.0',
      channel: 'stable',
      download_url: tarballPath,
      checksum,
      signature,
      required_migration_scripts: ['001.sql'],
    });
    setAppSetting('update_public_key', publicKeyPem);

    const job = await applyUpdate('3.0.0', { baseDir, noRestart: true, dbPath: dbCopyPath });
    expect(job.status).toBe('success');
    expect(readFileSync(join(baseDir, 'app.txt'), 'utf8')).toBe('new');

    const migrationRow = db.prepare('SELECT id FROM _update_test').get() as { id: number } | undefined;
    expect(migrationRow?.id).toBe(1);

    // WAL-safety: the backup must be a complete pre-migration image even though
    // the live DB runs in WAL mode (VACUUM INTO, not a raw file copy).
    const backup = getBackupFromLog(job.log);
    expect(backup).not.toBeNull();
    const backupDb = new Database(backup!.dbPath, { readonly: true });
    try {
      expect(() => backupDb.prepare('SELECT 1 FROM _update_test').get()).toThrow();
      const tables = backupDb.prepare('SELECT count(*) AS n FROM sqlite_master').get() as { n: number };
      expect(typeof tables.n).toBe('number');
      expect(tables.n).toBeGreaterThan(0);
    } finally {
      backupDb.close();
    }

    const rolledBack = await rollbackUpdate(job.id, { baseDir, noRestart: true, dbPath: dbCopyPath });
    expect(rolledBack.status).toBe('rolled_back');
    expect(readFileSync(join(baseDir, 'app.txt'), 'utf8')).toBe('old');

    // The migration should no longer be present because the DB backup was restored.
    // Verify the restored image with a fresh connection (sidecars were removed
    // by rollbackUpdate; the live connection keeps its own WAL view).
    const restoredDb = new Database(dbCopyPath, { readonly: true });
    try {
      expect(() => restoredDb.prepare('SELECT 1 FROM _update_test').get()).toThrow();
    } finally {
      restoredDb.close();
    }

    const jobs = listUpdateJobs();
    expect(jobs.some(j => j.id === job.id && j.status === 'rolled_back')).toBe(true);
  });
});

/**
 * Current version - Tests for reading the installed version from package.json.
 */
describe('Current version', () => {
  /**
   * Verifies that getCurrentVersion reads a dot-separated version string.
   */
  test('reads version from package.json', () => {
    const version = getCurrentVersion();
    expect(typeof version).toBe('string');
    expect(version.split('.').length).toBeGreaterThanOrEqual(2);
  });
});
