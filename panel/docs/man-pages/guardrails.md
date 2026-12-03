---
title: NAME
description: guardrails.ts — Implements the guardrail subsystem used before any LLM or media generation.
audience: developer
tags: [man, pages, guardrails, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: guardrails.ts — Implements the guardrail subsystem used before any LLM or media generation.
audience: developer
tags: [man, pages, guardrails]
last_verified: 2026-09-21
status: draft
---
# NAME

guardrails.ts — Implements the guardrail subsystem used before any LLM or media generation.

# SYNOPSIS

```ts
import { ... } from './guardrails';
```

# DESCRIPTION

@file guardrails.ts
@brief Multi-layer prompt guardrails and content safety scanner.

@description
Implements the guardrail subsystem used before any LLM or media generation.
It combines a fast deterministic/heuristic scanner with optional remote
classifiers (Ollama guard models, OpenAI Moderation, Perspective, Azure Content
Safety and a generic endpoint) to decide whether a prompt is allowed. Results
are audited, and a frozen `GuardVerdict` shape is exposed for the SgChat MCP
integration.

Responsibilities:
- Load and persist guardrail configuration from app settings.
- Heuristic scanning for prompt injection, PII, secrets and unicode attacks.
- Orchestrate remote scanners according to configuration.
- Aggregate scan results into an allow/block decision.
- Map internal results to the frozen `GuardVerdict` shape used by MCP.
- Warm-up Ollama guard models on startup.

Related files:
- `config.ts`: Ollama URL/key defaults.
- `db.ts`: app setting storage (`guardrail_config`).
- `rbac.ts`: audit logging helper.
- `logger.ts`: logging.

# FILES

- Source: `panel/src/guardrails.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
