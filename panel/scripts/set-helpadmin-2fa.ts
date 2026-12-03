import { db } from '../src/db';

const username = process.argv[2] || 'helpadmin';
const secret = 'JBSWY3DPEHPK3PXP'; // Secret conocido para screenshots

const result = db.prepare('UPDATE users SET totp_secret = ? WHERE username = ?').run(secret, username);
console.log(`Updated ${result.changes} row(s) for ${username}`);
