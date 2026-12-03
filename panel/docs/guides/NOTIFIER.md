---
title: Notificaciones
description: Configurá alertas por email y Slack desde la pantalla Configuración de notificaciones: canales, destinatarios por evento, email de respaldo y aviso de prueba.
audience: user
tags: [guides, notifier, notificaciones]
last_verified: 2026-11-12
status: draft
---
# 🔔 Notificaciones

Configurá alertas por email y Slack para eventos importantes del panel.

> [!TIP]
> Si no sabés por dónde empezar, seguí las secciones en orden: primero los canales (email y Slack), después los destinatarios, y al final mandá un aviso de prueba.

## Qué hace

El notificador avisa cuando pasa algo importante en el panel:

- Una generación de contenido termina o falla.
- Una publicación agendada sale bien o falla.
- Llega un resumen diario o un reporte semanal.
- Un cliente aprueba o deja feedback.

Los avisos salen por **email** (a los destinatarios que elijas) y por **Slack** (si lo configuraste).

## Dónde está la pantalla

Andá a **Configurar → Configuración** y, en el grupo **Usuarios y sistema**, presioná la tarjeta **Notificaciones**. También podés entrar directo a `/admin/settings/notifications`.

La pantalla se llama **Configuración de notificaciones** y tiene cuatro bloques: los dos canales, los destinatarios por evento, el email de respaldo y la prueba.

## Requisitos previos

- Un canal de email activo en **Configurar → Email** (`/admin/email-configs`). Ver [[EMAIL_CHANNEL]].
- Para Slack: el conector configurado en **Configurar → Slack** (`/admin/settings/slack`). Ver [[SLACK_NOTIFICATIONS]].
- Permisos: necesitás permiso de lectura de configuración para ver la pantalla y de edición para cambiarla.

## Paso a paso

1. Abrí **Configurar → Configuración → Notificaciones** (`/admin/settings/notifications`).
2. Revisá los canales:
   - **Canal: Email** muestra cuántos canales de email activos tenés. Si dice **Sin canales activos**, presioná **Configurar canales de email** y cargá uno.
   - **Canal: Slack** muestra **Activo** o **Inactivo**. Si está inactivo, presioná **Configurar Slack** y completá el webhook.
3. Agregá destinatarios en **Destinatarios por evento**: escribí el **Email**, el **Nombre** (opcional), marcá los **Eventos** que querés que reciba y presioná **Agregar**.
4. Cargá el **Email de respaldo**: si un evento no tiene ningún destinatario, el aviso se manda a esa dirección. Presioná **Guardar**.
5. Presioná **Enviar aviso de prueba** en el bloque **Prueba** para verificar que el email llega bien.

## Eventos disponibles

Al agregar un destinatario podés marcar uno o más de estos eventos:

- Generación completada
- Generación fallida
- Publicación agendada exitosa
- Publicación agendada fallida
- Resumen diario
- Reporte semanal
- Aprobación / feedback de cliente

**Regla simple:** si no marcás ningún evento, el destinatario recibe **todos**. Si un evento no tiene destinatarios, el aviso va al **email de respaldo**.

## Gestionar destinatarios

En la tabla de destinatarios, por cada fila tenés tres acciones:

- **Editar:** desplegá el menú, cambiá email, nombre o eventos, marcá o desmarcá **Activo** y presioná **Guardar**.
- **Desactivar / Activar:** apagá o prendé el destinatario sin borrarlo.
- **Eliminar:** lo borra definitivamente (el panel te pide confirmación).

## La bandeja de avisos del panel

Además del email y Slack, el panel guarda una copia de cada aviso en **Ver qué pasó → Notificaciones** (`/admin/notifications`). Ahí podés marcar cada aviso como leída, marcar todas de una o eliminarlas. Es la lista de alertas del sistema, especialmente errores en publicaciones agendadas.

## Buenas prácticas

- Cargá siempre un **email de respaldo**: es la red de seguridad para eventos sin destinatarios.
- Después de configurar un canal nuevo, mandá el **aviso de prueba**: llega al email de respaldo (o al primer destinatario activo) y confirma que todo funciona.
- Usá **Desactivar** en vez de **Eliminar** si alguien se toma licencia: así no perdés sus eventos.

## Véase también

- [[EMAIL_CHANNEL]] — configuración de canales de email.
- [[SLACK_NOTIFICATIONS]] — configuración de alertas en Slack.
- [[SERVER_SETTINGS]] — ajustes generales del servidor.
