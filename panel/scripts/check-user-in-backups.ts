import { Database } from 'bun:sqlite';

const files = [
  'database/panel-backup-pre-update-3.0.0-1790510415587.db',
  'database/panel-backup-pre-cw138-20260927-082924.db',
  'database/panel-backup-pre-modular-1788624493.db',
];

for (const f of files) {
  try {
    const d = new Database(f, { readonly: true });
    const rows = d.prepare('SELECT id, username, role, tenant_id, updated_at FROM users ORDER BY id').all();
    console.log(`=== ${f} ===`);
    console.log(JSON.stringify(rows, null, 2));
    d.close();
  } catch (e: any) {
    console.log(`=== ${f} === ERROR: ${e.message}`);
  }
}
