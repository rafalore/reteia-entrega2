/**
 * agui-monitor-feature.test.ts - Feature flag + endpoint config of the
 * AG-UI monitor. The flag is strict opt-in (fail-closed): no override, no
 * monitor, no connection.
 */

import { afterEach, describe, expect, test } from 'bun:test';
import { deleteFeatureOverride, setAppSetting, setFeatureOverride } from '../db';
import {
  AGUI_DEFAULT_ENDPOINT,
  AGUI_ENDPOINT_SETTING_KEY,
  AGUI_HARD_CAPS,
  AGUI_MONITOR_FEATURE,
  AGUI_PRESETS,
  getAguiDefaultEndpoint,
  getAguiEndpoint,
  isAguiMonitorEnabled,
} from './agui-monitor-feature';

const SGCHAT_CONFIG_KEY = 'sgchat_mcp_config';

afterEach(() => {
  deleteFeatureOverride(AGUI_MONITOR_FEATURE);
  setAppSetting(AGUI_ENDPOINT_SETTING_KEY, '');
  setAppSetting(SGCHAT_CONFIG_KEY, '');
});

describe('isAguiMonitorEnabled', () => {
  test('OFF by default (fail-closed)', () => {
    expect(isAguiMonitorEnabled()).toBe(false);
  });

  test('explicit false override stays OFF', () => {
    setFeatureOverride(AGUI_MONITOR_FEATURE, false);
    expect(isAguiMonitorEnabled()).toBe(false);
  });

  test('explicit true override turns it ON', () => {
    setFeatureOverride(AGUI_MONITOR_FEATURE, true);
    expect(isAguiMonitorEnabled()).toBe(true);
  });
});

describe('getAguiEndpoint', () => {
  test('returns the inert placeholder when nothing is configured', () => {
    setAppSetting(SGCHAT_CONFIG_KEY, '');
    expect(getAguiEndpoint()).toBe(AGUI_DEFAULT_ENDPOINT);
    expect(AGUI_DEFAULT_ENDPOINT).toBe('ws://127.0.0.1:0/agui');
  });

  test('returns the configured URL from app_settings', () => {
    setAppSetting(AGUI_ENDPOINT_SETTING_KEY, 'wss://peer.example.com/agui');
    expect(getAguiEndpoint()).toBe('wss://peer.example.com/agui');
  });

  test('blank settings fall back to the SgChat-derived default', () => {
    setAppSetting(AGUI_ENDPOINT_SETTING_KEY, '   ');
    setAppSetting(
      SGCHAT_CONFIG_KEY,
      JSON.stringify({ enabled: false, baseUrl: 'https://chat.comway.com.ar:25443/', tenantId: 'acme' })
    );
    expect(getAguiEndpoint()).toBe('https://chat.comway.com.ar:25443/chat/stream');
    expect(getAguiDefaultEndpoint()).toBe('https://chat.comway.com.ar:25443/chat/stream');
  });

  test('SgChat-derived default trims trailing slashes and falls back to the placeholder without a base URL', () => {
    setAppSetting(
      SGCHAT_CONFIG_KEY,
      JSON.stringify({ enabled: false, baseUrl: 'https://chat.comway.com.ar:25443', tenantId: 'acme' })
    );
    expect(getAguiDefaultEndpoint()).toBe('https://chat.comway.com.ar:25443/chat/stream');
    setAppSetting(SGCHAT_CONFIG_KEY, '');
    expect(getAguiDefaultEndpoint()).toBe(AGUI_DEFAULT_ENDPOINT);
  });
});

describe('display constants (contract reference)', () => {
  test('hard caps match agentic_events_v1.json', () => {
    expect(AGUI_HARD_CAPS).toEqual({
      maxSteps: 16,
      budgetLlmCalls: 12,
      budgetToolCalls: 20,
      latencyS: 45,
      tokens: 60000,
    });
  });

  test('presets include Conservador/Equilibrado/Máxima', () => {
    expect(AGUI_PRESETS.map((p) => p.id)).toEqual(['conservador', 'equilibrado', 'maxima']);
  });
});
