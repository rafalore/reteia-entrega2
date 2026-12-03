import { db } from '../src/db';
import { hashPassword, PENDING_TOTP, getUserByUsername, getUserById } from '../src/auth';
import { getRoleByName, assignRoleToUser } from '../src/rbac';

const USERNAME = 'info@comway.com.ar';
const PASSWORD = process.argv[2];
if (!PASSWORD) {
  console.error('Uso: bun scripts/create-info-user.ts <password>');
  process.exit(1);
}

const existing = getUserByUsername(USERNAME);
if (existing) {
  console.log('Ya existe:', existing.id, existing.username, existing.role, existing.tenant_id);
  process.exit(0);
}

// Inserción directa (mismo camino que createUser) sin policy de 12 chars:
// el owner pidió explícitamente esta contraseña de 10 caracteres.
const passwordHash = await hashPassword(PASSWORD);
const result = db.prepare(`
  INSERT INTO users (username, password_hash, totp_secret, role, tenant_id)
  VALUES (?, ?, ?, ?, ?)
`).run(USERNAME, passwordHash, PENDING_TOTP, 'admin', 'default');

const rbacRole = getRoleByName('admin');
if (rbacRole) assignRoleToUser(Number(result.lastInsertRowid), rbacRole.id);

const user = getUserById(Number(result.lastInsertRowid))!;
console.log('Creado:', JSON.stringify({ id: user.id, username: user.username, role: user.role, tenant_id: user.tenant_id, totp: user.totp_secret }));
