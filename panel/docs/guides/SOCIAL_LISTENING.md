---
title: Social Listening
description: El módulo Social Listening (/admin/listening) permite monitorear menciones de palabras clave, hashtags o cuentas en redes sociales. Se crean consultas…
audience: user
tags: [guides, social, listening]
last_verified: 2026-11-12
status: draft
---
> [!TIP]
> El listening se basa en consultas. Creá una query con palabras clave, hashtags o menciones, activala y sincronizá para traer resultados de redes soportadas.

# 👂 Social Listening

El módulo **Social Listening** (`/admin/listening`) permite monitorear menciones de palabras clave, hashtags o cuentas en redes sociales. Se crean consultas persistentes, se sincronizan manualmente y se analiza el sentimiento de las menciones recopiladas.

![Social listening](/admin/help-screenshots/dashboard.png)

## ¿Qué hace esta pantalla?

- Muestra las **consultas** creadas y las **menciones** recopiladas.
- Permite crear, editar, activar/pausar y eliminar consultas.
- Soporta redes: Bluesky, X/Twitter y Google Business (reseñas).
- Calcula estadísticas de sentimiento (`positive`, `neutral`, `negative`) y una tendencia temporal.
- Permite importar menciones manualmente por CSV.

## ¿Por qué es útil?

Escuchá lo que se dice de tu marca, productos o competidores en redes públicas, centralizá las menciones en el panel y detectá oportunidades o crisis antes de que escalen.

## Requisitos previos

- Permiso `listening.view` para ver y `listening.manage` para administrar consultas.
- Para X/Twitter: tener configurado un `bearerToken`.
- Para Google Business: tener reseñas sincronizadas previamente.

## Paso a paso

### Crear una consulta

1. Andá a **Redes sociales → Escucha social** (`/admin/listening`).
2. Completá el formulario de nueva query:
   - **Nombre**.
   - **Consulta** (palabras clave, hashtags, menciones).
   - **Redes** separadas por coma (por ejemplo `bluesky,twitter,google_business`).
3. Guardá. La query se crea en estado `paused`.

### Activar y sincronizar

1. En la lista de consultas, hacé clic en **Activar** para cambiar a `active`.
2. Hacé clic en **Sincronizar ahora**.
3. El sistema consulta las APIs, guarda las menciones y analiza el sentimiento.

### Revisar menciones

1. Seleccioná una query para filtrar sus menciones.
2. Cada mención muestra: red, autor, contenido, URL, fecha y sentimiento.
3. Podés actualizar el sentimiento manualmente si es necesario.

### Importar menciones por CSV

1. Abrí el formulario de importación de una query.
2. Subí un CSV con columnas como `external_item_id`, `network`, `author_name`, `author_handle`, `content`, `url`, `published_at`.
3. El sistema importa las filas y analiza sentimiento en segundo plano.

## Formato CSV esperado

```csv
external_item_id,network,author_name,author_handle,content,url,published_at
12345,manual,Juan Pérez,jperez,"Muy buen servicio",https://example.com,2026-08-15T10:00:00Z
```

## Errores comunes

| Síntoma | Causa probable | Solución |
|---|---|---|
| "Nombre y consulta son obligatorios" | Campos vacíos. | Completá ambos campos. |
| No trae menciones de Twitter/X | No hay bearer token configurado. | Configuralo en las variables del panel. |
| "Red no soportada" | Se incluyó una red fuera de la lista. | Usá `bluesky`, `twitter` o `google_business`. |
| CSV vacío o sin IDs válidos | Faltan `external_item_id` o el formato es incorrecto. | Revisá las columnas. |

## Guías relacionadas

- [[SOCIAL_ACCOUNTS]] — Conectar las cuentas sociales.
- [[UNIFIED_INBOX_REPLY]] — Responder menciones desde el inbox.
- [[COMPETITOR_BENCHMARK]] — Benchmarking de competidores.

→ Volvé al [[INDEX|Índice de guías]].
