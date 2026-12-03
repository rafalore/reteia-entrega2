---
title: Configurar una instancia re-vendida
description: Cómo provisionar una instalación de Reteia para un cliente final, configurar su marca (white-label), su dominio y su SSL.
audience: reseller
tags: [reseller, white-label, setup, ssl, dominio]
last_verified: 2026-09-04
status: verified
---

> [!TIP]
> Una "instancia" es una instalación completa del panel en el servidor de un cliente. Cada cliente final tiene la suya, con su marca y su dominio. Todo se configura desde pantallas, sin terminal (salvo el script de SSL, que se ejecuta una sola vez).

# 🚀 Configurar una instancia re-vendida

## Paso 1 — Provisionar la instalación del cliente

El **wizard de provisión** crea en un solo flujo el cliente, la instancia y la licencia:

1. Andá a `/admin/ops/provision`.
2. **Cliente:** seleccioná uno existente o creá uno nuevo.
3. **VPS:** dominio, IP pública, proveedor (DigitalOcean, Hetzner, AWS, Vultr, Linode u Otro), región, tipo de instancia, SSH key, imagen de sistema e ingeniero responsable.
4. **Licencia:** elegí el plan/tier y la duración (trial o días de suscripción).
5. **Revisión y resultado:** el wizard genera el registro de instancia, una *license key* y un **link de activación**.

> [!IMPORTANT]
> Copiá la *license key* y el link de activación y enviáselos al cliente. La primera vez que ejecute `./install.sh` o entre a `/admin/license`, su panel se activará con el plan elegido.

Instalación en el servidor del cliente: [🛠️ Instalación](/admin/docs/guides/INSTALLATION.md).

---

## Paso 2 — Licencia con feature `white_label`

El white-label (que el panel muestre la marca del cliente y no la de Reteia) requiere una licencia con el feature `white_label` habilitado.

1. Verificá que el plan del cliente incluya `white_label` (desde `/admin/license` en el panel del cliente, o en el servidor de licencias).
2. Si hace falta cambiar el plan, usá la acción **Cambiar de plan** en `/admin/ops/instances/:id` del ops dashboard.

> [!WARNING]
> Sin el feature `white_label`, el panel siempre muestra *Powered by Reteia* en el login y usa la marca Reteia como respaldo en la app (PWA), aunque configures la marca.

Guía completa: [📄 Gestión de licencias](/admin/docs/guides/LICENSE_MANAGEMENT.md).

---

## Paso 3 — Configurar la marca del cliente

La marca se configura en el panel del cliente, en `/admin/brand`:

- **Nombre, slogan y descripción** de la empresa.
- **Colores:** primario, secundario, acento, texto y muted (códigos hex como `#2563EB`).
- **Datos de contacto:** email, teléfono y sitio web.
- **Título del panel:** nombre que aparece en la pestaña del navegador y en la app.
- **Colores PWA:** color de la barra de herramientas y de fondo de la pantalla de inicio.
- **Archivos:** logo claro (para fondos oscuros), logo oscuro (para fondos claros) y favicon (32x32 o 64x64). Los PNG con fondo transparente dan el mejor resultado.

La vista previa se actualiza en vivo. Hacé clic en **Guardar**.

### Qué personaliza el white-label

- **Login:** logo y nombre de la empresa del cliente; se oculta *Powered by Reteia*.
- **Favicon y tema:** usan los assets de marca configurados.
- **App (PWA):** el manifest, iconos, colores y nombre usan la marca del cliente; el botón de instalación dice *Instalar \<Nombre de la empresa\>*.

> [!TIP]
> Podés **exportar** la marca (junto con los prompts) como JSON y **importarla** en otra instalación. Sirve para hacer backup o clonar la configuración en otro cliente.

Guía completa: [🎨 Configuración de Marca](/admin/docs/guides/BRAND_SETUP.md).

---

## Paso 4 — Dominio propio y HTTPS

Para que el cliente use `panel.suempresa.com` (o el dominio que prefiera) con candado verde:

1. **DNS:** en el proveedor de DNS del cliente, crear un registro **A** que apunte al dominio hacia la IP pública del servidor.
2. **Script de SSL** (único paso con terminal, en el servidor del cliente):
   ```bash
   cd panel
   sudo PANEL_DOMAIN=panel.suempresa.com ADMIN_EMAIL=admin@suempresa.com ./scripts/setup-ssl.sh
   ```
   El script instala nginx y certbot, obtiene el certificado de Let's Encrypt (gratuito) y configura la renovación automática.
3. Actualizá `PANEL_URL=https://panel.suempresa.com` en el `.env` y reiniciá el servicio.
4. **Actualizá las URLs de redirección** en las apps de desarrollador de cada red social (LinkedIn, YouTube, etc.) para que apunten al dominio nuevo.

Guía completa con verificación y problemas frecuentes: [🔒 HTTPS con Let's Encrypt](/admin/docs/guides/SSL_SETUP.md).

---

## Checklist final

- [ ] Instancia instalada en el VPS del cliente (`install.sh`) y licencia entregada.
- [ ] Licencia con feature `white_label` activa.
- [ ] Marca completa en `/admin/brand` (nombre, colores, logos claro/oscuro, favicon).
- [ ] Login del cliente sin *Powered by Reteia*.
- [ ] Dominio propio con HTTPS (`setup-ssl.sh`) y `PANEL_URL` actualizado.
- [ ] URLs de redirección de redes sociales actualizadas al dominio nuevo.
