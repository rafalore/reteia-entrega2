/**
 * crm-connectors.ts - Skeleton business logic for HubSpot, Salesforce, and Slack integrations.
 *
 * This module contains ONLY placeholder/skeleton functions. Real OAuth/API calls are
 * blocked because the required credentials are not available. All exported helpers
 * return safe mock results, update the local connection status, and log clearly that
 * no remote request was performed.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import {
  getHubspotConnectionById,
  updateHubspotConnection,
  getSalesforceConnectionById,
  updateSalesforceConnection,
  getSlackConnectionById,
  updateSlackConnection,
  type CrmConnectionStatus,
} from './db';
import { logger } from './logger';

export type ConnectorType = 'hubspot' | 'salesforce' | 'slack';

export interface ConnectorTestResult {
  success: boolean;
  error?: string;
  detail?: string;
}

export interface OAuthUrlResult {
  url: string;
  state: string;
}

export interface OAuthCallbackResult {
  success: boolean;
  error?: string;
}

const SKULL_MESSAGE = 'OAuth/API calls are blocked: credentials not configured.';

/**
 * Generate a pseudo-random state parameter for OAuth flows.
 * Not cryptographically secure; replace before real OAuth use.
 */
function makeState(): string {
  return `reteia-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Update a connection's status and last_tested_at without performing any remote call.
 */
function setConnectionStatus(
  type: ConnectorType,
  id: number,
  status: CrmConnectionStatus,
  lastTestedAt?: string,
): void {
  const ts = lastTestedAt ?? new Date().toISOString();
  if (type === 'hubspot') {
    updateHubspotConnection(id, { status, lastTestedAt: ts });
  } else if (type === 'salesforce') {
    updateSalesforceConnection(id, { status, lastTestedAt: ts });
  } else {
    updateSlackConnection(id, { status, lastTestedAt: ts });
  }
}

// === HubSpot skeleton ===

export function getHubspotOAuthUrl(connectionId: number, redirectUri: string): OAuthUrlResult {
  logger.info(`[crm-connectors] Generating HubSpot OAuth URL for connection ${connectionId} (skeleton)`);
  return { url: redirectUri, state: makeState() };
}

export async function handleHubspotOAuthCallback(
  connectionId: number,
  _code: string,
  _state: string,
): Promise<OAuthCallbackResult> {
  logger.info(`[crm-connectors] Handling HubSpot OAuth callback for connection ${connectionId} (skeleton; no API call)`);
  setConnectionStatus('hubspot', connectionId, 'connected');
  return { success: true };
}

export async function testHubspotConnection(connectionId: number): Promise<ConnectorTestResult> {
  const conn = getHubspotConnectionById(connectionId);
  if (!conn) return { success: false, error: 'Conexión HubSpot no encontrada' };
  if (!conn.enabled) return { success: false, error: 'Conexión HubSpot deshabilitada' };

  logger.info(`[crm-connectors] Testing HubSpot connection ${connectionId} (skeleton; no API call)`);
  setConnectionStatus('hubspot', connectionId, 'connected');
  return { success: true, detail: SKULL_MESSAGE };
}

// === Salesforce skeleton ===

export function getSalesforceOAuthUrl(connectionId: number, redirectUri: string): OAuthUrlResult {
  logger.info(`[crm-connectors] Generating Salesforce OAuth URL for connection ${connectionId} (skeleton)`);
  return { url: redirectUri, state: makeState() };
}

export async function handleSalesforceOAuthCallback(
  connectionId: number,
  _code: string,
  _state: string,
): Promise<OAuthCallbackResult> {
  logger.info(`[crm-connectors] Handling Salesforce OAuth callback for connection ${connectionId} (skeleton; no API call)`);
  setConnectionStatus('salesforce', connectionId, 'connected');
  return { success: true };
}

export async function testSalesforceConnection(connectionId: number): Promise<ConnectorTestResult> {
  const conn = getSalesforceConnectionById(connectionId);
  if (!conn) return { success: false, error: 'Conexión Salesforce no encontrada' };
  if (!conn.enabled) return { success: false, error: 'Conexión Salesforce deshabilitada' };

  logger.info(`[crm-connectors] Testing Salesforce connection ${connectionId} (skeleton; no API call)`);
  setConnectionStatus('salesforce', connectionId, 'connected');
  return { success: true, detail: SKULL_MESSAGE };
}

// === Slack skeleton ===

export function getSlackOAuthUrl(connectionId: number, redirectUri: string): OAuthUrlResult {
  logger.info(`[crm-connectors] Generating Slack OAuth URL for connection ${connectionId} (skeleton)`);
  return { url: redirectUri, state: makeState() };
}

export async function handleSlackOAuthCallback(
  connectionId: number,
  _code: string,
  _state: string,
): Promise<OAuthCallbackResult> {
  logger.info(`[crm-connectors] Handling Slack OAuth callback for connection ${connectionId} (skeleton; no API call)`);
  setConnectionStatus('slack', connectionId, 'connected');
  return { success: true };
}

export async function testSlackConnection(connectionId: number): Promise<ConnectorTestResult> {
  const conn = getSlackConnectionById(connectionId);
  if (!conn) return { success: false, error: 'Conexión Slack no encontrada' };
  if (!conn.enabled) return { success: false, error: 'Conexión Slack deshabilitada' };

  logger.info(`[crm-connectors] Testing Slack connection ${connectionId} (skeleton; no API call)`);
  setConnectionStatus('slack', connectionId, 'connected');
  return { success: true, detail: SKULL_MESSAGE };
}
