---
title: Guía De Configuración: WhatsApp Business API (RETIRADA / LEGACY)
description: Este documento explica paso a paso cómo habilitar el conector de WhatsApp Business en el panel Reteia.
audience: user
tags: [guides, whatsapp, retired, guia, configuracion, business]
last_verified: 2026-11-12
status: draft
---
# Guía de configuración: WhatsApp Business API (RETIRADA / LEGACY)

> **Esta guía es legacy.** El conector de WhatsApp Business fue desactivado del panel Reteia porque la mensajería omnicanal y chatbots de WhatsApp pertenecen al scope de **SgChat**. Reteia conserva `src/whatsapp.ts` y la tabla `whatsapp_accounts` solo como referencia; las rutas `/admin/whatsapp/*` y `/webhooks/whatsapp` no están registradas.

> [!WARNING]
> No sigas los pasos de esta guía: queda publicada solo como referencia histórica del conector retirado. Para mensajería por WhatsApp usá SgChat.

Este documento explica paso a paso cómo habilitar el conector de WhatsApp Business en el panel Reteia.

## Principios del conector

- **OFF por defecto**: el conector no hace nada hasta que se configuren las variables de entorno y se cree una cuenta manualmente.
- **BYOK (Bring Your Own Key)**: vos proporcionás el access token, el phone number ID y el business account ID de Meta.
- **HITL default**: los envíos de prueba y las publicaciones programadas requieren aprobación humana; los mensajes entrantes se guardan en el inbox para revisión.
- **RBAC**: solo usuarios con permisos de administrador pueden crear, probar o eliminar cuentas de WhatsApp.
- **Audit logs**: cada conexión, test, envío de prueba y eliminación queda registrado.

## 1. Crear una app en Meta Developers

1. Ir a [https://developers.facebook.com/apps](https://developers.facebook.com/apps).
2. Crear una app de tipo **Business**.
3. En el panel de la app, agregar el producto **WhatsApp**.
4. Vincular un **Business Manager** y un **WhatsApp Business Account (WABA)**.

## 2. Obtener los datos necesarios

En el panel de Meta Developers → WhatsApp → API Setup se muestran:

- **Phone number ID**: identificador del número de teléfono configurado.
- **WhatsApp Business Account ID**: identificador de la cuenta de negocio.
- **Access Token**: token de usuario o system token con permisos `whatsapp_messaging` y `whatsapp_business_management`.

> Para producción se recomienda generar un **System User Token** de long life desde Business Manager, con los permisos mínimos necesarios.

## 3. Configurar variables de entorno

Agregar en `.env` (ver `.env.example`):

```bash
WHATSAPP_PHONE_NUMBER_ID=123456789012345
WHATSAPP_ACCESS_TOKEN=EAAX...
WHATSAPP_BUSINESS_ACCOUNT_ID=987654321098765
WHATSAPP_WEBHOOK_VERIFY_TOKEN=un_token_secreto_para_verificar_webhook
WHATSAPP_WEBHOOK_SECRET=un_secreto_para_firmar_payloads
```

El webhook verify token se usa cuando Meta suscribe la URL de webhook. El webhook secret puede usarse para validar la firma `X-Hub-Signature-256` si se configura en Meta.

## 4. Crear la cuenta en el panel

1. Iniciar sesión en el panel como administrador.
2. Ir a **Community → WhatsApp** (`/admin/whatsapp`).
3. Completar el formulario:
   - **Nombre visible**: por ejemplo, "Soporte Comway".
   - **Phone Number ID**: el valor obtenido en el paso 2.
   - **Business Account ID**: necesario para listar templates.
   - **Access Token**: el token de Meta.
   - **Template default**: nombre de un template aprobado para publicaciones programadas.
4. Guardar.

## 5. Probar la conexión

Desde el detalle de la cuenta (`/admin/whatsapp/:id`):

- Hacer clic en **Test conexión** para validar el token y el phone number ID.
- En **Enviar mensaje de prueba (HITL)**:
  - Ingresar un número de destino (formato internacional, por ejemplo `5491112345678`).
  - Elegir enviar un **mensaje de texto** (solo funciona si el contacto respondió en las últimas 24 horas) o un **template** aprobado.
  - Hacer clic en **Enviar prueba**.

## 6. Configurar templates

Para enviar mensajes iniciados por la empresa fuera de la ventana de 24 horas se necesita un template aprobado por Meta.

1. En Meta Developers → WhatsApp → Message Templates, crear un template.
2. Esperar aprobación.
3. En el panel, el detalle de la cuenta lista los templates aprobados si se configuró el **Business Account ID**.
4. Para publicaciones programadas, configurar el nombre del template en el campo **Template default** de la cuenta o en la variable de entorno `WHATSAPP_DEFAULT_TEMPLATE`.

## 7. Configurar webhook entrante

Para recibir mensajes entrantes en el panel:

1. En Meta Developers → WhatsApp → Configuration, configurar el webhook:
   - **Callback URL**: `https://TU_DOMINIO/webhooks/whatsapp`
   - **Verify token**: el valor de `WHATSAPP_WEBHOOK_VERIFY_TOKEN`
2. Suscribirse al campo **messages**.
3. Meta enviará un GET de verificación a `/webhooks/whatsapp` y luego POST con los eventos.
4. Los mensajes entrantes se guardan en `social_inbox_items` con `channel = 'whatsapp'` para revisión humana (HITL).

## 8. Publicaciones programadas

El conector de WhatsApp aparece como destino en el flujo de publicación y crosspost.

- Para publicaciones agendadas se usa `sendWhatsAppTemplateMessage` con el template default configurado.
- Si no hay template default configurado, la publicación falla con un mensaje informativo.
- No se envía nada hasta que un usuario apruebe y programe la publicación.

## 9. Solución de problemas

| Síntoma | Posible causa | Solución |
|---------|---------------|----------|
| "Falta access_token" | Token no guardado | Revisar el formulario de la cuenta. |
| "WhatsApp API error 401" | Token vencido o inválido | Renovar el access token en Meta Business Manager. |
| "No se pudo conectar" | Phone number ID incorrecto | Verificar el ID en Meta Developers. |
| "El destinatario no ha respondido" | Fuera de ventana de 24h | Usar un template aprobado. |
| Templates no aparecen | Falta Business Account ID | Completar el campo en la cuenta. |

## Referencias

- [Documentación oficial de WhatsApp Business API](https://developers.facebook.com/docs/whatsapp/cloud-api)
- [Message Templates](https://developers.facebook.com/docs/whatsapp/business-management-api/message-templates)
- [Webhooks](https://developers.facebook.com/docs/whatsapp/webhooks)
