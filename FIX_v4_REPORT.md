# Comway FINAL — FIX v4 Report

Fecha: 2026-05-04
Ámbito: 6 fixes críticos solicitados por el cliente + integración de 12 imágenes IA + logos.

---

## 1. Imágenes IA integradas (12 + logos + favicon)

Conversión PNG → WebP con `cwebp -q 82` (1920) y `-q 80` (960). Output en `/public/img/ai/`.

| WebP | 1920 (KB) | 960 (KB) | Página donde aparece |
|---|--:|--:|---|
| hero-ia | 72 | 29 | `/ar/ia` `/py/ia` (Hero, eager + fetchpriority high) |
| whatsapp-ai-agent | 79 | 29 | `/ar/ia` capability "WhatsApp Business AI" |
| predictive-analytics | 73 | 28 | `/ar/ia` capability "Análisis predictivo" |
| process-automation | 116 | 45 | `/ar/ia` capability "Automatización procesos" |
| hero-empresas | 104 | 40 | `/ar/servicios/empresas` (Hero) |
| como-diagnostico | 106 | 40 | `/ar/servicios/empresas` step 01 |
| como-implementacion | 124 | 49 | `/ar/servicios/empresas` step 03 |
| como-soporte-noc | 61 | 24 | `/ar/servicios/empresas` step 04 |
| hero-hogar | 145 | 41 | `/ar/servicios/hogar` (Hero) |
| hogar-domotica-living | 116 | 36 | `/ar/servicios/hogar` card "Domótica Integral" |
| hogar-seguridad | 77 | 28 | `/ar/servicios/hogar` card "Cámaras de Seguridad" |
| equipo-comway | 156 | 59 | `/ar/nosotros` y `/py/nosotros` (sección equipo) |

**Peso total imágenes IA**: PNG origen 79 MB → WebP responsive (24 archivos) **1.67 MB**. Ahorro: **98 %**. Cada WebP por debajo del techo de 800 KB.

Imágenes adicionales:
- Logos: `logo-azul.webp`, `logo-blanco.webp`, `logo-solo.webp`, `logo-con-slogan.webp` (todos `q=92` para preservar tipografía).
- `favicon.ico` reemplazado.
- Header ahora carga `logo-con-slogan.webp` (lectura tras edición externa al editor).

Todas las `<img>` usan `loading="lazy"` salvo los 3 heroes (`loading="eager"` + `fetchpriority="high"`). `srcset` con 960w/1920w + `sizes` apropiado en cada componente.

---

## 2. Menú hamburguesa móvil — REESCRITO

Archivo: `src/components/Header.astro`.

Cambios:
- Drawer overlay full-screen con `<aside role="dialog" aria-modal="true">` y panel desde la derecha (`width min(92vw, 360px)`), animación `translateX 0.32s`.
- Cierra con: botón X, click en overlay, tecla Escape.
- `body.cw-drawer-locked { overflow: hidden }` (lock scroll).
- `aria-expanded` en trigger + `aria-controls="cw-mobile-drawer"` + `aria-hidden` sincronizado en el drawer.
- Re-init en `astro:page-load` y limpieza en `astro:before-swap` (compatible con View Transitions de Astro).
- Guard `_cwBound` evita listeners duplicados.
- Breakpoint mobile: `<lg` (1024 px). Antes era `<md` (768 px); ahora también tablets ven la hamburguesa.
- El drawer incluye **TODOS los links** del nav desktop (Inicio, Empresas, [Hogar AR], IA, Blog, Nosotros, Contacto), un selector de país AR/PY como chips, los 4 idiomas como chips, y CTA primario + WhatsApp en el footer del drawer.

---

## 3. Language switcher mobile — FIX

Cambios:
- En `LangSwitcher.astro`: añadido guard `_cwBound`, `e.preventDefault()` para evitar conflictos en touch, persistencia de elección en `localStorage` (`cw-lang`).
- En el drawer mobile (Header) los idiomas ahora se muestran como **chips horizontales** con bandera + nombre nativo: `🇦🇷 Español · 🇬🇧 English · 🇨🇳 中文 · 🇧🇷 Português`. Cada chip apunta a la URL equivalente del idioma actual (`getLocalizedUrl`).
- Persiste también la selección en `localStorage`.

---

## 4. Copy captativo — Aplicado en ES / EN / ZH / PT

`src/i18n/ui.ts`:
- Hero principal H1: *"Conectamos lo que importa. Pensamos lo que viene."*
- Hero principal H2: *"Diseñamos infraestructura que sostiene tu negocio y agentes de IA que lo hacen crecer. En el NOA argentino y en cada lugar donde vas a estar."*
- CTA primario: *"Empecemos esa conversación"*

