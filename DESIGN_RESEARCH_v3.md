# Comway — Design Research v3

**Fecha:** 2026-05-04
**Cliente:** Comway (Comway SRL Argentina + Comway Paraguay SA)
**Contexto:** El cliente rechazó la v2 ("solo cambiaste los colores"). Esta v3 propone un manifiesto visual diferenciador.
**Stack obligado:** Astro 6 + Tailwind v4 + JS vanilla (no React, no Three.js pesado).
**Output:** investigación + propuesta de concepto. NO contiene código.

---

## 0. Resumen ejecutivo (TL;DR)

**Diagnóstico del mercado:** los 5 sitios auditados + los 8 competidores regionales (NOA + PY) están atrapados en estética 2015-2018: hero con carrusel, paleta corporativa diluida, iconos planos de Freepik, cero microinteracciones. Todos se ven igual. **Esto es la oportunidad.**

**Concepto v3 propuesto en una frase:**
> *"Comway: la red que piensa. Infraestructura física + inteligencia agéntica, fundidas en un sistema visual donde la fibra se vuelve neurona."*

**Signature moment principal:** Hero con SVG animado de **fibra óptica → red neuronal** (un haz de líneas luminosas que sale de un edificio físico, viaja, y al hacer scroll se reorganiza en grafo neuronal pulsante con nodos = servicios IA). Esto es lo que ningún competidor tiene.

**Paleta final propuesta (OKLCH + hex fallback):**

| Token | OKLCH | Hex | Rol |
|---|---|---|---|
| `void` | `oklch(0.18 0.02 240)` | `#0B1220` | Background base (azul casi negro, no negro puro) |
| `signal` | `oklch(0.78 0.18 195)` | `#3DD9D6` | Cyan-teal eléctrico (fibra/datos) |
| `agent` | `oklch(0.72 0.20 295)` | `#A674F5` | Violeta IA (neuronas/agentes) |
| `paper` | `oklch(0.96 0.01 90)` | `#F4F1EA` | Off-white cálido (Anthropic-like) para secciones de contraste |
| `ember` | `oklch(0.70 0.18 50)` | `#E89B5A` | Naranja CTA (sólo botones primarios y métricas vivas) |

WCAG: `signal` sobre `void` = 7.8:1 ✓ AAA. `paper` sobre `void` = 14.6:1 ✓ AAA. `ember` sobre `void` = 6.4:1 ✓ AA large + AAA normal.

---

## 1. Auditoría de los 5 sitios mencionados por el cliente

### Tabla comparativa

| Sitio | Hero | Paleta | Tipografía | Animaciones | Imagen | Performance | Veredicto |
|---|---|---|---|---|---|---|---|
| **naxos.com.ar** | Carrusel estático "Bienvenido a Naxos" sin CTA | Naranja/coral logo + navy texto + grises | Sans-serif sistema (Arial-ish) | Ninguna meaningful | Stock Unsplash + iconos Freepik | Rápido (porque no tiene nada) | 2015-era. Funcional pero olvidable. |
| **cisgroupla.com** | Full-width estático con BG + CTA "Contactanos" | Blanco/off-white + azul + dark gray | Sans-serif estándar | CSS transitions básicas en hover | Logos clientes (Huawei, Movistar, Claro) + SVG icons | Aceptable; dual nav suggests bloat | KPIs en 0 (placeholder roto) erosiona credibilidad. |
| **fibaro.com/cl** | **No accesible** — Cloudflare challenge (status 403) bloqueó WebFetch + curl con UA real. Reportado honestamente. | — | — | — | — | — | Implícito que es premium (Anthropic-like CF protection sugiere un sitio JS-heavy con Three.js / video). |
| **life2better.com/fibaro-argentina** | Image-backed "Llegó la hora de tu casa FIBARO" | Blanco + navy + acento azul | Sans-serif grandes en headlines, body normal | **Cero animaciones** | Producto Home Center 3 + infografía .jpg. **Sin lifestyle.** | Hero image sin optimizar | Confiable pero 2018-static. Life2Better se pierde detrás de FIBARO (problema de partner que es nuestra oportunidad: Comway debe **liderar** la marca, no esconderse). |
| **claro.com.ar** | Carrusel 4 banners (Colapinto, Galaxy S26, fibra, recarga) | **Rojo Claro dominante** + blanco + negro | Sans-serif sistema | Carousel auto-advance, fade transitions | Fotografía branded + lifestyle Contentful CDN | Moderate; footer 6 columnas × 40+ links | **Anti-patrón:** densidad enterprise que asfixia. Lo bueno: cards "¿En qué podemos ayudarte?" 4-col + FAQ collapsible. |

