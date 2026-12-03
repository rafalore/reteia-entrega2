---
title: Conector Salesforce
description: Este conector guarda la configuración de OAuth de Salesforce en la base de datos. Las llamadas reales a la API de Salesforce están bloqueadas hasta que se…
audience: user
tags: [guides, salesforce, connector, conector]
last_verified: 2026-11-12
status: draft
---
> [!TIP]
> Conectá Salesforce para sincronizar leads, oportunidades y cuentas desde el panel.

# 🔌 Conector Salesforce

## 📝 Antes de empezar

Este conector guarda la configuración de OAuth de Salesforce en la base de datos. **Las llamadas reales a la API de Salesforce están bloqueadas hasta que se configuren credenciales válidas.**

Necesitás:

- Una cuenta de Salesforce (Developer Edition, sandbox o producción).
- Una Connected App en [Salesforce Developers](https://developer.salesforce.com/).
- Client ID y Client Secret de la app.

> [!TIP]
> Este mismo paso a paso está embebido en el panel: abrí el asistente **Conectores CRM y mensajería** desde [Configurar → Asistentes guiados](/admin/wizards), paso **Salesforce**, y desplegá **"¿Cómo consigo estas credenciales?"**. El wizard y esta guía comparten la misma fuente (`src/wizards/credential-tutorials.ts`, CW-125).

> [!WARNING]
> En Salesforce el "Client ID" se llama **Consumer Key** y el "Client Secret" **Consumer Secret**: son lo mismo con otro nombre. El Consumer Secret puede estar oculto tras la verificación por email de Salesforce, y si tu org usa un sandbox, la Login URL es `https://test.salesforce.com`.

---

## 🚀 Crear una conexión

1. Andá a **Integraciones → Salesforce** (`/admin/integrations/salesforce`).
2. Hacé clic en **Agregar conexión**.
3. Completá:
   - **Nombre identificatorio**: ej. *Salesforce principal*.
   - **Client ID**: el *Consumer Key* de la Connected App.
   - **Client Secret**: el *Consumer Secret* de la Connected App.
   - **Login URL**: `https://login.salesforce.com` (producción) o `https://test.salesforce.com` (sandbox).
   - **Instance URL**: la URL de tu instancia, ej. `https://miempresa.my.salesforce.com`.
   - **Usuario**: opcional, para referencia interna.
   - **Redirect URI**: `https://<tu-panel>/admin/integrations/salesforce/oauth/callback`.
   - **Scopes**: `api refresh_token` (o los que necesites).
4. Marcá **Activo** si querés que la conexión esté habilitada.
5. Guardá.

> [!INFO]
> Client ID, Client Secret y tokens se cifran con `PANEL_ENCRYPTION_KEY` antes de guardarse.

---

## 🧪 Probar la conexión

1. En la lista de conexiones, hacé clic en **Test**.
2. El panel verifica que la conexión exista y esté activa.
3. Mientras no haya credenciales reales, el test indica que se ejecuta en **modo esqueleto**.

---

## ✏️ Editar o eliminar

- Hacé clic en **Editar** para cambiar nombre, login URL, instance URL o estado.
- El campo **Client Secret** se deja en blanco si no querés cambiarlo.
- Hacé clic en **Eliminar** para borrar la conexión. Se solicita confirmación.

---

## 🔐 Permisos

- `crm.view`: ver conexiones Salesforce.
- `crm.manage`: crear, editar, eliminar y probar conexiones.

---

## ⚠️ Notas

- El callback de OAuth es un esqueleto: no intercambia códigos reales con Salesforce hasta que se configuren credenciales.
- Para sincronización real de objetos de Salesforce se requerirá implementar los endpoints REST de Salesforce en una etapa posterior.
