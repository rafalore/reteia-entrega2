---
title: Conector De Sitios Web
description: La pantalla Sitios Web (/admin/websites) administra los destinos de publicación del sitio Astro: sus rutas locales, credenciales SSH, webhooks y el flag "por…
audience: user
tags: [guides, websites, connector, conector, sitios, web]
last_verified: 2026-11-12
status: draft
---
> [!TIP]
> Un sitio web es el destino de deploy del contenido. Podés tener varios sitios (por ejemplo, `.ar` y `.py`) y elegir uno por defecto.

# 🌐 Conector de Sitios Web

La pantalla **Sitios Web** (`/admin/websites`) administra los destinos de publicación del sitio Astro: sus rutas locales, credenciales SSH, webhooks y el flag "por defecto". Desde acá se publican artículos de blog y se hace deploy del sitio estático.

![Sitios web](/admin/help-screenshots/deploy.png)

## ¿Qué hace esta pantalla?

- Lista los sitios web configurados con nombre, slug, URL pública y método de deploy.
- Permite crear y editar sitios con tres métodos de deploy:
  - `ssh_rsync`: copia los archivos por SSH/rsync.
  - `local`: copia archivos dentro del mismo servidor.
  - `webhook`: notifica a una URL externa para que haga el deploy.
- Permite testear la conexión y marcar un sitio como por defecto.
- Valida que las rutas locales no escapen del `siteRoot`.

## ¿Por qué es útil?

Te permite publicar en múltiples dominios o países desde el mismo panel, cada uno con su propio destino de deploy, sin editar archivos de configuración a mano.

## Requisitos previos

- Permiso `websites.view` para ver y `websites.manage` para crear/editar.
- Conocer la ruta del código fuente del sitio Astro.
- Para `ssh_rsync`: tener acceso SSH y la clave privada disponible en el servidor.

## Paso a paso

### Crear un sitio web

1. Andá a **Configurar → Sitios web** (`/admin/websites`).
2. Hacé clic en **Agregar sitio web**.
3. Completá:
   - **Nombre** y **slug** (solo minúsculas, números y guiones).
   - **URL pública**.
   - **Método de deploy**.
   - **Ruta local del código fuente** (`local_source_path`), relativa al `siteRoot` o absoluta.
   - Según el método, completá SSH host/usuario/clave/ruta remota, o URL del webhook.
4. Guardá el sitio.

### Testear la conexión

1. En el listado o detalle del sitio, hacé clic en **Test conexión**.
2. El sistema valida:
   - SSH: conexión y existencia de la clave.
   - Local: existencia del path.
   - Webhook: respuesta HTTP 2xx.

### Marcar como sitio por defecto

1. Abrí la edición del sitio o usá el botón **Default**.
2. El sistema marca ese sitio como destino principal para publicaciones de blog.

### Editar o eliminar

1. Hacé clic en **Editar** junto al sitio.
2. Modificá los campos y guardá.
3. Para eliminar, usá el botón correspondiente (solo admins o con permiso `websites.manage`).

## Métodos de deploy

| Método | Cuándo usar | Datos necesarios |
|---|---|---|
| `ssh_rsync` | Servidor remoto propio o GoDaddy/VPS. | `ssh_host`, `ssh_user`, `ssh_key_path`, `remote_path`. |
| `local` | El sitio Astro está en el mismo servidor. | `local_source_path`, `remote_path`. |
| `webhook` | CI/CD externo o plataforma que escucha webhooks. | `webhook_url`. |

## Errores comunes

| Síntoma | Causa probable | Solución |
|---|---|---|
| "El slug solo puede contener..." | Se usaron mayúsculas o caracteres especiales. | Usá minúsculas, números y guiones. |
| "Ya existe un sitio con ese slug" | El slug está repetido. | Elegí uno único. |
| "local_source_path escapa del siteRoot" | La ruta apunta fuera del directorio permitido. | Corregí la ruta. |
| "No existe el archivo de clave SSH" | Falta la clave o la ruta es incorrecta. | Verificá `ssh_key_path` y permisos. |
| "Webhook respondió 4xx/5xx" | El endpoint rechazó la notificación. | Revisá la URL y el payload esperado. |

## Guías relacionadas

- [[BUILD_AND_DEPLOY]] — Build y deploy a los sitios configurados.
- [[BLOG_MANAGER]] — Crear artículos de blog.
- [[DEPLOY]] — Deploy manual del sitio web.

→ Volvé al [[INDEX|Índice de guías]].
