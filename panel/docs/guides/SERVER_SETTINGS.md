---
title: Configuración Del Servidor
description: La página /admin/server-settings permite a los administradores configurar el release server y el canal de actualizaciones que usa esta instancia de Reteia, sin editar `.env`.
audience: user
tags: [guides, server, settings, configuracion, servidor]
last_verified: 2026-11-12
status: verified
---
> [!INFO]
> **¿Qué es esto y para qué sirve?** Esta pantalla permite configurar cómo se actualiza esta instalación de Reteia (servidor de releases, clave de verificación y canal de actualizaciones) desde el panel, sin editar `.env` ni tocar el servidor.

# ⚙️ Configuración del servidor

La página `/admin/server-settings` permite a los administradores configurar la actualización de esta instancia de Reteia:

- **Release server**: publica las actualizaciones oficiales del panel.

> [!INFO]
> El sistema de licencias fue eliminado del panel: todas las funciones están siempre habilitadas y no hay license server que configurar. Los planes y tenants se administran en Odoo (ABM de empresas).

## Requisitos

- Tener rol `admin`.
- Haber configurado `PANEL_ENCRYPTION_KEY` en `.env` (se usa para cifrar secrets en la base de datos).

## Campos editables

| Campo | Descripción |
|-------|-------------|
| **Release server URL** | URL base del servidor de releases (ej. `https://releases.reteia.com`). |
| **Update public key** | Clave pública Ed25519 en formato PEM para verificar la firma de los releases. Se muestra/oculta con el botón *Mostrar*. |
| **Update channel** | Canal de actualizaciones: `stable`, `beta` o `edge`. |

## Datos de solo lectura

En la misma pantalla se muestran:

- **ID de instancia**: identificador único de esta instalación.
- **Versión actual**: la versión instalada según `package.json`.

## Botón Test

- **Test release**: hace un `GET /api/v1/releases` al release server.

El resultado aparece como un mensaje en la parte superior de la página. Un error de red o un HTTP 5xx se marca como fallido.

## Cómo guardar

1. Completá los campos.
2. Hacé clic en **Guardar configuración**.
3. Los valores se persisten en `app_settings` y `config.server` se recarga en caliente.
4. No es necesario reiniciar el servicio.

> [!TIP]
> El campo `Update public key` se cifra con `encryptSecret` antes de guardarse.

## Si algo sale mal

| Síntoma | Posible causa | Solución |
|---------|---------------|----------|
| "Release server responde HTTP 500" | Error del servidor de releases. | Revisá los logs del release server. |
| "Release server URL no configurada" | Falta la URL del release server. | Completá el campo **Release server URL** y guardá. |
| El **Test release** falla con error de red | URL mal escrita, sin internet o firewall bloqueando la salida. | Verificá que la URL empiece con `https://` y que el servidor tenga salida a internet. |
| No veo la página `/admin/server-settings` | Tu rol no es `admin`. | Pedile acceso a un superadmin. |
| Los cambios no se guardan | Falta `PANEL_ENCRYPTION_KEY` en `.env` (se usa para cifrar secrets). | Configurá la clave en `.env` y reiniciá el servicio. |

## Relación con otras páginas

- `/admin/settings/updates` sigue mostrando el estado de actualizaciones; la configuración subyacente ahora también se edita desde `/admin/server-settings`.
- Los releases se administran desde `/admin/ops/releases`.
