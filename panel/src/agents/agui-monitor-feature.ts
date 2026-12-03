/**
 * agui-monitor-feature.ts - Feature flag + endpoint config for the AG-UI
 * live monitor (CW-134).
 *
 * Same strict opt-in pattern as trigger-feature.ts: the monitor only runs
 * with an explicit `enabled = 1` override of `agui_live_monitor`. No
 * override (or an explicit false) means OFF: fail-closed, nothing connects,
 * nothing renders.
 *
 * The upstream endpoint URL is read from app_settings (`agui_endpoint_url`).
 * When unset, the default is derived from the SgChat MCP bridge base URL
 * (app_settings `sgchat_mcp_config`) + `/chat/stream` — the SSE endpoint
 * confirmed by SgChat on 2026-09-23 (CW-134 fase 2). Only when the MCP
 * bridge has no base URL either does the inert placeholder apply.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { getAppSetting, getFeatureOverride } from '../db';
import { getSgChatMcpConfig } from '../mcp/sgchat';

export const AGUI_MONITOR_FEATURE = 'agui_live_monitor';
export const AGUI_ENDPOINT_SETTING_KEY = 'agui_endpoint_url';

/**
 * @summary Inert fallback endpoint. Only used when neither `agui_endpoint_url`
 * nor the SgChat MCP bridge base URL is configured; port 0 can never connect,
 * so in that state the monitor shows its controlled connection-error state.
 */
export const AGUI_DEFAULT_ENDPOINT = 'ws://127.0.0.1:0/agui';

/**
 * @summary Hard caps from agentic_events_v1.json (display-only reference).
 */
export const AGUI_HARD_CAPS = {
  maxSteps: 16,
  budgetLlmCalls: 12,
  budgetToolCalls: 20,
  latencyS: 45,
  tokens: 60000,
} as const;

/**
 * @summary Preset summary from agentic_events_v1.json (display-only).
 */
export const AGUI_PRESETS = [
  {
    id: 'conservador',
    label: 'Conservador',
    summary: 'Preset base, sin extras agenticos.',
    enabledByDefault: false,
  },
  {
    id: 'equilibrado',
    label: 'Equilibrado',
    summary: 'Crítico activo, 1 replan, abstención < 0.55 escala a humano.',
    enabledByDefault: true,
  },
  {
    id: 'maxima',
    label: 'Máxima',
    summary: 'Crítico, 2 replans, DAG de tools, self-consistency n=3, equipos.',
    enabledByDefault: false,
  },
] as const;

/**
 * @summary Strict opt-in: only an explicit override enables the monitor.
 */
export function isAguiMonitorEnabled(tenantId?: string): boolean {
  return getFeatureOverride(AGUI_MONITOR_FEATURE, tenantId) === true;
}

/**
 * @summary Default upstream endpoint: the SgChat chat stream derived from the
 * MCP bridge base URL (app_settings `sgchat_mcp_config`) + `/chat/stream`,
 * confirmed by SgChat on 2026-09-23. Falls back to the inert placeholder when
 * the MCP bridge has no base URL configured (fail-closed, nothing connects).
 */
export function getAguiDefaultEndpoint(): string {
  const base = getSgChatMcpConfig().baseUrl?.trim().replace(/\/+$/, '');
  return base ? `${base}/chat/stream` : AGUI_DEFAULT_ENDPOINT;
}

/**
 * @summary Configured upstream endpoint, or the SgChat-derived default.
 */
export function getAguiEndpoint(): string {
  const raw = getAppSetting(AGUI_ENDPOINT_SETTING_KEY);
  const trimmed = raw?.trim();
  return trimmed ? trimmed : getAguiDefaultEndpoint();
}
