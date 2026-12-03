---
title: NAME
description: audio-generation.ts — Generates audio assets for video post-production and standalone use. Supports
audience: developer
tags: [man, pages, audio, generation, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: audio-generation.ts — Generates audio assets for video post-production and standalone use. Supports
audience: developer
tags: [man, pages, audio, generation]
last_verified: 2026-09-21
status: draft
---
# NAME

audio-generation.ts — Generates audio assets for video post-production and standalone use. Supports

# SYNOPSIS

```ts
import { ... } from './audio-generation';
```

# DESCRIPTION

@file audio-generation.ts
@brief AI audio generation (voice, music, SFX) and job tracking.

@description
Generates audio assets for video post-production and standalone use. Supports
ElevenLabs text-to-speech, Stable Audio text-to-music, generic local audio
endpoints and a mock mode that emits silent WAV files for testing. Jobs are
persisted through `db.ts` so callers can poll status asynchronously.

Responsibilities:
- Build audio prompts from master prompts and post context.
- Generate audio via ElevenLabs, Stable Audio, local endpoints or mock mode.
- Save generated files under `public/generated/audio`.
- Update audio job records with status, URLs, local paths and errors.
- Provide job status lookups.

Related files:
- `config.ts`: audio generation defaults.
- `db.ts`: audio configs and audio job CRUD.
- `llm.ts`: system prompt construction.
- `security.ts`: SSRF allow-list checks.

# FILES

- Source: `panel/src/audio-generation.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
