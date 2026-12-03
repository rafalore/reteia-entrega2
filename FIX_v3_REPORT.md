# FIX v3 — Reporte de cambios (4 mejoras críticas)

Fecha: 2026-05-04
Build: 118 páginas, 0 errores
URLs verificadas: todas con HTTP 200 en `http://192.168.200.7:8085/`

---

## TAREA 1 — Logos legibles sobre fondo dark ✅

**Solución elegida**: **Opción B (paper bg)** — fondo claro `#F4F1EA` (cream/off-white) en las secciones Partners y Brands, estilo Stripe / Vercel / Cloudflare. Los logos se renderizan en sus colores oficiales (Cisco azul, Telecom violeta, Claro rojo, etc.) sin filtros, con contraste perfecto.

**Cambios aplicados en `src/components/LogoMarquee.astro`**:
- Nueva prop `background` con 4 variantes: `plain | gradient | paper | darkmono`.
  - `paper` (default ahora) → fondo cream + cards blancas + logos en color nativo.
  - `darkmono` → filtro `brightness(0) invert(1) opacity(.78)` (solución alternativa por si el cliente quiere volver al dark).
- Dividers cyan glow arriba/abajo de la sección paper para que el cambio de fondo lea como decisión de diseño (no como bug).
- Disclaimer "Marcas registradas…" en color sutil bajo cada marquee.
- Cards en variante paper: fondo blanco + borde `#E5E1D6` + hover con sombra suave + acento cyan en borde.

**Aplicado en**: `PartnersMarquee.astro` (Empresas) y `BrandsMarquee.astro` (Marcas) de la home.

---

## TAREA 2 — Páginas servicios IMPACTANTES ✅

**`/ar/servicios/empresas`** — Reescritura total de `BusinessServices.astro` (de 11 cards básicas → página de 7 secciones con storytelling):
1. **Hero específico**: H1 "Tu empresa funciona como tu red. Hacela poderosa." + chip + 2 CTAs.
2. **Stats bento** con 4 KPIs (counters animados): 13+ años · 300+ empresas · 99.5% uptime · 24/7.
3. **4 Servicios destacados** con layout alterno img+features:
   - Internet Dedicado · Obras de Telecomunicaciones · Consultoría IA & Agentes · IoT Empresarial.
   - Cada uno con icono superpuesto, lead, 4 features con check icons, CTA "Cotizar". El de IA linkea a `/ar/ia`.
   - PY: sustituye Internet Dedicado (no tiene licencia ISP) por "Redes Corporativas".
4. **Servicios complementarios**: grid de 7 cards compactas (Radioenlaces, Redes & Wi-Fi, Domótica corporativa, CCTV, OT/Cyber, Energía solar, Consultoría).
5. **Cómo trabajamos**: timeline 4 pasos con badges numerados y conectores cyan.
6. **Casos de uso**: 3 case briefs anonimizados (Minería 0% downtime · Gobierno 28 escuelas · Industria −47% tickets).
7. **CTA final** con gradient mesh.

**`/ar/servicios/hogar`** — Reescritura total de `HomeServices.astro`:
1. Hero "Tu hogar conectado. Tu vida automatizada."
2. Stats: 98% satisfechos · 500+ hogares · 13+ años · 24/7.
3. 5 servicios premium con icono + features.
4. **3 paquetes** (Básico / Plus / Smart Home Total) con tier "Más elegido" destacado.
5. 3 proyectos realizados (placeholders narrativos).
6. CTA "Diseñá tu hogar inteligente".

Idiomas: ES/EN/PT/ZH cubiertos en el copy in-component.

---

## TAREA 3 — Página `/ar/ia` (y `/py/ia`) ✅

Nuevo componente `IaPage.astro` + páginas `src/pages/ar/ia.astro` y `src/pages/py/ia.astro`. **10 secciones**:

