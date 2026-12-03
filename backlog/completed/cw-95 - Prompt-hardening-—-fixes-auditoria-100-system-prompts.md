---
id: CW-95
title: Prompt hardening — fixes auditoria 100% system prompts
status: Done
assignee: []
created_date: '2026-09-16 01:24'
updated_date: '2026-09-16 02:42'
labels:
  - agents
  - prompts
milestone: in-progress
dependencies: []
ordinal: 94000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Hallazgos auditoria completa: H1 audio-generation.ts:219-231 y video.ts:129-137 narran el system master en voz alta (ElevenLabs) — bug roto, quema creditos, expone guardrails; H2 index.ts:1722,1808-1819 /admin/generate usa defaultPrompt.content crudo sin buildSystemPrompt (brand-voice no aplica); H3 task-prompts.ts:84 p.includes('en ') dispara traduccion ante cualquier preposicion; H4 agents/roles.ts:37 roles v1 vs contrato v2 (deuda hasta activar v2); H5 agents.ts system crudo reemplaza master con guardrails HITL; P1 tono neutro vs tuteo (decision owner); P2 triple definicion de system_master; P3 duplicacion del pilar como dominio; P4 identidad hardcodeada Comway vs superapp multi-tenant (usar company_name/getBrand); P5 contenido no confiable sin delimitar; P7 CoT explicito en repurposing.ts contradice ban metatexto. Mecanicos: H1,H2,H3,P3,P4. Espera OK owner antes de tocar prompts de produccion.
<!-- SECTION:DESCRIPTION:END -->
