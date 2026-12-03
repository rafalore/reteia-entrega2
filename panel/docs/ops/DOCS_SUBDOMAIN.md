---
title: Subdominio de documentación pública (docs.comway.com.ar)
description: Infra y pasos para servir la docs pública del panel en el subdominio docs.comway.com.ar (cw-68).
audience: internal
tags: [ops, docs, subdomain, nginx, cw-68]
last_verified: 2026-09-22
status: draft
---

# Subdominio de documentación pública (cw-68)

La documentación pública del panel (área `/docs`, sin login, con chatbot y
feedback) se expone además en la raíz del subdominio **`docs.comway.com.ar`**.

## Estado

- ✅ Server block nginx preparado: `/etc/nginx/sites-available/docs.comway.com.ar`
  (raíz del subdominio → `/docs/` del panel en `127.0.0.1:4322`; los links
  internos `/docs/...` pasan tal cual; el resto se re-mapea bajo `/docs`).
- ✅ Auto-setup instalado: `/usr/local/sbin/reteia-docs-subdomain-setup.sh`
  + cron `/etc/cron.d/reteia-docs-subdomain` (cada 15 min, silencioso).
  El script es idempotente: cuando el DNS apunte a este servidor, habilita el
  sitio, emite el cert con certbot (webroot `/var/www/certbot`), valida
  `nginx -t` y recarga. Log: `/var/log/reteia-docs-subdomain-setup.log`.
- ⏳ **Pendiente (humano, ~2 min en GoDaddy):** crear el registro DNS
  `A docs.comway.com.ar → 45.173.208.1` (misma IP que `reteia.comway.com.ar`).
  Al propagarse (minutos), el cron completa el setup solo; no hace falta
  tocar nada más en el servidor.

## Verificación tras el alta DNS

```bash
dig +short docs.comway.com.ar          # debe devolver 45.173.208.1
curl -sI https://docs.comway.com.ar/   # 200, home de la docs pública
tail /var/log/reteia-docs-subdomain-setup.log
```

## Notas

- El cert se renueva con el `certbot renew` habitual del sistema (el server
  block ya sirve `/.well-known/acme-challenge/` en :80 y :443).
- La docs pública sigue disponible en paralelo en `https://reteia.comway.com.ar:27443/docs/`;
  ambas instancias sirven el mismo contenido del área pública.
- Seguridad: el área `/docs` no requiere auth (es pública por diseño); el
  chatbot público está hard-filtrado a docs con `audience: public` y con
  rate-limit por IP (8 preguntas/min).
