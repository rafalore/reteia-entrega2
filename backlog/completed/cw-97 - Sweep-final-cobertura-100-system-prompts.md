---
id: CW-97
title: Sweep final — cobertura 100% system prompts
status: Done
assignee: []
created_date: '2026-09-16 17:55'
updated_date: '2026-09-16 17:55'
labels:
  - agents
  - prompts
milestone: in-progress
dependencies: []
ordinal: 96000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Verificación post-CW-95 de que TODOS los system prompts del panel cumplen el estándar (sin identidad hardcodeada de Comway — multi-tenant vía {company_name}/getBrand; brand-voice donde corresponde; delimitación anti-inyección; detección de idioma; fuente canónica buildSystemPrompt/buildMasterSystemPrompt).

Verificado en el sweep (grep de identidad "Comway"/"fibra" en src/):
- Vía canónica: llm.ts, agents/roles.ts, campaigns.ts (x3), advocacy.ts, repetition-guard.ts, index.ts (x4), image-generation.ts, audio/video, repurposing.ts, crosspost.ts, recycling.ts, research-advisor.ts, reports/narrative.ts, social-intel (recommender/sentiment), ads-ai.ts, socialcore-kit.ts (fallback con {{company_name}}), agents.ts v1 (H5).
- Anti-inyección propio: docs-chat.ts, extension-api.ts, prompt-from-url.
- migrate.ts: seed image_master multi-tenant ({{company_name}}, {{primary_color}}, ...) — ok post-CW-95 P4.
- Aceptados a propósito (sin identidad de marca, scope acotado): predictor.ts:335 (asesor JSON), best-time-to-post.ts:219 (experto horarios), knowledge/validate.ts:176 (meta-validador de prompt de marca).

Único straggler encontrado y corregido:
- goal-runner.ts DEFAULT_LLM_SYSTEM decía 'Sos un agente de marketing del panel Comway.' → 'Sos una agente de marketing de la plataforma.' (commit b9d97c0). El default sigue siendo estático/simple; la identidad del tenant llega por brand voice cuando el paso usa role con prompt propio de la librería.

Los "Comway" restantes en src/ son fixtures de tests, aliases de modelos LLM (comway-fast, comway-default) y comentarios de cabecera — ninguno es identidad en prompts.

Cobertura: 100%. No se inventaron cambios adicionales.
<!-- SECTION:DESCRIPTION:END -->
