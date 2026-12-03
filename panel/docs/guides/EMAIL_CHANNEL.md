---
title: Guía: Canal de Email
description: Todo el email del panel en dos canales — Canal 1 (comunicación interna, SMTP propio) y Canal 2 (campañas masivas con proveedores transaccionales como Brevo, Resend o Mailchimp).
audience: user
tags: [guides, email, channel, guia, canal]
last_verified: 2026-11-12
status: verified
---
> [!INFO]
> **¿Qué es esto y para qué sirve?** El email del panel está dividido en **dos canales** para no mezclar usos: el **Canal 1** envía los avisos internos del sistema (notificaciones, alertas, reportes) con tu propio SMTP, y el **Canal 2** envía **campañas masivas** desde el composer con proveedores transaccionales (Brevo, Resend, Mailchimp). Todo se administra desde un único lugar: **Email** en el menú lateral (`/admin/email-configs`).

# 📧 Guía: Canal de Email

![Canales de email — Canal 1 y Canal 2](/admin/help-screenshots/email-configs.png)

> [!TIP]
> Cada configuración se cifra en la base de datos. El API key nunca se expone en la UI tras guardarse.

---

## Los dos canales

| Canal | Para qué | Dónde se configura |
|---|---|---|
| **Canal 1 — Comunicación interna** | Avisos del sistema: notificaciones de publicación, alertas, reportes programados, email de prueba. | `/admin/email-configs` (tarjeta "Canal 1") |
| **Canal 2 — Sistemas de mailing** | Campañas masivas hacia tus audiencias, enviadas desde el composer. | `/admin/email-configs` (tarjeta "Canal 2") |

> [!WARNING]
> **Nunca uses el SMTP del Canal 1 para enviar masivos.** Los servidores SMTP comunes tienen límites estrictos de envío y tu dominio puede terminar marcado como spam. Los masivos siempre van por el Canal 2 con un proveedor transaccional.

> [!NOTE]
> Las URLs viejas siguen funcionando pero redirigen: `/admin/email` → `/admin/email-configs` y `/admin/settings/email-providers` → `/admin/email-configs` (con aviso de "movido" en este último). Si las tenés en marcadores, actualizalas.

---

## Paso 1 — Configurar el Canal 1 (SMTP interno)

1. Andá a **Email** en el menú lateral (`/admin/email-configs`) y abrí la tarjeta **Canal 1 · Comunicación interna**.
2. Completá host, puerto, usuario, contraseña y el email remitente de los avisos internos.
3. Guardá y tocá **Enviar prueba** para confirmar que el servidor SMTP responde.

---

## Paso 2 — Elegir un proveedor para el Canal 2

| Proveedor | Free tier | API |
|---|---|---|
| Brevo (Sendinblue) | 300 emails/día | [https://api.brevo.com/v3/smtp/email](https://developers.brevo.com/docs/getting-started) |
| Resend | 3.000/mes | [https://api.resend.com/emails](https://resend.com/docs/api-reference/emails/send-email) |
| Mailchimp (Mandrill) | Depende del plan | [https://mandrillapp.com/api/1.0/messages/send.json](https://mailchimp.com/developer/transactional/api/messages/send-new-message/) |
| Reteia mailing | Según tu cuenta | Proveedor propio del panel (API key de tu cuenta de mailing) |

---

## Paso 3 — Crear la configuración del proveedor

1. Desde `/admin/email-configs`, abrí la tarjeta **Canal 2 · Sistemas de mailing**.
2. Tocá **Agregar configuración** y completá:
   - **Proveedor**: Brevo, Resend, Mailchimp o Reteia mailing.
   - **Nombre**: un nombre interno (ej: "Brevo marketing").
   - **API key**: la clave del proveedor.
   - **Endpoint**: opcional. Si lo dejás vacío se usa el endpoint default del proveedor.
   - **Nombre y email remitente**: cómo verán los destinatarios el remitente.
   - **Default**: marcá esta opción para usarla como predeterminada en el composer.
   - **Activo**: desactivala si querés dejarla de usar temporalmente.
3. Guardá.

---

## Paso 4 — Probar la configuración

1. En la tabla de configuraciones, tocá **Test** en la fila del proveedor.
2. El sistema envía un email de prueba al usuario logueado (o al email configurado en el Canal 1 — `/admin/email-configs`).
3. Si llega, la columna **Último test** se actualiza con la fecha.

---

## Paso 5 — Crear una campaña desde el composer

1. Abrí un borrador aprobado en **Revisar** (`/admin/review/:id`).
2. En la sección **Canal Email**:
   - **Asunto**: el asunto principal.
   - **Variantes de asunto (A/B)**: una variante por línea. El sistema elige al azar entre el asunto principal y las variantes.
   - **Audiencia**: una línea por destinatario con formato `email, nombre, tag1, tag2...`.
   - **Configuración de envío**: elegí el proveedor activo.
   - **Programar envío**: opcional. Dejá vacío para enviar ahora.
3. Antes de enviar a toda la audiencia, usá **Enviar test a mí** para verificar asunto, contenido y proveedor.
4. Tocá **Enviar ahora** o **Programar**.

---

## Si algo sale mal

| Síntoma | Causa probable | Solución |
|---|---|---|
| "No hay configuración de email activa" | No hay configs activas o default | Creá una config en `/admin/email-configs` y marcala como default. |
| Error HTTP 4xx/5xx al testear | API key inválida o límites excedidos | Revisá la key en el proveedor y el plan (crédito/free tier). |
| El SMTP del Canal 1 falla | Credenciales o firewall | Verificá host, puerto, usuario y contraseña en el Canal 1 de `/admin/email-configs`. |
| Los emails no llegan | Rebote o spam | Verificá el remitente, SPF/DKIM y la reputación del dominio. |
| El botón **Enviar test a mí** está deshabilitado | No hay configuración de proveedor activa | Creá y activá al menos un proveedor en el Paso 3. |

---

## Links oficiales

- Brevo: <https://developers.brevo.com/docs/getting-started>
- Resend: <https://resend.com/docs/api-reference/emails/send-email>
- Mailchimp Transactional (Mandrill): <https://mailchimp.com/developer/transactional/api/messages/send-new-message/>

→ Volvé al [[INDEX|Índice de guías]].