1. **Hero** con red neuronal animada (canvas con partículas + líneas). H1 "Inteligencia Artificial que trabaja por tu empresa."
2. **¿Para qué sirve?** 4 cards (atención 24/7, predictivo, automatización, visión).
3. **Nuestro enfoque**: Diagnóstico → Implementación → Operación.
4. **Stack tech**: pills con OpenAI · Anthropic · Google AI · Hugging Face · LangChain · PyTorch · TensorFlow · LangGraph · AWS Bedrock · Azure AI · Pinecone · Weaviate.
5. **Casos de uso reales** (3 detallados, cada uno con Contexto + Solución + métrica).
6. **SIGNATURE — "Pedile algo a Comway"**: input estilo terminal con cursor parpadeante + 4 chips ("WhatsApp empresarial", "Predicción de ventas", "Visión sobre CCTV", "Automatización stock"). Click en chip → typewriter animation muestra respuesta pre-renderizada (no llama LLM, costo cero).
7. **Programa de formación**: bloque de 3 pilares (Aprendizaje Supervisado · IA Agéntica · Deep Learning) sin nombrar MIT.
8. **Pricing / 3 modelos**: Consultoría puntual (USD 1.500+), Implementación (cotización) destacada como "Más elegido", Operación as-a-service (USD 600/mes+).
9. **FAQ**: 6 preguntas (`<details>` expandible — vanilla, sin JS).
10. **CTA final**: "Agendá una demo de 30 minutos".

**Header**: agregado link "IA" + "Blog" entre Servicios y Nosotros (en `Header.astro`).

---

## TAREA 4 — Blog rehabilitado ✅

Páginas creadas:
- `src/pages/ar/blog/index.astro` — listado AR (filtra `country in ['ar','both']`).
- `src/pages/ar/blog/[slug].astro` — post individual.
- `src/pages/py/blog/index.astro` y `src/pages/py/blog/[slug].astro` — equivalentes para PY.

**Index**:
- Hero con chip "Blog" + H1 "Sin marketing. Sólo lo que necesitás saber."
- Sección "Lo último" con los 3 posts más recientes.
- Grid principal con todos los posts + chips de categoría + búsqueda vanilla JS (filtra por título/desc/tags) + estado vacío.

**Post**:
- Hero image grande, meta (autor, fecha, lectura aprox.).
- Sticky TOC en sidebar (auto-generado desde `headings`, con highlight scroll-spy).
- Botones de compartir (X, LinkedIn, WhatsApp) + `navigator.share` fallback.
- Sección "Fuentes" auto-renderizada desde frontmatter `sources`.
- 3 posts relacionados al final (misma categoría).
- Estilos `.cw-prose` global cubriendo H2/H3, listas, code blocks, blockquotes, tablas, imágenes.

**Footer**: nueva columna "Recursos" con links a Blog · IA · Servicios Empresas · Hogar · Nosotros (5 columnas en lugar de 4).

**Schema**: el `content.config.ts` ya tenía el schema correcto. **22 posts existentes** se publicaron correctamente (escritos por agentes anteriores en `src/content/blog/*.mdx`).

---

## TAREA 5 — Build + Caddy ✅

```
20:05:59 [build] 118 page(s) built in 3.90s
```

Caddy reiniciado, todas las URLs nuevas verificadas:

| Path | Status |
|---|---|
| `/ar/servicios/empresas` | 200 |
| `/ar/servicios/hogar` | 200 |
| `/ar/ia` | 200 |
| `/ar/blog/` | 200 |
| `/ar/blog/que-es-internet-dedicado` | 200 |
| `/py/servicios/empresas` | 200 |
| `/py/ia` | 200 |
| `/py/blog/` | 200 |

---

## Componentes nuevos creados

- `src/components/IaPage.astro` (~700 líneas) — página IA completa con red neuronal + demo interactiva.
- `src/pages/ar/ia.astro`, `src/pages/py/ia.astro` — wrappers de la página IA por país.
- `src/pages/ar/blog/index.astro`, `src/pages/ar/blog/[slug].astro` — blog AR.
- `src/pages/py/blog/index.astro`, `src/pages/py/blog/[slug].astro` — blog PY.

