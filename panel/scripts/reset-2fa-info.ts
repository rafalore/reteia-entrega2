/**
 * Recuperación de acceso CW-175: Rafael enroló 2FA en el duplicado (128) y
 * esa fila se borró al consolidar; el 123 quedó con su secreto viejo de
 * agosto, que su app ya no tiene → "código incorrecto" en cada login.
 * Reset administrado: borra factor/lockout/stepups (resetFactor) y marca
 * users.totp_secret como PENDING_SETUP para que el login no re-importe el
 * secreto legacy ni exija 2fa; la próxima entrada ofrece enrolar de cero.
 */
import { db } from '../src/db';
import { resetFactor } from '../src/twofa';
import { cpSync } from 'fs';

const backupPath = `database/backups/panel-pre-2fa-reset-${new Date().toISOString().replace(/[:T]/g, '').slice(0, 14)}.db`;
cpSync('database/panel.db', backupPath);
console.log('Backup:', backupPath);

resetFactor(123);
db.prepare("UPDATE users SET totp_secret = 'PENDING_SETUP', updated_at = datetime('now','localtime') WHERE id = 123").run();
console.log('2FA reseteado para id 123 (info@comway.com.ar)');

const u = db.prepare('SELECT id, username, totp_secret FROM users WHERE id = 123').get();
const f = db.prepare('SELECT COUNT(*) AS n FROM twofa_factors WHERE user_id = 123').get();
const s = db.prepare('SELECT failed_attempts, locked_until FROM twofa_user_state WHERE user_id = 123').get();
console.log(JSON.stringify({ user: u, factors: f, state: s }));
