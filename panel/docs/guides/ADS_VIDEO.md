---
title: "Video en creativos de Meta Ads"
description: Creá creativos publicitarios de video para Meta Ads desde el panel: asigná el video con Asset IDs JSON y conocé el límite de tamaño y el estado real de la publicación.
audience: user
tags: [guides, ads, meta, video, creativos]
last_verified: 2026-11-12
status: draft
---
# 🎬 Video en creativos de Meta Ads

El módulo **Ads** permite armar creativos de **video** para cuentas de Meta Ads: el panel toma el video de tu biblioteca de recursos y, al publicar, lo sube a la biblioteca de videos de la cuenta de Meta (con subida resumible, en partes de 4 MB) y crea el creativo con `video_data`, listo para usar en campañas.

> [!NOTE]
> Por ahora el soporte de video es **solo para Meta Ads**. Si intentás publicar un creativo de video en otro canal (LinkedIn, X, TikTok, Pinterest), el panel lo rechaza con un mensaje claro antes de llamar a la red.

## 1. Requisitos

1. Una **cuenta de Meta Ads** conectada en **Redes sociales → Publicidad → Cuentas de publicidad** (`/admin/ad-accounts`), con el permiso `ads_management` y estado activo.
2. Un **video subido** a la biblioteca: andá a **Administrar → Biblioteca de recursos** (`/admin/assets`), presioná **Subir asset** y cargá el archivo (tipo video).
3. Tu usuario necesita permiso de gestión de Ads (`ads.manage`).

## 2. Crear el creativo de video

1. Andá a **Redes sociales → Publicidad → Creativos** (`/admin/ads/creatives`) y presioná **Nuevo creativo**.
2. Completá el formulario:
   - **Cuenta de publicidad**: tu cuenta de Meta Ads.
   - **Nombre**: un nombre interno para reconocerlo.
   - **Tipo de creativo**: **Video**.
   - **Título** y **Body / texto principal**: el copy del anuncio (el cuerpo se usa como mensaje principal del video).
   - **Call to action** y **URL destino** (opcionales): si no ponés URL, el creativo se publica **sin botón de acción** (no se inventa ningún link).
   - **Asset IDs JSON**: acá va el video. Es una lista con el ID del asset, por ejemplo `[42]`.
   - **Estado**: dejalo en **Activo**.
3. Presioná **Crear creativo**.

> [!TIP]
> ¿Dónde encuentro el ID del asset? En la **Biblioteca de recursos**, abrí el video con el botón **Editar**: el número de la dirección es el ID (si la dirección es `/admin/assets/42`, el ID es `42`). Podés incluir más de uno en la lista, pero para video se usa el primero.

> [!NOTE]
> El formulario **no** tiene selector visual de video ni modo sincronizado: el único campo para asignar assets es **Asset IDs JSON**.

## 3. Publicar en la red: estado actual

**Importante:** hoy la pantalla de Creativos **no tiene botón para publicar** en la red. Lo que existe, verificado:

- El servidor sí tiene el endpoint de publicación (`POST /admin/ads/creatives/:id/push`), que valida el creativo, sube el video a Meta con subida resumible (partes de 4 MB) y crea el creativo con `video_data`. Los mensajes de error de esa publicación son los de la tabla de la sección 6.
- El flujo con **botón de publicación** en la pantalla es **Promocionar publicación** (**Redes sociales → Publicidad → Promocionar publicación**, `/admin/publications`): desde una publicación existente, el panel crea la estructura completa (campaña, conjunto, creativo y anuncio) en modo borrador y la pantalla de resultado ofrece el botón **Push to network**, que encola la publicación real en la plataforma.

Si necesitás publicar un creativo de video puntual, hoy la vía es el flujo de **Promocionar publicación**. La falta del botón en Creativos es un hueco conocido de producto, no un error tuyo.

## 4. Límite de tamaño

La variable de entorno `PANEL_ADS_VIDEO_MAX_MB` define el tamaño máximo del video en megabytes:

- **Default:** 100 MB
- **Tope:** 500 MB (valores mayores se recortan al máximo)

Definila en el entorno del servicio (por ejemplo, en el `.env` o en el unit de `systemd`) y reiniciá el panel para que tome efecto.

## 5. Scoping multi-tenant

Cada creativo, campaña, conjunto de anuncios, cuenta y métrica queda **asociada al tenant** del usuario que la creó. Un usuario de un tenant:

- Solo ve sus propias campañas, creativos y cuentas en los listados.
- Recibe **403 Prohibido** si intenta abrir el detalle de un recurso de otro tenant.
- Crea recursos nuevos siempre con su propio `tenant_id`.

El usuario **dueño** (sin tenant) sigue viendo todo, como antes.

## 6. Solución de problemas

Estos son los mensajes reales que devuelve el servidor al publicar un creativo de video:

| Síntoma | Causa probable | Acción |
| --- | --- | --- |
| «El video supera el tamaño máximo permitido de X MB» | El asset supera `PANEL_ADS_VIDEO_MAX_MB` | Subí un video más liviano o aumentá el límite (tope 500) y reiniciá. |
| «El creativo de video necesita un asset de video asignado» | El creativo no tiene asset o el primero no es tipo video | Editá el creativo y cargá el ID del asset de video en **Asset IDs JSON**. |
| «No se encontró el archivo del video en el servidor» | El asset quedó huérfano (falta el archivo en disco) | Volvé a subir el video en la biblioteca y actualizá el ID. |
| «Este canal no soporta la subida de videos» | La cuenta no es de Meta Ads | Usá una cuenta Meta o un creativo de imagen. |
| «Error al subir el video: …» | Meta rechazó la subida (formato, permisos, token) | Verificá el permiso `ads_management`, el token y que el formato sea MP4. |
| «Error al publicar creativo: …» | Meta rechazó la creación del creativo | Revisá el mensaje: suele ser copy o URL inválidos. |

## 7. Limitaciones conocidas

- **Solo Meta Ads** soporta video por ahora; los demás conectores no implementan la subida de videos y el push se rechaza con aviso.
- La publicación desde la pantalla de Creativos no tiene botón (ver sección 3).
