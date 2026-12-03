---
title: Asistente de alta de cliente (onboarding end-to-end)
description: Cómo funciona el asistente de alta de cliente nuevo de punta a punta (CW-82): creación del tenant en Reteia, registro en Odoo vía MCP, provisión en SgChat con fallback humano (HITL), garantías de idempotencia y estados honestos por paso.
audience: internal
tags: [onboarding, wizard, tenant, odoo, sgchat, hitl, cw-82]
last_verified: 2026-09-21
status: draft
---
> [!INFO]
> **CW-82.** Wizard para el **dueño del sistema** (`/admin/onboarding`) que da de alta un cliente nuevo en los tres sistemas de la plataforma en una sola corrida: tenant en Reteia (este panel), registro en Odoo (sistema comercial, vía MCP) y provisión en SgChat (chat omnicanal). Es **re-ejecutable sin duplicar nada** y nunca marca un paso como listo sin confirmación real del sistema correspondiente.

# 🧭 Asistente de alta de cliente (CW-82)

## Qué hace

- **Un solo recorrido, tres sistemas**: 5 pasos — (1) datos del cliente, (2) tenant en Reteia, (3) alta en Odoo, (4) alta en SgChat, (5) resumen con estado real de cada sistema, deep links y reintentos.
- **Solo dueño**: todas las rutas `/admin/onboarding*` verifican `getTenantContext(c).isOwner` (mismo patrón que `/admin/tenants`); cualquier otro usuario recibe 403 (fail-closed). El ítem "Alta de cliente" en el nav es `ownerOnly`.
- **Aprovisionamiento progresivo**: al avanzar hacia los pasos 2/3/4 se ejecuta el paso correspondiente de verdad (reteia/odoo/sgchat). Un fallo **nunca aborta el flujo**: el paso queda persistido como `failed` (reintentable) o `manual` (HITL) y el resto sigue.
- **Estados honestos**: cada paso muestra ✅ confirmado / ⏳ sin ejecutar / ⏳ pendiente carga manual / ❌ falló, con error en español, contador de intentos y referencia externa cuando existe (partner id de Odoo, tool de SgChat). Nada se dibuja como exitoso sin un estado `done` persistido.

## Arquitectura

| Pieza | Archivo | Rol |
| --- | --- | --- |
| Core (máquina de estados) | `panel/src/onboarding.ts` | Runs, pasos, ejecutores Odoo/SgChat, payload HITL, confirmación manual. |
| Wizard UI | `panel/src/wizards/onboarding.ts` | Definición de 5 pasos, chips de estado, botones de reintento/confirmación, CSS propio. |
| Rutas | `panel/src/index.ts` (`/admin/onboarding`, `/retry`, `/sgchat-confirm`) | Owner-only; inyectan la corrida viva en `ctx.data._run` y los deep links en `_deep`. |
| Transporte Odoo | mismo que `panel/src/entitlements.ts` | `POST {ODOO_MCP_URL}/v1/tools/call` con `{name, arguments}`, Bearer opcional (`ODOO_MCP_API_KEY`). |
| Transporte SgChat | `panel/src/mcp/sgchat.ts` (`listSgChatTools`, `callSgChatTool`) | JWT + `toolCallPath` del conector existente; descubrimiento de tools por MCP. |
| Persistencia | tabla `onboarding_runs` | DDL en `panel/scripts/migrate.ts`, espejado en runtime en `panel/src/db.ts`. |

La corrida se ancla por `tenant_slug` (columna `UNIQUE`): reenviar el paso 1 con el mismo identificador **reanuda** la corrida existente en lugar de crear otra.

## Idempotencia (garantías)

1. **Ancla única**: `onboarding_runs.tenant_slug UNIQUE`. Doble submit del form → `{ existing: true }` con la misma corrida; una sola fila.
2. **Paso `done` = no-op**: `runOnboardingStep` no re-ejecuta un paso ya confirmado (`noop: true`), así que re-correr el wizard no vuelve a llamar a los MCP ni recrea el tenant.
3. **Idempotency keys estables**: las llamadas externas llevan `idempotency_key: onboarding-<slug>-odoo|sgchat`, constantes entre reintentos, para que el lado remoto deduplique una petición que sí llegó aunque la respuesta se perdiera.
4. **Tenant local**: el paso reteia primero consulta si el tenant ya existe (replay idempotente) y solo crea cuando falta.
5. **Confirmación manual auditada**: `confirmSgChatManual(runId, actor)` solo acepta pasos en estado `manual` y persiste `confirmed_by` / `confirmed_at`; nunca marca un paso `failed`/`pending` como hecho.

## Comportamiento cuando SgChat no expone write

El asistente **descubre** las tools del MCP de SgChat (`listSgChatTools`) y acepta como alta automática nombres tipo `tenant.create|provision|enable|upsert`, `entitlement.set|provision|upsert`, `customer.create|provision`. Si:

- la integración está deshabilitada o no responde (`listTools` → `null`), o
- no hay ninguna tool de provisión en el listado,

el paso pasa a estado **`manual`** con el **payload HITL exacto** persistido en `detail.hitl` (visible en el paso 4 y referenciado en el resumen): `action`, `tenant_slug`, `customer_name`, `plan`, `admin_email`, `flags` (de `planDefaultFlags(plan)`), `idempotency_key: onboarding-<slug>-sgchat` y `source: reteia-onboarding-wizard`. El equipo de operaciones carga esos datos a mano en SgChat y el dueño pulsa **"Ya lo cargué en SgChat — confirmar"**, que registra quién y cuándo. **Jamás** se simula éxito: sin confirmación humana el paso sigue `manual` y la corrida queda `pending_action`, no `completed`.

## Configuración (env)

- `ODOO_MCP_URL` — base del MCP de Odoo (sin él, el paso Odoo queda `failed` con instrucción clara; no aborta).
- `ODOO_MCP_API_KEY` — Bearer opcional.
- `ODOO_MCP_PROVISION_TOOL` — nombre de la tool de alta (default `customer.provision`).
- `ODOO_WEB_URL` — deep link "Abrir Odoo" en el wizard (opcional).
- SgChat: la config del conector existente (`sgchat_mcp_config` en `app_settings`); la base URL alimenta el deep link "Abrir SgChat".

## Pruebas

`panel/src/onboarding.test.ts` (12 tests, MCP mockeado vía `OnboardingDeps`, DB en memoria): éxito total; Odoo caído + reintento con la misma idempotency_key; SgChat sin write → HITL exacto + confirmación auditada (y rechazo de confirmación anticipada); idempotencia de corrida y de pasos (contando llamadas a los MCP).

## Limitaciones conocidas

- La provisión en Odoo/SgChat depende de que el lado remoto respete la `idempotency_key`; el panel no puede verificarlo.
- No hay UI de listado de corridas: cada wizard retoma por slug (`?slug=<slug>` o reenviando el paso 1).
