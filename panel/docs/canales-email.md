---
title: Canales de Email
description: Los dos canales de email del panel — transaccional (SMTP/API, Email del sistema) y campañas masivas (Reteia Mailing) — cuándo usar cada uno y por qué nunca hay que usar SMTP para envíos masivos.
audience: public
tags: [email, smtp, transaccional, campañas, masivo, envialosimple, reteia mailing]
last_verified: 2026-10-21
status: verified
---

# 📧 Canales de Email

El panel separa el email en **dos canales independientes**. Entender la diferencia evita que los correos importantes (reset de password, alertas) caigan en spam o dejen de salir.

> [!INFO]
> Guías completas: [[EMAIL_CHANNEL]] (canal transaccional) y [[ENVIALOSIMPLE]] (Reteia Mailing). Esta página es el mapa de los dos.

## Canal 1 — Email del sistema (transaccional)

Andá a **Configurar → Email del sistema** (`/admin/email-configs`).

- **Para qué sirve:** correos que manda el panel automáticamente — reset de contraseña, notificaciones, alertas, confirmaciones.
- **Cómo se conecta:** elegís un proveedor (Brevo, Resend, Mandrill o SMTP genérico) y cargás las credenciales.
- **Volumen:** bajo y puntual. Los SMTP tradicionales tienen límites estrictos (decenas o cientos de correos por día/hora).

## Canal 2 — Campañas masivas (Reteia Mailing)

Andá a **Marketing → Reteia Mailing** (`/admin/settings/envialosimple`).

- **Para qué sirve:** newsletters, campañas y envíos en volumen a listas de contactos.
- **Cómo se conecta:** con la **API de Reteia Mailing** (una API key), no con SMTP.
- **Volumen:** alto, pensado para marketing: listas, contactos, campañas, programación y estadísticas de apertura/clic.

> [!WARNING]
> **Nunca uses SMTP para envíos masivos.** El proveedor transaccional puede bloquear tu cuenta o mandar todo a spam. El Canal 2 está hecho exactamente para eso: envía masivo por API, con reputación y métricas propias.

## ¿Qué canal uso?

| Necesitás enviar… | Usá |
|---|---|
| Reset de contraseña, alertas del sistema, notificaciones | Canal 1 — Email del sistema |
| Newsletter o campaña a una lista de contactos | Canal 2 — Reteia Mailing |

## Pasos: dejar los dos canales listos

1. **Transaccional:** andá a **Configurar → Email del sistema** (`/admin/email-configs`), elegí proveedor, cargá las credenciales y tocá **Probar** para recibir un correo de prueba.
2. **Masivo:** andá a **Marketing → Reteia Mailing** (`/admin/settings/envialosimple`), pegá la API key y tocá **Guardar** y luego **Verificar** que el perfil cargue.
3. Revisá que en el Panel de control ([[config-hub]]) la tarjeta **Email** aparezca en verde.

## Si algo sale mal

- **No llega el correo de prueba del Canal 1:** revisá usuario, contraseña/app-key y puerto (587 con STARTTLS suele ser el correcto). Algunos proveedores exigen que el dominio del remitente esté verificado.
- **Reteia Mailing pide configurar la API key:** entrá a `/admin/settings/envialosimple` primero; las pantallas de listas y campañas se habilitan después.
- **Las campañas llegan a spam:** verificá el remitente y dominio en Reteia Mailing; el canal transaccional no afecta la reputación del masivo, y viceversa.

## Relacionadas

- [[EMAIL_CHANNEL]] — configuración detallada del canal transaccional.
- [[ENVIALOSIMPLE]] — listas, contactos y campañas en Reteia Mailing.
- [[UNIFIED_INBOX]] — donde responden los mensajes que te contestan.
- [[config-hub]] — estado general de todas las integraciones.
