---
title: NAME
description: native-bridge.ts — native-bridge.ts - Safe Capacitor plugin helpers with web fallbacks.
audience: developer
tags: [man, pages, native, bridge]
last_verified: 2026-09-21
status: draft
---
# NAME

native-bridge.ts — native-bridge.ts - Safe Capacitor plugin helpers with web fallbacks.

# SYNOPSIS

```ts
import { ... } from './native-bridge';
```

# DESCRIPTION

native-bridge.ts - Safe Capacitor plugin helpers with web fallbacks.

This module wraps the Capacitor plugins used by the Reteia panel so the same
UI code can run inside the native wrapper and in a normal browser/PWA. When
Capacitor is not available, every helper degrades gracefully to a web API or
a no-op instead of throwing.

# FILES

- Source: `panel/src/native-bridge.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
