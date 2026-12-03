import { Database } from 'bun:sqlite';
import { db } from '../src/db';

const src = new Database('database/panel-backup-pre-cw138-20260927-082924.db', { readonly: true });
const row = src
  .prepare("SELECT username, password_hash, totp_secret, role, tenant_id FROM users WHERE username = 'info@comway.com.ar'")
  .get() as any;
src.close();

if (!row) {
  console.error('No se encontró el usuario en el backup');
  process.exit(1);
}

// Verificar que el hash corresponde a la contraseña actual del owner antes de restaurar.
const ok = await Bun.password.verify(process.argv[2] ?? '', row.password_hash);
console.log('password_verify:', ok);
if (!ok) {
  console.error('La contraseña indicada NO coincide con el hash del backup. No se restaura nada.');
  process.exit(1);
}

const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(row.username);
if (exists) {
  console.log('El usuario ya existe (id ' + (exists as any).id + '). Nada que hacer.');
  process.exit(0);
}

db.prepare('INSERT INTO users (username, password_hash, totp_secret, role, tenant_id) VALUES (?, ?, ?, ?, ?)')
  .run(row.username, row.password_hash, row.totp_secret, row.role, row.tenant_id);

const restored = db.prepare('SELECT id, username, role, tenant_id FROM users WHERE username = ?').get(row.username);
console.log('Restaurado:', JSON.stringify(restored));
