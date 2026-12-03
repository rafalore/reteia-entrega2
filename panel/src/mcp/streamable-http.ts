/**
 * streamable-http.ts - MCP Streamable HTTP transport (CW-200).
 *
 * Spec-compliant JSON-RPC 2.0 transport per the MCP specification revisions
 * 2025-06-18 / 2025-11-25 (Streamable HTTP replaced the old HTTP+SSE transport
 * since 2025-03-26; plain "HTTP+SSE" is legacy). This handler coexists with the
 * custom REST transport in server.ts: both speak to the SAME guard pipeline
 * (tenant allowlist, tool-metadata quarantine, honey tokens, output scans), so
 * hardening applies identically regardless of the entry point.
 *
 * Implementation notes:
 *  - Stateless mode: no Mcp-Session-Id is issued or required (allowed by the
 *    spec for servers that do not need sessions). DELETE therefore returns
 *    HTTP 405, as the spec requires when sessions are unsupported.
 *  - POST accepts a single JSON-RPC request and answers with
 *    `application/json` (a response SSE stream is optional per spec). JSON-RPC
 *    batching is rejected (-32600), matching the spec.
 *  - GET opens a `text/event-stream` for server-initiated messages.
 *  - DNS rebinding protection (CVE-2025-66414 class): every request must carry
 *    a Host header present in an allowlist (localhost variants by default +
 *    MCP_ALLOWED_HOSTS env + opts.allowedHosts). Fail-closed 403 otherwise.
 *    The server never answers browser CORS preflights, keeping the surface
 *    server-to-server only.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import type { Context, Handler } from 'hono';
import { logger } from '../logger';
import { spotlightToolForLlm, type McpToolMetadata } from './tool-metadata-guard';

/** Latest MCP protocol revision this server implements. */
export const LATEST_PROTOCOL_VERSION = '2025-11-25';
/** Protocol revisions accepted during initialize negotiation. */
export const SUPPORTED_PROTOCOL_VERSIONS: readonly string[] = ['2025-11-25', '2025-06-18'];

/** Server identity reported in the initialize result. */
const SERVER_NAME = 'reteia-mcp';
const SERVER_VERSION = '1.0.0';

// JSON-RPC 2.0 standard error codes (spec base protocol).
const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const INTERNAL_ERROR = -32603;
// Implementation-defined application error range (-32000 .. -32099).
const APP_FORBIDDEN = -32003;
const APP_NOT_FOUND = -32004;
const APP_CONFLICT = -32009;
const APP_UNPROCESSABLE = -32022;

/** Hosts that are always allowed (loopback variants). Port is stripped before
 *  comparison, so "localhost:4322" matches "localhost". */
const DEFAULT_ALLOWED_HOSTS: readonly string[] = ['localhost', '127.0.0.1', '[::1]', '::1', '0.0.0.0'];

/** Outcome of resolving the visible tool list (shared with the legacy transport). */
export type ListToolsOutcome =
  | { ok: true; tools: McpToolMetadata[]; manifestSha256: string }
  | { ok: false };

/** Outcome of a guarded tool dispatch (shared with the legacy transport). */
export type ToolDispatchOutcome =
  | { kind: 'ok'; result: unknown }
  // isError:true tool result; status is the HTTP status the legacy transport
  // uses (200 for output-scan blocks, 500 for generic failures). Streamable
  // HTTP answers every tool-level outcome with a JSON-RPC 200 response.
  | { kind: 'tool_error'; result: unknown; status: number }
  | { kind: 'http_error'; status: number; code: string | number; message: string; details?: unknown }
  | { kind: 'fail_closed' };

export interface StreamableHttpOptions {
  /** Returns the visible (tenant-scoped, quarantine-filtered) tool list. */
  listTools: () => ListToolsOutcome;
  /** Executes a tool call through the shared guard pipeline. */
  callTool: (name: string, args: Record<string, unknown>) => Promise<ToolDispatchOutcome>;
  /** Extra allowed Host header values (env MCP_ALLOWED_HOSTS also applies). */
  allowedHosts?: string[];
  /** GNORM CW7: MCP Resources (read-only shared state). Absent = capability not advertised. */
  listResources?: () => Array<{ uri: string; name: string; description: string; mimeType: string }>;
  readResource?: (uri: string) => Promise<string | null>;
}

/**
 * jsonRpcError - Build a JSON-RPC 2.0 error response body.
 */
function jsonRpcError(id: unknown, code: number, message: string, data?: unknown) {
  const error: { code: number; message: string; data?: unknown } = { code, message };
  if (data !== undefined) error.data = data;
  return { jsonrpc: '2.0', id: id ?? null, error };
}

