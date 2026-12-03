/**
 * CW-175: consolidación de usuarios en PROD.
 * El wizard renombró la cuenta original (123, 'jsierra') y se creó un
 * duplicado (128, 'info@comway.com.ar'). Plan:
 *   1. Reasignar al 123 las filas del 128 que valen (audit_logs, wizard_progress).
 *   2. Borrar filas del 128 en user_roles y twofa_* (el 123 ya tiene rol admin
 *      y su TOTP original; no se pisa con el del duplicado).
 *   3. Renombrar 123 -> info@comway.com.ar (recupera su cuenta histórica
 *      con su 2FA de siempre).
 *   4. Borrar el duplicado 128.
 * Backup previo del archivo .db en database/backups/.
 */
import { db } from '../src/db';
import { cpSync, mkdirSync } from 'fs';

const backupDir = 'database/backups';
mkdirSync(backupDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:T]/g, '').slice(0, 14);
const backupPath = `${backupDir}/panel-pre-cw175-consolidate-${stamp}.db`;
cpSync('database/panel.db', backupPath);
console.log('Backup:', backupPath);

const colNames = (tbl: string) =>
  (db.prepare(`PRAGMA table_info(${tbl})`).all() as { name: string }[]).map((c) => c.name);
const hasCol = (tbl: string, col: string) => colNames(tbl).includes(col);

db.transaction(() => {
  // 1. Reasignar trazas al usuario histórico (no hay PK que colisione: audit_logs
  //    y wizard_progress acumulan filas).
  for (const tbl of ['audit_logs', 'wizard_progress', 'usage_logs', 'help_progress', 'tutorial_progress']) {
    if (!hasCol(tbl, 'user_id')) continue;
    const r = db.prepare(`UPDATE ${tbl} SET user_id = 123 WHERE user_id = 128`).run();
    if (r.changes > 0) console.log(`${tbl}: ${r.changes} filas reasignadas 128->123`);
  }
  // 2. Borrar datos del duplicado donde el 123 ya tiene lo suyo.
  for (const tbl of ['user_roles', 'twofa_factors', 'twofa_user_state', 'twofa_stepups']) {
    if (!hasCol(tbl, 'user_id')) continue;
    const r = db.prepare(`DELETE FROM ${tbl} WHERE user_id = 128`).run();
    if (r.changes > 0) console.log(`${tbl}: ${r.changes} filas del duplicado borradas`);
  }
  // 3+4. Borrar PRIMERO el duplicado (mismo username, UNIQUE) y recién
  // después renombrar la cuenta original.
  const del = db.prepare('DELETE FROM users WHERE id = 128').run();
  console.log('users: duplicado id 128 borrado:', del.changes === 1 ? 'OK' : 'FALLÓ');
  const upd = db.prepare("UPDATE users SET username = 'info@comway.com.ar', updated_at = datetime('now','localtime') WHERE id = 123").run();
  console.log('users: renombrado id 123 ->', upd.changes === 1 ? 'info@comway.com.ar' : 'FALLÓ');
})();

const check = db.prepare("SELECT id, username, role FROM users WHERE username IN ('info@comway.com.ar','jsierra') OR id IN (123,128)").all();
console.log('ESTADO FINAL:', JSON.stringify(check));
