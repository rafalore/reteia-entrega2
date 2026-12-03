---
title: Verificación De Originalidad (Plagiarism Checker)
description: Guía paso a paso para usar el verificador de originalidad integrado en el Panel IA.
audience: user
tags: [guides, plagiarism, verificacion, originalidad, checker]
last_verified: 2026-11-12
status: draft
---
# Verificación de originalidad (plagiarism checker)

Guía paso a paso para usar el verificador de originalidad integrado en el Panel IA.

> [!TIP]
> El verificador es un auxiliar, no la última palabra: revisá siempre el texto marcado antes de publicar.

## 1. ¿Qué hace?

El módulo compara el borrador contra:

1. **Corpus local**: contexto del sitio (`site_context_chunks`), memoria vectorial y cualquier corpus que se pase por opciones.
2. **Búsqueda web**: DuckDuckGo Lite o una instancia propia de SearxNG.
3. **Copyleaks API**: fallback pago por token (cada cliente paga su propia cuenta).

El resultado es un **score 0-100** y un listado de coincidencias con enlaces a las fuentes.

## 2. Requisitos

- Tener al menos un proveedor LLM activo (se usa para embeddings locales; si falla, hay fallback por keywords).
- Permiso `content.plagiarism.check` (roles admin, editor y developer lo tienen por defecto).

## 3. Configurar proveedores

1. Andá a `/admin/settings/content-providers`.
2. Elegí **Originalidad**.
3. Seleccioná el provider por defecto:
   - **Local**: solo similitud interna. Gratis.
   - **DuckDuckGo Lite**: búsqueda web pública. Gratis pero puede rate-limitar.
   - **SearxNG**: tu propia instancia. Gratis y privado.
   - **Copyleaks**: fallback pago. Requiere API key.
4. Si usás SearxNG, ingresá la URL base (ej: `https://searx.tudominio.com`).
5. Si usás Copyleaks, ingresá el endpoint (`https://api.copyleaks.com/v2` por defecto) y la API key. Se cifra en la base de datos.
6. Guardá.

### Enlaces oficiales

- Copyleaks: https://copyleaks.com/
- SearxNG (self-hosted): https://docs.searxng.org/
- DuckDuckGo Lite: https://lite.duckduckgo.com/

## 4. Verificar un borrador

1. Abrí el borrador en **Revisar → Revisar** (`/admin/review/:id`).
2. En el panel **Originalidad** hacé clic en **Verificar originalidad**.
3. Esperá el resultado. El score se muestra como badge:
   - 🟢 **Original** (< 40%)
   - 🟡 **Revisar** (40-69%)
   - 🔴 **Alta similitud** (≥ 70%)
4. Si hay coincidencias, aparecen resaltadas con el porcentaje de similitud y la fuente.
5. Reescribí las frases problemáticas y volvé a verificar.

## 5. Insertar citas

Si una coincidencia es legítima y querés citarla, copiá la URL desde el detalle de fuentes y usá el panel de **Investigación y citas** para guardarla en formato APA o MLA.

## 6. Buenas prácticas

- Corré la verificación siempre antes de aprobar contenido.
- No confíes ciegamente en el score: revisá las fuentes.
- Para textos técnicos propios, el corpus local puede dar falsos positivos con páginas propias del sitio.
- Copyleaks cobra por volumen: controlá el uso desde tu dashboard de Copyleaks.

## 7. Troubleshooting

| Síntoma | Causa probable | Solución |
|---|---|---|
| Score siempre 0 | Texto muy corto o embeddings no disponibles | Verificá que haya un LLM activo o usá fallback por keywords. |
| "Sin fuentes" con DuckDuckGo | Rate limit o cambio de HTML | Esperá unos segundos o configurá SearxNG. |
| Copyleaks devuelve 401 | API key inválida o expirada | Revisá la key en `/admin/settings/content-providers/plagiarism`. |
| Panel no aparece | Falta permiso | Pedile al administrador el permiso `content.plagiarism.check`. |
