/**
 * @file mcp/client.ts
 * @brief Generic JSON-RPC MCP client for Reteia.
 *
 * Minimal client that speaks the MCP REST-by-method transport used by the
 * SgChat server and by Reteia's own MCP server. It handles initialize,
 * tools/list and tools/call with Bearer/X-Api-Key auth and returns typed
 * results or structured errors.
 *
 * @module mcp/client
 */

import { logger } from '../logger';

/** Configuration required to connect to an MCP server. */
export interface McpClientConfig {
  /** Base URL without trailing slash, e.g. http://host:port/mcp/v1 */
  baseUrl: string;
  /** API key used for Authorization: Bearer or X-Api-Key. */
  apiKey: string;
  /** Optional client id sent for logging/auditing. */
  clientId?: string;
  /** Request timeout in milliseconds. */
  timeoutMs?: number;
  /** Use X-Api-Key instead of Bearer. */
  useXApiKey?: boolean;
  /**
   * Optional custom path for tool calls. Use `{name}` as placeholder.
   * Default: `tools/call` (JSON-RPC body).
   */
  toolCallPath?: string;
  /**
   * Body style for tool calls.
   * - `jsonrpc`: send `{method:"tools/call", params:{name, arguments:args}}` (default).
   * - `args-only`: send `{args}` directly (legacy SgChat style).
   * - `arguments-only`: send `{arguments: args}` (current SgChat style, MSG 86/87).
   */
  toolCallBody?: 'jsonrpc' | 'args-only' | 'arguments-only';
  /** Extra headers merged into every request (e.g. X-Tenant-Id). */
  extraHeaders?: Record<string, string>;
}

/** Result of an MCP tool call. */
export interface McpToolResult<T = unknown> {
  /** True when the call succeeded and returned a result. */
  ok: true;
  /** Parsed result object. */
  result: T;
}

/** Structured MCP client error. */
export interface McpToolError {
  /** Always false for errors. */
  ok: false;
  /** Human-readable error message. */
  error: string;
  /** Optional error code. */
  code?: string;
  /** HTTP status when available. */
  status?: number;
  /** Retry-After hint in seconds when rate-limited. */
  retryAfter?: number;
}

export type McpCallResult<T> = McpToolResult<T> | McpToolError;

/** An MCP tool descriptor returned by tools/list. */
export interface McpToolInfo {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

/**
 * Build request headers for the configured auth scheme.
 * @param cfg - Client configuration.
 * @returns Headers object.
 */
function buildHeaders(cfg: McpClientConfig): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Accept': 'application/json',
  };
  if (cfg.apiKey) {
    if (cfg.useXApiKey) {
      headers['X-Api-Key'] = cfg.apiKey;
    } else {
      headers['Authorization'] = `Bearer ${cfg.apiKey}`;
    }
  }
  if (cfg.clientId) {
    headers['X-Client-Id'] = cfg.clientId;
  }
  if (cfg.extraHeaders) {
    for (const [k, v] of Object.entries(cfg.extraHeaders)) {
      if (v !== undefined && v !== null && v !== '') headers[k] = v;
    }
  }
  return headers;
}

/**
 * Execute a JSON-RPC style POST against the MCP server.
 * @param cfg - Client configuration.
 * @param method - MCP method path (e.g. "initialize", "tools/list", "tools/call").
 * @param body - Request body.
 * @returns Parsed JSON response.
 */
