---
title: Webhooks
description: El panel puede notificar a URLs externas cuando ocurren eventos relevantes. Los webhooks se configuran por URL, lista de eventos y un secreto compartido que se…
audience: internal
tags: [webhooks]
last_verified: 2026-09-04
status: draft
---
# Webhooks

El panel puede notificar a URLs externas cuando ocurren eventos relevantes. Los webhooks se configuran por URL, lista de eventos y un secreto compartido que se usa para firmar cada payload con HMAC-SHA256.

## Configuración

Los webhooks se almacenan en la tabla `webhooks` y se gestionan desde el módulo `src/webhooks.ts`. Cada webhook tiene:

- `name`: nombre descriptivo.
- `url`: endpoint HTTPS que recibirá las notificaciones.
- `events`: array de eventos suscritos (se guarda como JSON).
- `secret`: secreto compartido para firmar (se encripta en reposo con `encryptSecret`).
- `is_active`: activo/inactivo. Solo los activos se disparan.

## Eventos soportados

```ts
['post.published','post.scheduled','post.failed','comment.received','campaign.completed','credit.low','insight.generated']
```

## Formato del payload

Cada webhook se envía como `POST` con cuerpo JSON:

```json
{
  "event": "post.published",
  "draft_id": 42,
  "url": "https://example.com/post",
  "...": "..."
}
```

Headers incluidos:

```http
Content-Type: application/json
X-Webhook-Signature: <hmac-sha256-hex>
X-Webhook-Event: post.published
```

La firma se calcula así:

```ts
import { createHmac } from 'crypto';
const signature = createHmac('sha256', secret).update(JSON.stringify(payload)).digest('hex');
```

Importante: el payload debe serializarse exactamente como se envía, sin espacios extra, usando `JSON.stringify`.

## Verificación en el receptor (Node.js)

Ejemplo para usar en Zapier, Make o un endpoint propio:

```js
const crypto = require('crypto');

function verifyWebhook(payloadBodyString, signature, secret) {
  const expected = crypto
    .createHmac('sha256', secret)
    .update(payloadBodyString)
    .digest('hex');
  return crypto.timingSafeEqual(
    Buffer.from(signature, 'hex'),
    Buffer.from(expected, 'hex')
  );
}

// Express example
app.post('/webhook', express.raw({ type: 'application/json' }), (req, res) => {
  const signature = req.headers['x-webhook-signature'];
  const event = req.headers['x-webhook-event'];
  if (!verifyWebhook(req.body, signature, process.env.WEBHOOK_SECRET)) {
    return res.status(401).send('invalid signature');
  }
  const payload = JSON.parse(req.body);
  console.log('Event:', event, payload);
  res.status(200).send('ok');
});
```

## Disparo manual y pruebas

Para probar un webhook sin esperar a que ocurra el evento real:

```ts
import { testWebhook } from './webhooks';
await testWebhook(webhookId, 'post.published');
```

También se puede disparar cualquier evento programáticamente:

```ts
import { triggerWebhook } from './webhooks';
await triggerWebhook('post.published', { draft_id: 42, url: '...' });
```

## Manejo de errores

- Si el endpoint responde con un status distinto de 2xx, se guarda el error en `last_error` y se continúa con los demás webhooks.
- Si la petición supera los 10 segundos, se aborta y se registra el error.
- Los webhooks inactivos o que no estén suscritos al evento se ignoran.
- Si un webhook no tiene secreto, se salta y se registra el error.
