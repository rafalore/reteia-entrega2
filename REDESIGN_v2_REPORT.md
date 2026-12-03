# Comway — Rediseño v2 (mayo 2026)

Rediseño profundo aplicado según los 12 puntos de feedback del cliente. NO es
solo cambio de paleta — se reorganizó la estructura, se crearon componentes
nuevos con interactividad moderna, y se separó AR de PY de manera estricta.

URL preview: <http://192.168.200.7:8085/>

## Resumen ejecutivo

- 69 páginas estáticas generadas (sin errores TS / build).
- Estructura de home cambiada (mismo orden AR/PY, contenido distinto).
- 9 componentes nuevos. 7 componentes legacy eliminados.
- 13 logos oficiales descargados (vs 0 antes). 10 placeholder pendientes.
- Datos PY reales: RUC 80129634-0, Patente 0138484, Ruta Transchaco 1753 km. 11,5.
- Email PY independiente: `info@comway.com.py` en todo el sitio PY.
- PY: 0 menciones de "Internet Dedicado" en el sitio (riesgo legal CONATEL).

## 12 cambios estructurales aplicados

### 1. Datos Comway Paraguay SA (reales)

`src/i18n/companies.ts`:

```ts
py: {
  legalName: 'Comway Paraguay S.A.',
  taxId: { type: 'RUC', number: '80129634-0' },
  patente: '0138484',
  address: 'Ruta Transchaco 1753 km. 11,5, Asunción, Paraguay',
  email: 'info@comway.com.py',
  phone: '+54 9 387 605 0860',
  whatsapp: '5493876050860',
  ...
}
```

Type `CompanyData` extendido con `patente?: string` (solo PY usa).

### 2. Email PY independiente (`info@comway.com.py`)

- `src/i18n/companies.ts`: PY email = `info@comway.com.py`.
- `src/content/legal-py/*.md` (11 archivos): todos los `info@comway.com.ar`
  reemplazados por `info@comway.com.py` (y RUC/domicilio reales).
- `src/i18n/ui.ts`: nuevas keys `about.py.contact_line1` con `info@comway.com.py`.
- `CountryFooter.astro`: usa `company.email` que ahora es PY-específico.
- `AboutSectionV2.astro`: country-aware, AR usa `about.contact_line1` (com.ar)
  y PY usa `about.py.contact_line1` (com.py).

### 3. Paraguay sin venta de internet (CRÍTICO)

Verificación: PY home tiene **0 menciones de "Internet Dedicado"**.

- `PillarsV2.astro` filtra `key !== 'internet'` cuando `country === 'py'` →
  PY muestra **3 pilares** (Obras Telco, Consultoría IA, IoT/Domótica).
- `WhatWeDoV2.astro` excluye Internet en PY → 3 sub-cards en PY vs 4 en AR.
- `BusinessServices.astro` filtra `s3` (Internet Dedicado) en PY → la página
  `/py/servicios/empresas` muestra 10 servicios (vs 11 en AR).
- Hero genérico (no menciona Internet en CTA primario).
- `/py/servicios/hogar` ELIMINADA (junto con sus 3 variantes EN/PT/ZH).
- `/py/legal/sla` ELIMINADA (sin SLA ISP).
- `/py/legal/contrato` no existía y no se creó.
- `companies.ts.py.legalLinks` ya no incluye `sla` ni `contrato`.

### 4. Datos cruzados separados

- AR `/nosotros`: **0 menciones de Chile/Paraguay** en el contenido (solo
  aparece "Paraguay" en el disclaimer fiscal del footer, que es obligatorio).
