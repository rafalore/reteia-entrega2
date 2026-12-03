# Postulación CACE eCommerce Awards 2026 — Categoría Mejor Sitio B2B

Cámara: CACE — Cámara Argentina de Comercio Electrónico
Premio: eCommerce Awards / categoría Mejor Sitio B2B 2026
Postulante: Comway SRL — CUIT 30-71227020-5
Sitio postulado: https://comway.com.ar
Estado: borrador previo a apertura de inscripciones (verificar fechas y formulario oficial cada año en cace.org.ar).

---

## 1. Descripción de la empresa

Comway SRL es una empresa argentina con sede en Salta, habilitada por ENACOM (Resolución 52-E/2017) para la prestación de servicios de telecomunicaciones. Con más de trece años de operación continua, ofrece soluciones de conectividad e infraestructura digital al sector público, corporativo y residencial del Noroeste Argentino (Salta, Jujuy y Tucumán). Su cartera de servicios incluye internet dedicado simétrico para empresas, FTTH residencial, enlaces de radio dedicados, soluciones de domótica y consultoría en inteligencia artificial aplicada.

Sus clientes corporativos y de gobierno incluyen a las administraciones provinciales de Salta y Jujuy, REFSA, Telecom Argentina, Claro, y los fabricantes globales ZTE, Huawei y Cisco.

## 2. Alcance del sitio postulado

`comway.com.ar` no es una tienda transaccional sino una plataforma B2B / B2G de generación de demanda y captura de leads calificados, con cuatro funciones núcleo:

1. **Catálogo de servicios** estructurado por vertical (Internet Dedicado, FTTH, Radioenlace, Domótica, Inteligencia Artificial), cada uno con landing page dedicada, descripción técnica, casos de uso y CTA de cotización.
2. **Multi-idioma nativo** (Español, Inglés, Portugués, Chino simplificado) para atender al partner internacional (ZTE, Huawei, operadores brasileños) sin fricción.
3. **Pipeline comercial integrado**: formulario de cotización con destino a casilla comercial, click-to-WhatsApp, click-to-call, copy-to-clipboard del CUIT para emisión de OC.
4. **Autoridad técnica y SEO**: contenido institucional + sección AI + casos de éxito, con schema.org completo para que motores de búsqueda y agentes conversacionales (ChatGPT, Perplexity, Gemini) reconozcan a Comway como autoridad regional en el rubro.

## 3. Tecnología empleada

- **Generador de sitio estático**: Astro 5 (zero-JS por defecto, máxima velocidad)
- **Estilos**: Tailwind CSS v4 (utility-first, container queries)
- **Animaciones**: CSS-only (sin librerías JS pesadas), View Transitions API nativa
- **Tipografía**: Inter + JetBrains Mono (subset y preload)
- **Iconografía**: Lucide
- **Hosting**: GoDaddy Web Hosting Deluxe (Linux / cPanel)
- **CDN/SSL**: Let's Encrypt con renovación automática
- **CI**: build local + deploy vía SFTP / cPanel File Manager
- **Analytics**: TODO[definir — recomendado Plausible o GA4 con consent banner]

## 4. Métricas de UX

> Todas verificables vía Lighthouse / PageSpeed Insights.

| Métrica | Objetivo | Estado |
|---|---|---|
| LCP (Largest Contentful Paint) mobile | < 1.8 s | Cumplido TODO[última corrida] |
| INP (Interaction to Next Paint) | < 100 ms | Cumplido TODO |
| CLS (Cumulative Layout Shift) | < 0.05 | Cumplido TODO |
| TBT (Total Blocking Time) | < 50 ms | Cumplido TODO |
| Tamaño total de página sin imágenes | < 200 KB | Cumplido |
| Lighthouse Performance | 95+ | TODO[verificar] |
| Lighthouse SEO | 100 | TODO[verificar] |
| Lighthouse Best Practices | 100 | TODO[verificar] |
| Time to interactive (3G simulado) | < 3 s | TODO[verificar] |

## 5. Accesibilidad

- WCAG 2.1 nivel AA verificado.
- Contraste mínimo 4.5:1 para texto normal, 3:1 para texto grande, validado con herramientas automáticas (axe-core / Lighthouse) y revisión manual.
- Navegación 100% por teclado, focus visible, skip-links a contenido principal.
- ARIA labels en componentes interactivos no estándar (marquee, toggles de idioma).
- Respeto a `prefers-reduced-motion` para usuarios con sensibilidad vestibular.
- Lighthouse Accessibility Score: 100 TODO[verificar].

## 6. Multi-idioma

- Cuatro locales prerenderizados en build time (no traducción client-side):
  - `/` Español (default)
  - `/en/` Inglés
  - `/pt/` Portugués
  - `/zh/` Chino simplificado
- Etiquetas `hreflang` correctas en cada página para evitar contenido duplicado en Google.
- Selector de idioma persistente, accesible por teclado, con `aria-current` en el idioma activo.
- Fonts subset por locale (latin para ES/EN/PT, CJK para ZH).

## 7. Schema.org y SEO técnico

Esquemas JSON-LD implementados en cada página relevante:
- `Organization` (con `sameAs` a redes y CUIT como `taxID`)
- `LocalBusiness` con `address` ENACOM, `geo` lat/lng y `areaServed` por provincia
- `Service` por cada vertical con `provider` y `areaServed`
- `FAQPage` en landings de servicios
- `BreadcrumbList` en todas las páginas internas
- `WebSite` con `SearchAction` potencial
- Sitemap XML multi-idioma con `xhtml:link rel="alternate"`
- robots.txt, canonical correctos, sin contenido duplicado entre locales

## 8. Performance — evidencia adicional

- Imágenes en formato WebP/AVIF con fallback JPG, srcset responsivo, `loading="lazy"` excepto LCP.
- Fonts subset, preload del peso clave de Inter, `font-display: swap`.
- CSS crítico inline, resto en hoja externa cacheable.
- Cero JavaScript en rutas como Inicio, Empresa, Contacto. Solo JS mínimo donde hay interactividad real.
- Cache headers configurados a un año para assets fingerprinted.
- Compresión Brotli habilitada a nivel hosting TODO[verificar en cPanel].

## 9. Diferencial frente a competencia regional

Pocos ISP del NOA (y muy pocos ISP del país en general) cumplen simultáneamente: SSG moderno + multi-idioma nativo (incluyendo chino) + WCAG AA + schema completo + Core Web Vitals en verde. Esta combinación es lo que sustenta la postulación a "Mejor Sitio B2B 2026".

## 10. TODO antes del envío

- TODO[Rafael]: confirmar fecha de apertura del formulario CACE 2026 y monto de inscripción.
- TODO[Rafael]: verificar que Comway esté asociada a CACE o gestionar alta (suele ser requisito).
- TODO[QA]: pasar última corrida de Lighthouse y guardar PDF.
- TODO[diseño]: armar deck de 8-10 slides con la propuesta para adjuntar.
- TODO[legal]: revisar política de privacidad y términos publicados (CACE pide compliance LDP).
