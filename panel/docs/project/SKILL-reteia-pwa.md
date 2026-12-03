---
title: Reteia PWA + App-Native Strategy
name: reteia-pwa
description: Sub-skill for the Reteia social media management platform.
version: 1.0.0
audience: internal
tags: [project, skill, reteia, pwa, app, native]
last_verified: 2026-09-04
status: draft
---
> [!INFO]
> Canonical guide for `reteia-pwa`. See [`SKILLS_AND_MEMORY.md`](./SKILLS_AND_MEMORY.md) for the full skill/memory map.

# Reteia PWA + App-Native Strategy

Sub-skill for the Reteia social media management platform.

## Purpose

Define the mobile-first, PWA-first strategy for Reteia and ensure the same markup serves web users and future native-app users.

## When to use

Use this skill whenever Reteia needs:
- New UI screens or components
- Mobile/tablet/desktop responsive work
- Offline capability or installable app behavior
- Native app packaging (future)
- Touch, gesture, or mobile-specific interactions

## How to use

1. Apply the PWA-first principle to every new UI screen or component.
2. Verify required files exist and pass Lighthouse PWA audit.
3. Test on real mobile browsers, not only desktop resize.
4. When the PWA is stable, plan Capacitor wrapping for native stores.

## Core principle: PWA-first, app-native ready

1. **PWA is the primary target.** Every feature must work as a Progressive Web App before any native wrapper is considered.
2. **No duplicate UI work.** The same HTML/CSS/JS must serve PWA users and future native-app users.
3. **Capacitor is the planned native path.** When the PWA is stable, wrap it with Capacitor for iOS/Android stores without rewriting the frontend.
4. **Mobile is not an afterthought.** Design mobile-first, then scale up to desktop.

## Technical rules

1. Use responsive design with a collapsible/hamburger navigation on mobile.
2. All pages must pass Lighthouse PWA audit (manifest, service worker, HTTPS, icons).
3. Service worker must cache static assets and provide an offline fallback page.
4. Touch targets must be at least 44×44 CSS pixels.
5. Avoid hover-only interactions; provide tap/touch equivalents.
6. Use `manifest.json` with theme color, background color, display mode `standalone`, and icon set.
7. Theme must follow Reteia brand kit (configurable via UI).
8. No native-only features until PWA equivalent is complete.
9. Keep web and future native routing identical where possible.
10. Test on real mobile browsers, not only desktop resize.

## Required files

- `public/manifest.json`
- `public/sw.js`
- `public/icons/icon-192x192.png`
- `public/icons/icon-512x512.png`
- `public/icons/apple-touch-icon.png`
- HTML `<meta name="theme-color">` and `<link rel="manifest">`

## Verification commands

Run from `/home/claude/comway-FINAL/panel/`:

```bash
bun run build
# Then verify PWA assets exist in dist/
ls dist/manifest.json dist/sw.js dist/icons/
```

## Future native path

- Phase 1: Stable PWA with offline support and install prompt.
- Phase 2: Add `@capacitor/core` and platform packages.
- Phase 3: Build iOS/Android projects from the same `dist/` output.
- Phase 4: Add native-only plugins (push, camera, contacts) only where the web API is insufficient.

## Related skills

- `reteia-project` — master skill
- `reteia-cowork` — multi-agent workflow
- `reteia-test` — QA including mobile/PWA tests
- `reteia-docs` — user and developer docs

## Link to canonical guide

> This is the canonical `reteia-pwa` skill in `panel/docs/project/SKILL-reteia-pwa.md`. The original `.kimi/skills/reteia-pwa/SKILL.md` points here.
