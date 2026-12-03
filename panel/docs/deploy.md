---
title: Build Y Deploy Del Sitio Web
description: Pantalla de build y deploy
audience: public
tags: [deploy, build, sitio, web]
last_verified: 2026-10-21
status: verified
---
> [!WARNING]
> El deploy es manual y requiere confirmación. Siempre hacé build antes de deploy.

# 🚀 Build y deploy del sitio web

![Pantalla de build y deploy](/admin/help-screenshots/deploy.png)

## 🌐 Sitios web configurables

El panel ahora administra múltiples sitios web desde `/admin/websites`. Cada sitio define:

- **Nombre y URL** identificatorios.
- **Método de deploy**: `ssh_rsync` (recomendado), `local` o `webhook`.
- **Credenciales SSH**: host, usuario, path a la SSH private key y opciones extra.
- **Paths**: directorio local de origen y path remoto donde se sincroniza.
- **URL de verificación**: para comprobar que el sitio responde después del deploy.

### Crear un sitio web

1. Andá a `/admin/websites`.
2. Hacé clic en **Nuevo sitio web**.
3. Completá los datos.
4. Guardá.
5. Usá el botón **Probar conexión** para verificar que el acceso funcione.

> [!TIP]
> La SSH private key no se guarda en la base de datos. Solo se almacena el path al archivo. Asegurate de que el archivo tenga permisos restrictivos (`chmod 600`) y sea legible por el usuario que corre el panel.

---

## 🔨 Build

1. Andá a `/admin/deploy`.
2. Seleccioná los sitios web sobre los que querés operar.
3. Hacé clic en **Build del sitio**.
4. Esperá a que termine.
5. Revisá los logs por errores.

> [!INFO]
> El build compila el sitio Astro y genera los archivos estáticos listos para subir.

---

## 🌐 Deploy al servidor

1. Después de un build exitoso, seleccioná los sitios web destino.
2. Hacé clic en **Deploy**.
3. Confirmá en el diálogo.
4. Esperá a que termine la transferencia.

---

## ⚡ Build + deploy en un paso

1. Seleccioná los sitios web destino.
2. Hacé clic en **Build y deploy**.
3. Confirmá.

---

## ✅ Verificación

Después del deploy, el sistema verifica automáticamente que los sitios respondan con HTTP 200 si configuraste una **URL de verificación**.

---

## ⚠️ Importante

- Siempre hacé build antes de deploy.
- No deployes sin revisar los logs.
- Verificá el sitio público después del deploy.
- Usá SSH keys; evitá contraseñas planas.
- Si agregás un sitio con método `local`, asegurate de que el path local exista y el panel tenga permisos de escritura.
