import { db } from './db';

export type ReleaseChannel = 'stable' | 'beta' | 'edge';

export interface Release {
  id: number;
  version: string;
  channel: ReleaseChannel;
  changelog: string;
  download_url: string;
  checksum: string;
  signature: string;
  required_migration_scripts: string;
  created_at: string;
  is_active: number;
}

export interface ReleaseInput {
  version: string;
  channel?: ReleaseChannel;
  changelog?: string;
  download_url: string;
  checksum: string;
  signature: string;
  required_migration_scripts?: string[];
  is_active?: boolean | number;
}

const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([\da-zA-Z-]+(?:\.[\da-zA-Z-]+)*))?(?:\+([\da-zA-Z-]+(?:\.[\da-zA-Z-]+)*))?$/;

/**
 * Validate that a version string follows semantic versioning.
 */
export function validateSemver(version: string): void {
  if (!version || !SEMVER_RE.test(version)) {
    throw new Error(`Invalid semantic version: ${version}`);
  }
}

/**
 * Parse a semver string into its numeric components.
 */
export function parseSemver(version: string): { major: number; minor: number; patch: number; prerelease: string; build: string } {
  validateSemver(version);
  const match = version.match(SEMVER_RE)!;
  return {
    major: parseInt(match[1], 10),
    minor: parseInt(match[2], 10),
    patch: parseInt(match[3], 10),
    prerelease: match[4] || '',
    build: match[5] || '',
  };
}

/**
 * Compare two semver strings.
 * @returns positive if a > b, negative if a < b, zero if equal.
 */
export function compareSemver(a: string, b: string): number {
  const av = parseSemver(a);
  const bv = parseSemver(b);
  const diff = av.major - bv.major || av.minor - bv.minor || av.patch - bv.patch;
  if (diff !== 0) return diff;
  // A version without prerelease is considered greater than one with prerelease.
  if (av.prerelease && !bv.prerelease) return -1;
  if (!av.prerelease && bv.prerelease) return 1;
  if (av.prerelease === bv.prerelease) return 0;
  return av.prerelease > bv.prerelease ? 1 : -1;
}

function serializeMigrationScripts(scripts?: string[]): string {
  return JSON.stringify(scripts && scripts.length ? scripts : []);
}

/**
 * Create a new release after validating the version.
 */
export function createRelease(input: ReleaseInput): Release {
  validateSemver(input.version);
  const result = db.prepare(`
    INSERT INTO releases (version, channel, changelog, download_url, checksum, signature, required_migration_scripts, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    input.version,
    input.channel || 'stable',
    input.changelog || '',
    input.download_url,
    input.checksum,
    input.signature,
    serializeMigrationScripts(input.required_migration_scripts),
    input.is_active === undefined || input.is_active === true || input.is_active === 1 ? 1 : 0
  );
  return getReleaseById(Number(result.lastInsertRowid))!;
}

export function getReleaseById(id: number): Release | undefined {
  return db.prepare('SELECT * FROM releases WHERE id = ?').get(id) as Release | undefined;
}

/**
 * Find a release by exact version string.
 */
export function getReleaseByVersion(version: string): Release | undefined {
  return db.prepare('SELECT * FROM releases WHERE version = ?').get(version) as Release | undefined;
}

/**
 * List active releases, optionally filtered by channel.
 */
export function listReleases(channel?: ReleaseChannel): Release[] {
  if (channel) {
    return db.prepare('SELECT * FROM releases WHERE is_active = 1 AND channel = ? ORDER BY created_at DESC').all(channel) as Release[];
  }
  return db.prepare('SELECT * FROM releases WHERE is_active = 1 ORDER BY created_at DESC').all() as Release[];
}

/**
 * Get the latest active release for a channel by semver comparison.
 */
export function getLatestRelease(channel: ReleaseChannel = 'stable'): Release | undefined {
  const releases = listReleases(channel);
  if (!releases.length) return undefined;
  return releases.reduce((latest, current) => (compareSemver(current.version, latest.version) > 0 ? current : latest));
}

/**
 * Deactivate a release.
 */
export function deactivateRelease(id: number): void {
  db.prepare('UPDATE releases SET is_active = 0 WHERE id = ?').run(id);
}
