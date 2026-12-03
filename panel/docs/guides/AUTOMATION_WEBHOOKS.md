---
title: Automatizaciones (Webhooks)
description: Esta guía explica cómo configurar integraciones de automatización en Reteia para enviar y recibir eventos vía webhooks. Soporta proveedores como Zapier, Make,…
audience: user
tags: [guides, automation, webhooks, automatizaciones]
last_verified: 2026-11-12
status: draft
---
> [!TIP]
> Conectá Reteia con Zapier, Make, n8n o cualquier endpoint personalizado mediante webhooks seguros.

# Automatizaciones (webhooks)

Esta guía explica cómo configurar integraciones de automatización en Reteia para enviar y recibir eventos vía webhooks. Soporta proveedores como **Zapier**, **Make**, **n8n** y endpoints **custom**.

## Antes de empezar

- Acceso de administrador al panel (`/admin`).
- (Opcional) Una cuenta en el proveedor de automatización elegido.

> [!INFO]
> Los secretos se cifran con `PANEL_ENCRYPTION_KEY` antes de guardarse. **Las llamadas reales a OAuth/API están bloqueadas hasta que se configuren credenciales válidas**; este módulo funciona como esqueleto listo para cablear.

---

## Crear una integración

1. Ir al menú **Integraciones** → **Automatizaciones** (`/admin/integrations/automation`).
2. Hacer clic en **Agregar integración** o usar el wizard **Automatizaciones (webhooks)** (`/admin/wizard/automation`).
3. Completar:
   - **Nombre identificatorio**: ej. *Zapier principal*.
   - **Proveedor**: `zapier`, `make`, `n8n` o `custom`.
   - **Dirección**: saliente, entrante o bidireccional.
4. Guardar.

### Configuración saliente (outbound)

Reteia enviará eventos al webhook URL que configures.

Campos:

- **URL del webhook de destino**: endpoint del proveedor (p. ej. `https://hooks.zapier.com/hooks/catch/...`).
- **Secret compartido (saliente)**: secreto para firmar el cuerpo con HMAC-SHA256.
- **Eventos a enviar**: lista separada por comas. Eventos soportados:
  - `post.published`
  - `post.scheduled`
  - `post.failed`
  - `draft.approved`

Payload de ejemplo para `post.published`:

```json
{
  "event": "post.published",
  "provider": "zapier",
  "timestamp": "2026-08-23T21:00:00.000Z",
  "data": {
    "draft_id": 123,
    "channel": "twitter",
    "publication_id": 456,
    "url": "https://x.com/..."
  }
}
```

Headers enviados:

- `Content-Type: application/json`
- `X-Webhook-Event: post.published`
- `X-Automation-Provider: zapier`
- `X-Webhook-Signature: <hmac-sha256-en-hex>` (solo si hay secret)

### Configuración entrante (inbound)

El proveedor enviará eventos a Reteia.

- **Endpoint**: `https://<tu-panel>/api/webhooks/<provider>`
- **Secret de firma (entrante)**: secreto con el que el proveedor firma el cuerpo. Reteia valida la firma HMAC-SHA256.

Headers de firma soportados (case-insensitive):

- `X-Webhook-Signature`
- `X-Hook-Signature`
- `X-Signature`
- `X-n8n-Signature`
- `X-Zapier-Signature`
- `X-Make-Signature`

El valor puede incluir el prefijo `sha256=` o no. Reteia lo normaliza antes de comparar con tiempo constante.

Respuesta exitosa:

```json
{
  "ok": true,
  "verified": true,
  "integration_id": 7
}
```

---

## Wizard de onboarding

También se puede configurar desde **Wizards de configuración** → **Automatizaciones (webhooks)** (`/admin/wizard/automation`). El asistente:

1. Explica el alcance del módulo.
2. Pide proveedor y dirección.
3. Solicita URL y secret saliente (si aplica).
4. Solicita secret de firma entrante (si aplica).
5. Muestra el endpoint público a configurar en el proveedor.
6. Guarda la integración al finalizar.

---

## Administrar integraciones

La pantalla `/admin/integrations/automation` muestra:

- Nombre, proveedor y dirección.
- Estado activo/inactivo.
- Último evento recibido/enviado y último error.
- Acciones: editar, testear, eliminar.

El botón **Test** envía un payload de prueba al webhook configurado (modo esqueleto hasta que el endpoint destino responda realmente).

---

## Limitaciones actuales

- No se realizan llamadas reales a OAuth ni a las APIs de Zapier/Make/n8n.
- El endpoint inbound no ejecuta acciones internas automáticas; solo verifica la firma y registra el log.
- El payload de plantilla personalizada (`payload_template`) se guarda pero aún no se aplica al enviar.

---

## Solución de problemas

| Síntoma | Posible causa | Solución |
|---|---|---|
| No llegan eventos salientes | La integración está inactiva o el evento no está suscrito | Revisar estado y campo **Eventos a enviar** |
| El receptor rechaza la firma | El secret no coincide | Verificar que ambas partes usen el mismo secret |
| Inbound retorna `Invalid signature` | Falta header o secret incorrecto | Revisar header de firma y **Secret de firma (entrante)** |
| Inbound retorna `No integration configured` | No hay integración activa para ese provider | Crearla con el provider que aparece en la URL |
| No aparece el menú Automatizaciones | Módulo deshabilitado en `/admin/modules` | Revisar la configuración de módulos del panel |

---

## Enlaces oficiales

- [Zapier Webhooks](https://zapier.com/platform/webhooks)
- [Make Webhooks](https://www.make.com/en/help/tools/webhooks)
- [n8n Webhook node](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.webhook/)
