---
title: Soporte al cliente final
description: Qué puede resolver el revendedor solo, con qué herramientas, y cuándo escalar al proveedor del software.
audience: reseller
tags: [reseller, soporte, troubleshooting, escalado, sla]
last_verified: 2026-09-04
status: verified
---

> [!TIP]
> Vos sos el primer nivel de soporte de tu cliente. El sistema te da herramientas para resolver lo habitual solo y para atajar emergencias (licencias, caídas, actualizaciones) sin tocar el servidor del cliente.

# 🛟 Soporte al cliente final

## Nivel 1 — Lo que el cliente puede resolver solo

Antes de abrir ticket, dirigí al cliente a la guía [🛠️ Solución de Problemas](/admin/docs/guides/TROUBLESHOOTING.md). Cubre lo más frecuente:

- **No puedo ingresar** — credenciales, códigos 2FA, reseteo de contraseña por un admin.
- **El LLM no responde** — probar la conexión en `/admin/settings`, revisar API key y créditos.
- **Falla la generación de imágenes** — probar otra configuración en `/admin/image-configs`.
- **No puedo publicar en una red** — revisar URLs de redirección y tokens (cada red tiene su guía en `/admin/docs/guides/`).

También puede revisar sus propias notificaciones de error en `/admin/notifications`.

---

## Nivel 2 — Lo que resolvés vos con el ops dashboard

### Tickets y SLA

- **Tickets** (`/admin/ops/tickets`): creá un ticket vinculado al cliente y a su instancia para hacer seguimiento.
- **Políticas de SLA** (`/admin/ops/sla`): definís tiempos de respuesta, resolución y disponibilidad objetivo por tier de soporte. Valores por defecto:

| Tier | Respuesta | Resolución | Disponibilidad |
|---|---|---|---|
| `standard` | 24 h | 72 h | 99.0% |
| `priority` | 8 h | 24 h | 99.5% |
| `enterprise` | 1 h | 8 h | 99.9% |

La política del tier se muestra en el detalle del cliente y de cada instancia.

### Salud de la instancia

- Cada instancia reporta un **heartbeat cada 6 horas** (estado de licencia, versión, uso, CPU/memoria/disco). Si el último heartbeat es viejo, la instancia puede estar caída o sin internet.

### Acciones remotas

Desde `/admin/ops/instances/:id` y la consola de sistemas (`/admin/ops/system-console`):

- **Sincronizar licencia** cuando el cliente ve errores de licencia (`/admin/license` en su panel también sirve).
- **Renovar suscripción** o **cambiar de plan** tras un pago.
- **Revocar licencia** por mora (bloquea el panel del cliente).
- **Encolar update** para actualizar la instancia a la última versión publicada, o **solicitar reinicio** del servicio.

> [!IMPORTANT]
> Para que un *update* esté disponible tiene que existir un release activo para el canal de la instancia (`stable`, `beta`, `edge`), publicado desde `/admin/ops/releases`. Los updates y reinicios remotos solo los ejecutan roles `admin`/`superadmin`.

### Protección de datos

- **Backup antes de cambios grandes**: guía [💾 Backups](/admin/docs/guides/BACKUP.md).
- Recordá que los datos de cada cliente viven en su propio servidor y **no viajan** entre instalaciones.

---

## Nivel 3 — Cuándo escalar al proveedor del software

> [!WARNING]
> Esto que sigue describe un **acuerdo comercial**, no una función del sistema: definí con tu proveedor (quien te vende Reteia) los canales de escalado y tiempos, y dejalos por escrito en tu contrato de reventa.

Escalá cuando el problema no sea resoluble con las herramientas de arriba:

- **Bug del software** (errores 500, funciones que no andan en varias instancias).
- **Cambios en las APIs de las redes sociales** que requieran modificar el código.
- **Problemas de infraestructura del VPS** que requieran acceso al servidor (o pedile al cliente que contacte a su proveedor de cloud).

Al escalar, adjuntá: ID de instancia, versión instalada, mensaje de error exacto, último heartbeat y los pasos para reproducirlo. Eso acorta mucho el diagnóstico.

---

## Checklist de respuesta a un incidente

1. ¿El cliente ha visto `/admin/notifications` y la guía de troubleshooting?
2. Si nada de lo anterior alcanza → escalá al proveedor con los datos del incidente.
