# QA - Archivos huérfanos / referencias muertas

> Análisis estático ejecutado el 2026-05-05 sobre `/home/claude/comway-FINAL/` y `/home/claude/smartideas-FINAL/`. **Nada fue eliminado** — esto es solo lista para revisión manual.

Métodos:
- Componentes/layouts/utils: `grep -rln <nombre>` en `src/` excluyendo el archivo en sí.
- Páginas duplicadas: `md5sum` sobre todos los `.astro` en `src/pages/`.
- Translation keys: extracción de keys desde `src/i18n/ui.ts` (sección `es`) y búsqueda de cada una con `t('key')` o `t("key")` en `src/`.
- Imágenes: `grep` de cada filename en `src/` y `dist/`.
- CSS: comparación entre clases `.foo` definidas en bloques `<style>` y su uso en el template del mismo archivo (excluyendo el bloque `<style>`).

---

## 1. Componentes Astro huérfanos — comway

| Archivo | Razón | Severidad |
|---|---|---|
| `src/components/BajaForm.astro` | 0 imports en todo `src/` | **ALTA — huérfano confirmado** |
| `src/components/LegalPage.astro` | 0 imports en todo `src/` | **ALTA — huérfano confirmado** |

Componentes con baja cantidad de referencias pero **NO huérfanos** (informativo):
- `AfipDataFiscal.astro` (1 ref): solo usado por `CountryFooter.astro`. OK.
- `LangSwitcher.astro` (1 ref): usado por `Header.astro`. OK.
- `MobileStickyCta.astro` (1 ref): usado por `CountryLayout.astro`. OK.
- `seo/SchemaSuite.astro` (1 ref): usado por `SeoHead.astro`. OK.
- `TrustStrip.astro` (1 ref): usado en `index.astro`. OK.
- `IaPage.astro`, `LogoMarquee.astro` (2 refs c/u): correcto.

### Layouts
Todos los layouts están referenciados:
- `CountryLayout.astro` — 80 refs (heavy use). OK.
- `LegalDocLayout.astro` — 2 refs. OK.
- `PortalLayout.astro` — 2 refs. OK.

### `src/i18n/`
Todos referenciados:
- `companies.ts` (17 refs), `ui.ts` (7 refs vía `t()`/imports), `utils.ts` (82 refs).

### `src/utils/` — no existe el directorio.
### `src/assets/` — directorio existe pero está vacío.

---

## 2. Páginas duplicadas (md5)

**Resultado: 0 duplicados exactos.** Las 79 páginas `.astro` tienen hashes únicos.

> Nota: páginas semánticamente equivalentes en distintos idiomas (ej `ar/contacto.astro` vs `py/contacto.astro`) NO son duplicadas porque sus textos hardcoded difieren. Si se quisiera consolidar, requeriría refactor a layout único + i18n, no es eliminación directa.

---

## 3. Translation keys unused — comway

Total keys en `ui.ts` (locale `es`): **365**. Keys sin uso encontrado vía `t('...')`: **155** (~42%).

### Top 20 unused (alta probabilidad de ser dead code):

