/**
 * Maintenance script to remove test data from the Reteia panel database.
 *
 * Usage:
 *   bun run scripts/cleanup-test-data.ts --dry-run    # preview only
 *   bun run scripts/cleanup-test-data.ts --confirm    # execute cleanup
 */

import { db } from '../src/db';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const confirm = args.includes('--confirm');

function isTestLike(value: string | null | undefined): boolean {
  if (!value) return false;
  const v = String(value).toLowerCase();
  return (
    v.startsWith('test_') ||
    v.startsWith('test-') ||
    v === 'testuser' ||
    v.startsWith('testuser_') ||
    v.startsWith('testuser-') ||
    v.includes('test-influencer')
  );
}

function log(label: string, count: number) {
  const prefix = dryRun ? '[DRY-RUN]' : '[EXEC]';
  console.log(`${prefix} ${label}: ${count}`);
}

function main() {
  if (!dryRun && !confirm) {
    console.log('This script removes test data. Use --dry-run to preview or --confirm to execute.');
    process.exit(0);
  }

  // Identify test users by username patterns.
  const testUsers = db
    .prepare("SELECT id, username FROM users WHERE lower(username) LIKE 'test_%' OR lower(username) LIKE 'test-%' OR lower(username) = 'testuser' OR lower(username) LIKE 'testuser_%'")
    .all() as { id: number; username: string }[];

  const testUserIds = testUsers.map(u => u.id);

  // Identify test influencers by name/social_handles/email patterns.
  const testInfluencers = db
    .prepare("SELECT id, name, social_handles, email FROM influencers WHERE lower(name) LIKE 'test_%' OR lower(name) LIKE 'test-%' OR lower(social_handles) LIKE 'test_%' OR lower(social_handles) LIKE 'test-%' OR lower(email) LIKE 'test_%' OR lower(email) LIKE 'test-%'")
    .all() as { id: number; name: string | null; social_handles: string | null; email: string | null }[];

  // Identify test drafts by title or by test-user author.
  let testDrafts: { id: number; title: string | null }[] = [];
  if (testUserIds.length) {
    const placeholders = testUserIds.map(() => '?').join(',');
    testDrafts = db
      .prepare(`SELECT id, title FROM drafts WHERE created_by IN (${placeholders}) OR lower(title) LIKE 'test_%' OR lower(title) LIKE 'test-%'`)
      .all(...testUserIds) as { id: number; title: string | null }[];
  } else {
    testDrafts = db
      .prepare("SELECT id, title FROM drafts WHERE lower(title) LIKE 'test_%' OR lower(title) LIKE 'test-%'")
      .all() as { id: number; title: string | null }[];
  }

  const testDraftIds = testDrafts.map(d => d.id);

  // Related publications (drafts may have been published).
  let relatedPublications: { id: number }[] = [];
  if (testDraftIds.length) {
    const placeholders = testDraftIds.map(() => '?').join(',');
    relatedPublications = db.prepare(`SELECT id FROM publications WHERE draft_id IN (${placeholders})`).all(...testDraftIds) as { id: number }[];
  }

  console.log('Test data scan results:');
  log('Test users', testUsers.length);
  log('Test influencers', testInfluencers.length);
  log('Test drafts', testDrafts.length);
  log('Related publications', relatedPublications.length);

  if (testUsers.length) {
    console.log('Test users:', testUsers.map(u => u.username).join(', '));
  }
  if (testInfluencers.length) {
    console.log('Test influencers:', testInfluencers.map(i => i.name || i.social_handles || i.email || `#${i.id}`).join(', '));
  }

  if (dryRun) {
    console.log('Dry run complete. No changes were made.');
    process.exit(0);
  }

  if (!testUserIds.length && !testInfluencers.length && !testDraftIds.length) {
    console.log('No test data found. Nothing to clean.');
    process.exit(0);
  }

  try {
    db.exec('BEGIN TRANSACTION;');

    if (relatedPublications.length) {
      const placeholders = relatedPublications.map(() => '?').join(',');
      db.prepare(`DELETE FROM publications WHERE id IN (${placeholders})`).run(...relatedPublications.map(p => p.id));
      log('Deleted publications', relatedPublications.length);
    }

    if (testDraftIds.length) {
      const placeholders = testDraftIds.map(() => '?').join(',');
      // Child rows are removed by foreign keys when enabled; explicit deletes avoid orphan rows.
      db.prepare(`DELETE FROM draft_revisions WHERE draft_id IN (${placeholders})`).run(...testDraftIds);
      db.prepare(`DELETE FROM publication_feedback WHERE draft_id IN (${placeholders})`).run(...testDraftIds);
      db.prepare(`DELETE FROM asset_relations WHERE source_type = 'draft' AND source_id IN (${placeholders})`).run(...testDraftIds);
      db.prepare(`DELETE FROM drafts WHERE id IN (${placeholders})`).run(...testDraftIds);
      log('Deleted drafts', testDraftIds.length);
    }

    if (testInfluencers.length) {
      const placeholders = testInfluencers.map(() => '?').join(',');
      const ids = testInfluencers.map(i => i.id);
      db.prepare(`DELETE FROM influencer_collaborations WHERE influencer_id IN (${placeholders})`).run(...ids);
      db.prepare(`DELETE FROM influencers WHERE id IN (${placeholders})`).run(...ids);
      log('Deleted influencers', testInfluencers.length);
    }

    if (testUserIds.length) {
      const placeholders = testUserIds.map(() => '?').join(',');
      db.prepare(`DELETE FROM user_roles WHERE user_id IN (${placeholders})`).run(...testUserIds);
      db.prepare(`DELETE FROM sessions WHERE user_id IN (${placeholders})`).run(...testUserIds);
      db.prepare(`DELETE FROM audit_logs WHERE user_id IN (${placeholders})`).run(...testUserIds);
      db.prepare(`DELETE FROM users WHERE id IN (${placeholders})`).run(...testUserIds);
      log('Deleted users', testUserIds.length);
    }

    db.exec('COMMIT;');
    console.log('Cleanup completed successfully.');
  } catch (err: any) {
    db.exec('ROLLBACK;');
    console.error('Cleanup failed:', err.message);
    process.exit(1);
  }
}

main();
