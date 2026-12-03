---
title: 1. Obtener Cuentas
description: :# Billing mensual por cantidad de cuentas
audience: internal
tags: [billing, mensual, obtener, cuentas]
last_verified: 2026-09-04
status: draft
---
:# Billing mensual por cantidad de cuentas

El módulo de billing permite cobrar a los clientes en función de la cantidad de cuentas de redes sociales activas. Se accede desde `/admin/billing`.

## Conceptos

- **Billing account:** cliente o contrato que se factura mensualmente.
- **Pricing tier:** rango de cantidad de cuentas con un precio mensual fijo.
- **Payment:** pago recibido (manual, transferencia, Stripe, etc.).
- **Usage log:** registro de consumo interno para uso futuro con APIs de cobranza.

## Configurar tiers de precios

1. Ir a `/admin/billing/pricing`.
2. Crear un tier completando:
   - **Cuentas mínimas:** límite inferior inclusive.
   - **Cuentas máximas:** límite superior inclusive; dejar vacío para "en adelante".
   - **Precio mensual:** monto en la moneda seleccionada.
   - **Moneda:** `USD`, `ARS`, `PYG`, etc.
   - **Descripción:** opcional.
3. Ejemplo de tiers:
   | Cuentas | Precio mensual |
   |---------|----------------|
   | 1 - 3   | USD 29         |
   | 4 - 10  | USD 79         |
   | 11+     | USD 149        |

El panel calcula automáticamente el precio según la cantidad de cuentas activas.

## Crear billing accounts

1. Ir a `/admin/billing/accounts`.
2. Completar:
   - **Nombre:** nombre del cliente.
   - **Email:** contacto de facturación (se almacena encriptado).
   - **Plan:** nombre descriptivo del plan.
   - **Monto mensual:** opcional; si se deja vacío se usa el tier automático.
   - **Moneda.**
   - **Estado:** `active`, `suspended`, `closed`.
   - **Próxima fecha de facturación.**
   - **External billing ID:** ID del cliente en el sistema de cobranza externo (se almacena encriptado).
3. Guardar.

## Registrar pagos

1. Ir a `/admin/billing/payments`.
2. Seleccionar la billing account.
3. Completar monto, moneda, proveedor (`manual`, `stripe`, `mercadopago`, etc.) y el ID de pago del proveedor.
4. Guardar. El pago queda en estado `pending`.
5. Una vez acreditado, usar el botón **Completar** para pasarlo a `completed`.

## Consultar precio por cantidad de cuentas

Endpoint de API:

```bash
curl -H "Cookie: session=..." "https://<PANEL_URL>/admin/api/billing/price-for-accounts?count=7"
```

Respuesta ejemplo:

```json
{
  "tier": { "min_accounts": 4, "max_accounts": 10, "monthly_price": 79 },
  "monthlyPrice": 79
}
```

## Preparación para integración con sistema de cobranza externo

El panel está preparado para exponer datos a un cobrador externo por API o MCP.

### Endpoints relevantes

- `GET /admin/api/billing/accounts` — listado de cuentas.
- `GET /admin/api/billing/price-for-accounts?count=N` — precio según cantidad de cuentas.
- `POST /admin/api/billing/usage-log` — registrar consumo/créditos.

### Ejemplo de MCP / webhook

Un servicio externo puede consultar periódicamente las cuentas activas y generar facturas:

```bash
# 1. Obtener cuentas
curl -H "Cookie: session=..." https://<PANEL_URL>/admin/api/billing/accounts

# 2. Calcular precio según cantidad de cuentas activas
curl -H "Cookie: session=..." "https://<PANEL_URL>/admin/api/billing/price-for-accounts?count=5"

# 3. Registrar uso (opcional)
curl -X POST -H "Cookie: session=..." -H "Content-Type: application/json" \
  -d '{"billing_account_id": 1, "action": "post_publish", "credits_debited": 1, "details": {"channel": "linkedin"}}' \
  https://<PANEL_URL>/admin/api/billing/usage-log
```

### Campos sensibles

- `email` y `external_billing_id` se almacenan encriptados en `billing_accounts`.
- No se almacenan datos de tarjetas ni tokens de pago en el panel; esos deben residir en el proveedor de cobranza.

## Flujo recomendado

1. Configurar tiers de precios.
2. Crear una billing account por cliente.
3. Vincular la cuenta con el ID externo del cobrador.
4. Mensualmente (o vía cron externo):
   - consultar cuentas activas,
   - calcular precio,
   - generar factura en sistema externo,
   - registrar el pago cuando se acredite.