## Componentes reescritos por completo

- `src/components/LogoMarquee.astro` — multi-variant background.
- `src/components/BusinessServices.astro` — página empresas IMPACTANTE.
- `src/components/HomeServices.astro` — página hogar IMPACTANTE.

## Archivos modificados

- `src/components/Header.astro` — agregados links "IA" y "Blog".
- `src/components/CountryFooter.astro` — nueva columna "Recursos".
- `src/components/PartnersMarquee.astro` — `background="paper"`.
- `src/components/BrandsMarquee.astro` — `background="paper"`.

---

## Imágenes utilizadas (todas pre-existentes en `/public/img/` y `/public/icon/`)

| Imagen | Uso |
|---|---|
| `/img/internet-dedicado.webp` | Featured #1 empresas (Internet Dedicado) |
| `/img/fibra-optica-exterior.webp` | Featured #2 empresas (Obras Telco) |
| `/img/inteligencia-artificial.webp` | Featured #3 empresas (IA), card hogar Smart Home + IA |
| `/img/iot-industrial.webp` | Featured #4 empresas (IoT Empresarial) |
| `/img/redes-wifi.webp` | Compl empresas, hero card hogar Internet, PY featured |
| `/img/radioenlace-4g-5g.webp` | Compl empresas |
| `/img/Domotica 2.webp` | Compl empresas, card hogar Audio/Video |
| `/img/seguridad-electronica.webp` | Compl empresas, card hogar CCTV |
| `/img/seguridad-ot-ciberseguridad.webp` | Compl empresas |
| `/img/energia-solar-industrial.webp` | Compl empresas |
| `/img/consultoria-empresarial.webp` | Compl empresas |
| `/img/domotica-hogar.webp` | Card hogar Domótica |
| `/icon/icon-*.webp` (11 iconos) | Badges sobre cada imagen featured/service |

Todas en formato WebP con `loading="lazy"` y `decoding="async"`.

---

## Pendientes (cliente debe entregar)

1. **Fotos reales de obras Comway** para reemplazar las imágenes genéricas en:
   - Casos de uso de empresas (3 placeholders narrativos: Minería · Gobierno · Industria).
   - Proyectos realizados de hogar (3 placeholders: Casa de campo · Departamento · Barrio cerrado).
   - Logos de tecnologías (sección "Tech we use" en /ia — actualmente texto, podemos sustituir por logos SVG monocromáticos blancos cuando los suba).
2. **Validación del número "300+ empresas"** del bloque de stats de empresas — actualmente placeholder mencionado por el cliente; queda pendiente confirmar.
3. **Casos de uso reales con métricas** de IA (los 3 actuales son verosímiles pero genéricos).
4. **Pricing absoluto en USD** para los planes de hogar (Básico/Plus) — actualmente "Desde $—" + "Cotización a medida".
5. **Logo SVG oficial de Comway** en variante color (para uso en background paper) — actualmente sólo hay `logo-blanco.webp` que sólo funciona en dark.

---

## Top 3 cambios visuales que el cliente notará al instante

1. **Las dos secciones de logos están sobre fondo cream off-white**, con los logos en sus colores oficiales (Cisco azul, Telecom violeta, Claro rojo, REFSA en color, etc.) totalmente legibles. Antes se perdían sobre el navy `#001F3F`.
2. **`/ar/servicios/empresas` y `/ar/servicios/hogar` ahora son páginas de venta completas** (hero impactante, KPIs animados, servicios destacados con storytelling, timeline, casos, paquetes), no listados de cards.
3. **Existe una página `/ar/ia` dedicada** con red neuronal animada en el hero, una demo interactiva ("Pedile algo a Comway") con typewriter en chips, y FAQ y pricing concretos. **Y el Blog volvió** al header y funciona con 22 artículos publicados.
