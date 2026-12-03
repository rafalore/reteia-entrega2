// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import mdx from '@astrojs/mdx';
import tailwindcss from '@tailwindcss/vite';
import { DEFAULT_INDEXNOW_KEY } from './src/config/indexnow.ts';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SITE = 'https://comway.com.ar';

/**
 * astro.config.mjs runs in Node (not through Vite), so import.meta.env is
 * unavailable here — read the env override straight from process.env with
 * the same validation as src/config/indexnow.ts.
 */
const envKey = String(process.env.PUBLIC_INDEXNOW_KEY ?? '').trim();
const INDEXNOW_KEY = envKey && /^[a-zA-Z0-9]{8,128}$/.test(envKey) ? envKey : DEFAULT_INDEXNOW_KEY;

/**
 * Writes the IndexNow key file into dist/ at build end:
 *   dist/<key>.txt  (content = key)
 * Bing/Yandex fetch https://<host>/<key>.txt to verify ownership before
 * accepting instant-index pings. The same file lands on every host this
 * build deploys to (comway.com.ar and comway.com.py serve the same dist).
 */
function indexnowKeyFile() {
  return {
    name: 'comway-indexnow-key',
    hooks: {
      'astro:build:done': ({ dir }) => {
        const out = fileURLToPath(new URL(`${INDEXNOW_KEY}.txt`, dir));
        writeFileSync(out, INDEXNOW_KEY);
        console.log(`[indexnow] key file written: ${INDEXNOW_KEY}.txt`);
      },
    },
  };
}

// https://astro.build/config
export default defineConfig({
  site: SITE,
  output: 'static',
  trailingSlash: 'ignore',
  build: {
    format: 'directory',
    assets: '_astro',
    inlineStylesheets: 'auto',
  },
  i18n: {
    defaultLocale: 'es',
    locales: ['es', 'en', 'zh', 'pt'],
    routing: {
      prefixDefaultLocale: false,
    },
  },
  image: {
    responsiveStyles: true,
  },
  prefetch: {
    prefetchAll: false,
    defaultStrategy: 'hover',
  },
  integrations: [
    mdx(),
    indexnowKeyFile(),
    sitemap({
      // Hreflang automático multi-idioma
      i18n: {
        defaultLocale: 'es',
        locales: {
          es: 'es-AR',
          en: 'en-US',
          zh: 'zh-CN',
          pt: 'pt-BR',
        },
      },
      // Excluir URLs no indexables
      filter: (page) => {
        // No indexar:
        //  - URLs con UTM/ref params
        //  - rutas /api/, /admin/, /vendor/
        //  - /gracias, /thanks, /obrigado (post-form thank-you, sin contenido SEO)
        //  - /404, /500
        //  - submit-form.php (server-side, no es página)
        if (/[?&](utm_|ref=)/i.test(page)) return false;
        if (/\/(api|admin|vendor)\//i.test(page)) return false;
        if (/\/(gracias|thanks|obrigado|404|500)\/?$/i.test(page)) return false;
        if (/submit-form\.php$/i.test(page)) return false;
        if (/\/l1nk_qr/i.test(page)) return false;
        // /portal/ está disallow en robots.txt — alinear el sitemap
        if (/^https?:\/\/[^/]+\/portal\//i.test(page)) return false;
        // RSS del blog: feed, no página — no indexar
        if (/blog\/rss\.xml$/i.test(page)) return false;
        return true;
      },
      // Serializer: lastmod, changefreq y priority por tipo de página
      serialize: (item) => {
        const url = item.url;
        const path = url.replace(SITE, '').replace(/\/$/, '') || '/';

        // changefreq + priority por tipo
        if (path === '/' || /^\/(en|zh|pt)\/?$/.test(path)) {
          item.changefreq = /** @type {any} */ ('daily');
          item.priority = 1.0;
        } else if (/^\/(?:en\/|zh\/|pt\/)?(servicios|services)/.test(path)) {
          item.changefreq = /** @type {any} */ ('weekly');
          item.priority = 0.9;
        } else if (/^\/(?:en\/|zh\/|pt\/)?blog/.test(path)) {
          item.changefreq = /** @type {any} */ ('weekly');
          item.priority = 0.8;
        } else if (/^\/(?:en\/|zh\/|pt\/)?(contacto|contact|contato)/.test(path)) {
          item.changefreq = /** @type {any} */ ('monthly');
          item.priority = 0.85;
        } else if (/^\/(?:en\/|zh\/|pt\/)?(privacidad|privacy|privacidade|terminos|terms|termos|cookies)/.test(path)) {
          item.changefreq = /** @type {any} */ ('yearly');
          item.priority = 0.4;
        } else {
          item.changefreq = /** @type {any} */ ('monthly');
          item.priority = 0.6;
        }

        item.lastmod = new Date().toISOString();
        return item;
      },
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
  },
});