async function postMcp<T>(
  cfg: McpClientConfig,
  method: string,
  body: unknown
): Promise<McpCallResult<T>> {
  const url = `${cfg.baseUrl.replace(/\/$/, '')}/${method}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), cfg.timeoutMs || 30000);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: buildHeaders(cfg),
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const retryAfter = response.headers.get('Retry-After');

    if (response.status === 429) {
      return {
        ok: false,
        error: `MCP rate limit: ${response.statusText}`,
        code: 'rate_limit',
        status: 429,
        retryAfter: retryAfter ? Number(retryAfter) : undefined,
      };
    }

    let data: any;
    const contentType = response.headers.get('Content-Type') || '';
    if (contentType.includes('application/json')) {
      data = await response.json();
    } else {
      const text = await response.text();
      data = { error: text };
    }

    if (!response.ok) {
      const message = data?.error || response.statusText || 'MCP request failed';
      return {
        ok: false,
        error: `MCP HTTP ${response.status}: ${message}`,
        code: data?.code,
        status: response.status,
        retryAfter: retryAfter ? Number(retryAfter) : undefined,
      };
    }

    // Our server wraps results in {"result": ...}; some transports return the result directly.
    const result = data?.result !== undefined ? data.result : data;
    // Errores a nivel tool viajan dentro de un HTTP 200 (envelope MCP con
    // isError:true y el detalle en content[].text). Si no se detectan acá,
    // callers como la cola de sync CRM marcan "done" una entrega que el CRM
    // rechazó (p. ej. ACL de Odoo) y el lead se pierde en silencio.
    if (result && typeof result === 'object' && (result as { isError?: unknown }).isError === true) {
      const content = (result as { content?: Array<{ text?: unknown }> }).content;
      const text = Array.isArray(content)
        ? content.map((item) => (typeof item?.text === 'string' ? item.text : '')).join(' ').trim()
        : '';
      return { ok: false, error: text || 'MCP tool error (isError)', code: 'tool_error' };
    }
    return { ok: true, result };
  } catch (err: any) {
    if (err.name === 'AbortError') {
      return { ok: false, error: 'MCP request timed out', code: 'timeout' };
    }
    logger.error(`[mcp-client] ${method} error: ${err.message}`);
    return { ok: false, error: err.message || 'MCP request failed', code: 'network' };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Initialize the MCP connection.
 * @param cfg - Client configuration.
 * @returns Protocol info or error.
 */
export async function mcpInitialize(
  cfg: McpClientConfig
): Promise<McpCallResult<{ protocolVersion: string; capabilities?: Record<string, unknown> }>> {
  return postMcp(cfg, 'initialize', {
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'reteia', version: '1.0.0' } },
  });
}

/**
 * List available tools from the MCP server.
 * @param cfg - Client configuration.
 * @returns Array of tool descriptors or error.
 */
export async function mcpListTools(cfg: McpClientConfig): Promise<McpCallResult<{ tools: McpToolInfo[] }>> {
  return postMcp(cfg, 'tools/list', {
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/list',
  });
}

/**
 * Call an MCP tool by name.
 * @param cfg - Client configuration.
 * @param name - Tool name.
 * @param args - Tool arguments.
 * @returns Tool result or error.
 */
export async function mcpCallTool<T>(
  cfg: McpClientConfig,
  name: string,
  args: Record<string, unknown>
): Promise<McpCallResult<T>> {
  const path = cfg.toolCallPath ? cfg.toolCallPath.replace(/\{name\}/g, name) : 'tools/call';
  let body: unknown;
  if (cfg.toolCallBody === 'args-only') {
    body = { args };
  } else if (cfg.toolCallBody === 'arguments-only') {
    body = { arguments: args };
  } else {
    body = { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name, arguments: args } };
  }
  return postMcp(cfg, path, body);
}

/**
 * Test connectivity to an MCP server.
 * @param cfg - Client configuration.
 * @returns True when initialize succeeds.
 */
export async function mcpTestConnection(cfg: McpClientConfig): Promise<{ ok: boolean; error?: string; tools?: string[] }> {
  const init = await mcpInitialize(cfg);
  if (!init.ok) {
    return { ok: false, error: init.error };
  }
  const list = await mcpListTools(cfg);
  if (!list.ok) {
    return { ok: false, error: list.error };
  }
  return { ok: true, tools: list.result.tools.map((t) => t.name) };
}
