import { layout } from '../src/views';
const html = layout('Test', '<p>x</p>', { username: 'info@comway.com.ar', role: 'admin', id: 123, tenant_id: 'default' });
const navStart = html.indexOf('<nav class="sidebar-nav">');
const navEnd = html.indexOf('</nav>', navStart);
const nav = html.slice(navStart, navEnd);
const opens = (nav.match(/<details/g) || []).length;
const closes = (nav.match(/<\/details>/g) || []).length;
console.log('details abiertos:', opens, '| cerrados:', closes);
// stack-based nesting check
let depth = 0; let maxDepth = 0;
const re = /<details|<\/details>/g; let m;
while ((m = re.exec(nav))) {
  if (m[0] === '<details') { depth++; maxDepth = Math.max(maxDepth, depth); }
  else depth--;
  if (depth < 0) { console.log('NEGATIVO en idx', m.index); break; }
}
console.log('depth final:', depth, '| max depth:', maxDepth);
