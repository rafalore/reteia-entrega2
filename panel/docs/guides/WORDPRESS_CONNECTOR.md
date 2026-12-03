---
title: Guía: Conector WordPress
description: El conector WordPress permite publicar borradores del panel directamente como posts en uno o más sitios WordPress, usando la REST API y Application Passwords.
audience: user
tags: [guides, wordpress, connector, guia, conector]
last_verified: 2026-11-12
status: draft
---
# 📝 Guía: Conector WordPress

El conector WordPress permite publicar borradores del panel directamente como **posts** en uno o más sitios WordPress, usando la **REST API** y **Application Passwords**.

> [!TIP]
> Las credenciales se cifran en la base de datos. No hace falta instalar plugins adicionales en WordPress.

---

## 1. Requisitos en WordPress

1. El sitio debe tener la **REST API habilitada** (viene activa por defecto en WordPress 4.7+).
2. Se recomienda usar **HTTPS**.
3. El usuario debe tener permisos para crear/editar posts (administrador, editor o autor).

---

## 2. Crear una Application Password en WordPress

1. Iniciá sesión en el panel de administración de WordPress.
2. Andá a **Usuarios → Perfil** (o editá el usuario que vas a usar).
3. Bajá hasta **Contraseñas de aplicación** (*Application Passwords*).
4. Escribí un nombre descriptivo, por ejemplo: `Reteia Panel`.
5. Hacé clic en **Agregar nueva contraseña de aplicación**.
6. Copiá la contraseña generada (aparece solo una vez).

Más info oficial: <https://make.wordpress.org/core/2020/11/05/application-passwords-integration-guide/>

---

## 3. Agregar el sitio en Reteia

1. Andá a **/admin/wordpress-sites**.
2. Hacé clic en **Agregar sitio**.
3. Completá:
   - **Nombre**: un nombre interno (ej: "Blog corporativo").
   - **URL**: la URL base del sitio WordPress (ej: `https://miempresa.com`).
   - **Usuario**: el nombre de usuario de WordPress.
   - **Application Password**: la contraseña copiada en el paso anterior.
   - **Categoría default**: ID numérico de una categoría de WordPress.
   - **Tags default**: IDs numéricos separados por coma.
   - **Activo**: marcá para poder publicar.
4. Guardá.

---

## 4. Probar la conexión

1. En la tabla de sitios, hacé clic en **Test**.
2. El panel consulta `/wp-json/wp/v2/users/me` con autenticación Basic.
3. Si la conexión es exitosa, se actualiza la columna **Último test**.

---

## 5. Mapear categorías y tags

- La **categoría default** se aplica cuando el borrador no especifica otra.
- Los **tags default** se agregan automáticamente a cada post publicado.
- Usá los IDs numéricos que aparecen en WordPress (por ejemplo, en la URL de edición de categoría/tag).

---

## 6. Publicar desde el composer

1. Abrí un borrador aprobado en **/admin/review/:id**.
2. En la sección **WordPress**:
   - Elegí el sitio destino.
   - Elegí el **estado del post**: publicado, borrador, programado, pendiente o privado.
3. Hacé clic en **Publicar en WordPress**.
4. El panel devuelve el link al post. Si hay error, se muestra el mensaje devuelto por la REST API.

---

## 7. Sincronizar estado

Cada publicación queda registrada en el panel como una publicación del canal `wordpress`. Podés ver el histórico en **/admin/publications**.

---

## 8. Solución de problemas

| Síntoma | Causa probable | Solución |
|---|---|---|
| "Conexión rechazada" | HTTPS, firewall o URL incorrecta | Verificá la URL y que el sitio sea accesible. |
| HTTP 401/403 | Usuario o Application Password inválida | Regenerá la Application Password en WordPress. |
| HTTP 404 en `/wp-json` | REST API deshabilitada o permalink antiguo | Activá pretty permalinks en WordPress. |
| Categoría/tag no aplica | ID incorrecto | Verificá el ID en WordPress. |

---

## Links oficiales

- WordPress REST API: <https://developer.wordpress.org/rest-api/>
- Application Passwords: <https://make.wordpress.org/core/2020/11/05/application-passwords-integration-guide/>
- Crear posts vía REST: <https://developer.wordpress.org/rest-api/reference/posts/#create-a-post>
