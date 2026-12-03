/**
 * @file mcp/sgchat.ts
 * @brief Reteia consumer for SgChat MCP backend tools.
 *
 * Reads configuration from app_settings (`sgchat_mcp_config`) and exposes:
 *   - sgchatLlmRoute(...)  -> calls SgChat `llm.route`
 *   - sgchatGuardCheck(...) -> calls SgChat `guard.check`
 *   - sgchatRagQuery(...) -> calls SgChat `rag.query`
 *   - sgchatChatSend(...) -> calls SgChat `chat.send` (HITL, requires approval)
 *
 * All calls are OFF-by-default. When the config is missing or disabled the
 * functions return `null` so the caller can fall back to Reteia's native
 * LLM/guardrails/RAG/chat.
 *
 * Auth uses JWT obtained via SgChat `/auth/login` (no `/api` prefix) with
 * tenant_id, email and password. The token is cached in memory until a 401
 * forces refresh.
 *
 * @module mcp/sgchat
 */

import { getAppSetting, setAppSetting } from '../db';
import { decryptSecret, encryptSecret } from '../crypto';
import { logger } from '../logger';
import {
  type McpClientConfig,
  type McpCallResult,
  mcpCallTool,
  mcpListTools,
  mcpTestConnection,
} from './client';

const CONFIG_KEY = 'sgchat_mcp_config';

/** Persisted SgChat MCP configuration. */
export interface SgChatMcpConfig {
  /** Master switch for the integration. */
  enabled: boolean;
  /** Base URL of the SgChat MCP server (e.g. https://chat.comway.com.ar). */
  baseUrl: string;
  /** SgChat tenant slug or id used in the login flow and X-Tenant-Id header. */
  tenantId: string;
  /** Email of an admin_tenant / partner_admin / super_admin user. */
  email: string;
  /** Ciphertext of the password for JWT login. */
  passwordCipher?: string;
  /** Optional client id for audit. */
  clientId?: string;
  /** Request timeout in milliseconds. */
  timeoutMs?: number;
  /** Custom tool-call path, e.g. `/api/mcp-connectors/tools/{name}/call`. */
  toolCallPath?: string;
  /** Body style for SgChat REST tool calls. Must be `arguments-only`. */
  toolCallBody?: 'arguments-only';
  /** When true, guard.check failures block the request (fail-closed). */
  guardFailClosed: boolean;
}

/** In-memory JWT cache. */
interface JwtCache {
  token: string;
  fetchedAt: number;
  expiresAt?: number;
}

let jwtCache: JwtCache | null = null;

/** Input shape for SgChat llm.route. */
export interface SgChatLlmRouteInput {
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  model_alias?: string;
  privacy_mode?: boolean;
  max_tokens?: number;
  temperature?: number;
  response_format?: { type: 'json_object' };
}

/** Output shape for SgChat llm.route. */
export interface SgChatLlmRouteOutput {
  text: string;
  provider: string;
  model: string;
  cached?: boolean;
}

/** Input shape for SgChat guard.check. */
export interface SgChatGuardCheckInput {
  text: string;
  direction?: 'in' | 'out';
}

/** Output shape for SgChat guard.check. */
export interface SgChatGuardCheckOutput {
  allowed: boolean;
  text?: string;
  reason?: string;
  categories: string[];
}

/** Input shape for SgChat rag.query. */
export interface SgChatRagQueryInput {
  query: string;
  top_k?: number;
  sources?: string[];
  include_sources?: boolean;
}

/** Output shape for SgChat rag.query. */
export interface SgChatRagQueryOutput {
  chunks: Array<{ content: string; score?: number }>;
  citations?: Array<{ source_id: string; title?: string; uri?: string; version?: number }>;
}

/** Input shape for SgChat chat.send. */
export interface SgChatChatSendInput {
  identity_id: string;
  message: string;
  channel?: string;
}

/** Output shape for SgChat chat.send. */
export interface SgChatChatSendOutput {
  reply: string;
  handoff?: boolean;
  delivered?: boolean;
  blocked_reason?: string;
}

/**
 * Default configuration with integration disabled.
 */
export function defaultSgChatMcpConfig(): SgChatMcpConfig {
  return {
    enabled: false,
    baseUrl: '',
    tenantId: '',
    email: '',
    timeoutMs: 30000,
    toolCallPath: '/api/mcp-connectors/tools/{name}/call',
    toolCallBody: 'arguments-only',
    guardFailClosed: true,
  };
}

/**
 * Load the SgChat MCP configuration from app_settings.
 * Secrets are stored encrypted and decrypted on read.
 */
