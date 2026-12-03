---
title: Proveedores de contenido
description: Punto de entrada para configurar los servicios externos de investigación web (SearxNG, Tavily, SerpAPI, Firecrawl), verificación de originalidad (DuckDuckGo, Copyleaks) y escritores IA (Writesonic, Copy.ai, Rytr, GrowthBar, Simplified, ParagraphAI, Anyword).
audience: user
tags: [configuración, investigación, originalidad, escritores ia, proveedores]
last_verified: 2026-09-21
status: draft
---

# 🧩 Proveedores de contenido

La pantalla **Proveedores de contenido** (`/admin/settings/content-providers`) es la puerta de entrada para configurar los servicios externos que usa el panel detrás de escena: los que buscan información en la web para los textos y los que verifican que un texto no sea una copia.

## Para qué sirve

- Agrupa en un solo lugar la configuración de tres funciones: **Investigación y citas**, **Originalidad** y **Escritores IA**.
- Desde acá accedés a las pantallas donde cargás las claves y direcciones de los proveedores que contrataste.
- No genera contenido por sí misma: solo te lleva a la configuración de cada proveedor.

## Cómo usarlo

1. Andá a **Configuración → Proveedores de contenido** (`/admin/settings/content-providers`).
2. Vas a ver tres tarjetas:
   - **Investigación y citas** — servicios de búsqueda web: SearxNG, DuckDuckGo, Tavily, SerpAPI y Firecrawl. Tocá **Configurar** para abrir `/admin/settings/content-providers/research`.
   - **Originalidad** — verificación de similitud: similitud local, búsqueda web y Copyleaks. Tocá **Configurar** para abrir `/admin/settings/content-providers/plagiarism`.
   - **Escritores IA** — conectores de redacción con IA: Writesonic, Copy.ai, Rytr y Simplified por API; GrowthBar, ParagraphAI y Anyword en modo manual. Tocá **Configurar** para abrir `/admin/settings/content-providers/ai-writers`.
3. En la pantalla de **Investigación y citas** podés cargar:
   - **Proveedor por defecto** (el que se usa si no indicás otro; viene en DuckDuckGo).
   - **URL SearxNG** (si tenés un servidor propio de búsqueda).
   - **Tavily API key** y **SerpAPI key** (claves de los servicios de búsqueda pagos).
   - **Firecrawl endpoint** y **Firecrawl API key** (para leer páginas web completas).
4. En la pantalla de **Originalidad** podés cargar:
   - **Activar verificación** (Sí/No).
   - **Provider por defecto**: Local (embeddings), DuckDuckGo Lite, SearxNG self-hosted o Copyleaks API.
   - **URL SearxNG**, **Endpoint Copyleaks** y **API key Copyleaks**.
5. En la pantalla de **Escritores IA** cada conector tiene su propio flag **Activado/Desactivado** (todo desactivado por defecto):
   - Los conectores **API** (Writesonic, Copy.ai, Rytr, Simplified) piden la **API key** del proveedor (se guarda cifrada) y un campo extra según el proveedor (Content Type de Writesonic, Workflow ID de Copy.ai, plantilla de Simplified). Usá **Probar conexión** para validar.
   - Los conectores **manuales** (GrowthBar, ParagraphAI, Anyword) no tienen API pública: el panel te da un **prompt empaquetado** para usar en el servicio y volver a pegar el resultado.
   - En ambos casos, el texto generado entra como **borrador pendiente de revisión**: nada se publica sin aprobación humana.
6. Tocá **Guardar** en cada pantalla. Vas a ver el mensaje "Configuración guardada".

> [!TIP] 💡
> Las claves ya cargadas aparecen ocultas (••••••••). Si dejás el campo en blanco o con los puntos, se conserva la clave anterior; solo se guarda un valor nuevo cuando escribís algo distinto.

> [!WARNING] ⚠️
> **Guardé una clave pero sigo sin resultados de búsqueda.** Revisá que la clave sea de la cuenta correcta y no haya expirado, y que el proveedor por defecto coincida con el servicio para el que cargaste la clave (por ejemplo, una key de Tavily no sirve si el proveedor por defecto es SerpAPI).

> [!WARNING] ⚠️
> **No encuentro qué clave necesito.** No hace falta cargar todos los proveedores: con DuckDuckGo (gratuito, sin clave) la investigación web ya funciona. Tavily, SerpAPI y Copyleaks son opcionales y de pago.

## Guías relacionadas

- [PLAGIARISM](/admin/docs/guides/PLAGIARISM.md) — Cómo funciona la verificación de originalidad en los borradores.
- [RESEARCH_CITATIONS](/admin/docs/guides/RESEARCH_CITATIONS.md) — Cómo investigar con fuentes web y citas.
- [Escritores IA](/admin/docs/guides/CONTENT_PROVIDERS.md) — Guías por conector: Writesonic, Copy.ai, Rytr, GrowthBar, Simplified, ParagraphAI y Anyword.
- [SETTINGS_PANEL](/admin/docs/guides/SETTINGS_PANEL.md) — Panorama general de la configuración del panel.

→ Volvé al [Índice de guías](/admin/docs/guides/INDEX.md).
