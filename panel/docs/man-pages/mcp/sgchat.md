---
title: NAME
description: sgchat.ts — Reads configuration from appsettings (sgchatmcpconfig) and exposes:
audience: developer
tags: [man, pages, mcp, sgchat, name]
last_verified: 2026-09-04
status: draft
---
---
title: NAME
description: sgchat.ts — Reads configuration from app_settings (`sgchat_mcp_config`) and exposes -
audience: developer
tags: [man, pages, sgchat]
last_verified: 2026-09-21
status: draft
---
# NAME

sgchat.ts — Reads configuration from app_settings (`sgchat_mcp_config`) and exposes:

# SYNOPSIS

```ts
import { ... } from './sgchat';
```

# DESCRIPTION

@file mcp/sgchat.ts
@brief Reteia consumer for SgChat MCP backend tools.

Reads configuration from app_settings (`sgchat_mcp_config`) and exposes:
- sgchatLlmRoute(...)  -> calls SgChat `llm.route`
- sgchatGuardCheck(...) -> calls SgChat `guard.check`
- sgchatRagQuery(...) -> calls SgChat `rag.query`
- sgchatChatSend(...) -> calls SgChat `chat.send` (HITL, requires approval)

All calls are OFF-by-default. When the config is missing or disabled the
functions return `null` so the caller can fall back to Reteia's native
LLM/guardrails/RAG/chat.

Auth uses JWT obtained via SgChat `/auth/login` (no `/api` prefix) with
tenant_id, email and password. The token is cached in memory until a 401
forces refresh.

@module mcp/sgchat

# FILES

- Source: `panel/src/mcp/sgchat.ts`
- Related: see imports inside the source file.

# SEE ALSO

- [LXC2007 Reference Manual](../LXC2007_REFERENCE_MANUAL.md)
