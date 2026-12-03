# Plan de Migración smartideas.com.ar — WordPress → Astro

> **Estado:** PLAN borrador, NO ejecutar todavía. Revisar con el cliente antes de iniciar.
> **Fecha:** 2026-05-04
> **Sitio origen:** WP en `/home/claude/godaddy-backup/addon-domains/smartideas.com.ar/` (299 MB)
> **Sitio destino:** `/home/claude/smartideas-FINAL/` (Astro, clon de comway-FINAL con identidad propia)
> **DNS:** ya apunta a GoDaddy (igual que Comway addon)

---

## 1. Estado actual

| Item                 | Valor                                                  |
|----------------------|--------------------------------------------------------|
| Plataforma           | WordPress 6.x con Elementor Pro                        |
| Tamaño backup        | 299 MB (filesystem) + 35 MB SQL                        |
| Theme activo         | hello-elementor                                        |
| Builder              | Elementor + Elementor Pro                              |
| Email admin          | info@comway.com.ar                                     |
| Tagline              | "Si lo haces dos veces, Automatizalo!"                 |
| URL canónica         | https://www.smartideas.com.ar                          |
| DB                   | i8277543_wp1 (table_prefix `wp_`) — dump comprimido OK |

Backup confirmado en:
- Filesystem: `/home/claude/godaddy-backup/addon-domains/smartideas.com.ar/`
- SQL fresh: `/home/claude/godaddy-backup/mysql/i8277543_wp1.fresh.sql.gz` (2.7 MB gz / 35 MB raw)
- SQL auto:  `/home/claude/godaddy-backup/mysql/i8277543_wp1.auto.sql.gz` (idem)

## 2. Inventario de contenido

### 2.1 Páginas publicadas (7)
- `/inicio` — home
- `/blog` — listing de posts
- `/contacto` — form
- `/faqs` — FAQ
- `/gracias-por-tu-contacto` — thank you page
- `/en-construccion` — placeholder (probablemente legacy)
- `/sample-page` — borrar (default WP)

### 2.2 Posts publicados (9)
1. Casas Inteligentes – Lo que el mercado inmobiliario debe saber
2. Imagina tu Casa Domotizada: Dormitorio Principal
3. Hogares y Empresas del Futuro: Control Total en Tiempo Real con la Gestión Inteligente
4. Gestiona tu Seguridad con un Toque: Cerraduras Yale y Fibaro
5. Los beneficios de tener un asistente de voz en tu casa
6. Cómo la domótica puede mejorar tu economía y tu calidad de vida
7. Domina la Comunicación en tu Hogar Inteligente: WiFi, Z-Wave, Zigbee
8. Matter: Tu Hogar Más Inteligente en un Protocolo
9. Asociación con Itokii: Un salto hacia el futuro en la industria

### 2.3 Assets
- 75 attachments (mayoría imágenes en `/wp-content/uploads/2023..2026/MM/`)
- 484 archivos en `uploads/` total (incluye thumbnails optimizados Imagify)
- 21 templates Elementor (descartar todos: se reemplazan por componentes Astro)
- 5 ítems de menú navegación

### 2.4 Plugins activos relevantes
- **elementor** + **elementor-pro** → descartar (sustituido por Astro)
- **metform** → form de contacto (re-implementar como POST a PHP propio o Formspree)
- **creame-whatsapp-me** → botón WhatsApp flotante (re-implementar como componente)
- **wp-rocket**, **imagify**, **optimole-wp** → caché/optimización (Astro ya entrega assets optimizados)
- **google-site-kit** → re-conectar GA4 vía gtag en `<head>`
- **akismet**, **classic-editor**, **header-footer-elementor** → no migrar
- **limit-login-attempts-reloaded**, **wp-consent-api** → no aplican en Astro estático

## 3. Estrategia

**Approach:** clonar `/home/claude/comway-FINAL/` → `/home/claude/smartideas-FINAL/` y darle identidad propia.

