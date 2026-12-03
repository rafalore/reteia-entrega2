---
title: NAME
description: quality-guardrails.ts — This module implements optional, UI-configurable quality rules that are
audience: developer
tags: [man, pages, quality, guardrails]
last_verified: 2026-09-21
status: draft
---
# NAME

quality-guardrails.ts — This module implements optional, UI-configurable quality rules that are

# SYNOPSIS

```ts
import { ... } from './quality-guardrails';
```

# DESCRIPTION

@file quality-guardrails.ts
@brief Quality guardrails for AI-generated content across all social networks.

@description
This module implements optional, UI-configurable quality rules that are
injected into system prompts and applied to generated text. The goal is to
reduce generic, low-value AI output ("AI slop") on every social platform,
because LinkedIn, Instagram/Meta, YouTube and TikTok are all tightening
policies against low-quality, mass-produced or inauthentic content.

Key platform realities (2026):
- LinkedIn: the only platform that has confirmed reach suppression for
generic AI-generated posts. Its LLM-based feed ranks by "depth score"
(sustained attention, saves, quality comments), not likes.
- Instagram/Meta: no confirmed AI-origin reach penalty, but demotes
unoriginal/reposted content and spammy behavior. Originality matters.
- YouTube: monetization and Partner Program eligibility penalize
mass-produced, templated AI content; realistic synthetic media must be
disclosed.
- TikTok: mandates labeling of realistic AI-generated/edited content;
labels do not reduce reach, but undisclosed synthetic media is a policy
violation.

The options are stored per-prompt in the `quality_options` JSON column of
the `prompts` table. They can be enabled/disabled from the prompt editor UI.

Responsibilities:
- Define selectable quality options with labels, help text and prompt fragments.
- Build a unified quality-instructions block from active options.
- Provide a lightweight heuristic scanner that flags generic AI phrases.

Related files:
- `db.ts`: prompt storage and `quality_options` persistence.
- `llm.ts`: consumes `buildQualityPrompt` when assembling system prompts.
- `views.ts`: renders the option checkboxes in the prompt form.

# FILES

- Source: `panel/src/quality-guardrails.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
