import { Database } from 'bun:sqlite';
import { db } from '../src/db';

// Hash del backup para info@comway.com.ar (id 123 al 23/09)
const src = new Database('database/panel-backup-pre-cw138-20260927-082924.db', { readonly: true });
const backup = src.prepare("SELECT password_hash FROM users WHERE username = 'info@comway.com.ar'").get() as any;
src.close();

const jsierra = db.prepare("SELECT id, username, password_hash, totp_secret, role, tenant_id, created_at, updated_at FROM users WHERE username = 'jsierra'").get() as any;
console.log(JSON.stringify({
  id: jsierra.id,
  username: jsierra.username,
  same_hash_as_backup: jsierra.password_hash === backup.password_hash,
  same_totp_as_backup: jsierra.totp_secret === backup.totp_secret,
  role: jsierra.role,
  tenant_id: jsierra.tenant_id,
  created_at: jsierra.created_at,
  updated_at: jsierra.updated_at,
}, null, 2));
