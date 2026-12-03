---
id: CW-74
title: S8a — Cuotas por tenant (medicion + enforcement)
status: Done
assignee: []
created_date: '2026-09-08 23:49'
labels: []
milestone: m-4
dependencies: []
ordinal: 73000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Tabla quota_usage, flags llm_calls_month/posts_month (defaults 100/20), src/quotas.ts fail-open deliberado, enforcement 429 en /admin/generate y /admin/publish/:id.
<!-- SECTION:DESCRIPTION:END -->