/**
 * jsonRpcResult - Build a JSON-RPC 2.0 success response body.
 */
function jsonRpcResult(id: unknown, result: unknown) {
  return { jsonrpc: '2.0', id: id ?? null, result };
}

/**
 * toolCallResult - Build the MCP tools/call result envelope.
 */
function toolCallResult(id: unknown, value: unknown, isError: boolean) {
  return jsonRpcResult(id, {
    content: [{ type: 'text', text: JSON.stringify(value === undefined ? null : value) }],
    isError,
  });
}

/**
 * normalizeHostHeader - Extract the bare host (lowercased, port stripped)
 * from a Host header value. Keeps IPv6 brackets ("[::1]:4322" -> "[::1]").
 */
export function normalizeHostHeader(hostHeader: string | null | undefined): string {
  if (!hostHeader) return '';
  const h = hostHeader.trim().toLowerCase();
  if (h.startsWith('[')) {
    const end = h.indexOf(']');
    return end === -1 ? h : h.slice(0, end + 1);
  }
  const idx = h.lastIndexOf(':');
  if (idx !== -1 && /^\d+$/.test(h.slice(idx + 1))) return h.slice(0, idx);
  return h;
}

/**
 * resolveAllowedHosts - Build the effective Host allowlist: loopback defaults
 * + MCP_ALLOWED_HOSTS (comma-separated env) + explicit opts. Every entry is
 * normalized with normalizeHostHeader, so config values may include a port
 * ("panel.example:8443" -> "panel.example") and match any port on the wire.
 */
export function resolveAllowedHosts(extra?: string[]): string[] {
  const fromEnv = (process.env.MCP_ALLOWED_HOSTS ?? '')
    .split(',')
    .map((h) => normalizeHostHeader(h))
    .filter(Boolean);
  const fromOpts = (extra ?? []).map((h) => normalizeHostHeader(h)).filter(Boolean);
  return [...new Set([...DEFAULT_ALLOWED_HOSTS, ...fromEnv, ...fromOpts])];
}

/**
 * createStreamableHttpHandler - Hono handler for POST + GET + DELETE on the
 * Streamable HTTP endpoint. Auth is NOT handled here: the handler is mounted
 * inside createMcpServer, whose apiKey middleware already runs fail-closed.
 */