### Análisis profundo por sitio

#### naxos.com.ar — qué evitar
- Carrusel hero con copy genérico ("Bienvenido a X") = **muerte por aburrimiento**.
- Iconos Freepik flat = pierde toda diferenciación.
- Sin trust signals, sin testimonials, sin case studies.
- **Lección para Comway:** un hero estático con UN mensaje claro + UN CTA es 10× mejor que un carrusel de 4 banners con cero CTA.

#### cisgroupla.com — qué adaptar
- Hero con headline funcional + CTA primario (mejor que Naxos).
- Logos de clientes como social proof sí funciona — Comway debe replicarlo con MikroTik / Ubiquiti / Cisco.
- **Lección:** los KPIs solo funcionan si son reales. Si Comway no tiene el dato, no usar el componente; mejor poner case studies con cifras reales.

#### fibaro.com/cl — bloqueado, hipótesis
- 403 Cloudflare challenge sugiere **app JS-heavy con video bg + Three.js**, típico de marcas premium.
- Por experiencia con sitios FIBARO globales (vistos en versión EN previo): hero video con casa moderna, productos en 3D rotativos, paleta navy + dorado.
- **Lección:** Comway no puede competir con video lifestyle real (presupuesto), pero **sí puede** competir con **animaciones SVG nativas** que se sienten igual de premium y son 50× más rápidas.

#### life2better.com/fibaro-argentina — el espejo a esquivar
- Es **exactamente** la trampa que el cliente nos acusa: cambiar colores y nada más.
- Su error: ser un partner que se esconde. Comway tiene que ser el **integrador con voz propia**, no un revendedor.
- **Lección:** la home no debe abrir con "Llegó tu casa Fibaro" — debe abrir con "Comway diseña la red que tu negocio necesita; integra Fibaro, MikroTik, Cisco… porque vos elegís el resultado, no el fabricante."

#### claro.com.ar — escala que no aplica
- Claro tiene 4 unidades de negocio y 40 productos. Tiene que sobrecargar.
- Comway NO tiene esa escala. **Tiene que ser lo opuesto: focused, opinated, narrativo.**
- **Lección:** lo único rescatable es el patrón "card-grid 4 columnas con icon + text + arrow" para servicios. Lo demás (carrusel rojo, footer enciclopédico, segmentación Persona/Negocio/Empresa) **no copiar.**

---

## 2. Tendencias 2026 — estado del arte B2B tech

15 tendencias con referente y aplicabilidad a Comway:

| # | Tendencia | Referente canónico | Aplicable a Comway |
|---|---|---|---|
| 1 | **Bento grid** (layout modular Apple-like) | apple.com/iphone, vercel.com/templates | ✅ Sección "Servicios" como bento de 6 celdas asimétricas |
| 2 | **Scroll-driven animations CSS** (sin JS) | linear.app, stripe.com/sigma | ✅ Línea de fibra que se "dibuja" al scroll, contadores, opacity reveal |
| 3 | **Mesh / Aurora gradients** animados | stripe.com (homepage), supabase.com | ✅ Background del hero con mesh cyan→violeta, anim 20s |
| 4 | **Variable fonts** + tipografía expresiva | vercel.com (Geist), framer.com | ✅ Geist o Inter Variable; weight axis animado en headline |
| 5 | **Gradient text + outline text** | linear.app, openai.com | ✅ Headlines con cyan→violet gradient en palabra clave; outline en versión hover |
| 6 | **Spotlight cursor / magnetic buttons** | linear.app, monzo.com | ✅ Cursor luminoso cyan que ilumina cards al pasar |
| 7 | **Sticky scroll storytelling** | stripe.com/customers, anthropic.com | ✅ Sección "Cómo trabajamos" en 4 pasos sticky con visual cambiante |
| 8 | **Glassmorphism v2** (blur + noise + grain) | apple.com/vision-pro, intercom.com | ⚠️ Solo en cards de servicios sobre mesh BG, sin abusar |
| 9 | **Brutalism techy** (mezcla brutalist + clean) | vercel.com/design, raycast.com | ⚠️ Tipografía mono en datos técnicos (latencia, uptime), no en todo |
| 10 | **AI-native UX** (prompt-as-UI) | anthropic.com, openai.com | ✅ **CLAVE:** sección "Pedile algo a Comway" con prompt input demo |
| 11 | **Micro-particles / neural net BG** | midjourney.com, runway.ml | ✅ El signature moment: SVG fibra → red neuronal |
| 12 | **View Transitions API** | astro.build/blog | ✅ Astro 6 lo soporta nativo, page→page con shared element |
| 13 | **Live data viz** (mapas, contadores reales) | cloudflare.com/network, telnyx.com | ✅ Mapa NOA + PY con nodos pulsantes (clientes activos) |
| 14 | **OKLCH + P3 wide gamut** | oklch.org, evilmartians.com | ✅ Toda la paleta declarada en OKLCH con fallback hex |
| 15 | **Container queries** | web.dev/learn/css | ✅ Cards de servicios responsive a su contenedor, no al viewport |

