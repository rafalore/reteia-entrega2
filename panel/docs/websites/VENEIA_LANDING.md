---
title: Landing De Veneia
description: Página comercial del producto Veneia.
audience: internal
tags: [websites, veneia, landing]
last_verified: 2026-09-23
status: draft
---
# 🚀 Landing de Veneia

Página comercial del producto Veneia (twin de la landing de Reteia).

## Qué es

`comway.com.ar/veneia/` (y `/veneia/en/`) es el landing comercial de **Veneia**, el asistente de IA omnicanal de Comway: atiende clientes, califica leads y los carga en el CRM del cliente.

> ⚠️ **Marca**: el display brand es **Veneia** (rebrand oficial del 23-sep-2026, hermana de Reteia; gradiente `#2F5BB3` → `#7B3DB9`). El codename interno `sgchat` está **congelado** y NO se toca: env vars, loggers, servicios, key de leads `x_ext_lead_ref=sgchat:<contact_id>`, contratos y el backend del panel (`panel/src`). En copy para usuarios siempre se dice Veneia; el dominio real del panel sigue siendo `panel.sgchat.app` pero **no se muestra en la landing** (los mocks usan el texto "Panel Veneia" / "Veneia panel", pedido del owner 23-sep — no inventar dominios públicos).

## Rutas y redirects

- Páginas: `/veneia/`, `/veneia/en/`, `/veneia/privacy/`, `/veneia/terms/` (fuentes en `src/pages/veneia/`).
- ⚠️ **NO hay redirects de `/sgchat/*`**: el owner ordenó eliminar `/sgchat/` de producción (23-sep) — el directorio remoto fue borrado y las URLs viejas dan 404. Tampoco hay redirects en `astro.config.mjs` ni entrada `sgchat` en `SHARED` de `scripts/restructure-urls.py`: los próximos deploys no lo recrean. Backup previo con el redirect: `backups/godaddy-pre-veneia-20260923-2248/`.
- Layouts: `src/layouts/VeneiaLayout.astro` (ES) y `VeneiaLayoutEn.astro` (EN), con logo `/veneia/logo-white.png` en header (desktop + drawer mobile) y footer, y favicon set en `/veneia/favicon/`. Nav con solapa cruzada al final: **"Reteia"** → `/productos/reteia` (pedido del owner 23-sep, ajustado el mismo día: las solapas de producto abren el **resumen embebido** en comway.com.ar — `/productos/reteia/`, `/productos/veneia/` — y no el landing completo, para no sacar al visitante del sitio corporativo; el CTA "Visitá el sitio" del resumen recién ahí lleva al landing).

## Assets de marca

Servidos bajo `public/veneia/`: `logo.png`, `logo-white.png` (usado en header/footer y tarjeta de ProductsSection), `logo-wide.png`, `logo.svg`, `og-image.png` y `favicon/` (ico + pngs + apple-touch). Canonical en `/mnt/mail/shared/reteia-delivery/veneia-brand/` (entregado por Veneia vía mailbox, 23-sep). Los PNG de capturas de panel (`sgchat-panel_*.png`) se eliminaron del repo el 23-sep (canonical en `/mnt/mail/shared/reteia-delivery/assets/`).

## Secciones principales

