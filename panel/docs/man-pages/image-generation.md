---
title: NAME
description: image-generation.ts — Generates images through multiple providers (Pollinations, OpenAI, Stability,
audience: developer
tags: [man, pages, image, generation, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: image-generation.ts — Generates images through multiple providers (Pollinations, OpenAI, Stability,
audience: developer
tags: [man, pages, image, generation]
last_verified: 2026-09-21
status: draft
---
# NAME

image-generation.ts — Generates images through multiple providers (Pollinations, OpenAI, Stability,

# SYNOPSIS

```ts
import { ... } from './image-generation';
```

# DESCRIPTION

@file image-generation.ts
@brief AI image generation, editing and social-network variant pipeline.

@description
Generates images through multiple providers (Pollinations, OpenAI, Stability,
Flux/Together/Replicate/Fal and local Stable Diffusion), supports img2img
editing with reference images, applies optional brand overlays and produces
resized variants for each social network. Generated assets are saved under
`public/generated` and memory entries are recorded for future reuse.

Responsibilities:
- Build image prompts from master prompts, brand variables and network sizes.
- Normalize provider config from DB or environment fallbacks.
- Generate images via text-to-image and image-to-image paths.
- Fallback from img2img to vision-description mode when a provider lacks support.
- Apply brand overlays through `image-branding.ts`.
- Generate per-network variants and persist them in the database.
- Test image configurations with a small prompt.

Related files:
- `config.ts`: image generation defaults.
- `db.ts`: image configs, prompt references, variant storage, composition records.
- `image.ts`: image processing, filename sanitization and variant generation.
- `image-branding.ts`: brand overlay application.
- `brand.ts`: brand template rendering.
- `llm.ts`: vision-based image analysis for reference editing.
- `security.ts`: SSRF allow-list checks.
- `memory.ts`: memory logging.
- `master-prompts.ts`: master prompt retrieval.

# FILES

- Source: `panel/src/image-generation.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
