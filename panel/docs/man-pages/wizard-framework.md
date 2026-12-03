---
title: NAME
description: wizard-framework.ts — wizard-framework.ts - Reusable building blocks for step-by-step configuration wizards.
audience: developer
tags: [man, pages, wizard, framework, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: wizard-framework.ts — wizard-framework.ts - Reusable building blocks for step-by-step configuration wizards.
audience: developer
tags: [man, pages, wizard, framework]
last_verified: 2026-09-21
status: draft
---
# NAME

wizard-framework.ts — wizard-framework.ts - Reusable building blocks for step-by-step configuration wizards.

# SYNOPSIS

```ts
import { ... } from './wizard-framework';
```

# DESCRIPTION

wizard-framework.ts - Reusable building blocks for step-by-step configuration wizards.

A wizard is declared as a `Wizard` object containing ordered `WizardStep`
entries. Each step can use declarative `fields` or a custom `render` function
for full control over its body. The generic route handler in `index.ts`
consumes these definitions to drive progress, persistence, and navigation.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/wizard-framework.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
