---
title: Publicar contenido en redes y blog
description: Cómo publicar un borrador aprobado en tus sitios web y redes sociales, agendar publicaciones y usar el asistente de deploy.
audience: editor, admin
last_verified: 2026-11-12
status: verified
tags: [publish, deploy, scheduling]
---

Esta guía muestra cómo llevar un borrador aprobado a tus sitios web (blog) y redes sociales, cómo programar publicaciones y cómo usar el asistente de deploy masivo.

> [!IMPORTANT]
> Solo se puede publicar contenido **aprobado por un administrador**. Si sos editor, pasá por la revisión primero: [[REVIEW_WORKFLOW]].

## Antes de publicar

- **Aprobación**: el borrador tiene que estar en estado `approved` (aprobado por un admin). Ver [[REVIEW_WORKFLOW]].
- **Destinos conectados**: las cuentas de redes y sitios web que elijas tienen que estar conectadas y con token válido. Si una cuenta se desconectó, la publicación falla con error de autenticación. Ver [SOCIAL_ACCOUNTS](/admin/docs/guides/SOCIAL_ACCOUNTS.md).
- **Imagen hero**: si el contenido fue generado con imagen, el checkbox "Incluir imagen hero" viene marcado por defecto. Desmarcalo si no querés publicar la imagen.
- **Video**: para publicar en YouTube o TikTok tenés que elegir un **proyecto de video** en el formulario (es requerido). Ver [[GENERATE_VIDEO]].

## Publicar un borrador aprobado

1. Andá a **Revisar y publicar → Revisar** (`/admin/review`) y abrí el borrador aprobado, o abrilo directo desde `/admin/review/:id`.
2. En la tarjeta **Publicar** (o **Republicar** si ya fue publicado antes):
   - Marcá los **destinos**: tus sitios web (blog) y las cuentas de LinkedIn (personal, página o comunidad), X, Facebook, Instagram, Bluesky, TikTok, Pinterest, Google Business, YouTube, Threads y Mastodon que quieras.
   - Confirmá el checkbox **Incluir imagen hero** según corresponda.
   - Si elegís YouTube o TikTok, seleccioná el **proyecto de video** de la lista.
3. Elegí **Ahora** o **Agendar**:
   - **Ahora**: se publica inmediatamente al enviar el formulario.
   - **Agendar**: elegí fecha y hora; la publicación queda `pending` (programada) hasta que el programador interno la procese.
4. Confirmá. El panel muestra el resultado de cada destino y redirige a **Ver qué pasó → Publicaciones** (`/admin/publications`).

> [!TIP]
> Si necesitás ajustar el texto antes de publicar, usá **Regenerar** desde el detalle del borrador para crear otra variante sin perder el original. Ver [[GENERATE_CONTENT]].

## Publicaciones programadas

Las publicaciones agendadas se guardan con estado `pending` y su fecha en `scheduled_at`. El panel corre un **programador interno** que revisa periódicamente las publicaciones pendientes cuya hora llegó y las publica solo. No hace falta cron del sistema ni ventanas abiertas.

Para reprogramar una publicación pendiente, usá el [[EDITORIAL_CALENDAR]]: arrastrá la tarjeta a otro día u hora, o abrí el detalle y agendala de nuevo.

## Republicar contenido ya publicado

Desde **Ver qué pasó → Publicaciones** (`/admin/publications`):

1. Buscá la publicación y tocá **Ver borrador** para abrir su borrador original.
2. En el detalle del borrador, la tarjeta dice **Republicar**: elegí destinos, imagen, video y horario como en una publicación nueva.
3. Confirmá. Se crea una publicación nueva vinculada al mismo borrador.

> [!WARNING]
> El límite de tu plan (`posts_per_month`) cuenta cada publicación nueva, incluidas las republicaciones. Si llegaste al tope mensual, el panel te avisa con el mensaje del plan y la opción de ampliar el plan.

## Deploy masivo con el asistente

El asistente **Build & Deploy** (`/admin/deploy`) es un wizard de 5 pasos para publicar varios contenidos a la vez y actualizar el sitio:

1. **Contenido**: elegí borradores aprobados para publicar y/o publicaciones anteriores para republicar.
2. **Destinos**: confirmá las cuentas y sitios web destino.
3. **Build**: el panel compila el contenido (blog y assets).
4. **Deploy**: sube el build a tu hosting.
5. **Publicar**: dispara las publicaciones en redes de los contenidos elegidos.

> [!IMPORTANT]
> El paso **Publicar** del asistente exige un deploy exitoso previo en la misma corrida: el botón de publicar se habilita recién cuando el deploy terminó bien.

## Errores comunes

| Mensaje | Qué significa | Solución |
| --- | --- | --- |
| "Límite de publicaciones mensuales alcanzado." (o mensaje del plan con la cantidad) | Llegaste al tope `posts_per_month` de tu plan | Esperá al mes siguiente o ampliá tu plan |
| "Error publicando en X" (o el nombre de la red) | Falló la API de esa red: token vencido, cuenta desconectada o rate limit | Revisá la conexión de la cuenta en el panel y reintentá; algunas redes (IG, FB, TikTok, LinkedIn) limitan la frecuencia |
| La publicación agendada no sale a la hora | El programador interno procesa en intervalos; puede haber demora de unos minutos | Esperá el próximo ciclo y revisá `/admin/publications` y [[ANALYTICS]] |
| No aparece la opción de publicar | El borrador no está aprobado por un admin | Pedí la aprobación siguiendo [[REVIEW_WORKFLOW]] |

## Guías relacionadas

- [[REVIEW_WORKFLOW]] — aprobación de borradores
- [[EDITORIAL_CALENDAR]] — programación visual
- [[GENERATE_CONTENT]] — creación y regeneración de contenido
- [[GENERATE_VIDEO]] — proyectos de video para YouTube/TikTok
- [SOCIAL_ACCOUNTS](/admin/docs/guides/SOCIAL_ACCOUNTS.md) — conectar cuentas de redes
- [DEPLOY](/admin/docs/guides/DEPLOY.md) — detalle del asistente Build & Deploy
- [[ANALYTICS]] — resultado de tus publicaciones
