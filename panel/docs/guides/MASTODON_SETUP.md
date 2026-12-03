---
title: Configurar Mastodon
description: Conexión de cuentas sociales
audience: user
tags: [guides, mastodon, configurar]
last_verified: 2026-11-12
status: draft
---
> [!INFO]
> Mastodon usa OAuth dinámico: el panel se registra como app en la instancia que elijas, sin necesidad de crear una app manualmente.

# 🐘 Configurar Mastodon

![Conexión de cuentas sociales](/admin/help-screenshots/community.png)

## Lo que necesitás

- Una cuenta en cualquier instancia de Mastodon (ej. `mastodon.social`, `mastodon.ar`, una propia, etc.).
- El conector habilitado en el panel (`MASTODON_ENABLED=true`).

---

## Paso 1 — Habilitar el conector

Asegurate de tener en el `.env`:

```bash
MASTODON_ENABLED=true
MASTODON_CLIENT_NAME=Reteia Panel
MASTODON_REDIRECT_URI=https://tudominio.com/admin/mastodon/callback
MASTODON_DEFAULT_INSTANCE=https://mastodon.social
MASTODON_SCOPE="read write"
```

- `MASTODON_REDIRECT_URI` debe coincidir con la URL pública del panel + `/admin/mastodon/callback`.
- `MASTODON_DEFAULT_INSTANCE` se usa como valor por defecto en el formulario de conexión.

---

## Paso 2 — Conectar la cuenta

1. Andá a **Redes sociales → Canales** (`/admin/community`).
2. Hacé clic en **🐘 Mastodon > Conectar**.
3. Ingresá la URL de la instancia (ej. `https://mastodon.social`) y hacé clic en **Conectar Mastodon**.
4. Autorizá al panel en la instancia de Mastodon.
5. Volvés al panel y la cuenta aparece en **Redes sociales → Canales → Mastodon** (`/admin/mastodon`).

> [!WARNING]
> El flujo OAuth guarda `client_id`, `client_secret` y `state` en cookies HTTP-only de 10 minutos. Si tardás más en autorizar, repetí el paso 2.

---

## Paso 3 — Probar y publicar

1. Desde **Redes sociales → Canales → Mastodon** (`/admin/mastodon`), hacé clic en **Ver** sobre la cuenta.
2. Hacé clic en **Test conexión** para validar el token.
3. Al crear o revisar un borrador, aparecerá el checkbox **Mastodon** junto a las demás redes.

### Qué se publica

- Texto del borrador (respetando el límite de 500 caracteres de Mastodon; el panel no trunca automáticamente).
- Imagen principal como adjunto si el borrador la incluye.
- Visibilidad `public` por defecto.

---

## 📊 Analytics

El panel consulta periódicamente:

- **Favourites** (favoritos).
- **Reblogs** (retoots).
- **Replies** (respuestas).

Los datos se guardan en `publication_metrics` y se muestran en el reporte de publicaciones.

---

## Programación nativa con scheduled_statuses (CW-114)

Con el módulo **Programación nativa en Mastodon** activo (`mastodon_scheduled_statuses`, en Módulos → Redes, OFF por defecto), al agendar una publicación de Mastodon el panel la programa **en el servidor** en vez de depender de su propia cola:

1. Al agendar desde la revisión del borrador, el panel llama a `POST /api/v1/statuses` con `scheduled_at` (mínimo 5 minutos en el futuro, según lo que exige Mastodon).
2. Si la instancia acepta, el registro queda en estado success con `external_id scheduled:<id>`: la cola propia no lo vuelve a publicar.
3. Si la instancia no soporta scheduled statuses o rechaza la fecha (HTTP 422), el panel **recae automáticamente en su cola propia** (publication pending) y deja un aviso en el log.

> [!TIP]
> Con el módulo apagado (default), la agenda sigue usando la cola propia del panel como siempre. Para listar lo programado en la instancia, la API es `GET /api/v1/scheduled_statuses` (ya integrada en el conector como `listMastodonScheduledStatuses`).

---

## ❌ Solución de problemas

| Error | Solución |
|---|---|
| "Falta la URL de la instancia" | Completá el campo Instancia con `https://...` |
| "No se pudo registrar la app en Mastodon" | Verificá que la instancia sea accesible y acepte registro de apps (`/api/v1/apps`). |
| "Error de autenticación con Mastodon" | El `state` no coincide o expiró la cookie. Reintentá el flujo. |
| "Cuenta de Mastodon no activa" | Hacé **Test conexión** o reconectá la cuenta. |
| `Mastodon API error 401: The access token is invalid` | El token fue revocado en la instancia. Eliminá la cuenta y reconectala. |
| "La fecha de programación debe ser al menos 5 minutos en el futuro" | Mastodon rechaza `scheduled_at` cercanos; elegí una fecha/hora mayor. Con CW-114 activo, el panel recae en la cola propia ante este rechazo. |
| "Mastodon no devolvió el scheduled status" | La instancia respondió sin `id`/`scheduled_at`; el panel recae en la cola propia. |
