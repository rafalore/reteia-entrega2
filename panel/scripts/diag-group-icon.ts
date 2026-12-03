import { layout } from '../src/views';
const html = layout('Test', '<p>x</p>', { username: 'test', role: 'admin' });
const re = /class="menu-group-summary" data-label="([^"]+)">(<svg[^>]{0,60}|[^<])/g;
let m;
while ((m = re.exec(html))) console.log(m[1], '->', m[2].startsWith('<svg') ? 'TIENE ICONO' : 'SIN ICONO: ' + m[2]);
