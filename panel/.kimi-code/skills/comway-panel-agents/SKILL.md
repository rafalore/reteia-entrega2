---
name: comway-panel-agents
description: Coworker agents framework for the Comway AI panel
type: prompt
whenToUse: When working on autonomous agents, agent tasks, safe execution or the /admin/agents module in /home/claude/comway-FINAL/panel
arguments:
  - task
---

You are working on the coworker agents framework for the AI panel at `/home/claude/comway-FINAL/panel`.

Key files:
- `src/agents.ts`: task types, `executeAgentTask`, safe guardrails and logging.
- `src/index.ts`: `/admin/agents/*` routes, task creation and approval flow.
- `src/db.ts`: `agent_tasks`, `research_jobs`, `generation_jobs` tables.
- `src/rag.ts` and `src/memory.ts`: site context and persistent dev memory.

Task types:
- `research`: SOTA investigation saved to `research/agent-research-{id}-{topic}.md`.
- `generate_content`: creates a generation job and produces a LinkedIn post + blog article.
- `refresh_site_context`: rebuilds RAG context from the website.
- `run_tests`: runs `bun run build` and `bun test`.
- `custom`: read-only LLM consultation, no file changes.
- `plan`: produces an implementation plan that requires human approval.

Safe execution guardrails:
- Agents must NOT execute arbitrary shell commands.
- Agents must NOT modify source files, configs or database schema without explicit human approval.
- `custom` tasks are read-only by design.
- `plan` tasks generate a Markdown plan; the user must approve and apply changes manually.
- `run_tests` only reads/builds/tests; it does not deploy or publish.
- All tasks write timestamped logs and create notifications on completion/failure.

Creating tasks from `/admin/agents`:
1. Go to `/admin/agents`.
2. Select task type and enter a prompt/topic.
3. Submit; the task runs in the background.
4. Monitor progress at `/admin/agents/task/{id}`.
5. For `plan` tasks, review the plan and click **Aprobar** to record approval; changes are still applied manually.
6. Cancel a task if needed from `/admin/agents/task/{id}`.

Using `executeAgentTask` programmatically:
```ts
import { executeAgentTask } from './agents';

const result = await executeAgentTask('research', 'SOTA on autonomous web agents', user.id);
if (result.success) {
  console.log(result.output);
} else {
  console.error(result.error);
}
```

Persistent dev memory:
- `/admin/agents/memory` allows refreshing/querying vector memory used for RAG.
- Memory is backed by `memory_vectors` with local embeddings.

Rules:
- Never let an agent write code, migrations or deploys without user confirmation.
- Keep logs honest and concise.
- If a task fails, surface the error in notifications and the task detail page.
- When adding a new task type, define it in `AgentTaskType`, implement the runner, add UI controls and protect routes with `requirePermission('agents.manage')`.

Current task: $task
