---
title: Conector HubSpot
description: Este conector guarda la configuración de OAuth de HubSpot en la base de datos. Las llamadas reales a la API de HubSpot están bloqueadas hasta que se configuren…
audience: user
tags: [guides, hubspot, connector, conector]
last_verified: 2026-11-12
status: draft
---
> [!TIP]
> Conectá HubSpot para sincronizar contactos, empresas y actividades desde el panel.

# 🔌 Conector HubSpot

## 📝 Antes de empezar

Este conector guarda la configuración de OAuth de HubSpot en la base de datos. **Las llamadas reales a la API de HubSpot están bloqueadas hasta que se configuren credenciales válidas.**

Necesitás:

- Una cuenta de HubSpot.
- Una **app OAuth (public app)** en [HubSpot Developers](https://developers.hubspot.com/).
- Client ID y Client Secret de la app.

> [!TIP]
> Este mismo paso a paso está embebido en el panel: abrí el asistente **Conectores CRM y mensajería** desde [Configurar → Asistentes guiados](/admin/wizards), paso **HubSpot**, y desplegá **"¿Cómo consigo estas credenciales?"**. El wizard y esta guía comparten la misma fuente (`src/wizards/credential-tutorials.ts`, CW-125).

> [!WARNING]
> No uses una **private app** (token de acceso directo) para este conector: necesitás una app OAuth con Client ID/Secret. Los scopes son granulares por objeto: para sincronizar empresas o deals además de contactos, agregá también `crm.objects.companies.*` / `crm.objects.deals.*`.

---

## 🚀 Crear una conexión

1. Andá a **Integraciones → HubSpot** (`/admin/integrations/hubspot`).
2. Hacé clic en **Agregar conexión**.
3. Completá:
   - **Nombre identificatorio**: ej. *HubSpot principal*.
   - **Client ID**: el ID de cliente OAuth.
   - **Client Secret**: el secreto de cliente OAuth.
   - **Redirect URI**: `https://<tu-panel>/admin/integrations/hubspot/oauth/callback`.
   - **Scopes**: `oauth crm.objects.contacts.read crm.objects.contacts.write` (o los que necesites).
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

- Hacé clic en **Editar** para cambiar nombre, scopes o estado.
- El campo **Client Secret** se deja en blanco si no querés cambiarlo.
- Hacé clic en **Eliminar** para borrar la conexión. Se solicita confirmación.

---

## 🔐 Permisos

- `crm.view`: ver conexiones HubSpot.
- `crm.manage`: crear, editar, eliminar y probar conexiones.

---

## ⚠️ Notas

- El callback de OAuth es un esqueleto: no intercambia códigos reales con HubSpot hasta que se configuren credenciales.
- Para sincronización real de contactos se requerirá implementar los endpoints de HubSpot CRM en una etapa posterior.