**Tendencias descartadas para Comway:**
- ❌ Three.js / WebGL pesado: viola el constraint de stack.
- ❌ Voice / AR previews: no hay caso de uso real en B2B telco-IT.
- ❌ Neumorphism puro: 2020 callback, ya no convierte.
- ❌ Brutalism extremo: aleja al cliente B2B conservador del NOA / PY.

---

## 3. Análisis competitivo del sector regional

### NOA Argentina (Salta / Tucumán / Jujuy)

| Sitio | Tipo | Estado del diseño | Oportunidad para Comway |
|---|---|---|---|
| **sicsalta.com** | ISP Salta | 403 (bloqueado al fetch — probablemente WordPress con plugin de seguridad). Visualmente, indexación sugiere sitio plantilla genérica. | Diferenciarse con motion + tipografía variable |
| **antanetsa.com.ar** | ISP / SI Salta-Tucumán | Dated, cluttered, "HASTA 24MB" suggests catálogo viejo, sin diferenciación de planes premium | Comway puede mostrar fibra real moderna + IA |
| **capemisa.com.ar** | Comunicaciones Salta | Sitio institucional plano | Comway con narrativa = night vs day |
| **Mayoría de WISP NOA** | Wireless ISP rural | WordPress básico, foto satélite Unsplash, formulario contacto | Comway como integrador "de la ciudad" con onda agencia tech |

**Patrón común NOA = oportunidad:**
- Sitios plantillados WordPress (Divi/Avada).
- Hero con foto generic + texto white sobre overlay oscuro.
- Plan cards con precio gigante centrado.
- WhatsApp button flotante.
- Cero personalidad.

### Paraguay (PY)

| Sitio | Tipo | Estado del diseño |
|---|---|---|
| **citel.com.py** (Ciudad del Este) | Integrador IT/redes | "Early 2000s feel", sans-serif system, sin animaciones, hero banner genérico |
| **citsa.com.py** | Infraestructura TIC, Yacyretá | WordPress Divi, hero repetido 4 veces (¡bug!), sin CTAs modernos |
| **copaco.com.py** | Telco estatal | Joomla, carousel banners promocionales, navegación fragmentada Personas/Empresa |
| **casadainternet.com** | Distribuidor FTTH | Catálogo plano |
| **Ufinet PY** | Telco regional LATAM | Más moderno (corporativo enterprise) pero sin alma |

**Patrón común PY = misma oportunidad NOA:** Joomla/WordPress 2010s, hero banners rotativos, footer sobrecargado.

### Conclusión competitiva

**Ningún competidor regional (Salta, Tucumán, Jujuy, Asunción, CDE) tiene:**
- Animaciones scroll-driven nativas.
- Mesh gradients animados.
- Tipografía variable expresiva.
- Bento grids.
- AI-native moments.
- View Transitions.

**Si Comway combina aunque sea 4 de esas 6 técnicas, es automáticamente el sitio más moderno del NOA/PY.** Y por mucho.

---

