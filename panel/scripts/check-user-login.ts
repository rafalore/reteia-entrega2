import { db } from '../src/db';

const rows = db
  .prepare('SELECT * FROM users WHERE email = ? OR username = ?')
  .all('info@comway.com.ar', 'info@comway.com.ar') as any[];
for (const r of rows) {
  const { password_hash, totp_secret, ...rest } = r;
  console.log(JSON.stringify({
    ...rest,
    hash_prefix: String(password_hash).slice(0, 7),
    hash_len: String(password_hash).length,
    has_totp: !!totp_secret,
  }, null, 2));
}

const all = db
  .prepare('SELECT id, username, email, role, tenant_id, updated_at FROM users ORDER BY id')
  .all();
console.log(JSON.stringify(all, null, 2));
