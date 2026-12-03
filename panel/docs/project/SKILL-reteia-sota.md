---
title: Reteia SOTA Skill
name: reteia-sota
description: State-of-the-art research workflow for Reteia.
version: 1.0.0
audience: internal
tags: [project, skill, reteia, sota]
last_verified: 2026-09-04
status: draft
---
> [!INFO]
> Canonical guide for `reteia-sota`. See [`SKILLS_AND_MEMORY.md`](./SKILLS_AND_MEMORY.md) for the full skill/memory map.

# Reteia SOTA Skill

State-of-the-art research workflow for Reteia.

## Purpose

Before building any feature, investigate the current state of the art: APIs, competitors, best practices, and emerging techniques.

## When to use

Use for every new feature, integration, or major improvement.

## Research checklist

1. **Official APIs**
   - Find the current API documentation.
   - List required endpoints.
   - Note authentication method (OAuth 2.0, API key, etc.).
   - Note required scopes/permissions.
   - Check rate limits and pricing.

2. **Competitors**
   - Identify 3-5 tools that solve the same problem.
   - List their key features.
   - Note gaps we can exploit.

3. **Best practices**
   - UX patterns
   - Security considerations
   - Performance limits
   - Common pitfalls

4. **Emerging techniques**
   - New AI models or frameworks
   - New platform features
   - Industry trends

5. **Frontier technology**
   - bleeding-edge tools not yet mainstream but relevant to social media, AI, or automation
   - experimental APIs, beta programs, and research previews
   - novel interaction models (voice, agents, autonomous workflows, multimodal generation)
   - infrastructure advances (edge AI, local LLMs, vector databases, real-time sync)
   - security and privacy innovations (zero-knowledge, confidential computing, passkeys)

## How to use

1. Run this skill before designing any new feature, integration or major improvement.
2. Follow the research checklist below, citing official URLs.
3. Fill in the report template and save the summary to `.reteia/backlog.md` or a feature-specific doc.
4. Hand off findings to the implementation agent(s).

## How to research

1. Use `WebSearch` with specific queries.
2. Use `FetchURL` to read official docs.
3. Summarize findings with citations.
4. Propose integration approach.

## Report template

```markdown
## SOTA Research: [FEATURE]

### APIs investigated
- Platform (<url>): endpoints, scopes, limits

### Competitors
- Tool (<url>): features, gaps

### Best practices
- Point 1
- Point 2

### Frontier technology
- Experimental tool / beta API 1
- Novel infrastructure or interaction model 2

### Recommended approach
1. Step 1
2. Step 2

### Risks / blockers
- Risk 1
```

## Rules

1. Always cite official URLs.
2. Prefer current docs (check date/version).
3. Note when something requires platform approval or paid access.
4. Keep findings actionable.
5. Save summary to `/home/claude/.reteia/backlog.md` or feature-specific doc.

## Link to canonical guide

> This is the canonical `reteia-sota` skill in `panel/docs/project/SKILL-reteia-sota.md`. The original `.kimi/skills/reteia-sota/SKILL.md` points here.
