import { db } from '../src/db';
import { getUserByUsername } from '../src/auth';

const row = getUserByUsername('info@comway.com.ar') as any;
if (!row) { console.log('NO EXISTE info@comway.com.ar'); process.exit(1); }
const ok = await Bun.password.verify('Int3rs@nlo', row.password_hash);
console.log(JSON.stringify({ id: row.id, username: row.username, verify: ok, has_totp: row.totp_secret !== 'PENDING_SETUP' }));
if (!ok) process.exit(1);
