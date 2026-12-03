---
title: NAME
description: server.ts — Contrato con SgChat (mailbox MSG 20/23) - un servidor MCP con MCP_TENANT_ID
audience: developer
tags: [man, pages, server]
last_verified: 2026-09-21
status: draft
---
# NAME

server.ts — Contrato con SgChat (mailbox MSG 20/23): un servidor MCP con MCP_TENANT_ID

# SYNOPSIS

```ts
import { ... } from './server';
```

# DESCRIPTION

@summary Allowlist estricta para servidores MCP con scope tenant (server-to-server).

Contrato con SgChat (mailbox MSG 20/23): un servidor MCP con MCP_TENANT_ID
configurado solo expone y solo ejecuta estos tools. get_account_credentials
(cleartext) y social_reply (write) quedan bloqueados para tenants; el owner
legacy (sin MCP_TENANT_ID) los conserva. Fail-closed: tool fuera de la
lista = 403.

# FILES

- Source: `panel/src/mcp/server.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