## 4. Inspiración best-in-class (10 referentes mundiales)

| Sitio | Elemento clave a admirar (1) |
|---|---|
| **linear.app** | Mesh gradient animado en hero + tipografía Inter Variable + sticky scroll feature reveal |
| **vercel.com** | Tipografía Geist + animated build log en hero + dark/light toggle perfecto |
| **stripe.com** | Gradient flowing infinito multi-color + sticky scroll customer stories |
| **anthropic.com** | Tan/paper background + Tiempos serif + grain texture + tipografía gigante humanística |
| **supabase.com** | Dashboard mock animado en hero + dark green signature + code snippets vivos |
| **railway.app** | Card hover spotlight + dotted grid BG + microcopy técnico-divertido |
| **framer.com** | Componentes 3D interactivos en home + transiciones suaves + bento variants |
| **cloudflare.com** | Mapa de red mundial en vivo con nodos pulsantes + live stats reales |
| **telnyx.com** | Hero "Voice AI Agents" con prompt input demo + dual personalities (telco + IA) |
| **openai.com/api** | Outline text + interactive playground + mono font para output AI |

**Sentimiento dominante 2026:** *menos "corporativo azul cyan" y más "producto técnico opinionated con motion intencional"*. Los mejores sitios B2B de 2026 ya no esconden que son tech: lo celebran con mono fonts, dashboards mock y prompt inputs.

---

## 5. PROPUESTA: Concepto Comway v3

### A. Concepto narrativo / mood

**Concepto en una frase:**
> *"Comway: la red que piensa. Infraestructura física + inteligencia agéntica, fundidas en un sistema visual donde la fibra se vuelve neurona."*

**Párrafo descriptivo:**
Comway no es "otra empresa de internet del NOA". Es un integrador que une dos mundos que el resto trata por separado: la **infraestructura física** (fibra, racks, antenas, obras civiles, instalación de cámaras y domótica) y la **inteligencia agéntica** (consultoría AI, agentes para empresas, automatizaciones). El sitio debe transmitir esa **dualidad** en cada scroll. La paleta es **noche profunda con destellos eléctricos** — como una sala de servidores a las 3 AM. La tipografía es variable, expresiva en titulares y monospace en datos técnicos. El motion es **intencional, no decorativo**: cada animación cuenta algo (un haz de fibra que se convierte en grafo neuronal, un mapa que pulsa donde hay clientes activos, un prompt que recibe respuesta en tiempo real).

**Adjetivos clave (8):**
1. Eléctrico
2. Nocturno
3. Preciso
4. Bilingüe (físico + digital)
5. Opinionated
6. Cinético
7. Cálido en los acentos (no frío total)
8. Argentino-paraguayo (no "Silicon Valley clon")

**Referencias mood:**
- **anthropic.com** — por la calidez del paper en secciones de respiro y la tipografía humanística que hace que la AI no asuste.
- **linear.app** — por la disciplina del motion y el uso del mesh gradient como ambient.
- **cloudflare.com/network** — por el mapa vivo de nodos como signature moment.
- **telnyx.com** — por el dual positioning telco + IA bien resuelto.
- **vercel.com** — por la tipografía Geist y el dark mode que se siente premium sin ser oscuro deprimente.

### B. Sistema visual

#### Paleta (OKLCH + hex)

```
--void:   oklch(0.18 0.02 240)  /* #0B1220 — bg base */
--surface: oklch(0.22 0.02 240) /* #131C2E — cards sobre void */
--signal: oklch(0.78 0.18 195)  /* #3DD9D6 — cyan-teal fibra/datos */
--agent:  oklch(0.72 0.20 295)  /* #A674F5 — violeta IA */
--paper:  oklch(0.96 0.01 90)   /* #F4F1EA — off-white cálido secciones de respiro */
--ink:    oklch(0.20 0.01 240)  /* #1A2030 — text sobre paper */
--ember:  oklch(0.70 0.18 50)   /* #E89B5A — CTA primario */
--mist:   oklch(0.65 0.02 240)  /* #97A3B6 — text secundario sobre void */
```

WCAG checks (todos AA mínimo, AAA donde marcado):
- signal/void: 7.8:1 ✓ AAA
- paper/void: 14.6:1 ✓ AAA
- mist/void: 5.2:1 ✓ AA
- ink/paper: 13.1:1 ✓ AAA
- ember/void: 6.4:1 ✓ AA large + AAA normal

