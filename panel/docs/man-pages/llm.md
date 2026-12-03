---
title: NAME
description: llm.ts — This module implements the cloud-first LLM routing layer used by the Panel IA.
audience: developer
tags: [man, pages, llm, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: llm.ts — This module implements the cloud-first LLM routing layer used by the Panel IA.
audience: developer
tags: [man, pages, llm]
last_verified: 2026-09-21
status: draft
---
# NAME

llm.ts — This module implements the cloud-first LLM routing layer used by the Panel IA.

# SYNOPSIS

```ts
import { ... } from './llm';
```

# DESCRIPTION

@file llm.ts
@brief Central LLM router, text generation and vision analysis.

@description
This module implements the cloud-first LLM routing layer used by the Panel IA.
It assembles system prompts from brand voice and master prompts, sends requests
through a prioritized list of configured providers, and falls back transparently
when a provider fails. It also exposes provider-specific generation helpers,
model listing utilities and vision-based image analysis for image editing.

Responsibilities:
- Build system/domain/brand-voice prompts.
- Route LLM requests across Ollama and OpenAI-compatible providers.
- Enforce privacy mode (local-only providers).
- Estimate cost and respect per-provider cost caps.
- List available models from Ollama, OpenRouter and generic endpoints.
- Analyze reference images with vision-capable models.

Related files:
- `config.ts`: provider endpoints, API keys and defaults.
- `db.ts`: LLM configuration and prompt storage.
- `brand.ts` / `brand-voice.ts`: brand template rendering and voice profiles.
- `security.ts`: SSRF allow-list checks.
- `guardrails.ts`: prompt safety scanning (called by `generateContent`).
- `task-prompts.ts`: writing-task detection and task-specific prompts.

# FILES

- Source: `panel/src/llm.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
