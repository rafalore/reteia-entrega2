---
title: Generar Audio
description: 1. Generá o subí un video en /admin/video. 2. Andá a /admin/video-projects y creá un proyecto desde el video. 3. En Audio, seleccioná el audio job generado. 4.…
audience: user
tags: [guides, audio, generation, generar]
last_verified: 2026-11-12
status: draft
---
> [!TIP]
> Generá música, efectos de sonido o voice-over para acompañar tus videos y publicaciones.

# 🔊 Generar Audio

## ⚙️ Configurar proveedor

1. Andá a **Configurar → Multimedia → Configuración de audio** (`/admin/audio-configs`).
2. Elegí el proveedor:
   - **ElevenLabs**: voice-over, voz sintética.
   - **Stable Audio**: música y FX.
   - **Local**: endpoint propio que devuelva audio.
3. Completá nombre (obligatorio), API key, endpoint (si aplica) y modelo/voice ID.
4. Hacé clic en **Crear** y después en **Test** (aparece en la fila de la config guardada).

> [!INFO]
> Suno y Udio aparecen en la lista de proveedores, pero requieren un flujo manual/web. Para generación automatizada usá ElevenLabs o Stable Audio.

---

## 🎙️ Crear un audio job

1. Andá a **Crear → Audio** (`/admin/audio-jobs`).
2. En el formulario **Nuevo audio**, elegí:
   - Tipo: música / FX / voice-over.
   - Duración aproximada (segundos).
   - Prompt describiendo estilo o mensaje.
3. Vinculalo a un borrador/post si querés que herede el título/contenido.
4. Hacé clic en **Generar audio**.

---

## ⏳ Seguir el progreso

- La pantalla muestra una barra de progreso en tiempo real (SSE).
- Cuando termine, aparece el reproductor y el botón **Descargar**.
- Si falla, se muestra el mensaje de error y se guarda en el job.

---

## 🔗 Mezclar con video

1. Generá o subí un video en **Crear → Generar video** (`/admin/video`).
2. Desde la fila del job en `/admin/video`, hacé clic en **Crear proyecto** (o abrí `/admin/video-projects` y elegí **Editar** en el proyecto).
3. En **Configuración → Audio generado**, seleccioná el audio job completado. Si no tenés uno, usá **Generar nuevo audio para este proyecto**.
4. Guardá el proyecto y hacé clic en **Renderizar final**. El sistema mezcla audio y video con ffmpeg.

> [!WARNING]
> La mezcla requiere que `ffmpeg` esté instalado en el servidor.

---

## 💾 Guardar y reutilizar

- **Descargar MP3/WAV**
- **Guardar en assets** para usarlo en otros proyectos

> [!TIP]
> Para voice-over corporativo, usá ElevenLabs con un voice ID estable y un prompt claro. Para música de fondo, Stable Audio con duración corta (10-20s) suele funcionar mejor.
