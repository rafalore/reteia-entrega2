---
title: Usuarios Y Roles
description: Cómo crear usuarios, asignar roles y permisos, y cambiar tu propia contraseña.
audience: user
tags: [guides, users, roles, usuarios]
last_verified: 2026-11-12
status: verified
---
> [!INFO]
> **¿Qué es esto y para qué sirve?** Acá se administra quién entra al panel y qué puede hacer. El sistema usa **RBAC** (control de acceso basado en roles): cada usuario tiene uno o más roles, y cada rol tiene permisos específicos. Para gestionar usuarios necesitás el permiso *Gestionar usuarios*.

# 👥 Usuarios y Roles

## 🎭 Roles por defecto

| Rol | Qué puede hacer |
|---|---|
| **superadmin** | Todo. |
| **admin** | Gestionar usuarios, configuraciones y publicar contenido. |
| **editor** | Generar y editar contenido. No puede publicar directamente: el contenido lo aprueba un admin. |
| **viewer** | Solo ver. No puede crear ni publicar. |
| **developer** | Configuraciones del sistema (LLMs, assets, webhooks, etc.). |
| **advocate** | Programa de empleados embajadores: compartir contenido del programa de advocacy y ver cuentas. |

> [!TIP]
> Estos roles vienen creados por defecto y se pueden personalizar desde **Administrar → Roles** (`/admin/roles`). También podés crear roles nuevos a medida.

---

## ➕ Crear un usuario

1. Andá a **Administrar → Usuarios** (`/admin/users`).
2. Hacé clic en **Nuevo usuario**.
3. Completá:
   - **Usuario** (puede ser un nombre corto o un email; es con lo que va a ingresar).
   - **Contraseña** (mínimo 12 caracteres, mayúscula, minúscula, número y símbolo).
   - **Repetir contraseña** (debe coincidir exactamente).
   - **Roles RBAC:** tildá uno o más roles de la lista.
4. Hacé clic en **Crear usuario**.
5. Al guardar, se muestra un **código QR de 2FA** con el secret de respaldo: pasáselo al usuario junto con su contraseña. En su primer login va a escanear ese QR para activar su 2FA.

> [!TIP]
> La contraseña debe cumplir la política de seguridad. El usuario puede cambiarla después desde **Mi perfil**. Ver [Login y 2FA](/admin/docs/guides/LOGIN_AND_2FA.md).

---

## 👤 Cambiar tu propia contraseña

Cualquier usuario puede cambiar su contraseña sin necesidad de permisos especiales:

1. Hacé clic en tu nombre de usuario en la barra superior (o andá a `/admin/profile`).
2. Completá:
   - **Contraseña actual**
   - **Nueva contraseña**
   - **Repetir nueva contraseña**
3. Hacé clic en **Cambiar contraseña**.

> [!WARNING]
> Si olvidaste tu contraseña, otro administrador debe editar tu usuario desde **Administrar → Usuarios** (`/admin/users`) y generar una nueva (dejando las contraseñas en blanco no se cambian; hay que escribir la nueva).

---

## ➕ Crear un rol

1. Andá a **Administrar → Roles** (`/admin/roles`).
2. Hacé clic en **Nuevo rol**.
3. Ingresá **Nombre** y **Descripción**.
4. Tildá los permisos de la lista (están agrupados por área).
5. Hacé clic en **Crear rol**.

> [!INFO]
> Los roles que vienen por defecto no se pueden editar ni eliminar para evitar quedarte sin acceso. Creá un rol nuevo si necesitás algo distinto.

---

## 🔄 Asignar roles a un usuario

1. Andá a **Administrar → Usuarios** (`/admin/users`).
2. Hacé clic en **Editar** en el usuario.
3. Tildá o destildá los roles en la sección **Roles RBAC**.
4. Hacé clic en **Guardar cambios**.

---

## 📋 Logs de auditoría

Todos los cambios importantes se guardan en `/admin/audit-logs`. Ahí podés ver:
- Quién creó o modificó un usuario.
- Quién cambió configuraciones.
- Intentos de login fallidos (con la IP de origen).

> [!TIP]
> ¿Perdiste tu código 2FA? Un administrador con acceso al servidor puede resetearlo. Los detalles están en [Login y 2FA](/admin/docs/guides/LOGIN_AND_2FA.md#-perdiste-el-2fa).

---

## Si algo sale mal

| Síntoma | Causa probable | Solución |
|---|---|---|
| No puedo crear usuarios | Falta el permiso *Gestionar usuarios*. | Pedile a un superadmin que te asigne un rol con ese permiso. |
| "La contraseña no cumple la política" | Menos de 12 caracteres o falta mayúscula/minúscula/número/símbolo. | Usá una contraseña más larga y variada. |
| El usuario nuevo no puede entrar | Todavía no activó su 2FA o perdió el QR. | Pasale de nuevo el QR/secret o reseteá su 2FA (requiere acceso al servidor, ver [Login y 2FA](/admin/docs/guides/LOGIN_AND_2FA.md)). |
| No me deja editar un rol | Los roles por defecto son de solo lectura. | Creá un rol nuevo con los permisos que necesitás. |