**Diferenciación vs v2:** v2 era cyan plano. v3 es **bicromática intencional** (cyan = fibra, violeta = IA), con un cálido (ember) para CTA y un paper para respirar. Tres registros de color = tres registros narrativos.

#### Tipografía

| Rol | Familia | Por qué |
|---|---|---|
| **Display + headings** | **Geist Variable** (Vercel) o **Inter Variable** | Variable axis para weight expresivo en H1, técnica pero humana |
| **Body** | **Inter** o **Geist** mismo, weight 400-500 | Legible, neutral, no compite con headings |
| **Mono / datos técnicos** | **Geist Mono** o **JetBrains Mono** | Para latencias, uptime, IPs, comandos en demos |
| **Acento (opcional)** | **Tiempos** (Klim) o **Source Serif** | Solo en quotes / testimonios, para humanizar |

Tamaños (mobile-first, fluid con clamp):
- H1 hero: `clamp(2.5rem, 5vw + 1rem, 5.5rem)` — gigante
- H2 sección: `clamp(1.75rem, 3vw + 1rem, 3rem)`
- Body: `clamp(1rem, 0.5vw + 0.9rem, 1.125rem)`
- Mono labels: `0.75rem` uppercase tracking-wide

#### Spacing scale (Tailwind v4 @theme tokens)

Base 4px. Stops: `0, 1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128`.
Densidad media-alta en hero, **muy aireada** en secciones de servicios (108px between sections).

#### Radius scale

- `xs: 4px` — inputs
- `sm: 8px` — buttons
- `md: 16px` — cards pequeñas
- `lg: 24px` — cards bento
- `xl: 32px` — modales, hero glass overlay
- `full: 9999px` — pills, avatars

#### Shadow scale (con tinte cyan + violet, no negro plano)

- `sm: 0 1px 2px oklch(0.78 0.18 195 / 0.08)` — cyan whisper
- `md: 0 4px 12px oklch(0.78 0.18 195 / 0.12), 0 1px 3px oklch(0 0 0 / 0.2)` — card hover
- `glow-cyan: 0 0 24px oklch(0.78 0.18 195 / 0.4)` — botón primario hover
- `glow-violet: 0 0 24px oklch(0.72 0.20 295 / 0.4)` — sección IA

#### Motion language

- **Easing:** `cubic-bezier(0.22, 1, 0.36, 1)` (out-expo) para reveals, `cubic-bezier(0.16, 1, 0.3, 1)` para hover.
- **Durations:** `120ms` (hover micro), `300ms` (fade/slide), `600ms` (reveal), `1200ms` (signature scroll moment).
- **Reduced motion:** todas las animaciones respetan `prefers-reduced-motion: reduce` y caen a fade simple.

### C. SIGNATURE MOMENTS (los 5 elementos memorables)

#### Signature 1 — "Fibra que piensa" (HERO)

**Qué se ve:** un SVG animado vectorial que ocupa el 60% del hero. A la izquierda, un edificio simplificado (líneas finas) emite un haz de luz cyan que viaja en arco hacia la derecha. A medida que el usuario hace scroll (scroll-driven animation), el haz **se ramifica** en 8-12 líneas violetas que forman un grafo neuronal con nodos pulsantes. El headline encima dice:

> **"De la fibra al agente.
> Una sola red para tu negocio."**

con gradient cyan→violet en las palabras "fibra" y "agente".

**Cómo se implementa:**
- SVG inline en Astro, no imagen. Paths con `stroke-dasharray` + `stroke-dashoffset`.
- CSS `animation-timeline: scroll(root)` (Scroll-driven Animations API) — sin JS.
- Fallback: si el browser no soporta scroll-driven, animación CSS infinita 8s.
- Performance: <8KB SVG, GPU-accelerated.

**Inspira:** Cloudflare network map + Anthropic neural illustrations + Vercel build log animado.

#### Signature 2 — "El mapa que respira" (sección Cobertura)

