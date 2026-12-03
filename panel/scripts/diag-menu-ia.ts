// Diagnóstico: renderizar el menú lateral como el usuario 123 (Rafael, tenant comway)
// y verificar qué se ve dentro de "Inteligencia artificial", + permiso llm.edit.
import { db } from '../src/db';
import { layout } from '../src/views';

const user = db.prepare('SELECT id, username, role, tenant_id FROM users WHERE id = 123').get() as any;
console.log('user:', JSON.stringify(user));

// Permisos efectivos del usuario
const perms = db.prepare(`
  SELECT DISTINCT p.name AS permission FROM user_roles ur
  JOIN role_permissions rp ON rp.role_id = ur.role_id
  JOIN permissions p ON p.id = rp.permission_id
  WHERE ur.user_id = 123
`).all();
console.log('permisos del rol:', perms.map((p: any) => p.permission).join(', '));
console.log('tiene llm.edit:', perms.some((p: any) => p.permission === 'llm.edit'));

const html = layout('Test', '<p>x</p>', { username: user.username, role: user.role, id: user.id, tenant_id: user.tenant_id });

// Extraer solo el nav del sidebar
const navStart = html.indexOf('<nav class="sidebar-nav">');
const navEnd = html.indexOf('</nav>', navStart);
const nav = html.slice(navStart, navEnd);

// Imprimir la estructura de details con indentación
const tokens = nav.split(/(?=<details|<?\/details|<summary)/);
let depth = 0;
for (const t of tokens) {
  if (t.startsWith('</details')) depth = Math.max(0, depth - 1);
  if (t.startsWith('<summary')) {
    const m = t.match(/data-label="([^"]*)"/);
    console.log('  '.repeat(depth) + '▸ ' + (m ? m[1] : '?'));
  } else if (t.startsWith('<a ')) {
    const m = t.match(/class="nav-item[^"]*"[^>]*data-label="([^"]*)"/) || t.match(/data-label="([^"]*)"/);
    console.log('  '.repeat(depth) + '  • ' + (m ? m[1] : '?'));
  }
  if (t.startsWith('<details')) depth++;
}

// Verificar si 'Marca' aparece ANTES del cierre del details de IA
const iaIdx = nav.indexOf('data-label="Inteligencia artificial"');
const iaClose = nav.indexOf('</details>', iaIdx);
const marcaIdx = nav.indexOf('data-label="Marca"');
console.log('\nIA en idx', iaIdx, '| cierre IA idx', iaClose, '| Marca idx', marcaIdx, '| Marca DENTRO de IA:', marcaIdx > iaIdx && marcaIdx < iaClose);
const llmIdx = nav.indexOf('data-label="Modelos de IA (LLM)"');
console.log('LLM idx:', llmIdx, '| LLM visible en menú:', llmIdx !== -1);
