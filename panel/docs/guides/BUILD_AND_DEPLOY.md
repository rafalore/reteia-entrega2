---
title: Build Y Deploy
description: La pantalla Deploy (/admin/deploy) permite construir el sitio Astro, publicar borradores aprobados en las cuentas y sitios seleccionados, y desplegar el…
audience: user
tags: [guides, build, deploy]
last_verified: 2026-11-12
status: draft
---
> [!WARNING]
> El deploy es manual y requiere rol de administrador. Siempre hacé build antes de deploy y revisá los logs.

# 🚀 Build y Deploy

La pantalla **Deploy** (`/admin/deploy`) permite construir el sitio Astro, publicar borradores aprobados en las cuentas y sitios seleccionados, y desplegar el resultado al servidor destino (por ejemplo GoDaddy por SSH/rsync).

![Deploy](/admin/help-screenshots/deploy.png)

## ¿Qué hace esta pantalla?

- Muestra los posts recientes del blog, borradores aprobados y cuentas sociales disponibles.
- Permite seleccionar borradores aprobados y las cuentas/sitios web donde publicarlos.
- Ejecuta **Build** del sitio Astro.
- Ejecuta **Deploy** a uno o más sitios web configurados.
- Permite **Build + deploy** en un solo paso.
- Ofrece endpoints de API para integraciones externas.

## ¿Por qué es útil?

Centraliza la publicación: desde una sola pantalla llevás borradores aprobados a redes sociales y al blog, y desplegás el sitio estático al hosting.

## Requisitos previos

- Rol `admin` para ejecutar build, deploy y publicar.
- Permiso `deploy.run` y `deploy.view`.
- Sitios web configurados en `/admin/websites`.
- Cuentas sociales activas (ver [SOCIAL_ACCOUNTS](/admin/docs/guides/SOCIAL_ACCOUNTS.md)).
- El comando `bun run build` debe funcionar en el servidor.

## Paso a paso

### Build del sitio

1. Andá a `/admin/deploy` (pantalla **Build & Deploy**).
2. En el **Paso 3: Build**, hacé clic en **Ejecutar Build**.
3. Esperá a que termine y revisá los logs.
4. Si el build falla, corregí los errores antes de continuar.

### Deploy a un sitio web

1. Seleccioná uno o más sitios web destino.
2. Hacé clic en **Deploy**.
3. Confirmá en el diálogo.
4. El sistema ejecuta el método configurado (`ssh_rsync`, `local` o `webhook`) y verifica que el sitio responda con HTTP 200.

### Publicar borradores aprobados

1. En `/admin/deploy`, buscá la sección de borradores aprobados.
2. Marcá los borradores que querés publicar.
3. Para cada borrador, seleccioná las cuentas sociales y/o sitios web destino.
4. Hacé clic en **Publicar en redes seleccionadas** (disponible en el **Paso 5** después de un deploy exitoso).
5. El asistente ejecuta en orden: primero **Build** (paso 3) y **Deploy** (paso 4), y al final publica en los destinos elegidos.

### Build + deploy en un paso

El asistente guía el proceso en pasos: ejecutá **Ejecutar Build** en el **Paso 3** y **Ejecutar Deploy** en el **Paso 4**. El deploy solo se habilita después de un build exitoso.

## Verificación

Después del deploy, el sistema verifica automáticamente que los sitios respondan con HTTP 200. Si no responden, revisá:

- La ruta remota.
- Las credenciales SSH o el webhook.
- Que el build no haya generado archivos en una ruta inesperada.

## Deploy manual a GoDaddy (fallback)

Si el panel no está disponible o se necesita deployar directamente desde el LXC:

```bash
cd /home/claude/comway-FINAL
bun run build
```

### Sitio completo

```bash
python3 scripts/restructure-urls.py
export DEPLOY_SSH_KEY=<ruta de la clave SSH del deploy>
export DEPLOY_SSH_HOST=<usuario>@<host>
./scripts/deploy.sh
```

### Solo landing de Reteia

```bash
# La passphrase de la clave SSH se toma del entorno (SSHPASS); nunca la escribas en un documento.
SSHPASS='<passphrase de la clave SSH>' sshpass -P 'passphrase' -e rsync -avz --delete-after \
  --exclude '.htaccess' \
  -e "ssh -i <ruta de la clave SSH> -o StrictHostKeyChecking=accept-new" \
  <carpeta local del build>/ \
  <usuario>@<host>:<carpeta remota>/
```

> **Regla del proyecto:** cada vez que se actualice el procedimiento de deploy, actualizar también la skill `comway-godaddy-deploy` y este documento del vault de Obsidian.

## Errores comunes

| Síntoma | Causa probable | Solución |
|---|---|---|
| "Solo administradores pueden ejecutar build" | El usuario no es admin. | Pedile a un admin que ejecute el deploy. |
| "Build falló" | Error de compilación Astro. | Revisá el log de salida y corregí el origen. |
| "No seleccionaste ningún destino de deploy" | No se marcó ningún sitio web. | Elegí al menos un destino. |
| "No existe el archivo de clave SSH" | Falta la clave o la ruta es incorrecta. | Verificá `ssh_key_path` en `/admin/websites`. |
| Sitio no responde después del deploy | Ruta remota incorrecta o firewall. | Verificá la configuración del sitio y el hosting. |

## Guías relacionadas

- [DEPLOY](/admin/docs/guides/DEPLOY.md) — Guía existente de deploy del sitio web.
- [WEBSITES_CONNECTOR](/admin/docs/guides/WEBSITES_CONNECTOR.md) — Configurar sitios y destinos de deploy.
- [PUBLISH_CONTENT](/admin/docs/guides/PUBLISH_CONTENT.md) — Publicar borradores aprobados.
- [REVIEW_WORKFLOW](/admin/docs/guides/REVIEW_WORKFLOW.md) — Flujo de aprobación de borradores.
- [RETEIA_LANDING](/admin/docs/websites/RETEIA_LANDING.md) — Landing de Reteia.

→ Volvé al [Índice de guías](/admin/docs/guides/INDEX.md).
