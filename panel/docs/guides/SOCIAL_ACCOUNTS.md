---
title: Cuentas Sociales
description: La pantalla /admin/accounts es el hub principal para gestionar las cuentas de LinkedIn conectadas al panel: perfiles personales, páginas de empresa y cuentas…
audience: user
tags: [guides, social, accounts, cuentas, sociales]
last_verified: 2026-11-12
status: verified
---
> [!INFO]
> **¿Qué es esto y para qué sirve?** Desde `/admin/accounts` administrás las cuentas de LinkedIn conectadas al panel (perfil personal, página de empresa y Community API): las conectás, probás y renovás antes de que falle una publicación programada. Para otras redes usá las guías específicas de cada canal; el health check de todas está en `/admin/social/health`.

# 🔗 Cuentas Sociales

La pantalla `/admin/accounts` es el hub principal para gestionar las cuentas de LinkedIn conectadas al panel: perfiles personales, páginas de empresa y cuentas Community API. También podés acceder al diagnóstico de LinkedIn y ejecutar tests de conexión.

![Cuentas sociales](/admin/help-screenshots/community.png)

## ¿Qué hace esta pantalla?

- Lista las cuentas de LinkedIn ordenadas por fecha de creación.
- Permite ver el detalle, editar nombre/URN y cambiar estado (`active`, `inactive`, `expired`).
- Ofrece un botón para **testear la conexión** y refrescar el token automáticamente.
- Enlaza con `/admin/accounts/linkedin/diagnostics` para revisar errores recientes y productos de API.

## ¿Por qué es útil?

Mantiene tus canales de publicación saludables: detecta tokens vencidos, scopes faltantes y problemas de configuración antes de que falle una publicación programada.

## Requisitos previos

- Tener permisos `accounts.view` y `accounts.manage`.
- Tener configuradas las credenciales de LinkedIn en el panel (`LINKEDIN_*`).

## Tipos de cuenta de LinkedIn

| Tipo | Uso típico | Dato clave |
|---|---|---|
| `personal` | Publicar como perfil individual. | LinkedIn personal OAuth. |
| `page` | Publicar en nombre de una página de empresa. | Requiere permisos de administrador de página. |
| `community` | Publicar en una comunidad/organización. | Requiere `organization_urn` con formato `urn:li:organization:{id}`. |

## Paso a paso

### Conectar una cuenta personal

1. Andá a **Redes sociales → Canales** y entrá a la tarjeta de LinkedIn (o directamente a `/admin/accounts`).
2. Hacé clic en **Conectar perfil personal**.
3. Completá el OAuth de LinkedIn.
4. Volvé al panel; la cuenta aparecerá en la lista.

### Conectar una página o comunidad

1. Desde `/admin/accounts`, elegí **Conectar página empresa** o **Conectar cuenta de analytics (Community API)**.
2. Autorizá la aplicación.
3. Para Community, andá a **Editar** y completá el campo **Organization URN** con el formato correcto.
4. Hacé clic en **Probar conexión**.

### Testear o renovar una cuenta

1. En la lista de cuentas, hacé clic en **Probar**.
2. El sistema intenta refrescar el token si está próximo a vencer y actualiza el estado a `active` o `expired`.
3. Si falla, revisá el mensaje de error y reconectá la cuenta.

### Usar el diagnóstico de LinkedIn

1. Andá a `/admin/accounts/linkedin/diagnostics`.
2. Revisá los errores recientes de publicación y el estado de los productos de API.
3. Usá el botón **Test** para verificar la app o una cuenta específica.

## Si algo sale mal

| Síntoma | Causa probable | Solución |
|---|---|---|
| Estado `expired` | Token vencido o revocado. | Reconectá la cuenta o hacé test para refrescar. |
| "Cuenta Community API sin URN" | Falta el `organization_urn`. | Editá la cuenta y cargá el URN correcto. |
| "Permisos insuficientes" | Faltan scopes en la app de LinkedIn. | Verificá `r_basicprofile`, `w_member_social`, `w_organization_social`, etc. |
| No aparece la cuenta | El OAuth no finalizó correctamente. | Revisá logs y repetí el flujo. |

## Health check global

Para revisar todas las cuentas sociales a la vez, andá a `/admin/social/health` y ejecutá **Verificar ahora**. El sistema verifica tokens, scopes, expiraciones y refresca automáticamente los que estén próximos a vencer.

## Guías relacionadas

- [[LINKEDIN_SETUP]] — Configuración detallada de LinkedIn.
- [[COMMUNITY_ENGAGEMENT]] — Hub de cuentas y comunidad.
- [[PUBLISH_CONTENT]] — Publicar usando las cuentas conectadas.

→ Volvé al [[INDEX|Índice de guías]].
