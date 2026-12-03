---
title: Configurar Bluesky
description: Conexión de cuentas sociales
audience: user
tags: [guides, bluesky, configurar]
last_verified: 2026-11-12
status: verified
---
> [!INFO]
> Bluesky es la red social más simple de configurar: solo necesitás una contraseña de app.

# 🦋 Configurar Bluesky

![Conexión de cuentas sociales](/admin/help-screenshots/community.png)

## Lo que necesitás

- Cuenta de Bluesky (ej. `@empresa.bsky.social`).
- Una **app password**.

---

## Paso 1 — Crear contraseña de app

1. Andá a Bluesky en web: 👉 [bsky.app](https://bsky.app).
2. Ingresá a **Configuración > Contraseñas de app**.
3. Hacé clic en **Agregar contraseña de app**.
4. Ponle un nombre, por ejemplo `Panel IA`.
5. Copiá la contraseña que te muestra.

> [!WARNING]
> Guardala bien. Bluesky no la vuelve a mostrar.

---

## Paso 2 — Cargar en el panel

1. Andá a `/admin/bluesky` y hacé clic en **Conectar Bluesky**.
2. Completá el formulario:
   - **Handle:** `@empresa.bsky.social`
   - **App password:** la contraseña que copiaste
3. Guardá. El panel verifica la sesión al instante.
4. En la lista de cuentas, hacé clic en **Test conexión**.

> [!WARNING]
> Errores reales y su causa:
> - **"Handle y app-password son obligatorios"** → dejaste algún campo vacío.
> - **"Invalid identifier or password"** → el handle o la app password son incorrectos. Verificá que no hayas pegado tu contraseña principal de Bluesky (no sirve: tenés que usar una app password).
> - **"Cuenta de Bluesky no configurada"** → la cuenta quedó guardada incompleta. Borrala y reconectala.
