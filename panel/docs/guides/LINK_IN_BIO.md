---
title: Link In Bio / Microsite
description: Esta guía documenta el generador de microsites "Link in Bio" del panel Reteia.
audience: user
tags: [guides, link, bio, microsite]
last_verified: 2026-11-12
status: draft
---
# Link in Bio / microsite

Esta guía documenta el generador de microsites "Link in Bio" del panel Reteia.

## Qué es

Permite crear una página estática responsive de enlaces con la identidad visual de marca. Se puede publicar como `/bio/:slug` en el sitio web principal o en cualquier sitio web configurado en el panel.

## Requisitos

- Tener configurada la marca en `/admin/brand` (colores, logo, slogan, datos de empresa).
- Tener permisos RBAC `link_in_bio.view`, `link_in_bio.edit` y/o `link_in_bio.deploy`.

## Crear una página

1. Andá a **Configurar → Enlaces de perfil** (`/admin/link-in-bio`).
2. Click en **Nueva página**.
3. Completá:
   - **Slug**: parte final de la URL pública (`/bio/mi-slug`). Solo minúsculas, números y guiones.
   - **Título** y **subtítulo**: cabecera del microsite.
   - **URL del avatar o logo**: opcional. Si no se carga, usa el logo de marca.
   - **Activo**: determina si la página es visible públicamente.
   - **Mostrar iconos sociales** y **Mostrar posts recientes del blog**.
4. En **Enlaces** ingresá un array JSON con objetos:
   ```json
   [
     { "text": "Sitio web", "url": "https://tudominio.com", "icon": "🌐", "order": 0, "active": true },
     { "text": "Contacto", "url": "mailto:hola@tudominio.com", "icon": "✉️", "order": 1, "active": true }
   ]
   ```
5. En **Redes sociales** ingresá un array JSON:
   ```json
   [
     { "network": "linkedin", "url": "https://linkedin.com/company/tuempresa" },
     { "network": "instagram", "url": "https://instagram.com/tuempresa" }
   ]
   ```
   Los valores soportados para `network` incluyen: `linkedin`, `twitter`, `x`, `facebook`, `instagram`, `bluesky`, `tiktok`, `pinterest`, `youtube`, `threads`, `whatsapp`, `github`, `website`, `email`.
6. En **Tema override** podés sobrescribir colores y tipografía. Dejalo vacío para usar la marca. Ejemplo:
   ```json
   {
     "mode": "dark",
     "background": "#00081A",
     "foreground": "#f8fafc",
     "accent": "#00f0ff",
     "card": "#00152B",
     "border": "#00f0ff30",
     "buttonRadius": "12px",
     "avatarRadius": "50%",
     "font": "system-ui, sans-serif"
   }
   ```

## Preview

Desde el listado o el formulario podés abrir **Preview** para ver el microsite antes de publicarlo.

## Deploy

1. Abrí **Deploy** en una página guardada.
2. Seleccioná el sitio web destino (o dejá el default `siteRoot`).
3. Confirmá la acción.
4. El panel genera el HTML y lo guarda en `<siteRoot>/public/bio/<slug>/index.html`.

> [!IMPORTANT]
> El deploy es una escritura directa de archivo estático. Recomendamos previsualizar siempre antes de deployar en producción.

## URL pública

Una vez deployado, la página está disponible en:

```
https://tusitio.com/bio/<slug>
```

Si la página está activa, también se puede generar on-the-fly desde `/bio/<slug>` del panel.

## Posts recientes

Si activás **Mostrar posts recientes del blog**, el generador lee los posts publicados de `src/content/blog` del sitio destino y muestra hasta 3 entradas.

## Permisos RBAC

| Permiso | Rol default |
|---------|-------------|
| `link_in_bio.view` | admin, editor, developer, superadmin |
| `link_in_bio.edit` | admin, developer, superadmin |
| `link_in_bio.deploy` | admin, developer, superadmin |

## Tests

```bash
bun test src/linkinbio.test.ts
```

## Archivos relevantes

- `src/linkinbio.ts`: generador HTML, validación y deploy.
- `src/db.ts`: tabla `linkinbio_pages` y CRUD.
- `src/views.ts`: páginas de admin.
- `src/index.ts`: rutas admin y pública `/bio/:slug`.
- `src/rbac.ts`: permisos.
- `src/linkinbio.test.ts`: tests.
