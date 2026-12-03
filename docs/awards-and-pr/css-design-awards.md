# CSS Design Awards (CSSDA) Submission Draft — comway.com.ar

Plataforma: https://www.cssdesignawards.com/submissions
Estado: borrador para postulación a Website of the Day / Special Kudos / UI / UX / Innovation.

---

## Datos básicos

| Campo | Valor |
|---|---|
| Site URL | https://comway.com.ar |
| Site name | COMWAY |
| Tagline | Telco + AI for the NOA region |
| Country | Argentina |
| Studio / Agency | In-house (Comway SRL) |
| Submitter | TODO[verificar email corporativo] |
| Launch date | 2026-05 TODO[fecha exacta de go-live] |

## Categorías a marcar

- Website of the Day (WOTD)
- UI Design
- UX Design
- Innovation
- Special Kudos: Best Innovation / Best Loader / Best Use of Theme

## Industries

- Technology
- Telecommunications
- Corporate / B2B
- Artificial Intelligence

## Description (450 caract aprox)

Comway is a 13-year telecom operator covering Salta, Jujuy and Tucumán in northern Argentina (NOA). The new site adopts a dark cyber-tech identity with animated CSS-only blob fields, an infinite partner marquee, View Transitions API page changes, and four fully translated locales (ES / EN / PT / ZH) targeting both regional clients and international vendors (ZTE, Huawei). The build is static-site-generated with Astro for sub-second LCP and zero client-side JavaScript on most routes.

## Highlights técnicos a destacar en el formulario

1. Animated CSS-only blob backgrounds — sin canvas, sin WebGL; puro `filter: blur()` + `@keyframes` + `mix-blend-mode`. Disabled vía `prefers-reduced-motion`.
2. View Transitions API nativa para la navegación entre páginas (Chrome/Edge/Safari TP), con fallback graceful en Firefox.
3. Micro-interacciones: hover de cards con scale + glow, focus rings cyber-style, marquee con pause-on-hover, copy-to-clipboard en CUIT.
4. WCAG 2.1 AA verificado: contraste 4.5:1+, focus visible, skip-links, navegación 100% por teclado, ARIA labels en componentes interactivos, `prefers-reduced-motion` respetado.
5. Multi-country / multi-language SSG: cuatro locales prerenderizados con `hreflang` correcto, sin redirects client-side, URL-prefixed routing (`/`, `/en/`, `/pt/`, `/zh/`).
6. Schema.org rich snippets: `Organization`, `LocalBusiness` (con `address` ENACOM y `geo`), `Service` por cada vertical, `FAQPage`, `BreadcrumbList`.
7. Performance budget: LCP < 1.8s mobile, total page weight < 200KB sin imágenes, fonts subset y preloaded.

## Tech stack declarado

- Astro 5 (SSG)
- Tailwind CSS v4
- Lucide icons
- Inter + JetBrains Mono (subset latin + latin-ext + cyrillic-removed)
- View Transitions API
- CSS Container Queries
- CSS `:has()` selector
- Native `<dialog>` para modales
- Hosting: cPanel Linux estático

## Assets requeridos

- Thumbnail: 600x450 px (CSSDA acepta JPG/PNG)
- Hero/preview: 1280x960 px
- Mobile preview: 750x1334 px
- Live URL accesible y SSL válido (verifican automáticamente)

## TODO antes de enviar

- TODO[Rafael]: confirmar fecha exacta de launch y poner en formulario.
- TODO[diseño]: render thumbnail con gradient + lockup, NO screenshot crudo.
- TODO[QA]: pasar nuevamente axe-core / Lighthouse y guardar screenshot del 100/100/100/100 para adjuntar como prueba si el jurado la pide.
- Costo: USD 75 por postulación pagada (acelera revisión a 48h). Hay opción gratuita pero la cola es de 4-6 semanas. Sugerencia: pagar la primera, si gana WOTD el ROI en backlinks es claro.