| # | Key | Comentario |
|---|---|---|
| 1 | `about.cities` | sin uso |
| 2 | `about.contact_line1` | sin uso |
| 3 | `about.contact_line2` | sin uso |
| 4 | `about.country.ar` / `.cl` / `.py` | 3 keys, sin uso |
| 5 | `about.intro1` … `intro4` | 4 keys, sin uso (existe variante `about.py.intro*` también unused) |
| 6 | `about.regional.body1`…`body3`, `heading` | 4 keys, sin uso |
| 7 | `about.py.regional.*` | 4 keys, sin uso |
| 8 | `biz.s2.desc`, `biz.s4.desc`, `biz.s6.desc`, `biz.s7.desc`, `biz.s7.title`, `biz.s9.desc`, `biz.s10.desc`, `biz.s11.desc` | 8 keys de servicios biz |
| 9 | `blog.title`, `blog.placeholder` | sin uso |
| 10 | `contact.form.required` | sin uso |
| 11 | `cookies.accept` / `cookies.reject` / `cookies.text` | (los componentes usan `redesign.cookies.*`) |
| 12 | `cookies.page.h1`/h2/h3/h4/intro/li1-3/p1/p3/p4/title/updated | 13 keys de página de cookies obsoleta |
| 13 | `cta.business.desc/title`, `cta.home.desc/title` | 4 keys |
| 14 | `footer.contact/cookies/legal/privacy/rights/services/tagline/terms` | 8 keys (footer usa `redesign.footer.*`) |
| 15 | `hero.title/subtitle/tagline` | 3 keys (los heros usan `redesign.hero.*`) |
| 16 | `home.s1`…`home.s5` (title+desc) | 10 keys de servicios home antiguos |
| 17 | `nav.business`, `nav.innovation`, `nav.lang` | 3 keys |
| 18 | `privacy.page.*` | ~12 keys página privacidad obsoleta |
| 19 | `redesign.about.diff.1-3.title/desc` | 6 keys (no se usan más en `AboutSectionV2`) |
| 20 | `redesign.brands.cat.cctv/home/networking/power/voip` | 5 keys |
| 21 | `redesign.footer.address/contacto/cuit/empresa/legal/razonsocial/servicios` | 7 keys (probablemente reemplazadas por hardcoded en `CountryFooter`) |
| 22 | `redesign.hero.stat.support/uptime/vendors/years` | 4 keys |
| 23 | `redesign.innovation.b1/b2/b3`, `redesign.innovation.code.line1-4` | 7 keys |
| 24 | `redesign.pillar.ia/internet/iot/obras` (title+desc) | 8 keys |
| 25 | `services.fiber/home/iot/radio/security/solar` (title+desc) | 12 keys |
| 26 | `terms.page.*` | ~8 keys página términos obsoleta |

> **PROBABLE HUÉRFANO — verificar manual**: muchas de estas keys parecen quedaron de la versión pre-redesign (cuando se renombró `hero.*` → `redesign.hero.*`, etc.). Antes de borrar conviene `git blame` para ver si se usan en builds/scripts/JSON-LD.

Lista completa: `/tmp/comway_unused.txt` (155 keys).

---

## 4. Imágenes huérfanas — comway `/public/img/`

Total imágenes en `/public/`: 58. **Orphans: 12.**

| # | Path | Razón |
|---|---|---|
| 1 | `public/img/background.jpeg` | sin refs en `src/` ni `dist/` |
| 2 | `public/img/vehiculo-corporativo.webp` | sin refs |
| 3 | `public/img/equipo-tecnico-campo.webp` | sin refs |
| 4 | `public/img/mineria-industrial.webp` | sin refs |
| 5 | `public/img/alarma.webp` | sin refs |
| 6 | `public/img/energia-solar-hogar.webp` | sin refs |
| 7 | `public/img/fibra-optica-interior.webp` | sin refs |
| 8 | `public/img/iot-agro.webp` | sin refs |
| 9 | `public/img/ai/hogar-domotica-living-960.webp` | sin refs |
| 10 | `public/img/ai/hogar-domotica-living-1920.webp` | sin refs (sí hay ref a `hogar-domotica-living.webp` base) |
| 11 | `public/img/ai/hogar-seguridad-960.webp` | sin refs |
| 12 | `public/img/ai/hogar-seguridad-1920.webp` | sin refs |

> Las versiones `-960` / `-1920` quizás se usan vía `srcset` generado dinámicamente. **PROBABLE HUÉRFANO — verificar manual** que ningún `<picture>`/`srcset` referencia el filename como variable. Si el sitio sirve solo la base `.webp`, los responsive variants son borrables.

Imágenes en `public/blog/`, `public/brand/`, `public/slider/`: **todas referenciadas**, OK.

---

## 5. CSS unused (sample en 5 componentes grandes)

Resultado tras filtrar el bloque `<style>` del template:

| Componente | Clases definidas | Unused detectadas |
|---|---|---|
| `HeroV2.astro` | 4 | 0 |
| `BusinessServices.astro` | 11 | 0 (`.cw-feat-img`, `.cw-feat-row` aparecían pero se usan vía template literal con backticks) |
| `HomeServices.astro` | 9 | 0 |
| `IaPage.astro` | 21 | 0 |
| `TelcoServices.astro` | 6 | 0 |

> **Sin findings de CSS unused** en el sample. Los style blocks están bien acotados.

---

## 6. Smartideas — análisis equivalente

### 6.1 Componentes huérfanos
**Ninguno.** Todos los componentes de `src/components/` y `src/layouts/` están referenciados:
- `AiDomoticaSection`, `ContactForm`, `SeoHead`: 1 ref c/u (OK).
- `AnimatedBackground`, `LogoMarquee`: 2 refs.
- `AmbientBackground`: 3 refs.
- `SiteLayout`: 9 refs.