- Hero con typewriter, mock ilustrativo de chat (HTML puro, no screenshot) y badges flotantes (CRM, aprobación, aislamiento).
- Franja omnicanal con chips de canales: **Tu sitio web, WhatsApp, Telegram, SMS, Messenger, Instagram, Microsoft Teams, API e integraciones** (iconos de marca vía `simple-icons`, SMS/Teams con iconos Heroicons).
- Canales / Integraciones (grid de 11 tarjetas: los 7 canales de mensajería con iconos de marca + API, CRM/ERP, modelos de IA y base de conocimiento; grid `lg:grid-cols-4`, items con campo `brand` para iconos simple-icons o `icon` para Heroicons).
- Problema → Solución → Cómo funciona (4 pasos).
- Sección "Sin código / Todo se configura desde el panel" (id `screenshots`) con un **panel visual simulado en HTML puro** (barra de ventana + filas con icono, descripción e interruptor ON/OFF): Canales de mensajería, Asistentes, Modelos de IA, Integraciones, Seguridad y roles, Automatizaciones. El nav y el footer la llaman "El panel" / "The panel" (antes "Capturas"). El owner pidió sacar las capturas PNG del panel (23-sep): ninguna imagen de panel en la landing.
- Integración con Reteia (sección cruzada: "Publicás con Reteia, tu asistente responde con Veneia" en `/veneia/` y viceversa en `/reteia/`).
- Precios y planes.
- Sección técnica final (MCP, A2A, AG-UI, modelos) — única zona con jerga técnica, a propósito.
- FAQ, contacto, privacy/terms.
- Footer con branding de Comway.

## Canales confirmados (fuente: Veneia vía mailbox, 2026-09-23)

Criterio del owner (2026-09-23): **no marcar canales como "activo hoy"** — da la sensación de que el resto no está programado. Todos los canales están implementados y disponibles; **el cliente activa desde el panel el que quiera** (mínimo web + WhatsApp, que vienen por defecto). La franja omnicanal muestra los 8 canales sin distinción, y la línea inferior lo explica: "Web y WhatsApp activos desde el primer día; el resto se activa cuando lo necesites, sin tocar código."

### Capabilities citadas (para copy / sección técnica)

- MCP Host universal multi-conector (ej.: Odoo con 84 tools live), con aislamiento estricto, guardrails y allowlist deny-by-default.
- Cascada de modelos: Ollama local (BYOK) → cloud fallback.
- Lead contract compartido con Reteia (dedup por `external_id`).
- RLS por tenant, safe-by-default.
- Taglines: "Every channel. One agentic AI." / "Tu asistente, en todos lados." / "Omnicanal de verdad."

> ⚠️ No prometer canales fuera de esta lista en el copy público sin confirmación nueva de Veneia por mailbox. Reglas duras del owner: cero palabra "tenant" en cara pública, cero "Evolution API" (solo WhatsApp), jerga técnica solo en la sección técnica final, no inventar stats ni clientes.

## Tecnología

- Astro
- Tailwind CSS
- `simple-icons` (marcas: WhatsApp, Telegram, Messenger, Instagram) inline vía `brandSvg()`
- Responsive / PWA-ready
- Desplegado en `public_html/veneia/` dentro de comway.com.ar (y `public_html/sgchat/` con las páginas-redirect)

## Actualización

1. Editá `src/pages/veneia/index.astro` (ES) y `src/pages/veneia/en.astro` (EN) — siempre espejadas.
2. Ejecutá el build.
3. Desplegá con [[BUILD_AND_DEPLOY]] seleccionando `comway.com.ar`.
4. `scripts/restructure-urls.py` incluye `veneia` en los assets compartidos (copia `dist/veneia/` a `dist-final-ar/` y `dist-final-py/`).

## Notas de implementación

- El mock del hero es HTML ilustrativo (no es screenshot del producto): ejemplo de retail genérico a propósito, sin sesgo ISP de Comway.
- El copy omnicanal es genérico ("donde te escriban", "todos tus canales"); no limitar a "web y WhatsApp" salvo en la sección de integración con Reteia (donde es intencional: apertura a redes sociales).
- Al deployar cambios de estilo, sincronizar siempre `dist/_astro/` junto con `dist/veneia/`.
- En `src/components/ProductsSection.astro` (home), la tarjeta de Veneia usa tag "IA omnicanal" y el logo `/veneia/logo-white.png`.

## Véase también

- [[RETEIA_LANDING]] — landing twin de Reteia.
- [[COMWAY_WEBSITE]] — sitio corporativo (linkea a ambos productos).
- [[BUILD_AND_DEPLOY]] — procedimiento de deploy a GoDaddy.
