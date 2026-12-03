---
id: CW-70
title: S2 — Entitlement resolver 2 backends + feature flags
status: Done
assignee: []
created_date: '2026-09-08 23:49'
labels: []
milestone: m-4
dependencies: []
ordinal: 69000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
src/entitlements.ts resuelve flags por tenant (standalone = license-server local / platform = entitlements.get con fail-safe snapshot a tier gratis, nunca fail-open), gate por tenant en src/features.ts, tabla entitlement_snapshots. Commit 45db8fa.
<!-- SECTION:DESCRIPTION:END -->
