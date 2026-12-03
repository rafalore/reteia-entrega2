import { hashPassword, PENDING_TOTP } from '../src/auth';
import { db } from '../src/db';
import { getRoleByName, assignRoleToUser } from '../src/rbac';

function readLine(promptText: string): string {
  const result = prompt(promptText);
  if (result === null || result === undefined) {
    throw new Error('Entrada cancelada.');
  }
  return result.trim();
}

function readPassword(promptText: string): string {
  // Bun no soporta ocultar caracteres en prompt().
  // En producción se recomienda pasar la contraseña por PIPE o variable de entorno.
  const fromEnv = process.env.CREATE_ADMIN_PASSWORD;
  if (fromEnv) {
    return fromEnv;
  }
  const result = prompt(promptText);
  if (result === null || result === undefined) {
    throw new Error('Entrada cancelada.');
  }
  return result;
}

async function main() {
  const username = process.argv[2] || readLine('Username: ');
  if (!username) {
    console.error('Error: username es obligatorio.');
    process.exit(1);
  }

  const password = process.argv[3] || readPassword('Password: ');
  if (!password) {
    console.error('Error: password es obligatorio.');
    process.exit(1);
  }

  // Si se ingresó por prompt, pedir confirmación para evitar typos.
  if (!process.argv[3] && !process.env.CREATE_ADMIN_PASSWORD) {
    const confirm = readPassword('Confirmar password: ');
    if (password !== confirm) {
      console.error('Error: las contraseñas no coinciden.');
      process.exit(1);
    }
  }

  try {
    const passwordHash = await hashPassword(password);
    const result = db.prepare(`
      INSERT INTO users (username, password_hash, totp_secret, role)
      VALUES (?, ?, ?, ?)
    `).run(username, passwordHash, PENDING_TOTP, 'admin');
    const userId = Number(result.lastInsertRowid);
    const rbacRole = getRoleByName('admin');
    if (rbacRole) {
      assignRoleToUser(userId, rbacRole.id);
    }
    console.log(`Admin user created: ${username}`);
    console.log('El usuario debe iniciar sesión con el código TOTP inicial y configurar su 2FA en el primer login.');
  } catch (err: any) {
    console.error('Error creating admin:', err.message);
    process.exit(1);
  }
}

main();
