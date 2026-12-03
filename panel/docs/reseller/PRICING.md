---
title: Modelo de precios para revendedores
description: Herramientas de precios que existen en el sistema y un modelo comercial sugerido para revender Reteia.
audience: reseller
tags: [reseller, pricing, billing, planes]
last_verified: 2026-09-04
status: draft
---

> [!IMPORTANT]
> ⚠️ **Sugerencia comercial.** Todo el "modelo sugerido" de esta página es una propuesta comercial, no una funcionalidad del sistema. Los números son ejemplos. Consultá con tu contador y tu abogado antes de publicar precios.

# 💰 Modelo de precios para revendedores

## Qué existe en el sistema para implementar precios

Antes de proponer nada, esto está verificado en el código:

- **Planes de licencia** con `price_usd` y `billing_period` (`monthly`, `yearly`). Se administran desde el license server (`/admin/plans?api_key=...`).
- **Módulo de billing** con *pricing tiers* por cantidad de cuentas de redes sociales activas (`/admin/billing/pricing`) y *billing accounts* por cliente (`/admin/billing/accounts`).
- **Registro manual de pagos** (`/admin/billing/payments`) con estado `pending` → `completed`.
- **Endpoint público de planes** (`GET /plans/public`) para mostrar precios en tu landing.
- **Acciones de licencia** para cobrar o cortar servicio: renovar, cambiar de plan, revocar.

> [!WARNING]
> **No hay cobro automático.** El sistema no integra pasarela de pago: no genera facturas ni, menos aún, debita tarjetas. El flujo real es: vos cobrás por tu medio → registrás el pago en el panel → renovás la licencia del cliente.

Guías: [💾 Billing mensual](/admin/docs/BILLING_MENSUAL.md) y [📄 Gestión de licencias](/admin/docs/guides/LICENSE_MANAGEMENT.md).

---

## Modelo sugerido (⚠️ ejemplo, no funcionalidad)

Un esquema simple que se apoya en lo que ya existe:

### Opción A — Por cantidad de cuentas sociales

Se implementa directamente con los *pricing tiers* del módulo billing. Ejemplo (valores ilustrativos en USD):

| Cuentas sociales activas | Precio mensual sugerido |
|---|---|
| 1 – 3 | 29 |
| 4 – 10 | 79 |
| 11 – 25 | 149 |
| 26+ | a convenir |

El cliente paga más solo si crece. El panel calcula el precio solo según cuentas activas.

### Opción B — Por plan (licencia)

Se implementa con los planes del license server, cada uno con sus features y límites. Ejemplo de estructura (nombres y valores ilustrativos):

| Plan | Idea | Incluye |
|---|---|---|
| **Starter** | PyME que empieza | Redes básicas, límites chicos, sin white-label |
| **Pro** | Empresa en crecimiento | Más cuentas/usuarios, video, reportes |
| **Agency / White-label** | Quien revende o exige marca propia | Todo lo anterior + feature `white_label` |

> [!TIP]
> Combinar ambas es lo más habitual: un plan base (que define features) más un cargo variable por cantidad de cuentas (que define el monto mensual). Los dos mecanismos ya coexisten en el sistema.

### Costos a tener en cuenta (checklist comercial)

- [ ] VPS del cliente (proveedor cloud: DigitalOcean, Hetzner, etc.).
- [ ] Dominio del cliente (lo suele pagar el cliente).
- [ ] Créditos de APIs de IA que uses (OpenRouter, generación de imagen/video). El panel permite que cada cliente use sus propias API keys — podés trasladar ese costo.
- [ ] Tu tiempo de soporte (definí tiers: `standard`, `priority`, `enterprise` ya existen en el ops dashboard).

---

## ❗ Disclaimer

> [!WARNING]
> Esta página es **material de orientación comercial**. No es asesoría contable ni legal. Verificá impuestos, facturación y términos con tus profesionales antes de vender. Última revisión: 2026-09-04.
