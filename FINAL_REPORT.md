# Comway FINAL — Reporte de Consolidación para Deploy a GoDaddy

**Fecha:** 2026-05-04
**Origen:** consolidación de `comway-dev-dark` (contenido completo, 40 págs DARK) +
`comway-dev` (arquitectura AR/PY) + `legal-comway/output*/` (12 docs AR + 12 docs PY + Contrato AR v3).

---

## 1. Resultado de build

- **Total páginas (HTML):** **82**
- **Páginas Argentina (`/ar/...`):** **41**
- **Páginas Paraguay (`/py/...`):** **40** (PY no tiene `/py/legal/contrato` por decisión de cliente)
- **Selector raíz (`/`):** 1 (noindex, geo-redirect AR/PY)
- **Idiomas por país:** ES (default), EN, ZH, PT — cada uno con home, contacto, nosotros, blog, servicios×2, gracias.
- **Documentos legales AR:** 13 (`contrato`, `privacidad`, `terminos`, `cookies`, `aviso-legal`, `baja`, `reclamos`, `sla`, `aup`, `bot-justo`, `aviso-formularios`, `banner-cookies`, `footer-links`)
- **Documentos legales PY:** 12 (mismos que AR **sin contrato**)

`bun run build` → ✅ sin errores TS, 0 warnings críticos
`bunx astro check` → ✅ 0 errors / 0 warnings de tipos

---

## 2. URLs principales (paths bajo `dist/`)

### Selector raíz
| URL | dist path |
|---|---|
| `/` | `dist/index.html` |

### Argentina (Comway SRL)
| URL | dist path |
|---|---|
| `/ar/` | `dist/ar/index.html` |
| `/ar/contacto` | `dist/ar/contacto/index.html` |
| `/ar/nosotros` | `dist/ar/nosotros/index.html` |
| `/ar/blog` | `dist/ar/blog/index.html` |
| `/ar/servicios/empresas` | `dist/ar/servicios/empresas/index.html` |
| `/ar/servicios/hogar` | `dist/ar/servicios/hogar/index.html` |
| `/ar/gracias` | `dist/ar/gracias/index.html` (noindex) |
| `/ar/legal/{contrato,privacidad,terminos,cookies,aviso-legal,baja,reclamos,sla,aup,bot-justo,aviso-formularios,banner-cookies,footer-links}` | `dist/ar/legal/<slug>/index.html` |
| `/ar/en/...`, `/ar/zh/...`, `/ar/pt/...` | versiones traducidas (rutas EN/ZH/PT) |

### Paraguay (Comway Paraguay SA)
| URL | dist path |
|---|---|
| `/py/` | `dist/py/index.html` |
| `/py/contacto`, `/py/nosotros`, `/py/blog`, `/py/servicios/{empresas,hogar}`, `/py/gracias` | idem AR |
| `/py/legal/{privacidad,terminos,cookies,aviso-legal,baja,reclamos,sla,aup,bot-justo,aviso-formularios,banner-cookies,footer-links}` | `dist/py/legal/<slug>/index.html` |
| `/py/legal/contrato` | **NO existe** (404 deliberado) |
| `/py/en/...`, `/py/zh/...`, `/py/pt/...` | versiones traducidas |

### Sitemap
- `dist/sitemap-index.xml` y `dist/sitemap-0.xml` — 72 URLs indexables (excluye `/gracias`, `/thanks`, `/obrigado`, `/`)
- hreflang multi-idioma generado automáticamente por integración

---

## 3. Logos descargados

**Estrategia:** se intentó descarga vía Wikipedia Commons (UA con email) pero la mayoría dio 429/404 por rate-limit y rutas obsoletas. Los SVGs son **placeholders wordmark estilizados** (~470 bytes c/u, `currentColor` para tematización), listos para reemplazo por logos oficiales cuando los provea el cliente. Mantienen los **mismos paths/slugs** así no requieren cambio de código.

### Marcas (`public/logos/brands/`, 19 archivos, total 9.0 KB)
| slug | nombre | formato | bytes |
|---|---|---|---|
| mikrotik | MikroTik | SVG (placeholder) | 475 |
| ubiquiti | Ubiquiti | SVG (placeholder) | 475 |
| cisco | Cisco | SVG (placeholder) | 466 |
| huawei | Huawei | SVG (placeholder) | 469 |
| zte | ZTE | SVG (placeholder) | 460 |
| fiberhome | FiberHome | SVG (placeholder) | 478 |
| tplink | TP-Link | SVG (placeholder) | 472 |
| cambium | Cambium Networks | SVG (placeholder) | 472 |
| dahua | Dahua | SVG (placeholder) | 466 |
| hikvision | Hikvision | SVG (placeholder) | 478 |
| zkteco | ZKTeco | SVG (placeholder) | 469 |
| glctec | GLC Tec | SVG (placeholder) | 472 |
| qnap | QNAP | SVG (placeholder) | 463 |
| shelly | Shelly | SVG (placeholder) | 469 |
| control4 | Control4 | SVG (placeholder) | 475 |
| fibaro | Fibaro | SVG (placeholder) | 469 |
| grandstream | Grandstream | SVG (placeholder) | 484 |
| eaton | Eaton | SVG (placeholder) | 466 |
| apc | APC | SVG (placeholder) | 460 |