export function getSgChatMcpConfig(): SgChatMcpConfig & { password?: string } {
  try {
    const raw = getAppSetting(CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SgChatMcpConfig>;
      const cfg: SgChatMcpConfig = { ...defaultSgChatMcpConfig(), ...parsed };
      const password = cfg.passwordCipher ? decryptSecret(cfg.passwordCipher) : undefined;
      return { ...cfg, password: password || undefined };
    }
  } catch (err: any) {
    logger.error(`[sgchat-mcp] Failed to load config: ${err.message}`);
  }
  return defaultSgChatMcpConfig();
}

/**
 * Persist the SgChat MCP configuration. The password is encrypted before storage.
 * @param cfg - Configuration object. If password is provided it replaces the cipher.
 */
export function saveSgChatMcpConfig(cfg: Partial<SgChatMcpConfig> & { password?: string }): void {
  const current = getSgChatMcpConfig();
  const next: SgChatMcpConfig = {
    ...current,
    ...cfg,
  };
  if (cfg.password !== undefined) {
    next.passwordCipher = encryptSecret(cfg.password) || undefined;
  }
  // Never write plaintext password into the stored JSON.
  const { password: _, ...safe } = next as any;
  setAppSetting(CONFIG_KEY, JSON.stringify(safe));
}

/**
 * Clear cached JWT. Call after saving new credentials or on explicit logout.
 */
export function clearSgChatJwtCache(): void {
  jwtCache = null;
}

/**
 * Obtain a JWT for server-to-server SgChat API calls outside the MCP tool
 * path (e.g. the AG-UI monitor stream, CW-134 fase 2). Thin wrapper over
 * fetchJwtToken with the persisted MCP config. Returns null when the
 * integration is disabled or credentials are incomplete.
 */
export async function getSgChatJwtToken(): Promise<string | null> {
  const cfg = getSgChatMcpConfig();
  if (!cfg.enabled || !cfg.baseUrl || !cfg.tenantId || !cfg.email || !cfg.password) return null;
  return fetchJwtToken(cfg);
}

/**
 * Obtain a JWT from SgChat using tenant_id + email + password.
 * The token is cached in memory until expiry or 401.
 */
