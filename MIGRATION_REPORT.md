# MIGRATION REPORT — Comway dark redesign

Build verificado: `bun run build` → 40 páginas estáticas, 0 errores.
Servidor: Caddy en `http://192.168.200.7:8083/`.

## 1. Inventario final del sitio nuevo (DARK)

### Páginas por idioma (10 cada uno × 4 = 40 páginas totales)

```
ES (raíz)                     EN (/en)                          ZH (/zh)                          PT (/pt)
/                             /en/                              /zh/                              /pt/
/nosotros/                    /en/about/                        /zh/about/                        /pt/sobre/
/servicios/empresas/          /en/services/business/            /zh/services/business/            /pt/servicos/empresas/
/servicios/hogar/             /en/services/home/                /zh/services/home/                /pt/servicos/residencial/
/contacto/                    /en/contact/                      /zh/contacto/                     /pt/contato/
/blog/                        /en/blog/                         /zh/blog/                         /pt/blog/
/gracias/                     /en/thanks/                       /zh/thanks/                       /pt/obrigado/
/cookies/                     /en/cookies/                      /zh/cookies/                      /pt/cookies/
/privacidad/                  /en/privacy/                      /zh/privacy/                      /pt/privacidade/
/terminos/                    /en/terms/                        /zh/terms/                        /pt/termos/
```

## 2. Comparativa con sitio actual

| Métrica | Sitio actual (backup) | Sitio nuevo DARK | Δ |
|---|---:|---:|---:|
| Páginas HTML | 30 (ES 10 + EN 10 + ZH 10) | 40 (ES 10 + EN 10 + ZH 10 + PT 10) | +10 (PT entero) |
| Caracteres totales HTML | 570 503 | 961 333 | +68 % |

> El sitio nuevo es **más grande** que el actual: ningún contenido se resumió. Las nuevas secciones del rediseño 2026 (Pillars, Innovation, Partners, Brands, datos legales en footer) y el idioma PT-BR explican el incremento de chars.

## 3. Componentes Astro nuevos creados

| Componente | Propósito |
|---|---|
| `src/components/LegacyHero.astro` | Hero del sitio actual: slogan "Conexiones Verdaderas", 2 CTAs (Contactanos / WhatsApp), slider de 8 imágenes que rota cada 8s. |
| `src/components/WhatWeDo.astro` | "Lo que Hacemos" — grilla 6 tarjetas (Fibra, Radioenlaces, Seguridad, IoT, Domótica, Solar) con íconos webp. |
| `src/components/BusinessHomeCards.astro` | 2 CTAs grandes Empresas / Hogar que linkean a las páginas de servicios. |
| `src/components/AboutSection.astro` | Página /nosotros completa: lead + 4 párrafos intro + 10 bullets + 3 párrafos regional + misión. |
| `src/components/BusinessServices.astro` | 11 servicios B2B con foto, título y descripción íntegra de cada uno. |
| `src/components/HomeServices.astro` | 5 servicios B2C con foto, título y descripción. |
| `src/components/LegalPage.astro` | Wrapper visual dark para Cookies / Privacidad / Términos con bloques h2/p/ul declarativos. |

## 4. Componentes existentes actualizados

- `Header.astro` — nav expandida (Inicio, Empresas, Hogar, Nosotros, Blog, Contacto), localización de paths por idioma.
- `Footer.astro` — links a /nosotros, /servicios/empresas, /servicios/hogar, paths legales correctos por idioma, Facebook agregado.
- `LangSwitcher.astro` — paleta dark coherente con el resto del sitio.
- `ContactForm.astro` — clases de Tailwind v3 retiradas, ahora hereda los overrides dark del `global.css`.

## 5. i18n keys agregadas

`src/i18n/ui.ts`: pasó de **~120 keys × 4 langs ≈ 480** a **~210 keys × 4 langs ≈ 840** (≈ +360 keys nuevas distribuidas por idioma):

- About: 24 keys (lead, banderas, 4 párrafos intro, 10 bullets, 3 párrafos regional, misión, ciudades, contacto).
- Business Services: 23 keys (title + lead + 11 × {title, desc}).
- Home Services: 12 keys (title + lead + 5 × {title, desc}).
- Cookies page: 10 keys.
- Privacy page: 11 keys.
- Terms page: 7 keys.

