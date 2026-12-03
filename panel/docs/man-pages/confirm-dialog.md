---
title: NAME
description: confirm-dialog.ts — confirm-dialog.ts - Design-system confirmation dialog (CW-53)
audience: developer
tags: [man, pages, confirm, dialog]
last_verified: 2026-09-21
status: draft
---
# NAME

confirm-dialog.ts — confirm-dialog.ts - Design-system confirmation dialog (CW-53)

# SYNOPSIS

```ts
import { ... } from './confirm-dialog';
```

# DESCRIPTION

confirm-dialog.ts - Design-system confirmation dialog (CW-53)

Replaces the native `confirm()` browser dialog with an accessible modal
styled by the design tokens (`public/css/design-tokens.css`, classes `cds-*`).

Two consumption paths:
- Browser: bundled to `public/confirm-dialog.js` (see package.json `build`)
and loaded with a CSP nonce from the admin layout. It self-installs,
exposes `window.confirmDialog(options) -> Promise<boolean>` and globally
intercepts `data-confirm` attributes on forms (submit) and anchors (click).
- Tests: import `confirmDialogHtml` / `installConfirmDialog` directly and
drive them with any DOM implementation (e.g. happy-dom).

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/confirm-dialog.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
