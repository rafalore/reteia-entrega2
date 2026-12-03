---
title: NAME
description: crm-connectors-routes.ts — crm-connectors-routes.ts - Admin routes for HubSpot, Salesforce, and Slack connectors.
audience: developer
tags: [man, pages, crm, connectors, routes]
last_verified: 2026-09-21
status: draft
---
# NAME

crm-connectors-routes.ts — crm-connectors-routes.ts - Admin routes for HubSpot, Salesforce, and Slack connectors.

# SYNOPSIS

```ts
import { ... } from './crm-connectors-routes';
```

# DESCRIPTION

crm-connectors-routes.ts - Admin routes for HubSpot, Salesforce, and Slack connectors.

Registers list, create, edit, delete, test, and OAuth-callback routes under
/admin/integrations/:connector. All remote calls are delegated to the skeleton
business logic in crm-connectors.ts, which does not perform real OAuth/API calls
while credentials are missing.

Project: Reteia (comway-panel)
Author: Reteia Team
License: MIT

# FILES

- Source: `panel/src/crm-connectors-routes.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
