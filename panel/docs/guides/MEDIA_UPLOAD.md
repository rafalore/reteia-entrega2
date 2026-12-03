---
title: Subir Y Gestionar Media Manualmente
description: El panel permite subir imágenes y videos propios (assets no generados por IA) y usarlos en borradores, publicaciones y proyectos de video.
audience: user
tags: [guides, media, upload, subir, gestionar, manualmente]
last_verified: 2026-11-12
status: draft
---
# Subir y gestionar media manualmente

El panel permite subir imágenes y videos propios (assets no generados por IA) y usarlos en borradores, publicaciones y proyectos de video.

## Qué hace cada sección

- **Administrar → Biblioteca de recursos** (`/admin/assets`) — Biblioteca general de assets. Acá se ven, editan y eliminan imágenes, logos, fuentes, sonidos y videos. También se copian las URLs públicas de cada archivo.
- **`/admin/media/upload`** — Endpoint JSON para subir archivos manualmente desde integraciones o el botón de subida del panel.
- **`/admin/drafts/new`** — Formulario para crear un post o artículo manual sin usar la generación con IA, pudiendo elegir un asset como imagen principal.
- **`/admin/review/:id/attach-asset`** — Permite cambiar la imagen principal de un borrador existente por un asset de la biblioteca.

## Subir un archivo manualmente

### Desde `/admin/assets`

1. Andá a **Administrar → Biblioteca de recursos** (`/admin/assets`).
2. Hacé clic en **Subir asset**.
3. Seleccioná el archivo y completá al menos el **Nombre** y el **Tipo**.
4. Guardá. El archivo se copiará a `public/generated/` y se registrará en la biblioteca.

### Desde el endpoint `/admin/media/upload`

1. Enviá una petición `POST` con `Content-Type: multipart/form-data`.
2. Incluía el campo `file` con la imagen o video.
3. El endpoint responde JSON:

```json
{
  "success": true,
  "asset": {
    "id": 123,
    "name": "foto.jpg",
    "type": "image",
    "filename": "manual-test.webp",
    "mime_type": "image/jpeg",
    "size_bytes": 204800,
    "created_by": 1
  }
}
```

Las imágenes se convierten automáticamente a WebP. Los videos se guardan con su extensión original.

## Crear un borrador manual

1. Andá a `/admin/drafts/new`.
2. Completá **Título** y **Contenido Markdown** (obligatorios).
3. Elegí el **Tipo** (`post` o `article`), la **Categoría**, el **País**, el **Tono**, las **Keywords** y el **Público objetivo**.
4. En **Media principal** seleccioná un asset de imagen o video subido previamente.
5. (Opcional) Desplegá **Programar publicación** para indicar fecha, hora y canal.
6. Hacé clic en **Crear borrador**. El panel creará el borrador y, si elegiste un asset, lo vinculará y lo usará como imagen principal.

## Adjuntar media a un borrador existente

1. Abrí el borrador desde **Revisar y publicar → Revisar** (`/admin/review/:id`).
2. En la tarjeta **Imagen hero**, seleccioná un asset del desplegable **Usar asset de biblioteca**.
3. Guardá. El panel guardará una revisión previa, actualizará la imagen principal y registrará la relación con el asset.

## Usar video en proyectos de video

1. Subí el video desde **Administrar → Biblioteca de recursos** (`/admin/assets`) o `/admin/media/upload`.
2. Al crear o editar un proyecto de video, seleccioná el asset como fuente o adjunto según corresponda.
3. El panel servirá el archivo desde `/static/generated/<nombre-de-archivo>`.

## Requisitos de permisos (RBAC)

| Acción | Permiso necesario |
|---|---|
| Ver **Administrar → Biblioteca de recursos** (`/admin/assets`) | `assets.view` |
| Subir/editar/eliminar assets | `assets.manage` |
| Crear borrador manual | `posts.create` |
| Editar borrador y adjuntar asset | `posts.edit` |
| Programar publicación | `posts.publish` (según el flujo de publicación elegido) |

## Requisitos y límites de archivos

Toda subida del panel pasa por la misma validación (`validateUpload` en
`src/uploads.ts`), con topes unificados por tipo de contenido:

| Tipo | Tope | Formatos |
|---|---|---|
| **Imagen** | 5 MB | png, jpg, jpeg, webp, gif |
| **Video** | 50 MB | mp4, webm, mov |
| **Documento** | 10 MB | pdf, docx, xlsx, csv, txt, md |
| **Conocimiento (KB)** | 10 MB | pdf, docx, xlsx, csv, txt, md |

Si un archivo supera el tope o el formato no está en la lista, la subida se
rechaza con un mensaje que indica el límite vigente. Las imágenes se
convierten automáticamente a WebP. Los videos se guardan con su extensión
original.

## Variables de entorno

Estas variables son opcionales. Si no están definidas se usan los valores por defecto.

```env
# Tamaño máximo de archivo en MB para el endpoint genérico (default: 50)
# Ojo: los formularios del panel usan los límites unificados de validateUpload
# (imagen 5 MB / video 50 MB / documento y conocimiento 10 MB, ver tabla arriba).
MEDIA_UPLOAD_MAX_SIZE_MB=50

# Tipos MIME permitidos con comodín (default: image/*,video/*)
MEDIA_UPLOAD_ALLOWED_TYPES=image/*,video/*

# Extensiones permitidas (default: jpg,jpeg,png,webp,gif,mp4,webm,mov)
MEDIA_UPLOAD_ALLOWED_EXTENSIONS=jpg,jpeg,png,webp,gif,mp4,webm,mov
```

Los archivos se almacenan en `public/generated/` y se sirven públicamente desde `/static/generated/`.