### 6.2 Páginas duplicadas
9 páginas, **0 duplicados** por hash.

### 6.3 i18n
No existe `src/i18n/` en smartideas (es proyecto monolingüe). N/A.

### 6.4 Imágenes huérfanas

| Path | Comentario |
|---|---|
| `public/brand/logo-blanco.png` | sin refs (¿usado por mail templates fuera del repo?) |
| `public/brand/logo-vertical.png` | sin refs |
| `public/img/ai/hogar-domotica-living-1920.webp` | sin refs (variante 1920) |
| `public/icon/icon-cctv.webp` | sin refs |
| `public/icon/icon-domotica.webp` | sin refs |
| `public/icon/icon-ciberseguridad.webp` | sin refs |
| `public/icon/icon-iot.webp` | sin refs |
| `public/icon/icon-consultoria.webp` | sin refs |
| `public/icon/icon-radioenlaces.webp` | sin refs |
| `public/icon/icon-ai.webp` | sin refs |
| `public/icon/icon-fibra-optica.webp` | sin refs |
| `public/icon/icon-energia-solar.webp` | sin refs |
| `public/icon/icon-internet-dedicado.webp` | sin refs |
| `public/icon/icon-redes-wifi.webp` | sin refs |

**Toda la carpeta `/public/icon/` (10 archivos)** — 0 refs en código. **ALTA — confirmado huérfano** salvo que se usen desde markdown del blog/CMS externo.

### 6.5 Legacy `/public/uploads/` (WordPress migration)
**304 imágenes**, solo **25 referenciadas** (~8%). Las **279 restantes son legacy de la migración de WP** y candidatas a depuración masiva.

> **PRIORIDAD ALTA — verificar manual**: la carpeta `/public/uploads/2023/08/` parece ser dump completo del backup de WordPress sin curar. Recomendable mover a un bucket frío o eliminar las que no se referencien desde `src/content/blog/*.md`.

---

## Recomendación de prioridad de revisión

### Tier 1 — Eliminar con bajo riesgo (acción humana <30 min)
1. **comway: `BajaForm.astro` y `LegalPage.astro`** — 0 imports, claramente dead code.
2. **comway: variantes `-1920.webp` / `-960.webp` huérfanas en `/public/img/ai/`** — 4 archivos. Verificar si algún `<picture>`/`srcset` las consume; sino borrar.
3. **comway: imágenes huérfanas en `/public/img/`** (8 archivos: `background.jpeg`, `vehiculo-corporativo`, `equipo-tecnico-campo`, `mineria-industrial`, `alarma`, `energia-solar-hogar`, `fibra-optica-interior`, `iot-agro`).
4. **smartideas: `/public/icon/` completa** (10 webps) — sin uso.

### Tier 2 — Auditoría sobre i18n (acción humana 1-2 h)
5. **comway: 155 translation keys unused** (especialmente `cookies.page.*`, `privacy.page.*`, `terms.page.*`, `home.s1-5.*`, `services.*`, `redesign.pillar.*`, `redesign.hero.stat.*`).
   - Sugerencia: hacer un sweep eliminando los grupos completos `cookies.page.*`, `privacy.page.*`, `terms.page.*`, `home.s*` (probables remanentes de versión vieja, sustituidos por `redesign.*` o por content collections legales).
   - Verificar antes que ningún build script o sitemap.xml interpole estas keys dinámicamente.

### Tier 3 — Limpieza masiva (decisión de producto)
6. **smartideas: 279 imágenes legacy en `/public/uploads/2023/08/`** — limpieza grande, requiere confirmar que el contenido del blog en `src/content/` no las referencia con paths variables.

### Tier 4 — Decisiones manuales / no-acción
- **comway: páginas duplicadas semánticamente** (todas las versiones por idioma). NO son técnicamente duplicadas; consolidar requiere refactor mayor a un único layout + i18n. No urgente.
- **CSS unused**: el sample no encontró nada; auditoría completa requeriría runtime tooling (PurgeCSS) — fuera de alcance estático.

---

_Generado por agente de análisis estático. Resultados intermedios en `/tmp/comway_keys.txt`, `/tmp/comway_unused.txt`, `/tmp/comway_orphan_imgs.txt`, `/tmp/si_orphans.txt`._