export function createStreamableHttpHandler(opts: StreamableHttpOptions): Handler {
  const allowedHosts = resolveAllowedHosts(opts.allowedHosts);

  const hostGuard = (c: Context): boolean => {
    const host = normalizeHostHeader(c.req.header('host'));
    if (!allowedHosts.includes(host)) {
      logger.error(
        `[MCP] streamable_http: request rechazado, Host "${host || '(ausente)'}" fuera de la allowlist ` +
          `(proteccion DNS rebinding, fail-closed)`,
      );
      return false;
    }
    return true;
  };

  const handleGet = (c: Context) => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        // Initial SSE comment; server-initiated messages would be sent as
        // `data:` frames through the same controller when needed. This panel
        // is request/response only, so the stream stays idle by design.
        controller.enqueue(encoder.encode(': reteia-mcp streamable http conectado\n\n'));
        const signal = c.req.raw.signal;
        signal?.addEventListener?.('abort', () => {
          try {
            controller.close();
          } catch {
            // Already closed.
          }
        });
      },
    });
    return new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-store',
        Connection: 'keep-alive',
      },
    });
  };

  const handlePost = async (c: Context) => {
    let message: unknown;
    try {
      message = await c.req.json();
    } catch {
      return c.json(jsonRpcError(null, PARSE_ERROR, 'Parse error'), 400);
    }
    if (Array.isArray(message)) {
      // JSON-RPC batching is not part of MCP Streamable HTTP.
      return c.json(jsonRpcError(null, INVALID_REQUEST, 'JSON-RPC batching is not supported'), 400);
    }
    const req = message as { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown } | null;
    if (!req || typeof req !== 'object' || req.jsonrpc !== '2.0' || typeof req.method !== 'string') {
      return c.json(jsonRpcError(req?.id ?? null, INVALID_REQUEST, 'Invalid Request'), 400);
    }
    const { id, method, params } = req;

    if (method.startsWith('notifications/')) {
      // MCP notifications (e.g. notifications/initialized): acknowledge per spec.
      return c.body(null, 202);
    }

    switch (method) {
      case 'initialize': {
        const requested = (params as { protocolVersion?: unknown } | null)?.protocolVersion;
        const negotiated =
          typeof requested === 'string' && SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
            ? requested
            : LATEST_PROTOCOL_VERSION;
        return c.json(
          jsonRpcResult(id, {
            protocolVersion: negotiated,
            capabilities: opts.listResources
              ? { tools: { listChanged: false }, resources: { listChanged: false, subscribe: false } }
              : { tools: { listChanged: false } },
            serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
          }),
          200,
          { 'MCP-Protocol-Version': negotiated },
        );
      }
      case 'ping':
        return c.json(jsonRpcResult(id, {}));
      case 'resources/list': {
        if (!opts.listResources) return c.json(jsonRpcError(id ?? null, METHOD_NOT_FOUND, 'Method not found'));
        return c.json(jsonRpcResult(id, { resources: opts.listResources() }));
      }
      case 'resources/read': {
        const uri = (params as { uri?: unknown } | null)?.uri;
        if (!opts.readResource || typeof uri !== 'string') return c.json(jsonRpcError(id ?? null, INVALID_PARAMS, 'Missing resource uri'), 400);
        const text = await opts.readResource(uri);
        if (text === null) return c.json(jsonRpcError(id ?? null, APP_NOT_FOUND, 'Resource not found', { uri }));
        return c.json(jsonRpcResult(id, { contents: [{ uri, mimeType: 'application/json', text }] }));
      }
      case 'tools/list': {
        const listed = opts.listTools();
        if (!listed.ok) return c.text('Internal Server Error', 500);
        return c.json(
          jsonRpcResult(id, {
            tools: listed.tools.map((t) => spotlightToolForLlm(t)),
            _meta: { manifest_sha256: listed.manifestSha256 },
          }),
        );
      }
      case 'tools/call': {
        const p = (params ?? {}) as { name?: unknown; arguments?: unknown };
        if (typeof p.name !== 'string' || p.name.length === 0) {
          return c.json(jsonRpcError(id ?? null, INVALID_PARAMS, 'Missing tool name'), 400);
        }
        const args =
          p.arguments && typeof p.arguments === 'object' && !Array.isArray(p.arguments)
            ? (p.arguments as Record<string, unknown>)
            : {};
        const outcome = await opts.callTool(p.name, args);
        switch (outcome.kind) {
          case 'ok':
            return c.json(toolCallResult(id, outcome.result, false));
          case 'tool_error':
            // Tool-level errors travel as isError results inside a JSON-RPC 200.
            return c.json(toolCallResult(id, outcome.result, true));
          case 'fail_closed':
            return c.text('Internal Server Error', 500);
          case 'http_error': {
            // Application-level failures become JSON-RPC errors (spec: HTTP
            // status codes do not encode RPC results). Message/code parity
            // with the legacy transport is preserved in the error payload.
            const data: Record<string, unknown> = { http_status: outcome.status, code: outcome.code };
            if (outcome.details !== undefined) data.details = outcome.details;
            switch (outcome.status) {
              case 403:
                return c.json(jsonRpcError(id ?? null, APP_FORBIDDEN, outcome.message, data));
              case 404:
                return c.json(jsonRpcError(id ?? null, APP_NOT_FOUND, outcome.message, data));
              case 409:
                return c.json(jsonRpcError(id ?? null, APP_CONFLICT, outcome.message, data));
              case 422:
                return c.json(jsonRpcError(id ?? null, APP_UNPROCESSABLE, outcome.message, data));
              case 400:
                return c.json(jsonRpcError(id ?? null, INVALID_PARAMS, outcome.message, data));
              default:
                return c.json(jsonRpcError(id ?? null, INTERNAL_ERROR, outcome.message, data), 500);
            }
          }
        }
        return c.json(jsonRpcError(id ?? null, INTERNAL_ERROR, 'Unhandled dispatch outcome'), 500);
      }
      default:
        return c.json(jsonRpcError(id ?? null, METHOD_NOT_FOUND, `Method not found: ${method}`));
    }
  };

  return async (c) => {
    // DNS rebinding protection (CVE-2025-66414 class): validate the Host
    // header BEFORE anything else. Fail-closed.
    if (!hostGuard(c)) {
      return c.json(
        { error: { code: 403, message: 'Host not allowed (DNS rebinding protection)' } },
        403,
      );
    }
    if (c.req.method === 'GET') return handleGet(c);
    if (c.req.method === 'DELETE') {
      // Stateless mode: no session management, so DELETE is unsupported.
      return c.body(null, 405, { Allow: 'GET, POST' });
    }
    if (c.req.method !== 'POST') return c.body(null, 405, { Allow: 'GET, POST, DELETE' });
    return handlePost(c);
  };
}
