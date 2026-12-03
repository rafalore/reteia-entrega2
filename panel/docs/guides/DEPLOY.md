---
title: Build & Deploy del sitio
description: Publicá contenido aprobado en tus canales y subí el sitio web con el asistente de 5 pasos de /admin/deploy: Contenido, Destinos, Build, Deploy y Publicar.
audience: user
tags: [guides, deploy, build, sitio, web, publicar]
last_verified: 2026-11-12
status: draft
---
# 🚀 Build & Deploy del sitio

La pantalla **Build & Deploy** (`/admin/deploy`) es un asistente de 5 pasos que te lleva de punta a punta: elegís qué contenido publicar, dónde publicarlo, compilás el sitio, lo subís a tus servidores y recién ahí publicás en las redes sociales.

> [!TIP]
> También podés entrar desde el acceso rápido **Build & Deploy** que aparece en la pantalla de inicio del panel.

## Qué hace

- Junta en un solo lugar los **borradores aprobados** y las **publicaciones ya hechas** (para republicar).
- Te deja elegir **destinos**: sitios web y cuentas de redes sociales.
- **Compila el sitio** (build) y lo **sube** a los servidores que elijas (deploy).
- **Publica el contenido** en las cuentas sociales seleccionadas.

## Antes de empezar

- Tené **borradores aprobados** (o publicaciones para republicar) esperando.
- Los sitios web de destino se configuran en **Sitios web** (`/admin/websites`), con método `ssh_rsync`, `local` o `webhook`. Si no hay ninguno cargado, el paso 4 te va a avisar.
- Solo los usuarios con rol **admin** pueden ejecutar build, deploy y publicación.

## Los 5 pasos

### Paso 1: Seleccionar contenido

1. Marcá con la casilla los **borradores aprobados** o las **publicaciones** que quieras publicar. Si hay muchos, usá el filtro **"Filtrar por título..."**.
2. Presioná **Continuar a destinos**. (El botón se activa cuando marcás al menos uno.)

### Paso 2: Elegir destinos

1. Marcá los **sitios web** y las **cuentas sociales** donde se va a publicar: LinkedIn, X, Facebook, Instagram, Bluesky, TikTok, Pinterest, Google Business, YouTube y Threads. Cada grupo tiene su **Seleccionar todos**.
2. Las cuentas inactivas aparecen deshabilitadas. En LinkedIn, el botón **Probar** verifica la conexión antes de publicar.
3. **Opciones avanzadas** (opcional): incluir la imagen hero, usar una **composición renderizada** como hero, o adjuntar el **video final** de un proyecto de video (para canales que soportan video).
4. Presioná **Continuar a build**.

### Paso 3: Build

1. Presioná **Ejecutar Build**. El panel compila el sitio y genera las carpetas `dist-final-ar/` y `dist-final-py/`.
2. Esperá: puede tardar varios minutos. **No cierres la pestaña.**
3. Si el build sale bien, se habilita **Continuar a deploy**. Si falla, el error aparece en la salida de abajo.

### Paso 4: Deploy

1. Marcá a **qué sitios web** subir lo compilado.
2. Presioná **Ejecutar Deploy** y esperá la transferencia.
3. Si el sitio tiene una URL de verificación cargada, el panel la consulta al terminar y muestra el código HTTP en la salida (un `200` significa que el sitio quedó bien).
4. Presioná **Continuar a publicar**.

### Paso 5: Publicar en redes

1. Presioná **Publicar en redes seleccionadas**.
2. Revisá el resultado canal por canal en la pantalla.
3. Si querés empezar de cero con otro contenido, presioná **Reiniciar wizard**.

> [!WARNING]
> El deploy y la publicación son **manuales**: nada se sube ni se publica sin tu clic. Y siempre hacé el **build antes del deploy**, nunca al revés.

## Errores comunes

| Síntoma | Causa probable | Solución |
|---|---|---|
| "No hay sitios web configurados" | Falta cargar el destino | Creá el sitio en `/admin/websites` y volvé al paso 4 |
| "Solo administradores pueden ejecutar build / deploy / publicar" | Tu usuario no es admin | Pedile a un administrador que lo haga o que te dé el rol |
| No se habilita "Continuar a deploy" | El build no terminó o falló | Revisá la salida, corregí y presioná **Ejecutar Build** de nuevo |
| "No seleccionaste ningún destino de deploy" | No marcaste sitios en el paso 4 | Marcá al menos uno y repetí el deploy |

## Véase también

- [WEBSITES_CONNECTOR](/admin/docs/guides/WEBSITES_CONNECTOR.md) — cómo cargar los sitios web de destino.
- [REVIEW_WORKFLOW](/admin/docs/guides/REVIEW_WORKFLOW.md) — cómo aprobar borradores para que aparezcan en el paso 1.
- [UPDATES](/admin/docs/guides/UPDATES.md) — actualizaciones del sistema.
