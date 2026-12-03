---
title: Post-producción de video
description: Agregá textos animados, branding y audio a un video ya generado, renderizá el resultado final y descargalo o guardalo en la biblioteca de recursos.
audience: user
tags: [guides, video, post, production, produccion, overlays]
last_verified: 2026-11-12
status: draft
---
# 🎬 Post-producción de video

La post-producción toma un video que ya generó el panel y le suma **textos animados**, **branding** de tu empresa y **audio**. Después la **renderizás** y te llevás el MP4 final.

## Qué vas a necesitar

1. Un **video generado** (ver paso 1).
2. Para renderizar, el servidor necesita tener `ffmpeg` instalado. Si falta, el panel te lo avisa al momento de renderizar.
3. Opcional: un **audio generado** para acompañar el video.

## Paso 1: generar el video (si todavía no lo hiciste)

1. Andá a **Crear → Generar video** (`/admin/video`).
2. Completá el formulario y presioná **Generar video**.
3. Esperá a que el job aparezca como **completado** en la tabla **Jobs recientes**. La misma pantalla te muestra el progreso.

## Paso 2: crear el proyecto de post-producción

1. En la tabla **Jobs recientes** de `/admin/video`, buscá el job completado.
2. Presioná **Crear proyecto** en esa fila.
3. El panel crea el proyecto y te abre su pantalla de edición, con el aviso "Proyecto creado. Editá overlays, audio y branding.".

> [!NOTE]
> Los proyectos viven en **Proyectos de post-producción** (`/admin/video-projects`), donde los ves con su estado: Borrador, Renderizando..., Completado o Error. El botón **Crear proyecto** siempre está en la fila del job, en `/admin/video`.

## Paso 3: editar el proyecto

En la pantalla del proyecto (`/admin/video-projects/<número>`) vas a ver tres secciones:

### Textos animados (overlays)

1. Presioná **+ Agregar overlay** para agregar una fila por cada texto.
2. Completá las columnas:
   - **Texto**: lo que se muestra (por ejemplo, "Fibra óptica empresarial").
   - **Inicio (s)** y **Duración (s)**: cuándo aparece y por cuánto tiempo.
   - **X** e **Y**: la posición en pantalla, medida desde la esquina superior izquierda.
   - **Tamaño**, **Color** y **Fuente** (por ejemplo `sans-serif`).
   - **Animación**: `none`, `fade`, `slide-up` o `typewriter`.
3. Para quitar un texto, presioná la **×** de su fila.
4. Repetí para cada frase que quieras mostrar.

> [!EXAMPLE]
> "Fibra óptica empresarial" durante los primeros 2 segundos, y después "Cobertura nacional" del segundo 2 al 4.

### Audio

1. En **Audio generado**, elegí un audio que ya haya terminado de generarse (o dejá "Sin audio adicional").
2. Si no tenés ninguno, presioná **Generar nuevo audio para este proyecto**: se abre el generador de audio ya vinculado a este proyecto.
3. Cuando el audio esté listo, volvé y seleccionalo.

### Branding

- Marcá **Aplicar branding corporativo inferior** para que el video final lleve una barra al pie con el logo, el slogan y los datos de tu empresa, usando la marca que configuraste en el panel.
- No hay opciones de posición ni tamaño: la barra siempre va abajo, con el estilo de tu marca.

### Guardar

- Presioná **Guardar proyecto** para no perder los cambios. La **Vista previa del video** te muestra el video original mientras tanto.

## Paso 4: renderizar el final

1. Revisá que todo esté como querés y presioná **Renderizar final**.
2. Confirmá en el diálogo. El proyecto pasa a estado **Renderizando...** y el panel te avisa cuando termina (notificación "Post-producción completada"; si falla, "Post-producción fallida").

> [!WARNING]
> El renderizado ocurre en el servidor. Videos largos o con muchos overlays pueden tardar varios minutos. Podés salir de la pantalla: el aviso te llega igual.

## Paso 5: bajar o archivar el video final

Cuando el proyecto queda en estado **Completado**, aparecen tres botones junto a la vista previa:

- **Ver resultado final renderizado**: lo abre en una pestaña nueva.
- **Descargar MP4**: baja el archivo a tu computadora.
- **Guardar en assets**: copia el MP4 a la **Biblioteca de recursos** (carpeta `videos`), para reutilizarlo después en publicaciones o creativos. Necesitás permiso de gestión de la biblioteca.

> [!TIP]
> Mantené los videos de 5 a 15 segundos para mejor rendimiento en redes sociales.

## Errores comunes

| Síntoma | Causa probable | Solución |
|---|---|---|
| "ffmpeg no está instalado. Instalalo para renderizar." | Falta `ffmpeg` en el servidor | Pedile a quien administra el servidor que lo instale |
| "El video final todavía no está renderizado." | Apretaste descargar antes de tiempo | Esperá el estado **Completado** y probá de nuevo |
| "Renderizado iniciado. Se notificará al finalizar." | No es un error: el render arrancó | Esperá la notificación de fin |
| El proyecto queda en estado **Error** | Falló el renderizado | Volvé a presionar **Renderizar final**; si repite, revisá los overlays y el audio |

## Véase también

- [GENERATE_VIDEO](/admin/docs/guides/GENERATE_VIDEO.md) — cómo generar el video base.
- [AUDIO_GENERATION](/admin/docs/guides/AUDIO_GENERATION.md) — cómo generar el audio.
- [FFMPEG_HELPER](/admin/docs/guides/FFMPEG_HELPER.md) — ayuda con `ffmpeg` en el servidor.
