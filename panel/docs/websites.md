---
title: Sitios Web
description: El panel puede publicar contenido y hacer deploy a múltiples sitios web. Cada sitio se configura una sola vez y luego aparece como destino en las pantallas de…
audience: public
tags: [websites, sitios, web]
last_verified: 2026-10-21
status: verified
---
> [!INFO]
> Guía para configurar uno o varios sitios web destino desde el panel.

# 🌐 Sitios web

El panel puede publicar contenido y hacer deploy a múltiples sitios web. Cada sitio se configura una sola vez y luego aparece como destino en las pantallas de publicación y deploy.

---

## Acceder al ABM

Andá a `/admin/websites` desde el menú lateral.

---

## Crear un sitio web

1. Hacé clic en **Nuevo sitio web**.
2. Completá los campos:
   - **Nombre**: nombre visible (ej: "Comway AR").
   - **Slug**: identificador único (ej: `comway-ar`).
   - **URL pública**: `https://comway.com.ar`.
   - **Activo**: marcá si querés que aparezca disponible.
   - **Por defecto**: marcá si querés que esté preseleccionado.
3. Elegí el **método de deploy**:
   - **ssh_rsync**: sincronización por SSH con rsync.
   - **local**: copia local dentro del mismo servidor.
   - **webhook**: notifica a una URL externa (próximamente).
4. Completá los datos de conexión según el método.
5. Guardá.

---

## Configurar deploy por SSH/rsync

| Campo | Descripción | Ejemplo |
|---|---|---|
| Host | Servidor destino | `midominio.com` o `192.168.1.50` |
| Usuario | Usuario SSH | `deploy` |
| SSH key path | Path absoluto a la private key | `/home/USUARIO/.ssh/deploy_key` |
| Opciones extra | Opciones adicionales de SSH | `-p 2222` |
| Path remoto | Directorio destino en el servidor | `/var/www/midominio.com/public_html/` |
| Path local origen | Directorio que se sincroniza | `/ruta/al/repo/dist/` |
| URL de verificación | URL para chequear HTTP 200 | `https://midominio.com` |

> [!TIP]
> La private key debe tener permisos `600` y ser propiedad del usuario que corre el panel.

---

## Probar conexión

1. Desde el listado `/admin/websites`, hacé clic en **Probar conexión**.
2. El panel intentará:
   - Para `ssh_rsync`: conectarse por SSH al host.
   - Para `local`: verificar que el path local exista.
3. El resultado se muestra en un mensaje flotante.

---

## Usar sitios en publicaciones

### Publicar un post en el blog de un sitio

1. Andá a `/admin/review/:id` del borrador aprobado.
2. En la sección **Blog**, seleccioná los sitios web destino.
3. Publicá.

### Build y deploy

1. Andá a `/admin/deploy`.
2. Seleccioná los sitios web para **blog** y para **deploy**.
3. Elegí **Build**, **Deploy** o **Build + deploy**.

---

## Editar o eliminar

En `/admin/websites`:
- Hacé clic en **Editar** para modificar un sitio.
- Hacé clic en **Eliminar** para quitarlo. Esto no borra contenido del servidor, solo la configuración en el panel.

---

## Seguridad

- Nunca guardes el contenido de una SSH key en la base de datos. Usá siempre el path al archivo.
- Limitá los permisos de la key: `chmod 600 /path/to/key`.
- Usá un usuario SSH con permisos mínimos (solo escritura en el directorio de deploy).
