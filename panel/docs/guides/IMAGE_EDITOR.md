---
title: Editor De Imágenes
description: 1. Cuando termines, hacé clic en Guardar. 2. Hacé clic en Renderizar para generar la imagen final en el servidor. 3. Descargá el archivo PNG/JPEG o guardalo en…
audience: user
tags: [guides, image, editor, imagenes]
last_verified: 2026-11-12
status: draft
---
> [!TIP]
> Editá imágenes con capas de texto, imágenes y formas directamente desde el panel.

# 🎨 Editor de Imágenes

## 🖼️ Crear una composición

1. Andá a **Revisar y publicar → Compositor** (`/admin/image-editor`).
2. Hacé clic en **Nueva composición**.
3. Cargá la imagen base en el campo **Imagen base**: pegá el path de una imagen generada o de la biblioteca (por ejemplo `/generated/...`), o entrá desde el botón **Editar en compositor** que aparece junto a cada imagen generada.
4. Definí el tamaño del lienzo (por defecto 1024x1024).

---

## ✏️ Agregar capas

### Texto
1. Hacé clic en **+ Texto**.
2. Escribí el contenido.
3. Elegí fuente, tamaño, color, negrita y opacidad.
4. Arrastrá o ingresá coordenadas X/Y para posicionar.

### Imagen
1. Hacé clic en **+ Imagen**.
2. Seleccioná un asset o subí un archivo.
3. Ajustá ancho, alto y opacidad.
4. Posicioná sobre la imagen base.

### Forma
1. Hacé clic en **+ Forma**.
2. Elegí rectángulo o elipse.
3. Definí tamaño, color y opacidad.
4. Usá formas para resaltar zonas o crear fondos semitransparentes.

---

## 🔄 Ordenar capas

- Usá las flechas **↑** / **↓** de cada capa para cambiar el orden de apilamiento.
- Las capas superiores se dibujan sobre las inferiores.
- Eliminá una capa con el botón **×**.

---

## 🖨️ Renderizar

1. Cuando termines, hacé clic en **Guardar**.
2. Hacé clic en **Renderizar** para generar la imagen final en el servidor.
3. Descargá el archivo PNG/JPEG o guardalo en assets.

> [!INFO]
> El renderizado se hace con `@napi-rs/canvas` en el servidor, por lo que no depende del navegador del usuario.

---

## 💾 Usar la composición

- En `/admin/deploy` al publicar contenido aprobado.
- En **Crear → Generar** (`/admin/generate`) como imagen de referencia.
- En **Revisar y publicar → Blog** (`/admin/blog`) como imagen destacada.

> [!TIP]
> Guardá versiones con nombres descriptivos para reutilizar composiciones en campañas similares.