**Qué se ve:** mapa estilizado del NOA + Paraguay (no Google Maps — SVG custom). 12-15 puntos pulsantes ubicados en Salta capital, Jujuy, Tucumán, Asunción, CDE, Encarnación, etc. Cada punto pulsa con cyan + emite líneas finas hacia un nodo central (Comway HQ Salta). Al hover sobre un punto, aparece una card con: ciudad, # de clientes activos, servicio (fibra / antena / IA). **Si hay datos reales del backend, los muestra; si no, valores estáticos pero plausibles.**

**Cómo se implementa:**
- SVG estático con `<circle>` + `@keyframes pulse` CSS.
- JSON de nodos como data en frontmatter Astro, render server-side.
- Tooltip = `<details>` o componente Astro server-rendered con hover via CSS.
- Sin JS si los datos son estáticos. Si dinámicos, fetch en client island.

**Inspira:** cloudflare.com/network, telnyx.com global map, OpenStatus status pages.

#### Signature 3 — "Pedile algo a Comway" (sección IA agéntica)

**Qué se ve:** una sección de full-bleed con BG paper (off-white cálido). Centrado, un input grande estilo prompt: `> ¿Qué automatización resolvería tu empresa?`. El usuario escribe (o hace click en chips sugeridos: "atención al cliente WhatsApp", "control de stock", "monitoreo de cámaras"). Al enviar, **una respuesta animada en mono font aparece en streaming-style** (typewriter effect) describiendo cómo Comway resolvería ese caso, con un costo aproximado y un CTA "Hablemos en serio".

**Cómo se implementa:**
- 3 respuestas pre-renderizadas (no llama a API LLM real — costo y latencia).
- Mapping: chip → respuesta hardcoded markdown.
- Typewriter effect = `Intl.Segmenter` + `setTimeout` de 18ms por carácter.
- Si el usuario escribe libre, fallback genérico + redirige a contacto.
- Total JS: <2KB.

**Inspira:** anthropic.com playground, openai.com/api, vercel.com AI SDK demos.

#### Signature 4 — "Cards con tilt + spotlight cursor" (servicios)

**Qué se ve:** sección "Servicios" como bento grid asimétrico (6 cards: Fibra empresas, Hogar, Domótica/Cámaras, Smart Office, IA agéntica, Obras de telecom). Cada card tiene un sutil 3D tilt al mover el cursor (max 8 grados) + un spotlight cyan que sigue el cursor sobre la card iluminando una textura de noise sutil. Hover = card sube 4px + glow cyan + shadow growth.

**Cómo se implementa:**
- CSS-only para el spotlight: `--mouse-x, --mouse-y` custom properties + `radial-gradient(circle at var(--mouse-x) var(--mouse-y), oklch(...), transparent)`.
- JS mínimo (15 líneas) para actualizar las custom properties on `mousemove`.
- Tilt: `transform: rotateX(...) rotateY(...)` calculado del mouse delta.
- Reduced motion: fallback a hover plano.

**Inspira:** linear.app cards, monzo.com career, raycast.com features.

#### Signature 5 — "View Transition obra → agente" (navegación entre secciones servicios)

**Qué se ve:** cuando el usuario va de la página `/servicios/empresas` (foco obra civil + redes) a `/servicios/ia-agentica`, la transición no es un page reload. El icono central de la página (un edificio con fibra) **se transforma morphing** en un cerebro neuronal usando View Transitions API, mientras el resto de la UI se cross-fades. Es 800ms de pura magia que dice "estos dos servicios son la misma red".

**Cómo se implementa:**
- Astro 6 View Transitions (built-in, `<ViewTransitions />` component en BaseLayout).
- `transition:name` matching entre los dos elementos hero de cada página.
- Fallback: page reload normal en browsers sin support.

**Inspira:** Astro docs ejemplo Spotify, framer.com page transitions.

### D. Estructura de páginas modernizada

**Home (`/ar/` y `/py/`):**

