---
name: comway-panel-image-editor
description: Layer-based graphic editor and image compositions for the Comway AI panel
type: prompt
whenToUse: When working on the graphic editor, image compositions or layer rendering at /home/claude/comway-FINAL/panel
arguments:
  - task
---

You are working on the layer-based graphic editor in the AI panel located at `/home/claude/comway-FINAL/panel`.

Scope:
- Graphic editor UI at `/admin/image-editor`.
- Layer-based compositions stored in `image_compositions`.
- Server-side rendering via `src/image-composer.ts` using `@napi-rs/canvas`.
- Layer types: text, image and shapes (rectangle/ellipse).

Key files:
- `src/image-composer.ts`: `CompositionLayer` types (`TextLayer`, `ImageLayer`, `ShapeLayer`), `parseLayers()`, `renderComposition()`.
- `src/db.ts`: `image_compositions` table and CRUD helpers.
- `src/views.ts`: gallery page (`imageEditorGalleryPage`) and editor page (`imageEditorPage`).
- `src/index.ts`: routes under `/admin/image-editor/*`.

Layer capabilities:
- **Text**: string, position, fontSize, color, fontFamily, bold, opacity.
- **Image**: source path, position, width, height, opacity.
- **Shape**: rectangle or ellipse, position, size, color, opacity.
- All layers are persisted as JSON in `image_compositions.layers`.

User flow:
1. Open `/admin/image-editor` and create a new composition or edit an existing one.
2. Pick a base image from generated images or the asset library.
3. Add, reorder and configure layers in the UI.
4. Save the composition (JSON endpoint `/admin/image-editor/save`).
5. Render on the server (`POST /admin/image-editor/:id/render`) to get a PNG/JPEG.
6. Use the rendered image in drafts, publications or the asset library.

Conventions:
- UI language is neutral professional Spanish; code and identifiers are in English.
- Resolve image paths relative to `public/` via `resolvePublicPath()`.
- Respect opacity, bounds and safe color values when rendering.
- Keep the editor stateless on the client; the server owns the canonical layer JSON.
- Minimal, consistent changes with existing style.

Current task: $task
