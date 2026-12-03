---
title: NAME
description: image-composer.ts — Renders user-defined compositions on top of a base image. Layers are stored as
audience: developer
tags: [man, pages, image, composer, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: image-composer.ts — Renders user-defined compositions on top of a base image. Layers are stored as
audience: developer
tags: [man, pages, image, composer]
last_verified: 2026-09-21
status: draft
---
# NAME

image-composer.ts — Renders user-defined compositions on top of a base image. Layers are stored as

# SYNOPSIS

```ts
import { ... } from './image-composer';
```

# DESCRIPTION

@file image-composer.ts
@brief Layer-based image compositor using @napi-rs/canvas.

@description
Renders user-defined compositions on top of a base image. Layers are stored as
JSON in `ImageComposition` records and may contain text, images and simple
shapes. The output is a webp file saved under `public/generated/compositions`
and the database record is updated with the resulting public path.

Responsibilities:
- Parse layer JSON from an `ImageComposition` record.
- Resolve public asset paths to absolute filesystem paths.
- Render text, image and shape layers with opacity support.
- Encode and save the final composition as webp.
- Normalize raw layer objects into typed `CompositionLayer` objects.

Related files:
- `config.ts`: site root for path resolution.
- `db.ts`: `ImageComposition` type and persistence.
- `logger.ts`: logging.
- `@napi-rs/canvas`: rendering backend.

# FILES

- Source: `panel/src/image-composer.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