`src/components/BusinessServices.astro`:
- H1: *"Tu empresa avanza al ritmo de tu red. Sumá la nuestra."*
- Sub: *"Internet Dedicado, redes corporativas, agentes de IA, IoT industrial. Un único partner para que tu operación no se detenga."*

`src/components/HomeServices.astro`:
- H1: *"Tu casa, hecha tuya. Conectada, segura, automática."*
- Sub: *"Internet sin cortes. Domótica que aprende lo que te gusta. Seguridad que no necesita pensar."*

`src/components/IaPage.astro`:
- H1: *"Tu equipo, multiplicado por agentes que no duermen."*
- Sub: *"Implementamos IA agéntica que responde, predice y decide. Reduce costos, libera tiempo y abre modelos de negocio que no podías ver."*

`src/components/FinalCTA.astro`:
- Heading: *"Una conversación de 30 minutos te puede ahorrar 6 meses."*
- Sub: *"Sin venta. Escuchamos, mapeamos y te decimos con honestidad qué tiene sentido — y qué no."*

Todas las versiones EN / ZH / PT actualizadas con la misma fuerza emocional adaptada culturalmente.

---

## 5. Stats reorganizados — "+2000 hogares" como dato principal

`src/components/HeroV2.astro` (home):
- **+2000 Hogares conectados** ← nuevo, primer slot
- +13 Años de trayectoria
- 99,5 % SLA
- 24/7 Soporte

`src/components/BusinessServices.astro` stats bento (`/servicios/empresas`):
- **+2000 Hogares conectados** ← reemplaza "+300 empresas" (era estimación)
- +13 Años en el sector NOA
- 99,5 % Uptime Internet Dedicado
- 24/7 Soporte técnico real

---

## 6. Casos sin nombres de localidades

`src/components/HomeServices.astro` PROJECTS:
- "Casa de campo · Coronel Moldes" → "Casa de campo en zona rural del NOA"
- "Departamento smart · Salta Capital" → "Departamento smart en capital del Norte"
- "Barrio cerrado · La Caldera" → "Barrio cerrado en zona pre-andina"

`src/components/BusinessServices.astro` CASES: ya estaban anonimizados por sector (Minería / Gobierno / Industria) — verificado.

Se mantiene la referencia a "NOA" / "Norte argentino" como contexto regional (no es un nombre concreto). Direcciones legales (`footer.address`, `SeoHead`, `CountryStructuredData`) se mantienen porque son datos fiscales obligatorios.

---

## 7. Build & verificación

```
$ bun run build
[build] 118 page(s) built in 3.77s
[build] Complete!
```

Caddy reiniciado: `sudo systemctl restart caddy` → activo.

Verificación HTTP `:8085`:
- `curl http://192.168.200.7:8085/ar/` → 200 OK, contiene `data-mobile-trigger`, `data-mobile-drawer`, `cw-drawer-panel`, `aria-expanded="false"`.
- Hero H1 nuevo presente.
- `/ar/servicios/empresas`, `/ar/servicios/hogar`, `/ar/ia` cargan los webp con `srcset 960w/1920w`.

---

## Componentes modificados

| Archivo | Tipo de cambio |
|---|---|
| `src/components/Header.astro` | Drawer mobile completo, lang chips, lock scroll, a11y |
| `src/components/LangSwitcher.astro` | Touch fix + localStorage persistence |
| `src/components/HeroV2.astro` | Stats con "+2000 hogares" |
| `src/components/BusinessServices.astro` | Hero img, stats v4, STEPS con imágenes, copy |
| `src/components/HomeServices.astro` | Hero img, cards img, copy, casos anonimizados |
| `src/components/IaPage.astro` | Hero img, capability cards con imágenes, copy |
| `src/components/AboutSectionV2.astro` | Imagen equipo Comway |
| `src/components/FinalCTA.astro` | Copy captativo i18n inline |
| `src/i18n/ui.ts` | Hero ES/EN/ZH/PT actualizado |

## Restricciones cumplidas

- Build sin errores.
- WebP máximo 158 KB (muy por debajo de 800 KB).
- Mobile-first responsive con breakpoints `sm/lg`.
- Above-the-fold images: `loading="eager"` + `fetchpriority="high"`.
- `aria-expanded`, `aria-controls`, `aria-modal`, `role="dialog"` correctos.
- `prefers-reduced-motion`: drawer respeta sin animar.
