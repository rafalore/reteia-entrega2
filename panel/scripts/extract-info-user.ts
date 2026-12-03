import { Database } from 'bun:sqlite';

const src = new Database('database/panel-backup-pre-cw138-20260927-082924.db', { readonly: true });
const row = src
  .prepare("SELECT id, username, password_hash, totp_secret, role, created_at, updated_at, tenant_id FROM users WHERE username = 'info@comway.com.ar'")
  .get() as any;
console.log(JSON.stringify({
  id: row.id,
  username: row.username,
  hash_prefix: String(row.password_hash).slice(0, 7),
  hash_len: String(row.password_hash).length,
  has_totp: !!row.totp_secret,
  totp_prefix: row.totp_secret ? String(row.totp_secret).slice(0, 10) : null,
  role: row.role,
  tenant_id: row.tenant_id,
  updated_at: row.updated_at,
}, null, 2));
src.close();