### Clientes / Empresas (`public/logos/clients/`, 8 archivos, total 3.9 KB)
| slug | nombre | formato | bytes |
|---|---|---|---|
| zte | ZTE | SVG (placeholder) | 460 |
| huawei | Huawei | SVG (placeholder) | 469 |
| telecom | Telecom (Personal) | SVG (placeholder) | 505 |
| claro | Claro | SVG (placeholder) | 466 |
| jujuy_digital | Jujuy Digital | SVG (placeholder) | 490 |
| refsa | REFSA | SVG (placeholder) | 466 |
| gob_salta | Gobierno de Salta | SVG (placeholder) | 490 |
| gob_jujuy | Gobierno de Jujuy | SVG (placeholder) | 490 |

**Disclaimer obligatorio:** ya incluido bajo cada grid en `Brands.astro` y `Partners.astro`:
> "Las marcas mencionadas son propiedad de sus respectivos titulares y se utilizan a fines informativos para indicar las soluciones que distribuye/integra Comway."

**MIT/VIU NO incluidos** (riesgo legal, conforme decisión cliente).

---

## 4. Verificaciones pasadas

| Check | Resultado |
|---|---|
| `bun run build` sin errores | ✅ |
| `bunx astro check` (TS estricto) | ✅ 0 errors / 0 warnings |
| Sitemap generado con 72 URLs | ✅ `dist/sitemap-index.xml` |
| `robots.txt` correcto | ✅ `dist/robots.txt` |
| Schema.org separado AR vs PY | ✅ `@id` distintos (`#organization-ar` vs `#organization-py`), sin `parentOrganization` ni `subOrganization` |
| Footer AR no menciona PY (excepto disclaimer) | ✅ verificado en `dist/ar/index.html` |
| Footer PY no menciona AR (excepto disclaimer) | ✅ verificado en `dist/py/index.html` |
| Email `info@comway.com.ar` único en todo el sitio | ✅ `grep '@comway\.com\.py'` solo encuentra el dominio del sitio PY (correcto, schema.org) y un comentario en `companies.ts` |
| `/py/legal/contrato` NO existe (404) | ✅ confirmado con curl |
| 27 logos cargados (19 marcas + 8 clientes) | ✅ |
| `lavila.com.ar` NO mencionado en ningún archivo | ✅ |
| MIT / VIU NO incluidos | ✅ |
| Caddy `:8085` sirviendo el sitio | ✅ http://192.168.200.7:8085/ |

---

## 5. Comandos de deploy a GoDaddy

```bash
# Sincronizar dist/ a public_html del hosting GoDaddy
SSHPASS='Int3rsanlo@' sshpass -P passphrase -e \
  rsync -avz --delete \
  --exclude=.well-known \
  --exclude=submit-form.php \
  --exclude=vendor \
  --exclude=.htaccess \
  -e "ssh -o StrictHostKeyChecking=accept-new" \
  /home/claude/comway-FINAL/dist/ \
  comway:/home/dfofzs4xipny/public_html/
```

> Nota: `submit-form.php`, `vendor/` y `.htaccess` viven server-side en GoDaddy y **no se pisan** por rsync. Si necesitás recrearlos, copiá desde `/home/claude/godaddy-backup/public_html/`.

### Pre-deploy checklist (manual antes de rsync):
1. Validar localmente: `curl -I http://192.168.200.7:8085/ar/` → 200
2. Validar contrato AR: `curl -I http://192.168.200.7:8085/ar/legal/contrato` → 200
3. Validar contrato PY 404: `curl -I http://192.168.200.7:8085/py/legal/contrato` → 404
4. Tomar snapshot de GoDaddy actual: `rsync -avz comway:/home/dfofzs4xipny/public_html/ /home/claude/godaddy-backup-$(date +%Y%m%d)/`

---

## 6. Pendientes / Placeholders por completar

Estos campos aparecen como `[PLACEHOLDER]` o requieren confirmación del cliente:

| Campo | Dónde | Acción |
|---|---|---|
| **RUC PY** | `src/i18n/companies.ts` (`taxId.number` de `py`) y todos los `.md` PY que digan `[RUC PY]` | Reemplazar por número real cuando Comway PY se inscriba |
| **Domicilio comercial PY** | `companies.ts` (`address` de `py`) y `.md` PY con `[Domicilio PY]` | Cargar dirección física en Asunción/PY |
| **Nº Licencia ENACOM STIC (AR)** | `companies.ts` (`licenseId` AR) y `aviso_legal.md`, `aup.md`, `terminos.md` AR | Pegar número de matrícula ENACOM STIC |
| **Nº Inscripción AAIP (AR)** | `companies.ts` (`dataProtectionId` AR) y `politica_privacidad.md` AR | Pegar número AAIP |
| **Nº Licencia CONATEL (PY)** | `companies.ts` (`licenseId` PY) y `.md` PY | Pegar matrícula CONATEL cuando exista |
| **Inscripción ley 6534/20 PY** | `companies.ts` (`dataProtectionId` PY) si corresponde | Confirmar si es necesario inscribir |
| **Teléfono local PY** | `companies.ts` (`phone`/`whatsapp` de `py`, hoy = AR) | Cargar número PY cuando se contrate |
| **Logos oficiales** | `public/logos/brands/*.svg` y `public/logos/clients/*.svg` | Reemplazar 27 SVGs placeholder por archivos oficiales (mismo nombre/path). REFSA, Jujuy Digital y GLC Tec especialmente carecen de fuente Wikipedia, requieren descarga directa autorizada. |
| **Versión y fecha contratos/políticas** | `[VERSION]`, `[FECHA]` en `.md` legales | El sitio publica la fecha de build pero el contrato debe versionarse formalmente |
| **URL canónica del sitio** | `https://comway.com.ar` en algunos `.md` | Reemplazar por `https://comway.com.ar` (AR) o `https://comway.com.py` (PY) |
| **Contrato PY** | NO publicado | Cuando exista, agregar `src/content/legal-py/contrato.md` y reincorporar el link en `companies.ts.legalLinks.py` |

---

## 7. Estructura final del proyecto

```
/home/claude/comway-FINAL/
├── astro.config.mjs              # Config sitemap/i18n con filter y serializer
├── package.json                  # Astro 6 + tailwindcss 4 + sitemap + mdx
├── tsconfig.json                 # extends astro/tsconfigs/strict
├── public/
│   ├── brand/                    # logo-azul.webp, logo-blanco.webp, logo-og.webp, logo-solo.webp
│   ├── images/, img/             # imágenes del sitio actual (preservadas)
│   ├── icon/, favicon.*, manifest.json, apple-touch-icon.png
│   ├── logos/
│   │   ├── brands/  (19 SVG)     # marcas multi-vendor
│   │   └── clients/ (8 SVG)      # empresas/organismos
│   ├── legal-pdf/contrato-ar.md  # descarga del contrato v3 AR
│   ├── api/, vendor/             # del sitio actual (preservado)
│   ├── submit-form.php           # form handler PHP del sitio actual
│   └── robots.txt
└── src/
    ├── content.config.ts         # Astro v6 collections (legal-ar, legal-py)
    ├── content/
    │   ├── legal-ar/  (13 .md)
    │   └── legal-py/  (12 .md, sin contrato)
    ├── i18n/
    │   ├── companies.ts          # COMPANIES.ar y .py + helpers
    │   ├── ui.ts                 # diccionarios es/en/zh/pt
    │   └── utils.ts              # getLangFromUrl, getCountryFromPath, useCountryTranslatedPath
    ├── components/
    │   ├── CountryFooter.astro   # footer dinámico por país (dark cyber-tech)
    │   ├── CountryStructuredData.astro  # JSON-LD por país (separado)
    │   ├── Brands.astro          # 19 marcas + disclaimer
    │   ├── Partners.astro        # 8 empresas + disclaimer
    │   ├── SeoHead.astro         # SEO técnico avanzado
    │   ├── Header.astro, Hero.astro, StickyUI.astro, ContactForm.astro,
    │   │   AboutSection.astro, BusinessServices.astro, HomeServices.astro,
    │   │   BusinessHomeCards.astro, Innovation.astro, LegacyHero.astro,
    │   │   Pillars.astro, Services.astro, WhatWeDo.astro, LangSwitcher.astro,
    │   │   LegalPage.astro, Footer.astro
    ├── layouts/
    │   ├── BaseLayout.astro      # layout base sitio raíz (no se usa en AR/PY)
    │   ├── CountryLayout.astro   # layout AR/PY (header dark + CountryFooter + StickyUI)
    │   └── LegalDocLayout.astro  # layout markdown legal con prose dark
    ├── pages/
    │   ├── index.astro           # selector país (noindex, geo-redirect)
    │   ├── ar/  (41 .astro)      # AR home + idiomas + legales + servicios
    │   └── py/  (40 .astro)      # PY home + idiomas + legales (sin contrato) + servicios
    └── styles/global.css         # paleta dark cyber-tech (#001F3F + #00FFFF)
```

---

## 8. Preview

🌐 **Preview local:** http://192.168.200.7:8085/
🌐 **Argentina:** http://192.168.200.7:8085/ar/
🌐 **Paraguay:** http://192.168.200.7:8085/py/
🌐 **Contrato AR:** http://192.168.200.7:8085/ar/legal/contrato
🌐 **Privacidad PY:** http://192.168.200.7:8085/py/legal/privacidad
🌐 **404 esperado:** http://192.168.200.7:8085/py/legal/contrato (PY sin contrato)

Caddy bloque agregado en `/etc/caddy/Caddyfile`:
```
:8085 {
    root * /home/claude/comway-FINAL/dist
    encode gzip
    try_files {path} {path}.html {path}/index.html
    file_server
    log { output file /var/log/caddy/8085.log }
}
```
