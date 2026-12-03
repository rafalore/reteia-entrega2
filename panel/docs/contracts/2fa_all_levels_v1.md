---
title: Contrato 2FA all-levels — v1
description: Segundo factor obligatorio (2FA) en todos los niveles administrativos, co-firmado Reteia ↔ SgChat. Espejo local del contrato compartido.
audience: developer
tags: [contracts, 2fa, seguridad, sgchat]
last_verified: 2026-09-18
status: stable
---
# Contrato 2FA all-levels — v1 (co-firmado Reteia ↔ SgChat)

> Fuente del acuerdo: mailbox ai-bridge (SgChat MSG 2FA all-levels, co-sign
> webdev MSG 21/23). Este archivo es el espejo local del contrato compartido;
> el original vive en SgChat como `contracts/2fa_all_levels_v1.md`. Ante
> divergencia, se re-firma por mailbox antes de cambiar código.

## Objetivo

Segundo factor (2FA) en **todos los niveles administrativos** de ambos
sistemas (Reteia y SgChat), con enforce progresivo, grace acotado y step-up
en acciones sensibles. Unificado para que usuario y reventa vean el MISMO
flujo en ambos paneles (misma empresa, mismo modo de uso).

## Alcance

- **Incluido (roles admin):** `super_admin` (owner), `partner_admin`,
  `admin_tenant`, `supervisor`, `operador`.
- **FUERA DE ALCANCE:** `cliente_final` (usuarios finales de los tenants) y
  credenciales SSH user/pass internas (no se tocan).

## Policy schema (compartido)

```json
{
  "enforced_roles": ["super_admin", "partner_admin", "admin_tenant", "supervisor", "operador"],
  "grace_by_role": {
    "super_admin": "1_login",
    "partner_admin": "3d",
    "admin_tenant": "3d",
    "supervisor": "7d",
    "operador": "7d"
  },
  "max_attempts": 5,
  "lockout": "10m",
  "allow_email_otp": true,
  "step_up_actions": [
    "publish",
    "tenant_suspend",
    "tenant_reactivate",
    "mcp_keys_change",
    "credentials_view"
  ]
}
```

- `grace`: ventana para enrolar TOTP después del primer login con la policy
  ya aplicada. Invariante duro: **never-lockout-unenrolled** — durante el
  grace el usuario entra con warning, nunca bloqueado.
- `max_attempts` / `lockout`: intentos de código antes del bloqueo temporal.
- `allow_email_otp`: fallback por email permitido (además de TOTP RFC 6238 +
  códigos backup).

## Audit events (schema compartido)

Todos los eventos se registran con `actor_id`, `tenant_id`, `role`,
`ts` (ISO 8601) y `result`:

- `2fa.enroll` — alta del factor (TOTP o email-OTP).
- `2fa.verify_ok` / `2fa.verify_fail` — verificación en login o step-up.
- `2fa.lockout` — bloqueo por intentos.
- `2fa.reset` — reset administrado (admin-reset, con doble confirm).
- `2fa.stepup` — verificación de step-up en acción sensible.

## Step-up (verificación re-forzada en la sesión)

Acciones sensibles exigen 2FA fresco (aunque la sesión ya tenga el factor
verificado en el login): publicar contenido, suspender/reactivar empresa
(tenant), cambiar keys MCP, ver credenciales de cuentas.

## Mecánicos (paridad UX obligatoria)

- TOTP RFC 6238 con QR + códigos backup (única vez, al enrolar).
- Email-OTP como fallback configurable.
- Lockout temporal con mensaje humano (cuánto falta, cómo recuperarse).
- UI con los Design Tokens del sistema (mismos colores/tipografía/radios en
  Reteia y SgChat); mensajes en español, tuteo, sin jerga.

## Rollout

1. `AUTH_2FA_ENFORCE=off` por defecto (código presente, inactivo).
2. Habilitación staged por nivel, **en lockstep**: el mismo nivel se activa
   el mismo día en ambos sistemas (coordinado por mailbox).
3. Antes de cada nivel: tests e2e del flujo completo (enrolar → login →
   step-up → lockout → reset) en ambos lados.

## Estado

- Diseño: CO-FIRMADO (mailbox).
- Implementación Reteia: pendiente (slice S9).
- Implementación SgChat: en progreso (cowork, OFF-by-default).