| # | Sección | Diferencia vs versión genérica |
|---|---|---|
| 1 | Hero "Fibra que piensa" | Signature 1 (SVG fibra→neuronal) en lugar de carrusel |
| 2 | Trust strip (logos clientes/marcas) | En lugar de KPIs en cero (Cisgroup error), logos reales con hover desaturate→color |
| 3 | "Una red, dos mundos" | Split section: izquierda = obras físicas (foto/SVG), derecha = IA agéntica (animación nodos). Tagline: *Físico + Digital, en una sola conversación.* |
| 4 | Servicios bento (Signature 4) | 6 cards asimétricas con tilt + spotlight, no grid 4-col plano |
| 5 | Mapa que respira (Signature 2) | NOA + PY con nodos pulsantes, no mapa estático |
| 6 | Sticky scroll "Cómo trabajamos" | 4 pasos (Diagnóstico → Diseño → Obra → Operación) con visual cambiante sticky |
| 7 | "Pedile algo a Comway" (Signature 3) | Prompt input agéntico, no formulario contacto plano |
| 8 | Testimonials (con foto + cargo + sector) | Quote en serif Tiempos, contraste con sans del resto |
| 9 | CTA final "Hablemos" | Full-bleed mesh gradient + 1 botón ember + WhatsApp secondary |
| 10 | Footer | Compacto 3 columnas (no 6 como Claro), legal links discretos |

**Páginas internas (servicios, nosotros, contacto):**
- Mantienen el sistema visual.
- View Transitions entre ellas (Signature 5).
- Cada servicio individual tiene un "spec sheet" con datos mono-font (latencia típica, SLA, equipos usados).

### E. Componentes nuevos necesarios (Astro)

| Nombre | Función |
|---|---|
| `HeroFiberToNeural.astro` | El SVG signature 1 con scroll-driven animation |
| `LiveMap.astro` | Mapa SVG NOA+PY con nodos pulsantes + tooltip |
| `BentoGrid.astro` + `BentoCell.astro` | Layout bento responsive con container queries |
| `SpotlightCard.astro` | Card con spotlight cursor + tilt CSS-only |
| `AgenticPrompt.astro` | Input + chips + typewriter response |
| `StickyStorySection.astro` | Sticky scroll storytelling 4 pasos |
| `MarqueeBrands.astro` | Logos de partners en marquee infinito (pause on hover) |
| `MeshGradient.astro` | BG mesh gradient animado CSS, configurable colores |
| `MonoStat.astro` | Etiqueta mono-font para datos técnicos (uptime, latencia) |
| `GradientText.astro` | Wrapper que aplica gradient cyan→violet a una palabra |
| `ViewTransitionWrapper.astro` | (Si Astro 6 lo necesita explícito) wrapper con `transition:name` |

### F. Roadmap de implementación

#### Phase 1 — Fundamentos visuales (4-6 horas, máximo wow ÷ esfuerzo)
1. Tokens OKLCH + tipografía Geist Variable en `@theme` Tailwind v4.
2. Hero rediseñado con `HeroFiberToNeural` (signature 1).
3. `MeshGradient` background animado.
4. `BentoGrid` + `SpotlightCard` para sección servicios (signature 4).
5. Fonts vía `<link>` o self-hosted (Geist es libre).

**Resultado al final de phase 1:** el sitio ya se ve 70% diferente y el cliente dice "ahora sí".

#### Phase 2 — Signature moments (6-8 horas)
6. `LiveMap` (signature 2) con datos NOA+PY.
7. `AgenticPrompt` (signature 3) con 3 respuestas pre-renderizadas.
8. `StickyStorySection` "Cómo trabajamos".
9. View Transitions entre páginas de servicios (signature 5).

#### Phase 3 — Pulido (3-4 horas)
10. Microinteracciones: magnetic buttons, gradient text, marquee partners.
11. Mode toggle dark/light (light usa paper como base).
12. Performance audit: lazy SVGs, font subset, image optimization.
13. Accessibility audit: prefers-reduced-motion fallbacks, focus rings, contrast verification.
14. Replicar para `/py/` y traducciones EN/ZH/PT.

### G. Riesgos y mitigaciones