- PY `/nosotros`: usa keys `about.py.*` con redacción genérica, no nombra
  ningún país en el contenido (solo "región", "el mercado", "nuestros
  clientes"). Cero menciones de Chile / Argentina / Uruguay.
- Strings ES/EN/PT/ZH actualizados (`about.cities` ya no lista "Salta·Asunción·Santiago",
  ahora es solo "Sede: Salta, Argentina" en AR y "Sede: Asunción, Paraguay" en PY).

### 5. Hero superior — genérico

H1 nuevo (ES): *"Soluciones Integrales en Telecomunicaciones e Inteligencia Artificial"*.
H2: *"Diseñamos, implementamos y operamos la infraestructura crítica que potencia tu negocio. Conectividad, automatización inteligente y agentes de IA en una sola integración."*

CTAs:
- Primary: *"Solicitar Asesoramiento"* → `/contacto`
- Secondary: *"Conocé nuestras soluciones"* → ancla `#soluciones-integrales`

(Mismo en EN/PT/ZH con sus traducciones.)

### 6. Selector de países discreto

- Landing raíz `/`: detecta IP automáticamente (ipapi.co) → redirect a `/ar/`
  o `/py/`. Default `/ar/` para otras IPs.
- `Header.astro`: dropdown discreto en el header (botón de bandera, no
  protagónico) que permite cambiar `/ar/` ↔ `/py/`.
- Si el usuario eligió manualmente, se persiste en `localStorage` y respeta.

### 7. Reordenamiento del home

Estructura nueva en AR y PY (mismo orden, contenido distinto):

```
1. Header sticky (con dropdown país discreto)
2. HeroV2 — speech genérico, particles + mesh + magnetic CTA + counter stats
3. PillarsV2 — Soluciones Integrales (4 en AR / 3 en PY)
4. AboutHomeSection — speech corporativo + 4 KPIs + 3 diferenciadores
5. WhatWeDoV2 — Lo que Hacemos (4 en AR / 3 en PY, sin IA)
6. InnovationV2 — IA dedicada (red neuronal SVG + code mockup syntax-highlighted)
7. PartnersMarquee — carrusel infinito de empresas (8 logos)
8. BrandsMarquee — carrusel infinito de marcas (19 logos)
9. CasesSection — 3 casos genéricos con métricas (placeholder)
10. FinalCTA — sección de cierre con CTA contacto
11. CountryFooter (vía CountryLayout)
```

IA queda solo en `InnovationV2`, no en `WhatWeDoV2`. Cliente aceptó la
repetición parcial Soluciones / Lo que Hacemos.

### 8. Blog oculto

- `/ar/blog/`, `/py/blog/`, `/ar/en/blog`, `/ar/pt/blog`, `/ar/zh/blog`,
  `/py/en/blog`, `/py/pt/blog`, `/py/zh/blog` → **eliminados** del filesystem.
  Devuelven 404 en el server.
- `Header.astro`: link Blog removido.
- `Footer.astro` (legacy, ya no se usa): link Blog removido.
- LinkedIn / Instagram: ya están como botones sociales en `CountryFooter`.

### 9. Carrusel infinito de logos

Componente `LogoMarquee.astro`:
- CSS `@keyframes cw-marquee-scroll` con `translateX(0 → -50%)`.
- Track con lista duplicada (`<ul>` x2, segunda copia con `aria-hidden`).
- `animation-play-state: paused` en `:hover`.
- `prefers-reduced-motion`: animación desactivada.
- Mask CSS para fade-out en bordes (efecto "infinito").
- Duración configurable: 32s (Partners), 45s (Brands).
- Disclaimer al pie: "Marcas y organismos propiedad de sus respectivos titulares."

Wrappers: `PartnersMarquee.astro` (8 logos clientes) +
`BrandsMarquee.astro` (19 logos marcas).

### 10. Logos reales

**Logo Comway local** (en `/public/brand/`):
- `logo-solo.webp` (1750×1750 → 53 KB)
- `logo-blanco.webp` (599×600 → 45 KB)
- `logo-azul.webp` (599×600 → 63 KB)
- `logo-slogan.webp` (2953×827 → 76 KB)
- `favicon.ico` reemplazado.
- Conversión vía `cwebp -q 90`.

**Logos descargados oficiales** (13 de 27):

Brands oficiales: MikroTik, Ubiquiti, Cisco, Huawei, ZTE, TP-Link, Cambium,
Dahua, Hikvision, QNAP, Shelly, Eaton, APC.

Clients oficiales: ZTE, Huawei, Telecom Argentina, Claro.

Ver `LOGOS_LINKS.md` con URL exacta de cada uno y los que quedan placeholder
(FiberHome, ZKTeco, GLC Tec, Control4, Fibaro, Grandstream, Jujuy Digital,
REFSA, Gob Salta, Gob Jujuy).

### 11. Diseño moderno (más allá de paleta)

Aplicado:

- **Hero**: mesh gradient animado + 3 blobs flotantes + canvas particles con
  conexiones dinámicas + grid sutil + SVG noise overlay.
- **H1 con gradient text** (cyan-to-blue), `text-balance`, letter-spacing
  negativo, peso 800.
- **CTA magnético**: `data-magnetic` + JS que hace que el botón "siga" al
  cursor sutilmente.
- **Counter animado**: stats del Hero hacen count-up de 0 al valor con easing
  cúbico, disparado por IntersectionObserver.
- **Pillars con spotlight effect**: `data-spotlight` + radial-gradient
  siguiendo cursor (CSS variable `--mx/--my` actualizada por JS).
- **Pillars 3D tilt**: `data-tilt` + perspective transform en hover.
- **Pillars shine border**: gradient border running animado (4s).
- **Cards About**: misma técnica spotlight + números 01/02/03 con
  `-webkit-text-stroke` outlined cyan (visual moderno tipo Stripe).
- **Innovation neural net**: 11 neuronas SVG con animación pulsante
  staggered (delays escalonados) + edges layer-to-layer + glow.
- **Code mockup**: bloque tipo IDE con dots window controls + sintaxis
  coloreada (purple/cyan/yellow/green) + monospace.
- **Marquee infinito**: con mask fade-out borders.
- **Microinteracciones**: focus rings cyan visible, hovers con shadow glow,
  scroll smooth.
- **Tipografía**: `text-wrap: balance` en H1/H2, `text-wrap: pretty` en
  párrafos largos, `tabular-nums` en KPIs.
- **Reduced motion**: todas las animaciones tienen fallback.

### 12. Build + Caddy

- `bun run build` ejecutado: 69 páginas, 0 errores.
- `sudo systemctl restart caddy` ejecutado.
- Verificación con `curl` confirma:
  - `/py/`: 0 menciones de "Internet Dedicado"
  - `/ar/`: 2 menciones (solo en Pillars, no en CTA principal)
  - `/py/`: muestra RUC 80129634-0, Patente 0138484, Ruta Transchaco
  - `/py/`: email `info@comway.com.py`
  - `/ar/`: email `info@comway.com.ar`
  - `/ar/blog`: 404
  - `/py/servicios/hogar`: 404
  - 4 pilares en AR, 3 en PY (15 vs 12 nodos `cw-pillar`).

## Componentes — antes vs ahora

### Componentes nuevos creados (9)

| Archivo                          | Función                                                  |
|----------------------------------|----------------------------------------------------------|
| `HeroV2.astro`                   | Hero modern con particles + magnetic CTA + counter      |
| `PillarsV2.astro`                | Pilares con spotlight + tilt + glow border (3 PY / 4 AR)|
| `AboutHomeSection.astro`         | Sobre Comway en home (KPIs + diferenciadores)           |
| `WhatWeDoV2.astro`               | Lo que Hacemos (3 PY / 4 AR, sin IA)                    |
| `InnovationV2.astro`             | IA con neural net SVG + code mockup syntax              |
| `LogoMarquee.astro`              | Carrusel infinito reusable                              |
| `PartnersMarquee.astro`          | Marquee 8 logos clientes                                |
| `BrandsMarquee.astro`            | Marquee 19 logos marcas                                 |
| `CasesSection.astro`             | Casos de uso placeholder con métricas                   |
| `FinalCTA.astro`                 | Sección de cierre con CTA contacto                      |
| `AboutSectionV2.astro`           | Página /nosotros country-aware (AR vs PY)               |

### Componentes modificados (5)

| Archivo                          | Cambio principal                                         |
|----------------------------------|----------------------------------------------------------|
| `Header.astro`                   | Sin Blog. Sin Hogar en PY. Dropdown país discreto.      |
| `CountryFooter.astro`            | Patente PY visible, social icons LinkedIn/Instagram     |
| `BusinessServices.astro`         | Filtra Internet Dedicado en PY (s3 excluido)            |
| `SeoHead.astro`                  | Geo-tags y keywords country-aware (PY: Asunción)        |
| `i18n/companies.ts`              | PY: RUC, Patente, address, email reales                 |
| `i18n/ui.ts`                     | +60 keys nuevas (redesign 2026 v2 + about.py.*)         |
| `styles/global.css`              | Reveal con stagger, focus rings, prefers-reduced-motion |

### Componentes eliminados (8)

`Hero.astro`, `LegacyHero.astro`, `WhatWeDo.astro`, `Pillars.astro`,
`Innovation.astro`, `BusinessHomeCards.astro`, `AboutSection.astro`,
`Brands.astro`, `Partners.astro`, `Footer.astro`, `Services.astro`,
`BaseLayout.astro` — reemplazados por sus contrapartes V2.

### Páginas eliminadas (10)

- `/ar/blog/index.astro`
- `/py/blog/index.astro`
- `/ar/en/blog.astro`, `/ar/pt/blog.astro`, `/ar/zh/blog.astro`
- `/py/en/blog.astro`, `/py/pt/blog.astro`, `/py/zh/blog.astro`
- `/py/servicios/hogar.astro`
- `/py/en/services/home.astro`, `/py/pt/servicos/residencial.astro`,
  `/py/zh/services/home.astro`

## Páginas finales por país

### AR (Argentina)
- 1 home (`/ar/`)
- 4 home variantes idioma (`/ar/en/`, `/ar/pt/`, `/ar/zh/` — el zh blog ya no
  existe pero el index sí)
- 1 contacto + variantes lang
- 1 nosotros + variantes lang
- 1 servicios/empresas + variantes lang
- 1 servicios/hogar + variantes lang (AR sí vende residencial)
- 9 documentos legales (`/ar/legal/{terminos, privacidad, cookies, contrato,
  aviso-legal, baja, reclamos, sla, aup}` + bot-justo, aviso-formularios,
  banner-cookies, footer-links)

### PY (Paraguay)
- 1 home (`/py/`)
- 3 home variantes idioma
- 1 contacto + variantes lang
- 1 nosotros + variantes lang
- 1 servicios/empresas (10 servicios, sin Internet Dedicado) + variantes lang
- **NO existe** servicios/hogar
- 7 documentos legales (`/py/legal/{terminos, privacidad, cookies, aviso-legal,
  baja, reclamos, aup}`) + bot-justo, aviso-formularios, banner-cookies,
  footer-links. **NO existen** contrato ni sla.

## Verificación de invariantes

| Restricción                                              | Estado |
|----------------------------------------------------------|--------|
| PY 0 menciones de Internet/ISP/contrato/SLA              | OK     |
| PY usa `info@comway.com.py`, AR usa `info@comway.com.ar` | OK     |
| AR /nosotros sin Chile/Paraguay (excepto disclaimer)     | OK     |
| PY /nosotros con redacción genérica sin nombres países   | OK     |
| Hero genérico sin Internet Dedicado en CTA               | OK     |
| Carrusel infinito de logos (no grid)                     | OK     |
| Selector países discreto (no protagónico)                | OK     |
| Blog oculto del header, footer y server (404)            | OK     |
| Datos PY reales (RUC, Patente, Ruta Transchaco)          | OK     |
| Build sin errores TS                                     | OK     |
| 13 logos oficiales descargados                           | OK     |
| `LOGOS_LINKS.md` con URLs y estado de cada logo          | OK     |

## Placeholders pendientes (lo que el cliente puede mejorar)

1. **10 logos placeholder** (ver `LOGOS_LINKS.md`):
   FiberHome, ZKTeco, GLC Tec, Control4, Fibaro, Grandstream, Jujuy Digital,
   REFSA, Gobierno de Salta, Gobierno de Jujuy.
2. **Casos de uso reales**: `CasesSection.astro` tiene 3 casos genéricos.
   Cuando se autoricen casos reales con consentimiento del cliente, reemplazar.
3. **Teléfono PY**: actualmente comparte el de AR (`+54 9 387 605 0860`).
   Cuando Comway PY tenga número local, actualizar `companies.ts.py.phone`.
4. **Nº Licencia ENACOM** (AR) y datos de regulación PY: aún placeholders.
5. **Imagen "equipo-tecnico-campo.webp"** en `/nosotros`: usa la misma para
   AR y PY. Recomendable foto distinta para PY si está autorizada.
