import { db } from '../src/db';

const row = db.prepare("SELECT id, username, password_hash, totp_secret FROM users WHERE username = 'jsierra'").get() as any;
const ok = await Bun.password.verify(process.argv[2] ?? '', row.password_hash);
console.log(JSON.stringify({ id: row.id, verify: ok, has_totp: row.totp_secret !== 'PENDING_SETUP' }));
if (!ok) process.exit(1);
