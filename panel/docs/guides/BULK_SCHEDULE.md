---
title: Carga masiva de publicaciones
description: Programá decenas de publicaciones de una sola vez subiendo un archivo CSV. Vista previa con detección de errores fila por fila antes de confirmar.
audience: user
tags: [publicación, programación, csv, importación]
last_verified: 2026-11-12
status: verified
---

# 📦 Carga masiva de publicaciones

La **Carga masiva** (`/admin/bulk-schedule`) te permite programar muchas publicaciones de una sola vez, subiendo un archivo CSV (una tabla de texto) con título, contenido, canal y fecha de cada post. Antes de confirmar, el panel te muestra una vista previa y te avisa qué filas tienen errores.

## Para qué sirve

- Crear de golpe decenas de borradores ya programados (hasta **500 filas** por archivo).
- Cada fila del archivo genera un borrador y su publicación programada en el canal elegido.
- Todo lo que subas queda **pendiente de aprobación**: nada se publica sin pasar primero por la revisión.
- El **Historial de cargas** guarda cada importación con sus aciertos y errores, para que puedas revisar qué pasó.

## Cómo usarlo

1. Andá a **Carga masiva** (`/admin/bulk-schedule`) desde el menú principal.
2. **Descargá la plantilla**: en la tarjeta "1. Descargar plantilla", tocá **Descargar plantilla**. Ese archivo CSV ya trae el encabezado correcto y dos ejemplos listos para completar.
3. **Completá el archivo** con un editor de planillas (Excel, Google Sheets, LibreOffice). Columnas obligatorias:
   - `title` — el título del post.
   - `content` — el texto completo.
   - `channel` — el canal, escrito exactamente así: `blog`, `linkedin_personal`, `linkedin_page`, `linkedin_community`, `twitter`, `facebook_page`, `instagram`, `bluesky`, `tiktok`, `pinterest` o `google_business`.
   - `scheduled_at` — fecha y hora de programación en formato `2026-08-10T09:00:00Z` (año-mes-día, letra T, hora).
   
   Columnas opcionales: `status` (`pending`, `approved`, `rejected` o `published`; si no ponés nada, queda `pending`), `image_url` (dirección de una imagen), `tags` (separadas por comas o puntos y coma) y `content_type` (`post` o `article`; si no ponés nada, el panel lo decide solo: más de 1000 caracteres = artículo).
4. **Subí el CSV**: en "2. Subir CSV", elegí el archivo (solo `.csv`, máximo 500 filas) y tocá **Vista previa**.
5. **Revisá la vista previa**: el panel te muestra cuántas filas son válidas y cuántas tienen errores, con detalle fila por fila (por ejemplo: "Fila 4 · channel: Canal no válido"). Debajo ves la tabla con título, canal, fecha, tipo, etiquetas e imagen de cada fila válida.
6. **Confirmá**: tocá **Confirmar y agendar N publicaciones**. Vas a ver el mensaje "Importación completada: X exitosas, Y errores".
7. **Verificá el historial**: en "Historial de cargas" aparece tu importación con el total, las exitosas, los errores y el estado. Con el botón **Ver errores** desplegás el detalle fila por fila.

## Consejos

> [!TIP] 💡
> Aunque haya filas con error, las válidas se importan igual: el botón de confirmar cambia a un estilo más discreto para avisarte, pero sigue funcionando. Corregí solo las filas que fallaron y subí un segundo archivo.

> [!TIP] 💡
> Si tu planilla separa las columnas con punto y coma (`;`) en vez de coma, el panel puede interpretar mal el archivo. Guardalo como "CSV (separado por comas)".

> [!TIP] 💡
> Las comillas dentro del texto no son problema: el formato escapa las comillas dobles (`""`). Con la plantilla descargada no tenés que preocuparte por el formato.

## Problemas comunes

> [!WARNING] ⚠️
> **"Faltan columnas obligatorias: …"** — El encabezado del CSV no tiene alguna de las 4 columnas obligatorias o está mal escrito (por ejemplo `titulo` en vez de `title`). Comparalo con la plantilla descargada y corregí los nombres de la primera fila.

> [!WARNING] ⚠️
> **"Formato de fecha inválido. Usá ISO 8601, ej: 2026-08-10T09:00:00Z"** — La fecha de `scheduled_at` no respeta el formato. Usá siempre año-mes-día, letra `T`, hora:minutos y `Z` al final, como en el ejemplo.

> [!WARNING] ⚠️
> **"Canal no válido: …"** — El nombre del canal no coincide con ninguno de la lista (es sensible a mayúsculas y guiones). Copialo tal cual de la plantilla: `linkedin_personal`, `facebook_page`, etc.

> [!WARNING] ⚠️
> **"Debe subir un archivo CSV"** — El formulario llegó sin archivo. Elegí el `.csv` con el selector de archivos antes de tocar Vista previa.

> [!WARNING] ⚠️
> **"Límite de 500 filas por archivo excedido"** — El archivo tiene más de 500 publicaciones. Partilo en varios CSV de hasta 500 filas e importalos por separado; el historial registra cada carga.

> [!WARNING] ⚠️
> **Subí el archivo pero no veo las publicaciones programadas** — Las filas importadas crean borradores pendientes; revisalos en la bandeja de revisión antes de que salgan publicados. Mirá también el historial de cargas por si alguna fila falló al guardarse.

## Guías relacionadas

- [PUBLISH_CONTENT](/admin/docs/guides/PUBLISH_CONTENT.md) — Programar publicaciones de a una.
- [REVIEW_WORKFLOW](/admin/docs/guides/REVIEW_WORKFLOW.md) — Aprobar los borradores cargados en masa.
- [EDITORIAL_CALENDAR](/admin/docs/guides/EDITORIAL_CALENDAR.md) — Ver y reordenar todo lo programado en un calendario.

→ Volvé al [Índice de guías](/admin/docs/guides/INDEX.md).