async function fetchJwtToken(cfg: SgChatMcpConfig & { password?: string }): Promise<string | null> {
  if (!cfg.baseUrl || !cfg.tenantId || !cfg.email || !cfg.password) {
    logger.warn('[sgchat-mcp] Missing credentials for JWT login');
    return null;
  }

  // Return cached token if not near expiry (5 min margin).
  if (jwtCache?.token && jwtCache.expiresAt && Date.now() < jwtCache.expiresAt - 5 * 60 * 1000) {
    return jwtCache.token;
  }

  const url = `${cfg.baseUrl.replace(/\/$/, '')}/auth/login`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), cfg.timeoutMs || 30000);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify({ tenant_id: cfg.tenantId, email: cfg.email, password: cfg.password }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const text = await response.text();
      logger.error(`[sgchat-mcp] JWT login failed: HTTP ${response.status} ${text}`);
      return null;
    }

    const data: any = await response.json();
    const token = data?.access_token;
    if (!token || typeof token !== 'string') {
      logger.error('[sgchat-mcp] JWT login response missing access_token');
      return null;
    }

    // Decode expiry without verification to decide refresh timing.
    let expiresAt: number | undefined;
    try {
      const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
      if (payload.exp) expiresAt = payload.exp * 1000;
    } catch {
      // ignore decode errors
    }

    jwtCache = { token, fetchedAt: Date.now(), expiresAt };
    return token;
  } catch (err: any) {
    if (err.name === 'AbortError') {
      logger.error('[sgchat-mcp] JWT login timed out');
    } else {
      logger.error(`[sgchat-mcp] JWT login error: ${err.message}`);
    }
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Build an MCP client config object when the integration is enabled and we have a token.
 * @returns Client config or null if not ready.
 */
async function getClientConfig(): Promise<McpClientConfig | null> {
  const cfg = getSgChatMcpConfig();
  if (!cfg.enabled || !cfg.baseUrl || !cfg.tenantId || !cfg.email || !cfg.password) return null;
  const token = await fetchJwtToken(cfg);
  if (!token) return null;
  return {
    baseUrl: cfg.baseUrl,
    apiKey: token,
    clientId: cfg.clientId,
    timeoutMs: cfg.timeoutMs || 30000,
    toolCallPath: cfg.toolCallPath || '/api/mcp-connectors/tools/{name}/call',
    toolCallBody: 'arguments-only',
    extraHeaders: { 'X-Tenant-Id': cfg.tenantId },
  };
}

/**
 * Execute a tool call with automatic JWT refresh on 401.
 */
async function callTool<T>(
  name: string,
  args: Record<string, unknown>
): Promise<McpCallResult<T> | null> {
  let cfg = await getClientConfig();
  if (!cfg) return null;

  let result = await mcpCallTool<T>(cfg, name, args);

  // If token rejected, clear cache and retry once.
  if (!result.ok && result.status === 401) {
    clearSgChatJwtCache();
    cfg = await getClientConfig();
    if (!cfg) return null;
    result = await mcpCallTool<T>(cfg, name, args);
  }

  return result;
}

/**
 * Route a generation request through SgChat's LLM router.
 * @param input - LLM route input.
 * @returns Route output or null if disabled/unconfigured.
 */
export function sgchatLlmRoute(
  input: SgChatLlmRouteInput
): Promise<McpCallResult<SgChatLlmRouteOutput> | null> {
  if (!getSgChatMcpConfig().enabled) return Promise.resolve(null);
  return callTool<SgChatLlmRouteOutput>('llm.route', input as unknown as Record<string, unknown>);
}

/**
 * Check content through SgChat's shared guardrails.
 * @param input - Guard check input.
 * @returns Guard check output or null if disabled/unconfigured.
 */
export function sgchatGuardCheck(
  input: SgChatGuardCheckInput
): Promise<McpCallResult<SgChatGuardCheckOutput> | null> {
  if (!getSgChatMcpConfig().enabled) return Promise.resolve(null);
  return callTool<SgChatGuardCheckOutput>('guard.check', input as unknown as Record<string, unknown>);
}

/**
 * Query SgChat's RAG backend.
 * @param input - RAG query input.
 * @returns RAG output or null if disabled/unconfigured.
 */
export function sgchatRagQuery(
  input: SgChatRagQueryInput
): Promise<McpCallResult<SgChatRagQueryOutput> | null> {
  if (!getSgChatMcpConfig().enabled) return Promise.resolve(null);
  return callTool<SgChatRagQueryOutput>('rag.query', input as unknown as Record<string, unknown>);
}

/**
 * Send a message through SgChat's chat backend (HITL, requires approval).
 * @param input - Chat send input.
 * @returns Chat send output or null if disabled/unconfigured.
 */
export function sgchatChatSend(
  input: SgChatChatSendInput
): Promise<McpCallResult<SgChatChatSendOutput> | null> {
  if (!getSgChatMcpConfig().enabled) return Promise.resolve(null);
  return callTool<SgChatChatSendOutput>('chat.send', input as unknown as Record<string, unknown>);
}

/**
 * List the tools exposed by the configured SgChat MCP server (CW-82).
 *
 * Used by the onboarding wizard to discover whether SgChat offers a
 * tenant-provision write tool. Returns null when the integration is
 * disabled, unconfigured or unreachable so the caller can fall back to a
 * manual (HITL) provisioning request.
 */
export async function listSgChatTools(): Promise<string[] | null> {
  const cfg = await getClientConfig();
  if (!cfg) return null;
  const list = await mcpListTools(cfg);
  if (!list.ok) return null;
  return list.result.tools.map((t) => t.name);
}

/**
 * Call an arbitrary SgChat MCP tool by name (CW-82).
 *
 * Generic escape hatch for tools this consumer does not wrap individually
 * (e.g. a tenant-provision write discovered via listSgChatTools). Returns
 * null when the integration is disabled/unconfigured; otherwise the raw
 * call result (ok + parsed result, or structured error).
 */
export function callSgChatTool(
  name: string,
  args: Record<string, unknown>
): Promise<McpCallResult<unknown> | null> {
  if (!getSgChatMcpConfig().enabled) return Promise.resolve(null);
  return callTool<unknown>(name, args);
}

/**
 * Test connectivity to the configured SgChat MCP server.
 * Performs JWT login + discovery.
 * @returns Result with tool list or error.
 */
export async function testSgChatMcpConnection(): Promise<{ ok: boolean; error?: string; tools?: string[] }> {
  const cfg = getSgChatMcpConfig();
  if (!cfg.enabled) {
    return { ok: false, error: 'SgChat MCP no está habilitado.' };
  }
  if (!cfg.baseUrl || !cfg.tenantId || !cfg.email || !cfg.password) {
    return { ok: false, error: 'Faltan base URL, tenant, email o password.' };
  }
  const token = await fetchJwtToken(cfg);
  if (!token) {
    return { ok: false, error: 'No se pudo obtener JWT desde /auth/login.' };
  }
  const clientCfg: McpClientConfig = {
    baseUrl: cfg.baseUrl,
    apiKey: token,
    clientId: cfg.clientId,
    timeoutMs: cfg.timeoutMs || 30000,
    toolCallPath: cfg.toolCallPath || '/api/mcp-connectors/tools/{name}/call',
    toolCallBody: 'arguments-only',
    extraHeaders: { 'X-Tenant-Id': cfg.tenantId },
  };
  return mcpTestConnection(clientCfg);
}
