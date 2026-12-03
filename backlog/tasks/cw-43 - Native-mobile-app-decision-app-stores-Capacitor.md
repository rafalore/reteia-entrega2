---
id: CW-43
title: 'Native mobile app: decision app stores + Capacitor'
status: Done
assignee: []
created_date: '2026-09-08 23:46'
labels:
  - needs-human
milestone: m-1
dependencies: []
ordinal: 42000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
PWA lista e instalable; falta decision sobre app stores / signing para el wrapper Capacitor.
<!-- SECTION:DESCRIPTION:END -->

## Resolution

2026-09-21 — Decisión del owner: **PWA por ahora**, sin wrapper Capacitor ni app stores en este milestone. La PWA del panel ya es instalable (public/manifest.json + public/sw.js, registro en views.ts:2522). Se reevalúa app nativa si surge necesidad offline/hardware.