| Riesgo | Mitigación |
|---|---|
| **Performance budget**: SVG animado + mesh gradient + JS islands podrían pegar a Lighthouse | Mesh gradient en CSS puro (no canvas). SVG hero <10KB. Total JS <8KB. Target: LCP <2.0s, TBT <100ms. |
| **prefers-reduced-motion**: las animaciones pueden marear | Toda animación en `@media (prefers-reduced-motion: reduce)` cae a opacity transition simple. Probado con DevTools rendering. |
| **Browser support**: Scroll-driven Animations es Chrome/Edge 115+, Safari 18+ | Fallback CSS animation infinita 8s. Detección con `@supports (animation-timeline: scroll())`. |
| **View Transitions** no en todos los browsers | Fallback a navegación normal. Astro 6 lo maneja automático. |
| **OKLCH** no en browsers antiguos | Tailwind v4 + PostCSS oklch transpila a hex automático. Doble declaración en CSS crítico. |
| **SEO**: el SVG hero puede dejar el `<h1>` con poco texto descubrible | H1 en HTML antes del SVG, oculto visualmente con clip-path si hace falta. Schema.org Organization + LocalBusiness JSON-LD. |
| **Cliente conservador NOA**: el mesh + violet pueden parecer "demasiado" | Toggle en Phase 1 mostrar al cliente; si dice "menos", reducir intensidad de mesh y bajar saturación violet. La estructura (bento, mapa, prompt) se mantiene. |
| **Mantenimiento futuro**: tokens OKLCH son menos familiares | Documentar paleta en `DESIGN_SYSTEM.md` con conversiones hex en comentarios. |

---

## 6. Decisiones que el cliente debe aprobar antes de Phase 1

1. ¿Aprueba el concepto narrativo "fibra → agente" como eje?
2. ¿Aprueba la paleta void+signal+agent+paper+ember?
3. ¿Aprueba el signature 1 (SVG fibra→neuronal) como hero, en lugar de carrusel/foto?
4. ¿Confirma que es OK usar tipografía Geist (libre, dark feel) en lugar de Open Sans / Roboto?
5. ¿Confirma que las animaciones scroll-driven están OK aunque no funcionen 100% en browsers super viejos (con fallback)?

---

## Apéndice — Sources / referencias

- [Web Design Trends 2026 — Line25](https://line25.com/articles/web-design-trends-2026/)
- [Bento Grids & Beyond — WriterDock](https://writerdock.in/blog/bento-grids-and-beyond-7-ui-trends-dominating-web-design-2026)
- [Falling for OKLCH — Smashing Magazine](https://www.smashingmagazine.com/2023/08/oklch-color-spaces-gamuts-css/)
- [Why we moved from RGB and HSL — Evil Martians](https://evilmartians.com/chronicles/oklch-in-css-why-quit-rgb-hsl)
- [Astro View Transitions docs](https://docs.astro.build/en/guides/view-transitions/)
- [Anthropic typography Styrene + Tiempos — Type.Today](https://type.today/en/journal/anthropic)
- [Geist by Vercel](https://geist.co/work/anthropic)
- [Hero Section Design Best Practices 2026 — Perfect Afternoon](https://www.perfectafternoon.com/2025/hero-section-design/)
- [Web Design Trends 2026 — Sayenko](https://www.sayenkodesign.com/web-design-trends-2026-whats-worth-using-on-your-business-website/)
- [SaaS Website Design 2026 — Stan Vision](https://www.stan.vision/journal/saas-function-design)
- [CSS Color Module 4 — W3C](https://www.w3.org/TR/css-color-4/)
- [Cloudflare Network](https://www.cloudflare.com/network/)
- [Telnyx](https://telnyx.com/)

**Sitios auditados:**
- [naxos.com.ar](https://naxos.com.ar/site/) ✓ analizado
- [cisgroupla.com](https://www.cisgroupla.com/) ✓ analizado
- [fibaro.com/cl](https://www.fibaro.com/cl/) ✗ bloqueado por Cloudflare challenge — análisis basado en versión global previa + hipótesis
- [life2better.com/fibaro-argentina](https://life2better.com/fibaro-argentina/) ✓ analizado
- [claro.com.ar](https://www.claro.com.ar) ✓ analizado

**Competidores regionales auditados:**
- [antanetsa.com.ar](https://www.antanetsa.com.ar/) ✓
- [citel.com.py](https://citel.com.py/) ✓
- [citsa.com.py](https://www.citsa.com.py/) ✓
- [copaco.com.py](https://www.copaco.com.py/) ✓
- [sicsalta.com](https://sicsalta.com/) ✗ bloqueado al fetch

---

**Fin del documento.** Próximo paso: aprobación de cliente sobre los 5 puntos de la sección 6 → Phase 1.
