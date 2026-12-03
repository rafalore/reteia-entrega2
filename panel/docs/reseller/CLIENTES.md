---
title: Gestión de clientes
description: Cómo dar de alta clientes, administrar sus instancias y licencias, crear usuarios en el panel del cliente y registrar su facturación.
audience: reseller
tags: [reseller, clientes, licencias, usuarios, billing]
last_verified: 2026-09-04
status: verified
---

> [!TIP]
> Cada cliente final tiene su propia instalación del panel (su VPS, dominio y base de datos). Las secciones de más abajo describen la operatoria habitual: alta, accesos, usuarios y facturación.

# 👥 Gestión de clientes

## Un cliente = una instancia

El panel es de **una sola empresa por instalación**: cada cliente final recibe su propio servidor (VPS), su dominio y su base de datos. No existe un modo "varias empresas en el mismo panel".

---

## 1. Alta del cliente

1. Andá a `/admin/ops/customers`.
2. Completá: nombre, email, plan y **tier de soporte** (`standard`, `priority` o `enterprise`).
3. Al abrir el cliente vas a ver sus instancias, tickets de soporte y la política de SLA de su tier.

---

## 2. Instancias del cliente

En `/admin/ops/instances` cada fila es una instalación del panel en el VPS del cliente: dominio, IP, proveedor, versión instalada, estado y vencimiento de licencia, y último heartbeat recibido (cada instancia reporta cada 6 horas).

Acciones disponibles desde el detalle (`/admin/ops/instances/:id`):

- **Sincronizar licencia:** trae el estado real desde el license server.
- **Cambiar de plan:** asigna un nuevo tier a la licencia.
- **Renovar suscripción:** extiende la fecha de vencimiento.
- **Revocar licencia:** desactiva inmediatamente el panel del cliente (útil por falta de pago).
- **Regenerar token:** invalida el token anterior y fuerza una reactivación.
- **Abrir ticket de soporte** vinculado al cliente/instancia.

> [!WARNING]
> **Revocar licencia** bloquea el panel del cliente en el momento. Usala solo cuando esté justificado (por ejemplo, mora de pago acordada en el contrato).

---

## 3. Licencias

- Cada instalación necesita una licencia activa. Sin ella el panel permite login y la pantalla `/admin/license`, pero bloquea el resto.
- Si el cliente no ingresa *license key*, se crea automáticamente un **trial de 7 días**.
- Las licencias se basan en **planes** que definen: precio, período de facturación, features habilitadas (incluido `white_label`) y límites (cuentas sociales, usuarios, posts por mes, etc.).
- El plan se asigna al activar o al usar la acción **Cambiar de plan** del ops dashboard.

Referencia técnica: [📄 Gestión de licencias](/admin/docs/guides/LICENSE_MANAGEMENT.md).

---

## 4. Usuarios del cliente dentro de su panel

Cada cliente administra su propio equipo desde `/admin/users` en su instalación. Los roles que existen:

| Rol | Qué puede hacer |
|---|---|
| **superadmin** | Todo. |
| **admin** | Gestionar usuarios, configuraciones y publicar. |
| **editor** | Generar y editar contenido; para publicar necesita aprobación de admin. |
| **viewer** | Solo ver. |
| **developer** | Configuraciones del sistema. |

Los usuarios nuevos deben configurar su **2FA** al ingresar por primera vez, y todo cambio importante queda en los logs de auditoría (`/admin/audit-logs`).

> [!TIP]
> Ofrecé al cliente que vos les creás el primer usuario *admin* durante la entrega. Ellos se encargan del resto de su equipo.

Guía completa: [👥 Usuarios y Roles](/admin/docs/guides/USERS_AND_ROLES.md).

---

## 5. Facturación del cliente

El panel incluye un **módulo de billing** (`/admin/billing`) pensado para cobrar por cantidad de cuentas de redes sociales activas:

1. **Pricing tiers** (`/admin/billing/pricing`): rangos de cuentas con precio mensual fijo (por ejemplo: 1–3 cuentas → USD 29; 4–10 → USD 79; 11+ → USD 149). El panel calcula el precio automáticamente según la cantidad de cuentas activas.
2. **Billing accounts** (`/admin/billing/accounts`): una por cliente, con plan, monto mensual, moneda, estado y próxima fecha de facturación.
3. **Pagos** (`/admin/billing/payments`): se registran a mano con monto, moneda y proveedor (manual, Stripe, MercadoPago, etc.).

> [!IMPORTANT]
> El billing **registra** cobros; **no cobra solo**. No hay pasarela de pago automática integrada: vos facturás por tu medio (transferencia, MercadoPago, etc.) y registrás el pago acá. El email y el ID externo de facturación se guardan encriptados, y el panel no almacena datos de tarjetas.

Guía completa: [💾 Billing mensual](/admin/docs/BILLING_MENSUAL.md).
