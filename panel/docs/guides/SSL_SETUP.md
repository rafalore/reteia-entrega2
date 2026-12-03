---
title: HTTPS Con Let'S Encrypt
description: Guía para exponer el panel Reteia con dominio propio y certificado HTTPS gratuito.
audience: user
tags: [guides, ssl, https, let, encrypt]
last_verified: 2026-11-12
status: verified
---
# 🔒 HTTPS con Let's Encrypt

Guía para exponer el panel Reteia con dominio propio y certificado HTTPS gratuito.

> [!IMPORTANT]
> Hacé este paso **antes** de conectar las redes sociales (LinkedIn, X, etc.): al cambiar el dominio hay que actualizar las *redirect URIs* de cada app de desarrollador.

## Requisitos

- Un dominio o subdominio apuntando con registro **A** (o **AAAA**) a la IP pública del servidor.
- Puertos **80** y **443** abiertos y accesibles desde internet.
- Acceso root en el servidor.

## Paso a paso

### 1. Elegir dominio

Ejemplos válidos:

- `panel.comway.com.ar`
- `admin.tuempresa.com`
- `reteia.tuempresa.com`

### 2. Apuntar DNS

En tu proveedor de DNS (GoDaddy, Cloudflare, etc.) crea un registro:

| Tipo | Host | Valor |
|------|------|-------|
| A | `panel` | `<IP pública del servidor>` |

Esperá unos minutos y verificá con:

```bash
nslookup panel.tudominio.com
```

### 3. Preparar el panel

Asegurate de que el servicio esté corriendo en el puerto `4322`:

```bash
systemctl --user status comway-panel.service
```

El panel escucha en `127.0.0.1:4322`. nginx se pondrá delante como reverse proxy.

### 4. Ejecutar el script de SSL

```bash
cd /opt/comway-FINAL/panel   # la carpeta panel de tu instalación
sudo PANEL_DOMAIN=panel.tudominio.com ADMIN_EMAIL=admin@tudominio.com ./scripts/setup-ssl.sh
```

El script hace:

1. Instala nginx y certbot si no están.
2. Publica una config HTTP temporal (desde `nginx/reteia-http.conf`) para el desafío ACME.
3. Obtiene el certificado de Let's Encrypt (webroot en `/var/www/certbot`).
4. Activa la config HTTPS con reverse proxy a Bun (desde `nginx/reteia-https.conf`).
5. Activa el timer de renovación automática de certbot.

### 5. Actualizar variables de entorno

Editá `.env`:

```bash
PANEL_URL=https://panel.tudominio.com
```

Reiniciá el panel:

```bash
systemctl --user restart comway-panel.service
```

### 6. Actualizar redes sociales

Si ya conectaste LinkedIn, X, Facebook, etc., actualizá las **redirect URIs** en cada app de desarrollador para que apunten a `https://panel.tudominio.com/admin/...`.

Ejemplos comunes:

- LinkedIn personal: `https://panel.tudominio.com/admin/linkedin/callback`
- LinkedIn página empresa: `https://panel.tudominio.com/admin/linkedin/page-callback`
- LinkedIn Community: `https://panel.tudominio.com/admin/linkedin/community-callback`
- YouTube: `https://panel.tudominio.com/admin/youtube/callback`

### 7. Verificar

Abrí en navegador:

```
https://panel.tudominio.com/admin
```

Deberías ver el candado verde 🔒.

## Renovación automática

El script activa el timer de certbot. Verificá que esté activo:

```bash
systemctl status certbot.timer
```

Forzar una prueba de renovación:

```bash
sudo certbot renew --dry-run
```

## Solución de problemas

### Certbot dice que no puede validar el dominio

1. Verificá que el registro DNS resuelva a la IP pública del servidor.
2. Verificá que el puerto 80 esté abierto en el firewall.
3. Verificá que nginx esté escuchando en el puerto 80:

```bash
sudo ss -tlnp | grep :80
```

### El panel no carga tras activar HTTPS

1. Verificá nginx:

```bash
sudo nginx -t
sudo systemctl status nginx
```

2. Verificá que Bun siga corriendo en `127.0.0.1:4322`:

```bash
ss -tlnp | grep 4322
```

3. Revisá logs:

```bash
journalctl --user -u comway-panel.service -n 50
sudo journalctl -u nginx -n 50
```

## Archivos generados

- `/etc/nginx/sites-available/reteia`
- `/etc/nginx/sites-enabled/reteia`
- `/etc/letsencrypt/live/panel.tudominio.com/`
- `/var/www/certbot` (desafíos ACME)

> [!TIP]
> ¿Todavía no instalaste el panel? Empezá por [Instalar el Panel IA](/admin/docs/guides/INSTALLATION.md). Si tu servidor está detrás de un firewall o NAT, los pasos son los mismos pero el dominio tiene que apuntar a la IP pública que llega al servidor.