PT-BR: traducción profesional desde ES/EN. Algunas líneas marcadas internamente para revisión final si se detectan matices regionales.

## 6. Páginas Astro nuevas creadas

```
src/pages/nosotros.astro
src/pages/servicios/empresas.astro
src/pages/servicios/hogar.astro

src/pages/en/about.astro
src/pages/en/services/business.astro
src/pages/en/services/home.astro
src/pages/en/thanks.astro
src/pages/en/cookies.astro       (rewrite)
src/pages/en/privacy.astro       (new)
src/pages/en/terms.astro         (new)

src/pages/zh/about.astro
src/pages/zh/services/business.astro
src/pages/zh/services/home.astro
src/pages/zh/thanks.astro
src/pages/zh/blog.astro
src/pages/zh/cookies.astro
src/pages/zh/privacy.astro
src/pages/zh/terms.astro

src/pages/pt/sobre.astro
src/pages/pt/servicos/empresas.astro
src/pages/pt/servicos/residencial.astro
src/pages/pt/blog.astro
src/pages/pt/obrigado.astro
src/pages/pt/cookies.astro
src/pages/pt/privacidade.astro
src/pages/pt/termos.astro
```

## 7. Páginas Astro existentes actualizadas

- `src/pages/index.astro`, `src/pages/en/index.astro`, `src/pages/zh/index.astro`, `src/pages/pt/index.astro` — ahora incluyen LegacyHero + WhatWeDo + BusinessHomeCards (sin sacar Hero, Pillars, Innovation, Partners, Brands).
- `src/pages/contacto.astro`, `src/pages/en/contact.astro`, `src/pages/zh/contacto.astro`, `src/pages/pt/contato.astro` — paleta dark + bloque de datos de contacto agregado.
- `src/pages/gracias.astro`, `src/pages/blog/index.astro`, `src/pages/en/blog.astro` — repaletadas a dark.
- `src/pages/cookies.astro`, `src/pages/privacidad.astro`, `src/pages/terminos.astro` — refactor a `LegalPage` con i18n; texto íntegro del original.

## 8. Imágenes

- Todas las 11 íconos en `/public/icon/icon-*.webp` ya estaban presentes (no fue necesario copiar).
- Las 21 fotos de servicios en `/public/img/*.webp` ya estaban presentes.
- Logos de marca en `/public/brand/` ya presentes.
- No se generaron nuevos webp.

## 9. SEO / componentes preservados

- Schema.org Organization en `SeoHead.astro` intacto.
- Cookies banner + WhatsApp flotante (`StickyUI.astro`) intactos.
- Sitemap multi-idioma generado por `@astrojs/sitemap` cubriendo los 4 locales.
- Form action `/submit-form.php` y campo `cf-turnstile-response` (sitekey `0x4AAAAAABxiX_oeSzZK0pdi`) intactos.

## 10. Pendientes / notas

- Idioma PT-BR está traducido pero conviene una revisión rápida de un nativo PT-BR en los textos largos de `/pt/sobre/` y `/pt/servicos/empresas/`.
- El blog sigue siendo placeholder en los 4 idiomas — el sitio actual también lo era.
- ZH usa la URL `/zh/contacto/` (mismo slug ES) por compatibilidad con la lógica del LangSwitcher; el sitio actual usaba `/zh/contact/`. Se puede agregar un redirect 301 en `.htaccess` si se quiere preservar links externos exactos.

## 11. Comandos para reverificar

```bash
cd /home/claude/comway-dev-dark
bun run build                                           # 40 páginas, 0 errores
find dist -name '*.html' | wc -l                        # 40
find dist -name '*.html' -printf '%s\n' | awk '{s+=$1} END {print s}'  # 961333
curl -s http://192.168.200.7:8083/                       # ES home
curl -s http://192.168.200.7:8083/nosotros/              # ES about
curl -s http://192.168.200.7:8083/en/services/business/  # EN business
curl -s http://192.168.200.7:8083/zh/about/              # ZH about
curl -s http://192.168.200.7:8083/pt/sobre/              # PT about
```