**Identidad visual Smart Ideas (a definir con cliente):**
- Paleta tentativa: violeta/magenta tech (distinta de Comway cyan/azul)
- Logo: extraer de `/wp-content/uploads/` o pedir SVG al cliente
- Tagline confirmado: *"Si lo haces dos veces, Automatizalo!"*
- Slogan secundario: domótica + automatización inteligente

**Stack idéntico a Comway:**
- Astro 5 + Tailwind v4 + Bun
- i18n: solo `es` (no necesita AR/PY split)
- MDX para blog
- PHP submit form sobre `submit-form.php` ya existente en GoDaddy

## 4. Pasos (orden de ejecución)

| # | Paso                                                                           | Tiempo |
|---|--------------------------------------------------------------------------------|--------|
| 0 | Backup ya hecho ✓                                                              | —      |
| 1 | Clonar comway-FINAL → smartideas-FINAL, eliminar /py y /ar (single-locale)     | 30 min |
| 2 | Generar paleta + tokens de marca Smart Ideas (skill design-telco-it-ai)        | 45 min |
| 3 | Extraer 9 posts de SQL → MDX en `src/content/blog/` (script automatizado)      | 60 min |
| 4 | Convertir 7 páginas WP→Astro (mano: home, blog, contacto, faqs, thanks)        | 90 min |
| 5 | Migrar imágenes `/wp-content/uploads/` → `public/img/blog/` (filtrar dups)     | 30 min |
| 6 | Re-implementar form contacto sobre `public/submit-form.php`                    | 45 min |
| 7 | Botón WhatsApp flotante reutilizable como `<WhatsAppFab>` Astro                | 15 min |
| 8 | Configurar GA4 + Search Console reusando token Comway                          | 20 min |
| 9 | Build + deploy a `/home/dfofzs4xipny/smartideas.com.ar/` vía rsync             | 30 min |
| 10| Verificar redirects 301 de slugs WP antiguos → nuevas URLs Astro               | 30 min |
| 11| Eliminar todo el WP del hosting (después de validar)                           | 15 min |

**Total:** ~6 horas de agent work efectivo.

## 5. Timeline estimada

- **Día 1 (3-4h):** pasos 1-4 (clon, branding, contenido)
- **Día 2 (2-3h):** pasos 5-9 (assets, forms, deploy)
- **Día 3 (1-2h):** pasos 10-11 + QA cliente

**Total realista:** 4-8 horas según iteraciones de diseño.

## 6. Riesgos / pendientes

| Riesgo                                                              | Mitigación                                                  |
|---------------------------------------------------------------------|-------------------------------------------------------------|
| Identidad visual no definida                                        | Sesión 30min con cliente + 2-3 mockups antes de codear      |
| Contenido Elementor no es portable a Markdown                       | Cada post requiere re-render manual (~10-15 min/post)       |
| Imágenes Optimole/Imagify pueden estar en CDN externo               | Inspeccionar URLs en DB y descargar lo que esté off-host    |
| Slugs WP con tildes/UTF-8 truncados en `post_name`                  | Mantener slugs tal cual + 301 desde URL antigua             |
| SEO: pérdida de ranking si cambian URLs                             | Mantener permalink `/category/slug/` o redirects 301        |
| Form metform actual envía a backend WP                              | Reemplazar con `<form action="submit-form.php">` PHP propio |
| WhatsApp number en Creame plugin                                    | Confirmar nº con cliente (mismo de Comway o distinto)       |
| 21 templates Elementor pueden tener landing pages no listadas       | Revisar uno por uno antes de descartar                      |

## 7. Pendientes de cliente (decisiones bloqueantes)

- [ ] Aprobar identidad visual nueva (paleta, logo, tipografía)
- [ ] Confirmar nº WhatsApp para Smart Ideas (¿mismo +5493876050860?)
- [ ] Confirmar emails destino del form de contacto
- [ ] Decidir si mantener los 9 posts existentes o curarlos (algunos son de 2023)
- [ ] Confirmar que se elimina `/sample-page` y `/en-construccion`
- [ ] ¿Migrar también `smartideas.com.py`? (existe en backup, hay que evaluarlo aparte)
