# Awwwards Submission Draft — comway.com.ar

Plataforma: https://www.awwwards.com/submit/
Estado: borrador listo para enviar tras login con cuenta corporativa.

---

## Datos básicos del formulario

| Campo | Valor |
|---|---|
| URL | https://comway.com.ar |
| Title | COMWAY · Telco + AI for the NOA region |
| Author / Studio | Comway SRL |
| Country | Argentina |
| Submitter role | In-house team |
| Languages | Español (default), English, Português, 中文 |

## Categorías a marcar

- Technology
- Web App
- Corporate

## Description (350 caract aprox)

Comway is a 13-year-old Argentine telco serving the NOA region (Salta, Jujuy, Tucumán) with dedicated internet, FTTH, microwave links, home automation and AI consulting. The redesigned site uses a dark cyber-tech aesthetic with animated mesh gradients, CSS-only blob blur fields, an infinite marquee of partner logos (ZTE, Huawei, Cisco, Telecom, Claro), four full locales and a dedicated AI section.

## Tags

`astro` `tailwind` `tech` `dark` `telecom` `ai` `b2b` `ssg` `multilingual` `corporate` `infrastructure` `argentina`

## Built with

- Framework: Astro 5 (SSG, zero JS by default)
- Styling: Tailwind CSS v4 (utility-first, container queries)
- Animations: CSS-only blob fields, marquee via CSS keyframes, View Transitions API
- Fonts: Inter (UI), JetBrains Mono (code/numbers)
- Icons: Lucide
- Imagery: Original photography + generative mesh gradients
- Hosting: GoDaddy Web Hosting Deluxe (Linux/cPanel)
- CDN/SSL: Let's Encrypt + cPanel auto-renew

## Browser support declared

- Chrome 120+
- Edge 120+
- Firefox 120+
- Safari 17+
- Mobile Safari iOS 17+
- Chrome Android 120+

(Graceful degradation in older browsers: animations disabled via `@media (prefers-reduced-motion)` and `@supports` checks for view-transition.)

## Performance / a11y claims (verificables al revisor)

- Core Web Vitals: LCP < 1.8s, INP < 100ms, CLS < 0.05 (PageSpeed Insights mobile)
- Lighthouse: Performance 95+, Accessibility 100, Best Practices 100, SEO 100 TODO[verificar última corrida]
- WCAG 2.1 AA: contraste mínimo 4.5:1, focus visible, navegación por teclado, skip-links
- Schema.org completo: Organization, LocalBusiness, Service, FAQPage, BreadcrumbList
- HTML válido W3C, sitemap multi-idioma con `hreflang`, robots.txt + canonical correctos

## Featured image (hero shot)

- Resolución: 1920 x 1080 px
- Formato: JPG (calidad 85) o WebP
- Contenido: hero del home con mesh gradient animado capturado en frame de pico de saturación + lockup "COMWAY" + tagline "Conectamos el NOA"
- Variantes adicionales (Awwwards permite hasta 5):
  1. Home hero (1920x1080)
  2. Sección AI con bloques en grid (1920x1080)
  3. Marquee de logos partners (1920x600 recortado)
  4. Mobile mockup vertical iPhone 15 Pro (1080x1920)
  5. Mosaico de las 4 banderas de idiomas (1920x1080)

## Notas para el equipo antes de enviar

- TODO[Rafael]: confirmar mail con dominio @comway.com.ar para la cuenta Awwwards (NO usar gmail).
- TODO[Rafael]: subir featured image final renderizada (no screenshot directo del browser, usar mockup en figma con device frame).
- TODO[diseño]: grabar video loop 30s 1080p mostrando interacciones (marquee + hover cards + cambio de idioma) — Awwwards lo recomienda fuertemente para Site of the Day.
- Costo: postulación gratuita; si gana SOTD ofrecen "Pro" promo. Honorary mention también es válida para portfolio.
- Tiempo de jurado: ~5-10 días hábiles.
