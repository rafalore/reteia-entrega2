/**
 * Diagnóstico previo a la consolidación de usuarios CW-175 en PROD:
 * muestra los usuarios info@/jsierra y cualquier fila que referencie al
 * duplicado (id 128) para decidir qué reasignar antes de borrar.
 */
import { db } from '../src/db';

const users = db.prepare("SELECT id, username, role, tenant_id, email, substr(totp_secret,1,16) AS totp_head, created_at FROM users WHERE id IN (123,128) OR username LIKE '%info@%' OR username = 'jsierra'").all();
console.log('USERS:', JSON.stringify(users, null, 2));

const cols = db.prepare("SELECT m.name AS tbl, p.name AS col FROM sqlite_master m JOIN pragma_table_info(m.name) p WHERE m.type='table' AND p.name IN ('user_id','userId','uid','owner_user_id')").all() as { tbl: string; col: string }[];
console.log('\nTABLAS CON user_id:', JSON.stringify(cols));

for (const { tbl, col } of cols) {
  try {
    const n = db.prepare(`SELECT COUNT(*) AS n FROM "${tbl}" WHERE ${col} = 128`).get() as { n: number };
    if (n.n > 0) console.log(`  ${tbl}.${col} = 128 -> ${n.n} filas`);
  } catch { /* ignore */ }
}
const wp = db.prepare('SELECT user_id, wizard_id, step, completed, length(data) AS len FROM wizard_progress WHERE user_id IN (123,128)').all();
console.log('\nWIZARD_PROGRESS 123/128:', JSON.stringify(wp));
