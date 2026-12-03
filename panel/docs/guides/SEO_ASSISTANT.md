---
title: Asistente SEO
description: El asistente SEO ayuda a optimizar borradores antes de publicarlos. Analiza título, meta description, estructura de headings, densidad de keywords,…
audience: user
tags: [guides, seo, assistant, asistente]
last_verified: 2026-11-12
status: draft
---
# Asistente SEO

El asistente SEO ayuda a optimizar borradores antes de publicarlos. Analiza título, meta description, estructura de headings, densidad de keywords, legibilidad, enlaces internos/externos y compara el contenido con posts de alto rendimiento recientes.

> [!TIP]
> Usalo sobre el **borrador** antes de publicar: corregir el SEO de un post ya publicado tarda más en impactar.

## 1. Requisitos

- Tener al menos un borrador creado en `/admin/review`.
- (Opcional) Credenciales de Google Search Console para sugerencias de queries reales.
- (Opcional) Cuenta de DataForSEO para sugerencias de keywords con volumen.
- (Opcional) API key de Google Trends para tendencias (la API pública requiere configuración adicional).

## 2. Configurar credenciales

1. Andá a **/admin/seo-settings**.
2. Completá los campos:
   - **Google Search Console → Service account JSON**: pegá el JSON completo de la cuenta de servicio de Google Cloud con permisos de lectura de Search Console.
   - **Site URL**: por ejemplo `sc-domain:example.com` o `https://www.example.com/`.
   - **DataForSEO → Login y Password**: credenciales de tu cuenta.
   - **Google Trends API key**: campo reservado para integraciones futuras.
3. Hacé clic en **Guardar credenciales**.

> Todos los secretos se cifran con `encryptSecret` antes de guardarse en `app_settings`.

## 3. Analizar un borrador

### Desde el asistente completo

1. Andá a **/admin/seo-assistant**.
2. Seleccioná el borrador en el desplegable.
3. Escribí la **keyword principal**.
4. Opcionalmente indicá el canal (por ejemplo `blog`).
5. Hacé clic en **Analizar**.

### Desde el composer

1. Abrí un borrador en **/admin/review/:id**.
2. En el panel **SEO inteligente** escribí la keyword.
3. Hacé clic en **Analizar SEO**.

## 4. Interpretar el score

El score general va de 0 a 100:

- **80-100**: optimización sólida.
- **50-79**: hay margen de mejora; revisá las recomendaciones.
- **0-49**: problemas importantes que conviene resolver antes de publicar.

Tarjetas principales:

- **SEO score**: puntuación global.
- **Legibilidad**: puntuación de facilidad de lectura adaptada al español.
- **Título**: longitud en caracteres (ideal 50-60).
- **Meta**: longitud de la meta description (ideal 150-160).
- **H1 / H2 / H3**: cantidad de headings (ideal un H1, pocos H2/H3).
- **Densidad keyword**: porcentaje de apariciones de la keyword (ideal 1-3%).
- **Enlaces int / ext**: cantidad de enlaces internos y externos.
- **Palabras**: recuento total.

## 5. Recomendaciones y checklist

Cada recomendación aparece como un ítem de checklist. Algunas comunes:

- "Agregá una meta description de 150-160 caracteres."
- "Incluí la keyword principal en el título."
- "Incluí exactamente un H1 con la keyword principal."
- "Agregá al menos un enlace interno."
- "Ajustá la densidad de keyword al rango 1-3%."

Marcá las recomendaciones que ya resolviste para hacer seguimiento.

## 6. Sugerencias de keywords

Si configuraste GSC o DataForSEO, el panel muestra sugerencias adicionales:

- **GSC**: queries reales que trajeron clics en los últimos 30 días, ordenadas por clics.
- **DataForSEO**: keywords relacionadas con volumen de búsqueda estimado.
- **Google Trends**: reservado para futuras integraciones.

## 7. Guardar un análisis

1. Después de analizar, hacé clic en **Guardar análisis**.
2. El resultado se almacena en la tabla `seo_analyses` vinculado al borrador.
3. Podés consultar el análisis más reciente desde el botón **Abrir asistente →**.

## 8. Permisos

- El permiso `content.seo.analyze` permite usar el asistente.
- Está incluido por defecto en los roles **admin** y **editor**.

## 9. Solución de problemas

- **No aparecen sugerencias**: verificá que las credenciales estén guardadas y que el sitio de GSC tenga datos de los últimos 30 días.
- **Score muy bajo**: revisá si faltan H1, meta description o si la densidad de keyword está fuera de rango.
- **Error al analizar**: el borrador debe tener `id` válido y contenido no vacío.

## 10. Véase también

- [Revisión y aprobación](REVIEW_MANAGEMENT.md)
- [Predicción de engagement](ENGAGEMENT_PREDICTOR.md) (próximamente)
