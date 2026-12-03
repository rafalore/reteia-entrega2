---
title: NAME
description: smtp.ts — smtp.ts - Low-level SMTP client for sending email
audience: developer
tags: [man, pages, smtp, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: smtp.ts — smtp.ts - Low-level SMTP client for sending email
audience: developer
tags: [man, pages, smtp]
last_verified: 2026-09-21
status: draft
---
# NAME

smtp.ts — smtp.ts - Low-level SMTP client for sending email

# SYNOPSIS

```ts
import { ... } from './smtp';
```

# DESCRIPTION

smtp.ts - Low-level SMTP client for sending email

Implements a minimal SMTP sender using Node.js TLS/TCP sockets. Supports
implicit TLS on port 465, STARTTLS upgrade on plain connections, and
multipart/alternative messages with plain text and HTML parts.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/smtp.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
