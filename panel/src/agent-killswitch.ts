import type { MiddlewareHandler, Context } from 'hono';
import { problem } from './problem';
import { getAppSetting, setWriteGuard } from './db';

export const AGENT_OFF_ALLOWED: ReadonlyArray<RegExp> = [
  /^\/admin\/login\/?$/,
  /^\/admin\/logout\/?$/,
  /^\/admin\/setup-2fa\/?$/,
  /^\/admin\/2fa\/stepup\/?$/,
  /^\/admin\/cowork\/switch\/?$/,
];

/** GET routes that persist data (OAuth account connection callbacks). */
export const OAUTH_CALLBACK = /^\/admin\/.*[/-]callback$/; // /callback, /oauth-callback, /oauth/callback, /page-callback, /community-callback

export function isAgentEnabled(): boolean {
  // Fail closed: if EITHER flag is set to an off value the agent is off (MCP_ENABLED=false always wins).
  // Only an explicit ON value turns it on: any other value that is set (typo, 'disabled', '') means OFF.
  const off = (v: string | undefined) => v !== undefined && !['true', '1', 'on', 'yes'].includes(v.trim().toLowerCase());
  if (off(process.env.AGENT_ENABLED) || off(process.env.MCP_ENABLED)) return false;
  if (process.env.AGENT_ENABLED !== undefined || process.env.MCP_ENABLED !== undefined) return true;

  try {
    const dbVal = getAppSetting('agent_enabled');
    if (dbVal !== undefined) {
      const lower = dbVal.trim().toLowerCase();
      return ['true', '1', 'on', 'yes'].includes(lower);
    }
  } catch {
    return false;
  }

  return true;
}

export class AgentDisabledError extends Error {
  readonly code = 'agent_disabled';

  constructor() {
    super('Agent/MCP disabled');
    Object.setPrototypeOf(this, AgentDisabledError.prototype);
  }
}

export function assertAgentEnabled(): void {
  if (!isAgentEnabled()) {
    throw new AgentDisabledError();
  }
}

export function agentKillSwitchMiddleware(): MiddlewareHandler {
  return async (c, next) => {
    const method = c.req.method;
    // Only GET is exempt (review r2): HEAD/OPTIONS follow the allowlist too. GET OAuth callbacks save
    // connected accounts, so they are blocked too while the agent is off (exam rehearsal finding).
    if (method === 'GET' && !(OAUTH_CALLBACK.test(c.req.path) && !isAgentEnabled())) {
      return next();
    }

    if (isAgentEnabled()) {
      return next();
    }

    const path = c.req.path;
    const isAllowed = AGENT_OFF_ALLOWED.some((regex) => regex.test(path));
    if (isAllowed) {
      return next();
    }

    return problem(
      c,
      503,
      'Agent/MCP disabled: Zero Blind Buttons blocks every mutation while the agent is off.',
      { code: 'agent_disabled' }
    );
  };
}

// Data-layer kill-switch (exam rehearsal): every business write checks the agent state first.
setWriteGuard(() => { if (!isAgentEnabled()) throw new AgentDisabledError(); });
