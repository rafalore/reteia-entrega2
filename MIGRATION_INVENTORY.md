# MIGRATION INVENTORY — Comway sitio actual → mockup DARK

Fuente del contenido: `/home/claude/godaddy-backup/public_html/`
Destino: `/home/claude/comway-dev-dark/`

## Páginas del sitio actual mapeadas

| URL actual | URL nueva DARK | Componentes Astro | Contenido portado |
|---|---|---|---|
| `/` | `/` | LegacyHero + Hero(redesign) + Pillars + WhatWeDo + Innovation + BusinessHomeCards + Partners + Brands | TODO el HTML (slogan, 6 cards, 2 CTAs) + redesign 2026 |
| `/servicios/empresas/` | `/servicios/empresas/` | BusinessServices + Brands | 11 servicios completos con descripciones íntegras + lead |
| `/servicios/hogar/` | `/servicios/hogar/` | HomeServices | 5 servicios completos con descripciones íntegras + lead |
| `/nosotros/` | `/nosotros/` | AboutSection | 4 párrafos intro + 10 bullets "Qué hacemos" + 3 párrafos regional + misión + ciudades + contacto |
| `/contacto/` | `/contacto/` | ContactForm | Form con todos los campos + bloque de datos de contacto |
| `/blog/` | `/blog/` | (placeholder dark) | Texto placeholder ES tal cual |
| `/gracias/` | `/gracias/` | (página dark) | Título + descripción + CTA "Volver al inicio" |
| `/cookies/` | `/cookies/` | LegalPage | Política completa: 4 secciones + lista de tipos |
| `/privacidad/` | `/privacidad/` | LegalPage | Política completa: 3 secciones + 6 bullets |
| `/terminos/` | `/terminos/` | LegalPage | T&C completos: 3 secciones |
| `/en/` | `/en/` | LegacyHero + Hero + Pillars + WhatWeDo + Innovation + BusinessHomeCards + Partners + Brands | Espejo en EN |
| `/en/services/business/` | `/en/services/business/` | BusinessServices + Brands | 11 servicios EN |
| `/en/services/home/` | `/en/services/home/` | HomeServices | 5 servicios EN |
| `/en/about/` | `/en/about/` | AboutSection | About completo EN |
| `/en/contact/` | `/en/contact/` | ContactForm | Espejo EN |
| `/en/blog/` | `/en/blog/` | placeholder | EN |
| `/en/thanks/` | `/en/thanks/` | dark | EN |
| `/en/cookies/` | `/en/cookies/` | LegalPage | EN |
| `/en/privacy/` | `/en/privacy/` | LegalPage | EN |
| `/en/terms/` | `/en/terms/` | LegalPage | EN |
| `/zh/` | `/zh/` | (todos) | Espejo ZH literal |
| `/zh/services/business/` | `/zh/services/business/` | BusinessServices + Brands | 11 servicios ZH |
| `/zh/services/home/` | `/zh/services/home/` | HomeServices | 5 servicios ZH |
| `/zh/about/` | `/zh/about/` | AboutSection | About completo ZH |
| `/zh/contact/` | `/zh/contacto/` | ContactForm | ZH |
| `/zh/blog/` | `/zh/blog/` | placeholder | ZH |
| `/zh/thanks/` | `/zh/thanks/` | dark | ZH |
| `/zh/cookies/` | `/zh/cookies/` | LegalPage | ZH |
| `/zh/privacy/` | `/zh/privacy/` | LegalPage | ZH |
| `/zh/terms/` | `/zh/terms/` | LegalPage | ZH |
| _(no existía)_ | `/pt/` | (todos) | NUEVO — PT-BR profesional |
| _(no existía)_ | `/pt/sobre/` | AboutSection | NUEVO PT |
| _(no existía)_ | `/pt/servicos/empresas/` | BusinessServices | NUEVO PT |
| _(no existía)_ | `/pt/servicos/residencial/` | HomeServices | NUEVO PT |
| _(no existía)_ | `/pt/contato/` | ContactForm | NUEVO PT |
| _(no existía)_ | `/pt/blog/` | placeholder | NUEVO PT |
| _(no existía)_ | `/pt/obrigado/` | dark | NUEVO PT |
| _(no existía)_ | `/pt/cookies/` | LegalPage | NUEVO PT |
| _(no existía)_ | `/pt/privacidade/` | LegalPage | NUEVO PT |
| _(no existía)_ | `/pt/termos/` | LegalPage | NUEVO PT |

## Páginas SOLO del rediseño 2026 (sumadas, no quitadas)

- Hero rediseño (Internet Dedicado destacado, 4 stats)
- Pillars (Internet Dedicado / Obras Telco / Consultoría IA / IoT & Domótica)
- Innovation (Investigación aplicada en IA, 3 chips Aprendizaje/Agéntica/Deep Learning + visual SVG)
- Partners (8 logos B2B textuales)
- Brands (multi-vendor: networking, CCTV, domótica, energía/UPS)

## Páginas NO migradas (excluidas a propósito)

- `/legal/{cookies,privacidad,terminos}/` — duplicados legacy del sitio anterior (HTML sin Astro), bloqueados en `robots.txt`. Reemplazados por `/cookies`, `/privacidad`, `/terminos` con la misma información.
- `/l1nk_qr/` — linktree privado con `noindex`. Fuera del alcance del rediseño público.
- `/home.html`, `/index.html.viejo`, `/404.shtml`, `/css/`, `/js/`, `/font-awesome/`, `/fonts/glyphicons*` — restos de un sitio aún más antiguo, no referenciados desde el sitio Astro actual.
- Subdominios addon: `gestion.comway.com.ar`, `cpanel.comway.com.ar`, `lavila.com.ar`, `smartideas.com.ar` — fuera del scope.
