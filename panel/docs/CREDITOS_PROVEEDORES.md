---
title: Créditos De Proveedores
description: El panel muestra en /admin/billing/provider-credits el saldo disponible de cada proveedor de IA y permite cargar saldo manualmente para los que no tienen API…
audience: internal
tags: [creditos, proveedores]
last_verified: 2026-09-04
status: draft
---
# Créditos de proveedores

El panel muestra en `/admin/billing/provider-credits` el saldo disponible de cada proveedor de IA y permite cargar saldo manualmente para los que no tienen API pública de balance.

## Proveedores con actualización automática

| Proveedor | Tipo | Auto fetch | Cómo se autentica |
|-----------|------|------------|-------------------|
| **OpenRouter** | LLM | ✅ Sí | Usa la API key configurada en `/admin/settings` → LLM configs. |
| Ollama | LLM local | N/A | No requiere crédito. El panel lo marca como ilimitado. |
| OpenAI | LLM | ❌ No | Carga manual o integración externa. |
| Replicate / Fal / Runway | Video | ❌ No | Carga manual. |
| Stability / Flux / Pollinations | Imagen | ❌ No | Carga manual (Pollinations no requiere saldo). |

## Cómo funciona el dashboard

1. El panel lee la tabla `provider_credit_configs` para saber qué proveedores están activos.
2. Para los que tienen `supports_auto_fetch = 1`, intenta consultar la API del proveedor periódicamente.
3. El resultado se guarda en `provider_credit_balances` con timestamp.
4. El dashboard pinta cada tarjeta según el nivel:
   - 🟢 **OK:** saldo por encima del 25% del límite.
   - 🟡 **Bajo:** entre el 10% y el 25%.
   - 🔴 **Crítico:** por debajo del 10%.
   - ⚪ **Desconocido:** aún no se consultó o el proveedor no expone saldo.

## Cargar saldo manualmente

1. Ir a `/admin/billing/provider-credits`.
2. En la tarjeta del proveedor hacer clic en **Cargar manual**.
3. Completar:
   - **Balance actual:** saldo disponible.
   - **Moneda:** generalmente `USD`.
   - **Uso hoy / mes:** opcional, para seguimiento.
   - **Límite:** tope de crédito cargado (útil para alertas).
4. Guardar. El panel actualiza el estado inmediatamente.

## Dónde recargar cada proveedor

| Proveedor | URL de recarga |
|-----------|----------------|
| OpenRouter | https://openrouter.ai/settings/credits |
| OpenAI | https://platform.openai.com/settings/organization/billing/overview |
| Replicate | https://replicate.com/account/billing |
| Fal | https://fal.ai/dashboard/billing |
| Runway | https://runwayml.com/account/billing |
| Stability AI | https://platform.stability.ai/account/credits |

El campo **Recharge URL** de cada proveedor se puede editar en la base de datos (`provider_credit_configs.recharge_url`) para apuntar a la URL correcta de cada cuenta.

## Configurar alertas de crédito bajo

El panel calcula automáticamente el nivel (`ok`, `low`, `critical`) comparando el balance con el `limit_amount`. Para recibir alertas:

1. Configurar `NOTIFICATION_EMAIL_TO` y datos SMTP en `.env`.
2. El watchdog revisa periódicamente los estados y envía notificaciones cuando un proveedor pasa a `low` o `critical`.
3. También se puede consultar el estado vía API:
   ```bash
   curl -H "Cookie: session=..." https://<PANEL_URL>/admin/api/billing/provider-credits
   ```

## Agregar un nuevo proveedor

Insertar un registro en `provider_credit_configs`:

```sql
INSERT INTO provider_credit_configs
  (provider, label, provider_type, balance_url, recharge_url, api_endpoint, api_key_reference, is_active, supports_auto_fetch)
VALUES
  ('mistral', 'Mistral AI', 'llm', NULL, 'https://console.mistral.ai/billing', NULL, 'mistral', 1, 0);
```

- `provider`: clave única usada por el código.
- `provider_type`: `llm`, `image`, `video`, `audio`, `social`.
- `api_key_reference`: nombre del proveedor en `llm_configs` u otra tabla de configs (no se almacena la API key aquí).
- `supports_auto_fetch`: `1` si el proveedor tiene endpoint de saldo, `0` para carga manual.
