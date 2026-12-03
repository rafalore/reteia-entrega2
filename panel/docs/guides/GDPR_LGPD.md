---
title: GDPR / LGPD
description: El módulo GDPR / LGPD centraliza las herramientas necesarias para cumplir con las normativas de privacidad: inventario de datos personales, políticas de…
audience: user
tags: [guides, gdpr, lgpd]
last_verified: 2026-09-04
status: draft
---
> [!TIP]
> Módulo de cumplimiento para regulaciones de protección de datos personales (GDPR, LGPD y similares). Permite documentar retención, exportar datos personales y gestionar solicitudes de eliminación.

# 🔒 GDPR / LGPD

El módulo **GDPR / LGPD** centraliza las herramientas necesarias para cumplir con las normativas de privacidad: inventario de datos personales, políticas de retención, exportaciones y ejercicio del derecho al olvido.

## ¿Qué hace esta pantalla?

- Muestra un **inventario** de tablas que almacenan datos personales por usuario.
- Permite definir **políticas de retención** con base legal, propósito y plazo.
- Genera **exportaciones JSON** con la información personal de un usuario.
- Gestiona **solicitudes de eliminación** con aprobación y ejecución controlada.
- Registra el **consentimiento de cookies** y muestra un banner público configurable.

## ¿Por qué es útil?

Reduce el riesgo regulatorio al dar trazabilidad sobre qué datos personales se guardan, por cuánto tiempo y cómo un titular puede acceder o solicitar su borrado.

## Requisitos previos

- Tener sesión iniciada.
- Contar con alguno de los siguientes permisos:
  - `gdpr.view`: ver dashboard, inventario propio y exportar datos propios.
  - `gdpr.manage`: gestionar políticas de retención y solicitudes de eliminación de terceros.

## Acceso

Andá a **Configurar → GDPR / LGPD** o directamente a `/admin/gdpr`.

---

## Subsecciones

| Sección | Descripción | Permiso mínimo |
|---|---|---|
| **GDPR / LGPD** | Dashboard con resumen de políticas, exportaciones y solicitudes. | `gdpr.view` |
| **Retención de datos** | ABM de políticas de retención por tabla. | `gdpr.manage` |
| **Exportaciones** | Listado y generación de exportaciones personales. | `gdpr.view` |
| **Eliminaciones** | Gestión de solicitudes de derecho al olvido. | `gdpr.manage` |

---

## Dashboard GDPR / LGPD

La pantalla principal (`/admin/gdpr`) resume:

- Políticas de retención activas.
- Exportaciones recientes.
- Solicitudes de eliminación por estado.

Sirve como punto de entrada rápido a las subsecciones.

---

## Políticas de retención

En **Configurar → GDPR / LGPD → Retención de datos** (`/admin/gdpr/retention`) podés documentar por cada tabla:

- **Tabla**: nombre de la tabla de base de datos.
- **Días de retención**: plazo máximo de conservación.
- **Propósito**: motivo por el que se conservan los datos.
- **Base legal**: fundamento jurídico (consentimiento, contrato, interés legítimo, obligación legal).
- **Borrado automático**: si la limpieza periódica debe eliminar registros vencidos.

### Paso a paso

1. Ingresá a `/admin/gdpr/retention`.
2. Completá el formulario de **Nueva política**.
3. Guardá. Para editar una existente, reutilizá el mismo nombre de tabla.
4. Para eliminar, usá el botón **Eliminar** junto a la política.

---

## Exportaciones de datos personales

En **Configurar → GDPR / LGPD → Exportaciones** (`/admin/gdpr/exports`) se listan las exportaciones solicitadas.

### Desde el admin

1. Hacé clic en **Nueva exportación propia**.
2. El sistema crea un pedido en estado **Pendiente**.
3. Cuando esté lista, aparecerá el botón **Descargar JSON**.

### Desde el perfil del usuario

Cualquier usuario con `gdpr.view` puede ir a **Panel → Privacidad** (`/admin/profile/gdpr/privacy`) y solicitar la exportación de sus propios datos.

---

## Solicitudes de eliminación (derecho al olvido)

En **Configurar → GDPR / LGPD → Eliminaciones** (`/admin/gdpr/deletions`) se gestionan los pedidos de borrado.

### Flujo

1. Un usuario solicita la eliminación desde `/admin/profile/gdpr/privacy`.
2. En el admin, la solicitud aparece como **Pendiente**.
3. Un administrador con `gdpr.manage` puede:
   - **Aprobar**: valida que se pueda ejecutar.
   - **Rechazar**: se debe indicar un motivo.
   - **Ejecutar**: borra los datos personales y la cuenta de usuario.

> [!WARNING]
> La ejecución de una eliminación borra la cuenta y los datos asociados. La solicitud queda registrada como **Completada** con el usuario vinculado en `NULL`, de modo que no se pierde la trazabilidad.

---

## Consentimiento de cookies

El panel muestra automáticamente un **banner de cookies** en el sitio público si el visitante no ha definido preferencias. El banner permite:

- Aceptar todas las cookies.
- Rechazar las opcionales (analíticas y marketing).
- Personalizar por categoría.

### Categorías

| Categoría | Descripción | Obligatoria |
|---|---|---|
| **Necesarias** | Funcionamiento básico del sitio. | Sí |
| **Analíticas** | Métricas de uso y mejora del producto. | No |
| **Marketing** | Publicidad y personalización de campañas. | No |

### Cambiar preferencias

Un usuario autenticado puede actualizar sus preferencias desde **Panel → Privacidad → Preferencias de cookies**.

---

## Errores comunes

| Síntoma | Causa probable | Solución |
|---|---|---|
| No veo el menú GDPR / LGPD | El rol no tiene `gdpr.view` ni `gdpr.manage`. | Pedile a un administrador que revise los permisos en `/admin/users`. |
| No puedo aprobar/eliminar solicitudes | Falta el permiso `gdpr.manage`. | Asigná `gdpr.manage` al rol correspondiente. |
| La exportación queda en **Error** | Falló la generación del archivo JSON. | Revisá los logs del servidor y volvé a intentar. |
| El banner de cookies no aparece | Ya se guardaron preferencias en el navegador. | Borrá la cookie `reteia_consent_id` o modificá las preferencias desde `/admin/profile/gdpr/privacy`. |
| No puedo solicitar la eliminación de mi cuenta | Ya existe una solicitud pendiente o aprobada. | Esperá a que un administrador resuelva la solicitud existente. |

---

## Guías relacionadas

- [USERS_AND_ROLES](/admin/docs/guides/USERS_AND_ROLES.md) — Gestión de usuarios y permisos.
- [SETTINGS_PANEL](/admin/docs/guides/SETTINGS_PANEL.md) — Panel central de configuración.
- [SECURITY](/admin/docs/guides/SECURITY.md) — Auditoría y eventos de seguridad.

→ Volvé al [Índice de guías](/admin/docs/guides/INDEX.md).
