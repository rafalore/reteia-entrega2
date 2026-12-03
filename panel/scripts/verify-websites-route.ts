// Must be the FIRST import: redirects writes to a throwaway test DB when
// DATABASE_PATH is not set, so the production DB is never touched.
import './ensure-test-db';
import speakeasy from 'speakeasy';
import { hashPassword, PENDING_TOTP } from '../src/auth';
import { db } from '../src/db';
import { getRoleByName, assignRoleToUser } from '../src/rbac';

const BASE_URL = process.env.PANEL_URL || 'http://localhost:4322';
const USERNAME = 'testadmin-websites';
const PASSWORD = 'TestPass123!';
const TOTP_SECRET = 'JBSWY3DPEHPK3PXP';

async function main() {
  // 1. Limpiar usuario de prueba previo
  try {
    db.prepare('DELETE FROM users WHERE username = ?').run(USERNAME);
  } catch {}

  // 2. Crear admin con TOTP conocido
  const passwordHash = await hashPassword(PASSWORD);
  const insert = db.prepare(`
    INSERT INTO users (username, password_hash, totp_secret, role)
    VALUES (?, ?, ?, ?)
  `).run(USERNAME, passwordHash, TOTP_SECRET, 'admin');
  const userId = Number(insert.lastInsertRowid);
  const rbacRole = getRoleByName('admin');
  if (rbacRole) assignRoleToUser(userId, rbacRole.id);

  // 3. Login
  const loginRes = await fetch(`${BASE_URL}/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username: USERNAME, password: PASSWORD, token: speakeasy.totp({ secret: TOTP_SECRET, encoding: 'base32' }) }),
    redirect: 'manual',
  });

  if (loginRes.status !== 302) {
    console.error('Login failed:', loginRes.status, await loginRes.text());
    process.exit(1);
  }

  const cookie = loginRes.headers.get('set-cookie');
  if (!cookie) {
    console.error('No session cookie');
    process.exit(1);
  }

  // 4. Verificar /admin/websites
  const res = await fetch(`${BASE_URL}/admin/websites`, {
    headers: { Cookie: cookie },
    redirect: 'manual',
  });

  // 5. Limpiar
  db.prepare('DELETE FROM users WHERE username = ?').run(USERNAME);

  if (res.status !== 200) {
    console.error('Expected 200, got', res.status);
    process.exit(1);
  }

  const text = await res.text();
  if (!text.includes('Sitios web')) {
    console.error('Response does not contain expected content');
    process.exit(1);
  }

  console.log('OK: /admin/websites returned 200 with authenticated user');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
