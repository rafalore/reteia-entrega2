#!/usr/bin/env node
/**
 * Prepara dos despliegues sin prefijo de país:
 *   - dist-root-ar/  → public_html/      (comway.com.ar)
 *   - dist-root-py/  → public_html/comway.com.py/  (comway.com.py)
 *
 * A partir del build unificado (dist/ar/ y dist/py/), copia las páginas del
 * país a la raíz y reescribe links /ar/ → / y /py/ → /, respectivamente.
 */
import fs from 'node:fs/promises';
import path from 'node:path';

const DIST = new URL('../dist/', import.meta.url).pathname;
const OUT_AR = new URL('../dist-root-ar/', import.meta.url).pathname;
const OUT_PY = new URL('../dist-root-py/', import.meta.url).pathname;

const TEXT_EXTS = new Set([
  '.html', '.css', '.js', '.json', '.xml', '.txt', '.md', '.webmanifest',
]);

async function exists(p) {
  try { await fs.access(p); return true; } catch { return false; }
}

async function rmrf(p) {
  if (await exists(p)) await fs.rm(p, { recursive: true, force: true });
}

async function copyDir(src, dest, { exclude = new Set() } = {}) {
  await fs.mkdir(dest, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const ent of entries) {
    if (exclude.has(ent.name)) continue;
    const s = path.join(src, ent.name);
    const d = path.join(dest, ent.name);
    if (ent.isDirectory()) {
      await copyDir(s, d, { exclude: new Set() });
    } else {
      await fs.copyFile(s, d);
    }
  }
}

async function processFiles(dir, country) {
  const other = country === 'ar' ? 'py' : 'ar';
  const ownSite = country === 'ar' ? 'https://comway.com.ar' : 'https://comway.com.py';
  const otherSite = country === 'ar' ? 'https://comway.com.py' : 'https://comway.com.ar';

  const walk = async (p) => {
    const entries = await fs.readdir(p, { withFileTypes: true });
    for (const ent of entries) {
      const full = path.join(p, ent.name);
      if (ent.isDirectory()) {
        await walk(full);
        continue;
      }
      const ext = path.extname(ent.name).toLowerCase();
      if (!TEXT_EXTS.has(ext)) continue;

      let content = await fs.readFile(full, 'utf8');

      // URLs completas propias: https://comway.com.ar/ar/ → https://comway.com.ar/
      content = content.replaceAll(`${ownSite}/${country}/`, `${ownSite}/`);
      content = content.replaceAll(`${ownSite}/${country}"`, `${ownSite}"`);
      content = content.replaceAll(`${ownSite}/${country}'`, `${ownSite}'`);

      // URLs completas del otro país: https://comway.com.py/py/ → https://comway.com.py/
      content = content.replaceAll(`${otherSite}/${other}/`, `${otherSite}/`);
      content = content.replaceAll(`${otherSite}/${other}"`, `${otherSite}"`);
      content = content.replaceAll(`${otherSite}/${other}'`, `${otherSite}'`);

      // Canonical del PY usa el dominio .ar en el build unificado: lo corregimos.
      if (country === 'py') {
        content = content.replaceAll('https://comway.com.ar/py/', 'https://comway.com.py/');
        content = content.replaceAll('https://comway.com.ar/py"', 'https://comway.com.py"');
        content = content.replaceAll('https://comway.com.ar/py\'', 'https://comway.com.py\'');
      }

      // Paths relativos de navegación: /ar/ → /, /py/ → /
      // El lookbehind evita activos tipo /img/ai/ o /flags/ar.svg.
      const navRe = new RegExp(`(?<=[\\s"'(>])\\/${country}\\/`, 'g');
      content = content.replace(navRe, '/');

      // Links raíz sin trailing slash: href="/ar" → href="/"
      content = content.replaceAll(`href="/${country}"`, 'href="/"');
      content = content.replaceAll(`href='/${country}'`, 'href=\'/\'');

      await fs.writeFile(full, content, 'utf8');
    }
  };
  await walk(dir);
}

async function buildRoot(country, outDir, rootExclude) {
  await rmrf(outDir);
  await fs.mkdir(outDir, { recursive: true });

  // 1. Copiar raíz del dist (assets, reteia, portal, etc.) salvo lo excluido.
  await copyDir(DIST, outDir, { exclude: new Set(['ar', 'py', ...rootExclude]) });

  // 2. Copiar las páginas del país sobre la raíz.
  const countryDir = path.join(DIST, country);
  await copyDir(countryDir, outDir);

  // 3. Eliminar carpetas de país sobrantes si quedaron.
  await rmrf(path.join(outDir, 'ar'));
  await rmrf(path.join(outDir, 'py'));

  // 4. Reescribir links.
  await processFiles(outDir, country);
}

async function main() {
  console.log('Preparando despliegues sin prefijo de país...');

  await buildRoot('ar', OUT_AR, []);
  console.log('✓ dist-root-ar listo');

  // PY no necesita reteia ni portal en su dominio.
  await buildRoot('py', OUT_PY, ['reteia', 'portal']);
  console.log('✓ dist-root-py listo');
}

main().catch((e) => { console.error(e); process.exit(1); });
