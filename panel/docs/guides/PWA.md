---
title: Instalación Como App (PWA)
description: El panel funciona como una Progressive Web App: se puede agregar a la pantalla de inicio del celular o al escritorio de la computadora sin usar tiendas de…
audience: user
tags: [guides, pwa, instalacion, app]
last_verified: 2026-11-12
status: draft
---
> [!TIP]
> La app puede instalarse como una PWA en escritorio y móvil. El manifest y los colores se generan automáticamente desde la marca configurada.

# 📲 Instalación como app (PWA)

## ¿Qué es la PWA?

El panel funciona como una **Progressive Web App**: se puede agregar a la pantalla de inicio del celular o al escritorio de la computadora sin usar tiendas de aplicaciones. Se comporta como una app nativa:

- Icono propio en el launcher.
- Pantalla de inicio personalizada.
- Colores de tema y fondo definidos por la marca.
- Funciona offline parcialmente gracias al service worker.

## Manifest dinámico

El archivo `manifest.json` no es estático: el backend lo genera en cada request a partir de los datos de marca.

Campos que se personalizan:

- **Nombre:** usa *Título del panel* o *Nombre de la empresa*.
- **Nombre corto:** usa *Nombre de la empresa*.
- **Descripción:** usa *Slogan*.
- **Color de tema:** usa *Color PWA del tema*; si no está definido, usa el *Color de acento*.
- **Color de fondo:** usa *Color PWA de fondo*; si no está definido, usa el *Color secundario*.
- **Iconos:** usa el logo y favicon subidos. Si no hay assets de marca, usa los iconos genéricos de Reteia.

El manifest se consulta en `/manifest.json`.

## White-label en la PWA

Si el plan tiene habilitado el feature `white_label`:

- El manifest muestra el nombre, colores e iconos de la marca del cliente.
- En el login no aparece *Powered by Reteia*.
- El botón de instalación dice *Instalar <Nombre de la empresa>*.

Si `white_label` no está habilitado:

- Se muestra la marca Reteia por defecto.
- Aparece *Powered by Reteia* en el login.
- El botón de instalación dice *Instalar Reteia*.

## Configurar colores e iconos de la PWA

1. Andá a `/admin/brand`.
2. Completá los campos de la marca (nombre, slogan, logo, favicon).
3. Agregá los campos específicos de PWA:
   - **Color PWA del tema:** color que usa la barra de herramientas del sistema (ej: `#7C3AED`).
   - **Color PWA de fondo:** color de fondo de la pantalla de inicio (ej: `#F8FAFC`).
4. Guardá los cambios.
5. El manifest se actualiza inmediatamente; no hace falta reiniciar.

> [!TIP]
> Si no configurás colores PWA, el sistema usa el color de acento y el color secundario de la marca.

## Instalar en el dispositivo

### Android (Chrome)

1. Abrí el panel en Chrome.
2. Tocá el menú de tres puntos **⋮**.
3. Seleccioná **Agregar a pantalla de inicio**.
4. Confirmá el nombre y tocá **Agregar**.

### iPhone / iPad (Safari)

1. Abrí el panel en Safari.
2. Tocá el botón de compartir **⎙**.
3. Seleccioná **Agregar a inicio**.
4. Confirmá el nombre y tocá **Agregar**.

### Escritorio (Chrome / Edge)

1. Abrí el panel.
2. En la barra de direcciones aparece un ícono de instalación (monitor con una flecha) o andá al menú **⋮ → Instalar <nombre>**.
3. Confirmá y se creará un acceso directo en el escritorio o menú de inicio.

Dentro del panel, los usuarios autenticados también ven un botón **Instalar** en el footer del menú lateral.

## Service worker

El archivo `sw.js` se instala en el navegador y se encarga de:

- Precachear el shell, el manifest y los iconos.
- Servir assets estáticos desde caché cuando la red no está disponible.
- Nunca cachear APIs (`/admin/api/`, `/health`).
- Invalidar la caché automáticamente cuando se actualiza el nombre de la caché.

Para forzar una actualización, cerrá la pestaña del panel y volvé a abrirla.

## Información pública de la instancia

El endpoint `GET /api/v1/instance-info` devuelve metadata pública útil para instaladores y apps externas:

```json
{
  "panelUrl": "https://panel.ejemplo.com",
  "brand": { /* todos los campos de marca */ },
  "license": {
    "valid": true,
    "status": "active",
    "tier": "owner",
    "features": ["white_label", "api_access", ...],
    "limits": {},
    "expiresAt": null
  },
  "usage": {
    "socialAccounts": 3,
    "drafts": 12,
    "publications": 8,
    "users": 2
  },
  "whiteLabel": true
}
```

## Solución de problemas

| Síntoma | Causa probable | Solución |
|---|---|---|
| El icono de instalación no aparece | El service worker aún no se registró | Recargá la página y esperá unos segundos |
| El manifest muestra datos de Reteia | No hay marca configurada o `white_label` deshabilitado | Configurá la marca en `/admin/brand` y verificá el plan |
| Los cambios de marca no se reflejan | Caché del navegador | Cerrá todas las pestañas y volvé a abrir |
| En iOS no aparece la opción Agregar a inicio | Safari requiere que la página cargue completa | Esperá a que termine de cargar y probá de nuevo |
