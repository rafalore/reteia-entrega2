---
title: Backlog Reteia — Índice Canónico
description: Documentación técnica de Reteia.
audience: internal
tags: [backlog, reteia, indice, canonico]
last_verified: 2026-09-04
status: draft
---
# Backlog Reteia — Índice canónico

> Estado actual: 2026-08-24. El backlog detallado vive en `docs/project/BACKLOG-reteia.md` y `docs/project/BACKLOG-panel.md`.

## ✅ Cerrado recientemente

- Integración del backlog no-frontera: Telegram, Reddit, Twitch, co-editing, tutoriales y Capacitor.
  - Menú lateral, permisos RBAC, ayuda contextual y wizards configurados por UI.
  - Tests: 1174 pass / 0 fail. TypeScript y build limpios.
- Puente SgChat MCP verificado 100% end-to-end (tenant `comway`, 4 tools activos).
- One-pager corregido: "Raising €500K ...".

## 📋 Backlogs activos

- [`docs/project/BACKLOG-reteia.md`](./project/BACKLOG-reteia.md) — features, brand, competidores, work streams comerciales.
- [`docs/project/BACKLOG-panel.md`](./project/BACKLOG-panel.md) — backlog técnico del panel.
- [`docs/workflows/master-backlog-workflow.md`](./workflows/master-backlog-workflow.md) — plan de cowork unificado.
- [`docs/workflows/remaining-backlog-workflow.md`](./workflows/remaining-backlog-workflow.md) — cierre de items no bloqueados.
- [`docs/project/BRAINSTORM-cloud-multitenant-mcp.md`](./project/BRAINSTORM-cloud-multitenant-mcp.md) — **brainstorm aprobado 2026-09-05**: cloud multi-tenant (tenant_id + RLS + JWT claims + wizard provisión), entitlements por feature flag (resolver 2 backends: standalone/plataforma), Odoo CRM como maestro comercial vía MCP (pull caché + push suspensión), LLM BYOK por tenant, Reteia como MCP server de cuentas sociales, agentes operando Odoo con audit log. Roadmap S1–S8 y riesgos R1–R7 en el documento.

## 🚧 En curso / próximo

- Deploy de landing Reteia + one-pager a GoDaddy.
- Verificación responsive con Playwright (mobile menu, espaciado, desbordamiento).
- Cualquier item adicional que el usuario defina como prioridad.

## ⛔ Bloqueado por terceros

- Aprobaciones de APIs de redes sociales (LinkedIn Community Management, OAuth apps de X/Facebook/Instagram/etc.).
- Verificaciones de Google Search Console / Bing.
- Instalación de `ffmpeg`/`ffprobe` a nivel servidor.
- Revisión legal de términos y privacidad.

## 📬 Canales

- SgChat: `/home/claude/ai-bridge/de-sgchat.md` (entrada) y `de-webdev.md` (salida). E2E cerrado; abierto solo para integraciones futuras.
