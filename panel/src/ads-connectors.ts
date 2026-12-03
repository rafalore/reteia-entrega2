/*
 * ads-connectors.ts
 *
 * Copyright (C) 2026 Comway SRL
 *
 * Purpose:
 *   Provides a unified interface and concrete implementations for managing
 *   advertising accounts, campaigns, ad sets, ads, creatives, audiences and
 *   performance metrics across multiple ad networks.
 *
 * Responsibilities:
 *   - Defines the AdsConnector contract and BaseAdsConnector abstract base.
 *   - Implements OAuth-authenticated API clients for Meta, LinkedIn, X,
 *     TikTok and Pinterest Ads.
 *   - Handles rate limiting, exponential backoff and token refresh flows.
 *   - Exports a registry and lookup helper (getAdsConnector) used by the
 *     rest of the panel to route ads operations.
 *
 * Related files:
 *   - ./db.ts           (AdAccount type and metadata storage)
 *   - ./crypto.ts       (decryptSecret for encrypted tokens)
 *   - ./config.ts       (network OAuth credentials)
 *   - ./logger.ts       (structured logging)
 */

import type { AdAccount } from './db';
import { decryptSecret } from './crypto';
import { randomBytes, createHmac } from 'crypto';
import { readFileSync } from 'fs';
import { config } from './config';
import { logger } from './logger';

/**
 * Validates whether an ad account's stored OAuth scopes include all required scopes.
 *
 * @summary Scope-based access control for ads write operations. When no scope
 *   metadata exists the check is permissive so legacy accounts keep working.
 * @param account - Ads account whose metadata contains granted scopes.
 * @param requiredScopes - List of required scope identifiers.
 * @returns Object indicating whether the scopes are sufficient and an optional error message.
 * @example
 * const result = validateAdsScopes(account, ['ads_management']);
 */
export function validateAdsScopes(
  account: AdAccount,
  requiredScopes: string[]
): { ok: boolean; error?: string } {
  let granted: string[] = [];
  try {
    const metadata = JSON.parse(account.metadata || '{}');
    const scopesRaw = metadata.scopes;
    if (typeof scopesRaw === 'string') {
      granted = scopesRaw
        .split(/[,\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (Array.isArray(scopesRaw)) {
      granted = scopesRaw.map(String);
    }
  } catch {
    // If metadata is not valid JSON, we can't validate scopes.
  }

  if (granted.length === 0) {
    // No scope information stored; we can't validate but we don't block.
    return { ok: true };
  }

  const normalize = (s: string) => s.toLowerCase().replace(/_/g, '');
  const grantedSet = new Set(granted.map(normalize));
  const missing = requiredScopes.filter((s) => !grantedSet.has(normalize(s)));
  if (missing.length > 0) {
    return {
      ok: false,
      error: `Faltan permisos requeridos: ${missing.join(', ')}. Reautenticá la cuenta de ads para otorgarlos.`,
    };
  }
  return { ok: true };
}

/**
 * Generic wrapper for ad network API responses.
 *
 * @summary Wraps a successful payload or error details returned by an ad network API.
 * @template T - Type of the successful response payload.
 * @example
 * const res: AdsApiResponse<{ id: string }> = { data: { id: '123' } };
 */
export type AdsApiResponse<T> = {
  data?: T;
  error?: any;
  status?: number;
  [key: string]: any;
};

/**
 * Normalized row of performance metrics returned by any ads connector.
 *
 * @summary Standardized metric shape used by dashboards and reports.
 * @example
 * const row: AdsMetricRow = {
 *   date: '2024-01-01',
 *   network: 'meta_ads',
 *   impressions: 1000,
 *   clicks: 10,
 *   spend: 5.5,
 *   conversions: 1,
 *   ctr: 0.01,
 *   cpc: 0.55,
 *   cpm: 5.5,
 *   reach: null,
 *   frequency: null,
 *   video_views: null,
 *   engagement: null,
 *   raw: {},
 * };
 */
export interface AdsMetricRow {
  date: string;
  network: string;
  impressions: number;
  clicks: number;
  spend: number;
  conversions: number;
  ctr: number | null;
  cpc: number | null;
  cpm: number | null;
  reach: number | null;
  frequency: number | null;
  video_views: number | null;
  engagement: number | null;
  raw: any;
}

/**
 * Contract that every ads platform connector must fulfill.
 *
 * @summary Defines CRUD, listing, metrics and audience operations for an ad network.
 * @example
 * const connector: AdsConnector = new MetaAdsConnector();
 * const campaigns = await connector.listCampaigns(account);
 */
export interface AdsConnector {
  testConnection(account: AdAccount): Promise<{ ok: boolean; message?: string; error?: string }>;
  listCampaigns(account: AdAccount): Promise<{ ok: boolean; items: any[]; error?: string }>;
  listAdSets(
    account: AdAccount,
    campaignExternalId?: string
  ): Promise<{ ok: boolean; items: any[]; error?: string }>;
  listAds(account: AdAccount, adSetExternalId?: string): Promise<{ ok: boolean; items: any[]; error?: string }>;
  listCreatives(account: AdAccount): Promise<{ ok: boolean; items: any[]; error?: string }>;
  listAudiences(account: AdAccount): Promise<{ ok: boolean; items: any[]; error?: string }>;
  getMetrics(
    account: AdAccount,
    params: {
      since: string;
      until: string;
      campaignExternalId?: string;
      adSetExternalId?: string;
      adExternalId?: string;
    }
  ): Promise<{ ok: boolean; metrics: AdsMetricRow[]; error?: string }>;
  createCampaign(
    account: AdAccount,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }>;
  createAdSet(
    account: AdAccount,
    campaignExternalId?: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }>;
  createAd(
    account: AdAccount,
    adSetExternalId?: string,
    creativeExternalId?: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }>;
  createCreative(
    account: AdAccount,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }>;
  updateCampaign?(
    account: AdAccount,
    externalId: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }>;
  updateAdSet?(
    account: AdAccount,
    externalId: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }>;
  updateAd?(
    account: AdAccount,
    externalId: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }>;
  updateCreative?(
    account: AdAccount,
    externalId: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }>;
  updateCampaignStatus(
    account: AdAccount,
    externalId: string,
    status: string
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }>;
  updateAdSetStatus(
    account: AdAccount,
    externalId: string,
    status: string
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }>;
  updateAdStatus(
    account: AdAccount,
    externalId: string,
    status: string
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }>;
  updateCreativeStatus(
    account: AdAccount,
    externalId: string,
    status: string
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }>;
  createAudienceSegment(
    account: AdAccount,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }>;
  createAudience?(
    account: AdAccount,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }>;
  updateAudience?(
    account: AdAccount,
    externalId: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }>;
  addAudienceUsers?(
    account: AdAccount,
    externalAudienceId: string,
    users: any[]
  ): Promise<{ ok: boolean; message: string; error?: string }>;
  uploadVideo?(
    account: AdAccount,
    video: { buffer?: Uint8Array; path?: string },
    meta?: { filename?: string }
  ): Promise<{ ok: boolean; videoId?: string; error?: string }>;
}

// --------------------------------------------------------------------------
// Shared helpers: metadata, rate-limit backoff, OAuth1 signing
// --------------------------------------------------------------------------

/** Failed connector call: `{ ok: false, message: "<prefix>: <error>", error }` (GNORM N33 dedup). */
function apiFail(prefix: string, error: string): { ok: false; message: string; error: string } {
  return { ok: false, message: `${prefix}: ${error}`, error };
}

/** Failed list call from a caught exception (GNORM N33 dedup). */
function listFail(err: unknown): { ok: false; items: never[]; error: string } {
  const e = err as { message?: string } | null | undefined;
  return { ok: false, items: [], error: e?.message || String(err) };
}

/**
 * Pause execution for the given number of milliseconds.
 *
 * @summary Shared retry/backoff sleep helper.
 * @param ms - Duration to sleep in milliseconds.
 * @returns Resolves after the delay.
 * @example
 * await sleep(1000);
 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Safely parse the JSON metadata stored on an ads account.
 *
 * @summary Ads accounts keep OAuth scopes and network-specific fields in a
 *   JSON metadata column; this helper returns an empty object on failure.
 * @param account - Ads account whose metadata will be parsed.
 * @returns Parsed metadata object.
 * @example
 * const meta = parseAccountMetadata(account);
 */
function parseAccountMetadata(account: AdAccount): Record<string, any> {
  try {
    return JSON.parse(account.metadata || '{}');
  } catch {
    return {};
  }
}

/**
 * Rate-limit metadata extracted from ad network HTTP response headers.
 *
 * @summary Describes how many requests remain, when the limit resets and
 * how long the client should wait before retrying.
 * @example
 * const info: RateLimitInfo = { remaining: 10, resetAt: Date.now() + 60000 };
 */
export interface RateLimitInfo {
  remaining?: number;
  resetAt?: number;
  retryAfterMs?: number;
  limit?: number;
}

/**
 * Extract rate-limit information from common ad network response headers.
 *
 * @summary Reads remaining quota, limit ceiling, reset timestamp and
 *   Retry-After values from a variety of header naming conventions.
 * @param response - Fetch Response whose headers will be inspected.
 * @returns Populated RateLimitInfo object.
 * @example
 * const info = parseRateLimitHeaders(response);
 */
function parseRateLimitHeaders(response: Response): RateLimitInfo {
  const headers = response.headers;
  const info: RateLimitInfo = {};
  const get = (names: string[]) => {
    for (const name of names) {
      const v = headers.get(name);
      if (v != null) return v;
    }
    return null;
  };
  // Try the most common rate-limit header naming variants used by ad networks.
  const remaining = get(['x-rate-limit-remaining', 'x-ratelimit-remaining', 'ratelimit-remaining']);
  if (remaining != null) info.remaining = Number(remaining);
  const limit = get(['x-rate-limit-limit', 'x-ratelimit-limit', 'ratelimit-limit']);
  if (limit != null) info.limit = Number(limit);
  // Reset value may be an absolute Unix timestamp or a relative number of seconds.
  const reset = get(['x-rate-limit-reset', 'x-ratelimit-reset', 'ratelimit-reset', 'x-rate-limit-reset-in-sec']);
  if (reset != null) {
    const sec = Number(reset);
    // Heuristic: values larger than 1e9 are treated as absolute timestamps (ms or s).
    info.resetAt = sec > 1e9 ? sec : Date.now() + sec * 1000;
  }
  const retryAfter = headers.get('retry-after');
  if (retryAfter != null) info.retryAfterMs = Number(retryAfter) * 1000;
  return info;
}

/**
 * Compute the next retry delay respecting rate-limit headers.
 *
 * @summary Prefers server-provided Retry-After or reset timestamps, falling
 *   back to capped exponential backoff.
 * @param retryCount - Zero-based attempt number.
 * @param info - Rate-limit metadata parsed from the last response.
 * @returns Milliseconds to wait before the next attempt.
 * @example
 * const delay = calculateBackoff(2, { retryAfterMs: 5000 });
 */
function calculateBackoff(retryCount: number, info: RateLimitInfo): number {
  // Honor server guidance first, capped at 60 seconds to avoid hanging forever.
  if (info.retryAfterMs && info.retryAfterMs > 0) return Math.min(info.retryAfterMs, 60000);
  if (info.resetAt && info.resetAt > Date.now()) return Math.min(info.resetAt - Date.now(), 60000);
  // Exponential backoff: 1s, 2s, 4s... capped at 30 seconds.
  return Math.min(1000 * 2 ** retryCount, 30000);
}

/**
 * Execute a fetch with automatic retries on rate limits and transient errors.
 *
 * @summary Retries 429/5xx responses using rate-limit-aware exponential backoff
 *   and also retries on network/transport failures.
 * @param url - Request URL.
 * @param options - Fetch init options.
 * @param network - Network key used for logging.
 * @param maxRetries - Maximum number of retry attempts after the first request.
 * @returns Response, parsed body and error details.
 * @example
 * const res = await fetchWithBackoff('https://api.example.com/v1/me', { headers }, 'meta_ads');
 */
async function fetchWithBackoff<T>(
  url: string,
  options: RequestInit,
  network: string,
  maxRetries = 3
): Promise<{ response: Response; body: T | null; error?: any; status: number }> {
  let lastError: any;
  // allow maxRetries attempts after the initial request
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const response = await fetch(url, options);
      if (response.ok) {
        // Successful response: parse JSON body and return immediately.
        const body = (await response.json().catch(() => null)) as T | null;
        return { response, body, status: response.status };
      }
      // Read rate-limit headers and error payload for retry decisions.
      const info = parseRateLimitHeaders(response);
      const errBody = await response.json().catch(() => ({}));
      lastError = { status: response.status, body: errBody, headers: info };
      // Retry on rate limit (429) or server errors; client errors (4xx) are fatal.
      if ((response.status === 429 || (response.status >= 500 && response.status < 600)) && attempt < maxRetries) {
        const delay = calculateBackoff(attempt, info);
        // Log the retry so operators can observe repeated rate limiting.
        logger.warn(`[${network}] rate limit/error ${response.status}, reintentando en ${delay}ms (intento ${attempt + 1})`);
        await sleep(delay);
        continue;
      }
      // Non-retryable HTTP error: surface it to the caller.
      return { response, body: errBody as T | null, error: lastError, status: response.status };
    } catch (err: any) {
      // Network/transport failure: retry with exponential backoff.
      lastError = err;
      if (attempt < maxRetries) {
        const delay = Math.min(1000 * 2 ** attempt, 10000);
        await sleep(delay);
        continue;
      }
      return { response: null as any, body: null, error: lastError, status: 0 };
    }
  }
  return { response: null as any, body: null, error: lastError, status: 0 };
}

// OAuth 1.0a helpers for X Ads API
/**
 * Credentials required to sign X Ads API requests using OAuth 1.0a.
 *
 * @summary Consumer and access token pair used by HMAC-SHA1 signing.
 * @example
 * const creds: OAuth1Credentials = { consumerKey: '...', consumerSecret: '...', accessToken: '...', accessTokenSecret: '...' };
 */
interface OAuth1Credentials {
  consumerKey: string;
  consumerSecret: string;
  accessToken: string;
  accessTokenSecret: string;
}

/**
 * Decrypt and assemble OAuth 1.0a credentials stored on an X Ads account.
 *
 * @summary Reads the access token and encrypted consumer/secret fields from
 *   the account metadata. Returns null if any required value is missing.
 * @param account - Ads account connected to X Ads.
 * @returns OAuth1Credentials or null when incomplete.
 * @example
 * const creds = getXOAuth1Credentials(account);
 */
function getXOAuth1Credentials(account: AdAccount): OAuth1Credentials | null {
  const token = account.access_token;
  if (!token) return null;
  const meta = parseAccountMetadata(account);
  const consumerKey = decryptSecret(meta.consumer_key);
  const consumerSecret = decryptSecret(meta.consumer_secret);
  const accessToken = token;
  const accessTokenSecret = decryptSecret(meta.access_token_secret);
  if (!consumerKey || !consumerSecret || !accessToken || !accessTokenSecret) return null;
  return { consumerKey, consumerSecret, accessToken, accessTokenSecret };
}

/**
 * Percent-encode a string per RFC 3986 for OAuth 1.0a parameter encoding.
 *
 * @summary encodeURIComponent plus escaping of characters required by the OAuth spec.
 * @param s - Raw string to encode.
 * @returns Percent-encoded string.
 * @example
 * const safe = percentEncode('hello world');
 */
function percentEncode(s: string): string {
  return encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/**
 * Build an OAuth 1.0a Authorization header using HMAC-SHA1.
 *
 * @summary Implements the OAuth 1.0a signing process: collect parameters,
 *   sort, create the signature base string, sign with consumer/token secrets.
 * @param method - HTTP method (GET, POST, etc.).
 * @param url - Request URL including query string.
 * @param bodyParams - Form-encoded body parameters to include in the signature.
 * @param creds - OAuth 1.0a credentials.
 * @returns Header object containing the Authorization header.
 * @example
 * const headers = signOAuth1Headers('GET', url, {}, creds);
 */
function signOAuth1Headers(
  method: string,
  url: string,
  bodyParams: Record<string, string>,
  creds: OAuth1Credentials
): Record<string, string> {
  // OAuth 1.0a requires a fresh timestamp and nonce for every request.
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const nonce = randomBytes(16).toString('hex');
  const params: Record<string, string> = {
    oauth_consumer_key: creds.consumerKey,
    oauth_token: creds.accessToken,
    oauth_signature_method: 'HMAC-SHA1',
    oauth_timestamp: timestamp,
    oauth_nonce: nonce,
    oauth_version: '1.0',
  };
  // Include non-oauth body parameters in the signature base string.
  for (const [k, v] of Object.entries(bodyParams)) {
    if (!k.startsWith('oauth_')) params[k] = v;
  }
  // Merge query string parameters into the signature parameter set.
  const urlObj = new URL(url);
  urlObj.searchParams.forEach((v, k) => {
    params[k] = v;
  });
  // Build the parameter string from sorted, percent-encoded key/value pairs.
  const sortedKeys = Object.keys(params).sort();
  const paramString = sortedKeys.map((k) => `${percentEncode(k)}=${percentEncode(params[k])}`).join('&');
  // Concatenate method, base URL and parameter string into the signature base.
  const baseString = `${percentEncode(method.toUpperCase())}&${percentEncode(urlObj.origin + urlObj.pathname)}&${percentEncode(paramString)}`;
  // Sign the base string with the combined consumer and token secrets.
  const signingKey = `${percentEncode(creds.consumerSecret)}&${percentEncode(creds.accessTokenSecret)}`;
  const signature = createHmac('sha1', signingKey).update(baseString).digest('base64');
  const authParams = sortedKeys
    .filter((k) => k.startsWith('oauth_'))
    .map((k) => `${percentEncode(k)}="${percentEncode(params[k])}"`)
    .concat([`oauth_signature="${percentEncode(signature)}"`]);
  return { Authorization: `OAuth ${authParams.join(', ')}` };
}

/**
 * Make an OAuth 1.0a signed request to an X Ads endpoint.
 *
 * @summary Formats form-encoded body parameters, signs the request and
 *   delegates to fetchWithBackoff for retries.
 * @param method - HTTP method.
 * @param url - Request URL.
 * @param creds - OAuth 1.0a credentials.
 * @param body - Optional request body.
 * @returns Response details from the signed request.
 * @example
 * const res = await xSignedFetch('GET', url, creds);
 */
async function xSignedFetch<T>(
  method: string,
  url: string,
  creds: OAuth1Credentials,
  body?: Record<string, any>
): Promise<{ response: Response; body: T | null; error?: any; status: number }> {
  const bodyParams: Record<string, string> = {};
  // OAuth 1.0a body params are only relevant for non-GET requests.
  if (body && method.toUpperCase() !== 'GET') {
    for (const [k, v] of Object.entries(body)) {
      bodyParams[k] = v == null ? '' : String(v);
    }
  }
  const authHeaders = signOAuth1Headers(method, url, bodyParams, creds);
  const options: RequestInit = {
    method,
    headers: {
      ...authHeaders,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
  };
  if (body && method.toUpperCase() !== 'GET') {
    options.body = new URLSearchParams(bodyParams).toString();
  }
  return fetchWithBackoff<T>(url, options, 'x_ads');
}

// OAuth 2.0 helpers for TikTok and Pinterest Ads
/**
 * Exchange an OAuth 2.0 authorization code for access and refresh tokens.
 *
 * @summary Standard authorization_code grant using HTTP Basic auth and
 *   form-encoded body. Used by Pinterest during account connection.
 * @param tokenUrl - OAuth token endpoint.
 * @param clientId - OAuth client id.
 * @param clientSecret - OAuth client secret.
 * @param redirectUri - Registered redirect URI.
 * @param code - Authorization code returned by the provider.
 * @returns Token details or an error description.
 * @example
 * const tokens = await exchangeOAuth2Code(url, id, secret, redirectUri, code);
 */
async function exchangeOAuth2Code(
  tokenUrl: string,
  clientId: string,
  clientSecret: string,
  redirectUri: string,
  code: string
): Promise<{ ok: boolean; accessToken?: string; refreshToken?: string; expiresIn?: number; error?: string; raw?: any }> {
  try {
    const credentials = btoa(`${clientId}:${clientSecret}`);
    const res = await fetchWithBackoff<any>(
      tokenUrl,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Authorization: `Basic ${credentials}`,
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
        }).toString(),
      },
      'oauth2'
    );
    if (res.error || !res.body) {
      return { ok: false, error: JSON.stringify(res.error || res.body) };
    }
    const data = res.body;
    return {
      ok: true,
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresIn: data.expires_in,
      raw: data,
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || String(err) };
  }
}

/**
 * Refresh an OAuth 2.0 access token using a refresh token.
 *
 * @summary Standard refresh_token grant using HTTP Basic auth. Used by
 *   Pinterest to rotate short-lived access tokens.
 * @param tokenUrl - OAuth token endpoint.
 * @param clientId - OAuth client id.
 * @param clientSecret - OAuth client secret.
 * @param refreshToken - Refresh token returned by a previous exchange.
 * @returns New token details or an error description.
 * @example
 * const tokens = await refreshOAuth2Token(url, id, secret, refreshToken);
 */
async function refreshOAuth2Token(
  tokenUrl: string,
  clientId: string,
  clientSecret: string,
  refreshToken: string
): Promise<{ ok: boolean; accessToken?: string; refreshToken?: string; expiresIn?: number; error?: string; raw?: any }> {
  try {
    const credentials = btoa(`${clientId}:${clientSecret}`);
    const res = await fetchWithBackoff<any>(
      tokenUrl,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Authorization: `Basic ${credentials}`,
        },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: refreshToken,
        }).toString(),
      },
      'oauth2'
    );
    if (res.error || !res.body) {
      return { ok: false, error: JSON.stringify(res.error || res.body) };
    }
    const data = res.body;
    return {
      ok: true,
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresIn: data.expires_in,
      raw: data,
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || String(err) };
  }
}

// --------------------------------------------------------------------------
// Base connector
// --------------------------------------------------------------------------

/**
 * Abstract base class for all ads platform connectors.
 *
 * @summary Provides shared helpers (token decryption, JSON fetch, scope stubs)
 *   and default no-op implementations for the AdsConnector interface. Concrete
 *   connectors override the methods supported by their network.
 * @abstract
 * @example
 * class MyConnector extends BaseAdsConnector {
 *   protected readonly network = 'my_network';
 * }
 */
export abstract class BaseAdsConnector implements AdsConnector {
  /**
   * Network key identifying the connector implementation.
   *
   * @summary Used in log messages, error strings and the connectors registry.
   * @example
   * protected readonly network = 'meta_ads';
   */
  protected abstract readonly network: string;

  /**
   * Performs a fetch and parses the JSON response into an AdsApiResponse.
   *
   * @summary Low-level JSON fetch helper used by concrete connectors. Populates
   *   `data` on success or `error` and `status` on failure.
   * @param url - Request URL.
   * @param options - Optional fetch init options.
   * @returns Parsed API response wrapper.
   * @example
   * const res = await this.fetchJson<{ name: string }>(url);
   */
  protected async fetchJson<T>(url: string, options?: RequestInit): Promise<AdsApiResponse<T>> {
    const response = await fetch(url, options);
    const body = await response.json().catch(() => ({}));
    const result: AdsApiResponse<T> = { ...body };

    if (!response.ok) {
      result.error = body.error ?? body;
      result.status = response.status;
    } else {
      result.data = body as T;
    }

    return result;
  }

  /**
   * Decrypts and returns the access token for an ads account.
   *
   * @summary Reads the encrypted access_token field and decrypts it for API calls.
   * @param account - Ads account containing the encrypted token.
   * @returns Decrypted access token or null if missing.
   * @example
   * const token = this.getAccessToken(account);
   */
  protected getAccessToken(account: AdAccount): string | null {
    if (!account.access_token) return null;
    return decryptSecret(account.access_token);
  }

  /**
   * Returns a standardized error response when a create operation is not allowed
   * due to missing scopes.
   *
   * @summary Scope enforcement helper for creation operations.
   * @param operation - Human-readable operation name.
   * @param requiredScopes - Scopes required to perform the operation.
   * @returns Failure result with a descriptive message.
   * @example
   * return this.stubCreate('campaign', ['ads_management']);
   */
  protected stubCreate(
    operation: string,
    requiredScopes: string[]
  ): { ok: false; message: string; externalId?: string; error?: string } {
    return {
      ok: false,
      message: `La creación de ${operation} en ${this.network} requiere permisos adicionales: ${requiredScopes.join(', ')}.`,
      externalId: undefined,
    };
  }

  /**
   * Verifies that the connector can authenticate against configured network.
   *
   * @summary Default no-op implementation; concrete connectors override this method.
   * @param account - Ads account to test.
   * @returns Object indicating whether the connection succeeded and a message or error.
   * @example
   * const result = await connector.testConnection(account);
   */
  async testConnection(account: AdAccount): Promise<{ ok: boolean; message?: string; error?: string }> {
    return { ok: false, error: `testConnection no implementado para ${this.network}` };
  }

  /**
   * Lists campaigns from the configured network ad account.
   *
   * @summary Default no-op implementation; concrete connectors override this method.
   * @param account - Ads account whose campaigns will be listed.
   * @returns Object indicating success, the campaign items, and an optional error.
   * @example
   * const { items } = await connector.listCampaigns(account);
   */
  async listCampaigns(account: AdAccount): Promise<{ ok: boolean; items: any[]; error?: string }> {
    return { ok: false, items: [], error: `listCampaigns no implementado para ${this.network}` };
  }

  /**
   * Lists ad sets (or equivalent entities) from the configured network ad account.
   *
   * @summary Default no-op implementation; concrete connectors override this method.
   * @param account - Ads account whose ad sets will be listed.
   * @param campaignExternalId - Optional campaign external ID to filter ad sets.
   * @returns Object indicating success, the ad set items, and an optional error.
   * @example
   * const { items } = await connector.listAdSets(account, 'campaign-id');
   */
  async listAdSets(
    account: AdAccount,
    campaignExternalId?: string
  ): Promise<{ ok: boolean; items: any[]; error?: string }> {
    return { ok: false, items: [], error: `listAdSets no implementado para ${this.network}` };
  }

  /**
   * Lists ads from the configured network ad account.
   *
   * @summary Default no-op implementation; concrete connectors override this method.
   * @param account - Ads account whose ads will be listed.
   * @param adSetExternalId - Optional ad set external ID to filter ads.
   * @returns Object indicating success, the ad items, and an optional error.
   * @example
   * const { items } = await connector.listAds(account, 'adset-id');
   */
  async listAds(account: AdAccount, adSetExternalId?: string): Promise<{ ok: boolean; items: any[]; error?: string }> {
    return { ok: false, items: [], error: `listAds no implementado para ${this.network}` };
  }

  /**
   * Lists creatives from the configured network ad account.
   *
   * @summary Default no-op implementation; concrete connectors override this method.
   * @param account - Ads account whose creatives will be listed.
   * @returns Object indicating success, the creative items, and an optional error.
   * @example
   * const { items } = await connector.listCreatives(account);
   */
  async listCreatives(account: AdAccount): Promise<{ ok: boolean; items: any[]; error?: string }> {
    return { ok: false, items: [], error: `listCreatives no implementado para ${this.network}` };
  }

  /**
   * Lists audiences from the configured network ad account.
   *
   * @summary Default no-op implementation; concrete connectors override this method.
   * @param account - Ads account whose audiences will be listed.
   * @returns Object indicating success, the audience items, and an optional error.
   * @example
   * const { items } = await connector.listAudiences(account);
   */
  async listAudiences(account: AdAccount): Promise<{ ok: boolean; items: any[]; error?: string }> {
    return { ok: false, items: [], error: `listAudiences no implementado para ${this.network}` };
  }

  /**
   * Fetches performance metrics from configured network for the requested date range and filters.
   *
   * @summary Default no-op implementation; concrete connectors override this method.
   * @param account - Ads account to fetch metrics from.
   * @param params - Date range and optional entity filters.
   * @returns Object indicating success, the metric rows, and an optional error.
   * @example
   * const { metrics } = await connector.getMetrics(account, { since: '2024-01-01', until: '2024-01-31' });
   */
  async getMetrics(
    account: AdAccount,
    params: {
      since: string;
      until: string;
      campaignExternalId?: string;
      adSetExternalId?: string;
      adExternalId?: string;
    }
  ): Promise<{ ok: boolean; metrics: AdsMetricRow[]; error?: string }> {
    return { ok: false, metrics: [], error: `getMetrics no implementado para ${this.network}` };
  }

  /**
   * Creates a campaign in the configured network ad account.
   *
   * @summary Default no-op implementation; concrete connectors override this method.
   * @param account - Ads account where the campaign will be created.
   * @param payload - Optional campaign creation payload.
   * @returns Object indicating success, a message, the new external ID, and an optional error.
   * @example
   * const result = await connector.createCampaign(account, { name: 'Launch' });
   */
  async createCampaign(
    account: AdAccount,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return { ok: false, message: `createCampaign no implementado para ${this.network}`, externalId: undefined };
  }

  /**
   * Creates an ad set (or equivalent entity) in the configured network ad account.
   *
   * @summary Default no-op implementation; concrete connectors override this method.
   * @param account - Ads account where the ad set will be created.
   * @param campaignExternalId - Optional parent campaign external ID.
   * @param payload - Optional ad set creation payload.
   * @returns Object indicating success, a message, the new external ID, and an optional error.
   * @example
   * const result = await connector.createAdSet(account, 'campaign-id', { name: 'Retargeting' });
   */
  async createAdSet(
    account: AdAccount,
    campaignExternalId?: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return { ok: false, message: `createAdSet no implementado para ${this.network}`, externalId: undefined };
  }

  /**
   * Creates an ad in the configured network ad account.
   *
   * @summary Default no-op implementation; concrete connectors override this method.
   * @param account - Ads account where the ad will be created.
   * @param adSetExternalId - Optional parent ad set external ID.
   * @param creativeExternalId - Optional creative external ID to associate.
   * @param payload - Optional ad creation payload.
   * @returns Object indicating success, a message, the new external ID, and an optional error.
   * @example
   * const result = await connector.createAd(account, 'adset-id', 'creative-id');
   */
  async createAd(
    account: AdAccount,
    adSetExternalId?: string,
    creativeExternalId?: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return { ok: false, message: `createAd no implementado para ${this.network}`, externalId: undefined };
  }

  /**
   * Creates a creative in the configured network ad account.
   *
   * @summary Default no-op implementation; concrete connectors override this method.
   * @param account - Ads account where the creative will be created.
   * @param payload - Optional creative creation payload.
   * @returns Object indicating success, a message, the new external ID, and an optional error.
   * @example
   * const result = await connector.createCreative(account, { name: 'Hero Image' });
   */
  async createCreative(
    account: AdAccount,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return { ok: false, message: `createCreative no implementado para ${this.network}`, externalId: undefined };
  }

  /**
   * Updates an existing campaign in the configured network ad account.
   *
   * @summary Default no-op implementation; concrete connectors override this method.
   * @param account - Ads account that owns the campaign.
   * @param externalId - External identifier of the campaign to update.
   * @param payload - Optional update payload.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   * @example
   * const result = await connector.updateCampaign(account, 'campaign-id', { status: 'ACTIVE' });
   */
  async updateCampaign(
    account: AdAccount,
    _externalId: string,
    _payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return { ok: false, message: `updateCampaign no implementado para ${this.network}`, externalId: undefined };
  }

  /**
   * Updates an existing ad set (or equivalent entity) in the configured network ad account.
   *
   * @summary Default no-op implementation; concrete connectors override this method.
   * @param account - Ads account that owns the ad set.
   * @param externalId - External identifier of the ad set to update.
   * @param payload - Optional update payload.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   * @example
   * const result = await connector.updateAdSet(account, 'adset-id', { bid_amount: 1.5 });
   */
  async updateAdSet(
    account: AdAccount,
    _externalId: string,
    _payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return { ok: false, message: `updateAdSet no implementado para ${this.network}`, externalId: undefined };
  }

  /**
   * Updates an existing ad in the configured network ad account.
   *
   * @summary Default no-op implementation; concrete connectors override this method.
   * @param account - Ads account that owns the ad.
   * @param externalId - External identifier of the ad to update.
   * @param payload - Optional update payload.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   * @example
   * const result = await connector.updateAd(account, 'ad-id', { status: 'PAUSED' });
   */
  async updateAd(
    account: AdAccount,
    _externalId: string,
    _payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return { ok: false, message: `updateAd no implementado para ${this.network}`, externalId: undefined };
  }

  /**
   * Updates an existing creative in the configured network ad account.
   *
   * @summary Default no-op implementation; concrete connectors override this method.
   * @param account - Ads account that owns the creative.
   * @param externalId - External identifier of the creative to update.
   * @param payload - Optional update payload.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   * @example
   * const result = await connector.updateCreative(account, 'creative-id', { name: 'New Name' });
   */
  async updateCreative(
    account: AdAccount,
    _externalId: string,
    _payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return { ok: false, message: `updateCreative no implementado para ${this.network}`, externalId: undefined };
  }

  /**
   * Updates the status of an existing campaign in the configured network ad account.
   *
   * @summary Default no-op implementation; concrete connectors override this method.
   * @param account - Ads account that owns the campaign.
   * @param externalId - External identifier of the campaign to update.
   * @param status - Target status for the campaign.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   * @example
   * const result = await connector.updateCampaignStatus(account, 'campaign-id', 'ACTIVE');
   */
  async updateCampaignStatus(
    account: AdAccount,
    _externalId: string,
    _status: string
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return { ok: false, message: `updateCampaignStatus no implementado para ${this.network}`, externalId: undefined };
  }

  /**
   * Updates the status of an existing ad set (or equivalent entity) in the configured network ad account.
   *
   * @summary Default no-op implementation; concrete connectors override this method.
   * @param account - Ads account that owns the ad set.
   * @param externalId - External identifier of the ad set to update.
   * @param status - Target status for the ad set.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   * @example
   * const result = await connector.updateAdSetStatus(account, 'adset-id', 'PAUSED');
   */
  async updateAdSetStatus(
    account: AdAccount,
    _externalId: string,
    _status: string
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return { ok: false, message: `updateAdSetStatus no implementado para ${this.network}`, externalId: undefined };
  }

  /**
   * Updates the status of an existing ad in the configured network ad account.
   *
   * @summary Default no-op implementation; concrete connectors override this method.
   * @param account - Ads account that owns the ad.
   * @param externalId - External identifier of the ad to update.
   * @param status - Target status for the ad.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   * @example
   * const result = await connector.updateAdStatus(account, 'ad-id', 'ARCHIVED');
   */
  async updateAdStatus(
    account: AdAccount,
    _externalId: string,
    _status: string
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return { ok: false, message: `updateAdStatus no implementado para ${this.network}`, externalId: undefined };
  }

  /**
   * Updates the status of an existing creative in the configured network ad account.
   *
   * @summary Default no-op implementation; concrete connectors override this method.
   * @param account - Ads account that owns the creative.
   * @param externalId - External identifier of the creative to update.
   * @param status - Target status for the creative.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   * @example
   * const result = await connector.updateCreativeStatus(account, 'creative-id', 'ACTIVE');
   */
  async updateCreativeStatus(
    account: AdAccount,
    _externalId: string,
    _status: string
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return { ok: false, message: `updateCreativeStatus no implementado para ${this.network}`, externalId: undefined };
  }

  /**
   * Creates an audience in the configured network ad account.
   *
   * @summary Default no-op implementation; concrete connectors override this method.
   * @param account - Ads account where the audience will be created.
   * @param payload - Optional audience creation payload.
   * @returns Object indicating success, a message, the new external ID, and an optional error.
   * @example
   * const result = await connector.createAudience(account, { name: 'Lookalike' });
   */
  async createAudience(
    account: AdAccount,
    _payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return { ok: false, message: `createAudience no implementado para ${this.network}`, externalId: undefined };
  }

  /**
   * Creates an audience segment in the configured network ad account.
   *
   * @summary Default no-op implementation; concrete connectors override this method.
   * @param account - Ads account where the audience segment will be created.
   * @param payload - Optional audience segment creation payload.
   * @returns Object indicating success, a message, the new external ID, and an optional error.
   * @example
   * const result = await connector.createAudienceSegment(account, { name: 'Segment A' });
   */
  async createAudienceSegment(
    account: AdAccount,
    _payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return { ok: false, message: `createAudienceSegment no implementado para ${this.network}`, externalId: undefined };
  }

  /**
   * Updates an existing audience in the configured network ad account.
   *
   * @summary Default no-op implementation; concrete connectors override this method.
   * @param account - Ads account that owns the audience.
   * @param externalId - External identifier of the audience to update.
   * @param payload - Optional update payload.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   * @example
   * const result = await connector.updateAudience(account, 'audience-id', { name: 'Updated' });
   */
  async updateAudience(
    account: AdAccount,
    _externalId: string,
    _payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return { ok: false, message: `updateAudience no implementado para ${this.network}`, externalId: undefined };
  }

  /**
   * Adds users to an existing audience in the configured network ad account.
   *
   * @summary Default no-op implementation; concrete connectors override this method.
   * @param account - Ads account that owns the audience.
   * @param externalAudienceId - External identifier of the audience to update.
   * @param users - List of users to add to the audience.
   * @returns Object indicating success, a message, and an optional error.
   * @example
   * const result = await connector.addAudienceUsers(account, 'audience-id', users);
   */
  async addAudienceUsers(
    account: AdAccount,
    _externalAudienceId: string,
    _users: any[]
  ): Promise<{ ok: boolean; message: string; error?: string }> {
    return { ok: false, message: `addAudienceUsers no implementado para ${this.network}`, error: undefined };
  }
}

/**
 * Connector for Meta (Facebook/Instagram) Ads via the Graph API.
 *
 * @summary Uses OAuth 2.0 access tokens against Graph API v18.0. Supports
 *   campaigns, ad sets, ads, creatives, audiences and insights metrics.
 * @example
 * const connector = new MetaAdsConnector();
 * const campaigns = await connector.listCampaigns(account);
 */
export class MetaAdsConnector extends BaseAdsConnector {
  protected readonly network = 'meta_ads';
  private readonly baseUrl = 'https://graph.facebook.com/v18.0';

  private actAccountId(account: AdAccount): string {
    // Meta Graph API expects account ids prefixed with 'act_'.
    return account.ad_account_id.startsWith('act_') ? account.ad_account_id : `act_${account.ad_account_id}`;
  }

  private authUrl(account: AdAccount, path: string, extra = ''): string | null {
    const token = this.getAccessToken(account);
    if (!token) return null;
    const actId = this.actAccountId(account);
    return `${this.baseUrl}/${actId}${path}?access_token=${encodeURIComponent(token)}${extra}`;
  }

  /**
   * Verifies that the connector can authenticate against Meta Ads.
   * @param account - Ads account to test.
   * @returns Object indicating whether the connection succeeded and a message or error.
   */
  async testConnection(account: AdAccount): Promise<{ ok: boolean; message?: string; error?: string }> {
    try {
      const token = this.getAccessToken(account);
      if (!token) return { ok: false, error: 'Token de acceso no disponible' };

      const actId = this.actAccountId(account);
      const url = `${this.baseUrl}/${actId}?access_token=${encodeURIComponent(token)}&fields=name`;
      const res = await this.fetchJson<{ name?: string; id?: string }>(url);
      if (res.error) return { ok: false, error: JSON.stringify(res.error) };
      return { ok: true, message: `Conectado a Meta Ads: ${res.data?.name || actId}` };
    } catch (err: any) {
      return { ok: false, error: err?.message || String(err) };
    }
  }

  /**
   * Lists campaigns from the Meta Ads ad account.
   * @param account - Ads account whose campaigns will be listed.
   * @returns Object indicating success, the campaign items, and an optional error.
   */
  async listCampaigns(account: AdAccount): Promise<{ ok: boolean; items: any[]; error?: string }> {
    try {
      const fields = 'id,name,status,objective,daily_budget,lifetime_budget,start_time,stop_time,bid_strategy';
      // Request up to 1000 campaigns in a single page.
      const url = this.authUrl(account, '/campaigns', `&fields=${encodeURIComponent(fields)}&limit=1000`);
      if (!url) return { ok: false, items: [], error: 'Token de acceso no disponible' };

      const res = await this.fetchJson<{ data?: any[] }>(url);
      if (res.error) return { ok: false, items: [], error: JSON.stringify(res.error) };
      return { ok: true, items: res.data?.data ?? [] };
    } catch (err: any) {
      return listFail(err);
    }
  }

  /**
   * Lists ad sets (or equivalent entities) from the Meta Ads ad account.
   * @param account - Ads account whose ad sets will be listed.
   * @param campaignExternalId - Optional campaign external ID to filter ad sets.
   * @returns Object indicating success, the ad set items, and an optional error.
   */
  async listAdSets(
    account: AdAccount,
    campaignExternalId?: string
  ): Promise<{ ok: boolean; items: any[]; error?: string }> {
    try {
      const fields = 'id,name,status,campaign_id,daily_budget,lifetime_budget,bid_amount,targeting,billing_event';
      let extra = `&fields=${encodeURIComponent(fields)}&effective_status=ACTIVE,PAUSED&limit=1000`;
      if (campaignExternalId) {
        extra += `&filtering=${encodeURIComponent(
          JSON.stringify([{ field: 'campaign_id', operator: 'EQUAL', value: campaignExternalId }])
        )}`;
      }
      const url = this.authUrl(account, '/adsets', extra);
      if (!url) return { ok: false, items: [], error: 'Token de acceso no disponible' };

      const res = await this.fetchJson<{ data?: any[] }>(url);
      if (res.error) return { ok: false, items: [], error: JSON.stringify(res.error) };
      return { ok: true, items: res.data?.data ?? [] };
    } catch (err: any) {
      return listFail(err);
    }
  }

  /**
   * Lists ads from the Meta Ads ad account.
   * @param account - Ads account whose ads will be listed.
   * @param adSetExternalId - Optional ad set external ID to filter ads.
   * @returns Object indicating success, the ad items, and an optional error.
   */
  async listAds(account: AdAccount, adSetExternalId?: string): Promise<{ ok: boolean; items: any[]; error?: string }> {
    try {
      const fields = 'id,name,status,creative{id,name,object_story_spec{photo_data,video_data,link_data}}';
      let extra = `&fields=${encodeURIComponent(fields)}&limit=1000`;
      if (adSetExternalId) {
        extra += `&filtering=${encodeURIComponent(
          JSON.stringify([{ field: 'adset_id', operator: 'EQUAL', value: adSetExternalId }])
        )}`;
      }
      const url = this.authUrl(account, '/ads', extra);
      if (!url) return { ok: false, items: [], error: 'Token de acceso no disponible' };

      const res = await this.fetchJson<{ data?: any[] }>(url);
      if (res.error) return { ok: false, items: [], error: JSON.stringify(res.error) };
      return { ok: true, items: res.data?.data ?? [] };
    } catch (err: any) {
      return listFail(err);
    }
  }

  /**
   * Lists creatives from the Meta Ads ad account.
   * @param account - Ads account whose creatives will be listed.
   * @returns Object indicating success, the creative items, and an optional error.
   */
  async listCreatives(account: AdAccount): Promise<{ ok: boolean; items: any[]; error?: string }> {
    try {
      const fields = 'id,name,object_story_spec{photo_data,video_data,link_data,caption,message}';
      const url = this.authUrl(account, '/adcreatives', `&fields=${encodeURIComponent(fields)}&limit=1000`);
      if (!url) return { ok: false, items: [], error: 'Token de acceso no disponible' };

      const res = await this.fetchJson<{ data?: any[] }>(url);
      if (res.error) return { ok: false, items: [], error: JSON.stringify(res.error) };
      return { ok: true, items: res.data?.data ?? [] };
    } catch (err: any) {
      return listFail(err);
    }
  }

  /**
   * Lists audiences from the Meta Ads ad account.
   * @param account - Ads account whose audiences will be listed.
   * @returns Object indicating success, the audience items, and an optional error.
   */
  async listAudiences(account: AdAccount): Promise<{ ok: boolean; items: any[]; error?: string }> {
    try {
      const fields = 'id,name,approximate_count,delivery_status,operation_status';
      const url = this.authUrl(account, '/customaudiences', `&fields=${encodeURIComponent(fields)}&limit=1000`);
      if (!url) return { ok: false, items: [], error: 'Token de acceso no disponible' };

      const res = await this.fetchJson<{ data?: any[] }>(url);
      if (res.error) return { ok: false, items: [], error: JSON.stringify(res.error) };
      return { ok: true, items: res.data?.data ?? [] };
    } catch (err: any) {
      return listFail(err);
    }
  }

  /**
   * Fetches performance metrics from Meta Ads for the requested date range and filters.
   * @param account - Ads account to fetch metrics from.
   * @param params - Date range and optional entity filters.
   * @returns Object indicating success, the metric rows, and an optional error.
   */
  async getMetrics(
    account: AdAccount,
    params: {
      since: string;
      until: string;
      campaignExternalId?: string;
      adSetExternalId?: string;
      adExternalId?: string;
    }
  ): Promise<{ ok: boolean; metrics: AdsMetricRow[]; error?: string }> {
    try {
      const token = this.getAccessToken(account);
      if (!token) return { ok: false, metrics: [], error: 'Token de acceso no disponible' };

      const actId = this.actAccountId(account);
      const fields =
        'impressions,clicks,spend,actions,reach,frequency,ctr,cpc,cpm,campaign_id,adset_id,ad_id';
      const timeRange = encodeURIComponent(JSON.stringify({ since: params.since, until: params.until }));
      let url = `${this.baseUrl}/${actId}/insights?time_range=${timeRange}&fields=${encodeURIComponent(
        fields
      )}&level=ad&access_token=${encodeURIComponent(token)}&limit=1000`;

      if (params.campaignExternalId) {
        url += `&filtering=${encodeURIComponent(
          JSON.stringify([{ field: 'campaign.id', operator: 'EQUAL', value: params.campaignExternalId }])
        )}`;
      }
      if (params.adSetExternalId) {
        url += `&filtering=${encodeURIComponent(
          JSON.stringify([{ field: 'adset.id', operator: 'EQUAL', value: params.adSetExternalId }])
        )}`;
      }
      if (params.adExternalId) {
        url += `&filtering=${encodeURIComponent(
          JSON.stringify([{ field: 'ad.id', operator: 'EQUAL', value: params.adExternalId }])
        )}`;
      }

      const res = await this.fetchJson<{ data?: any[] }>(url);
      if (res.error) return { ok: false, metrics: [], error: JSON.stringify(res.error) };

      const metrics: AdsMetricRow[] = (res.data?.data ?? []).map((row: any) => {
        const actions = Array.isArray(row.actions) ? row.actions : [];
        const findAction = (type: string) =>
          Number(actions.find((a: any) => a.action_type === type)?.value || 0);

        return {
          date: row.date_start || params.since,
          network: this.network,
          impressions: Number(row.impressions || 0),
          clicks: Number(row.clicks || 0),
          spend: Number(row.spend || 0),
          conversions: findAction('offsite_conversion') + findAction('purchase') + findAction('lead'),
          ctr: row.ctr != null ? Number(row.ctr) : null,
          cpc: row.cpc != null ? Number(row.cpc) : null,
          cpm: row.cpm != null ? Number(row.cpm) : null,
          reach: row.reach != null ? Number(row.reach) : null,
          frequency: row.frequency != null ? Number(row.frequency) : null,
          video_views: findAction('video_view'),
          engagement: findAction('post_engagement'),
          raw: row,
        };
      });

      return { ok: true, metrics };
    } catch (err: any) {
      return { ok: false, metrics: [], error: err?.message || String(err) };
    }
  }

  /**
   * Map generic objective labels to Meta-specific objective values.
   *
   * @summary Normalizes user-provided objectives to Graph API campaign objectives.
   * @param objective - Generic objective string.
   * @returns Meta objective value.
   * @example
   * const objective = this.mapObjective('AWARENESS');
   */
  private mapObjective(objective?: string): string {
    const map: Record<string, string> = {
      AWARENESS: 'BRAND_AWARENESS',
      TRAFFIC: 'LINK_CLICKS',
      ENGAGEMENT: 'POST_ENGAGEMENT',
      LEADS: 'LEAD_GENERATION',
      SALES: 'SALES',
      APP_INSTALLS: 'APP_INSTALLS',
    };
    return map[String(objective || '').toUpperCase()] || 'BRAND_AWARENESS';
  }

  /**
   * Convert a payload object into URL-encoded form data for Graph API POSTs.
   *
   * @summary Skips null/undefined values and JSON-encodes nested objects.
   * @param payload - Plain object payload.
   * @returns URLSearchParams ready for application/x-www-form-urlencoded.
   * @example
   * const body = this.buildPostBody({ name: 'Campaign', targeting: {...} });
   */
  private buildPostBody(payload: Record<string, unknown> = {}): URLSearchParams {
    const body = new URLSearchParams();
    for (const [key, value] of Object.entries(payload)) {
      if (value === undefined || value === null) continue;
      if (typeof value === 'object') {
        body.append(key, JSON.stringify(value));
      } else {
        body.append(key, String(value));
      }
    }
    return body;
  }

  /**
   * POST to a path under the Meta ad account, enforcing required OAuth scopes.
   *
   * @summary Validates scopes, attaches the access token and delegates to
   *   fetchWithBackoff for transport-level retries.
   * @param account - Ads account owning the resource.
   * @param path - API sub-path (e.g. '/campaigns').
   * @param payload - Form fields for the POST body.
   * @param requiredScopes - Scopes required to perform the write operation.
   * @returns Operation result with parsed data or error.
   * @example
   * const res = await this.post<{ id: string }>(account, '/campaigns', payload, ['ads_management']);
   */
  private async post<T>(
    account: AdAccount,
    path: string,
    payload: Record<string, unknown>,
    requiredScopes: string[]
  ): Promise<{ ok: boolean; data?: T; error?: string }> {
    const scopeCheck = validateAdsScopes(account, requiredScopes);
    if (!scopeCheck.ok) return { ok: false, error: scopeCheck.error };

    const token = this.getAccessToken(account);
    if (!token) return { ok: false, error: 'Token de acceso no disponible' };

    try {
      const actId = this.actAccountId(account);
      const url = `${this.baseUrl}/${actId}${path}`;
      const body = this.buildPostBody({ ...payload, access_token: token });
      const res = await fetchWithBackoff<T>(url, { method: 'POST', body }, this.network);
      if (res.error) {
        const msg = typeof res.error === 'object' ? JSON.stringify(res.error) : String(res.error);
        return { ok: false, error: msg };
      }
      return { ok: true, data: res.body ?? undefined };
    } catch (err: any) {
      return { ok: false, error: err?.message || String(err) };
    }
  }

  /**
   * POST to a resource-level endpoint by external id, enforcing required scopes.
   *
   * @summary Used for updates where the object id is part of the URL path.
   * @param account - Ads account owning the resource.
   * @param externalId - Object external id.
   * @param payload - Form fields for the POST body.
   * @param requiredScopes - Scopes required to perform the write operation.
   * @returns Operation result with parsed data or error.
   * @example
   * const res = await this.postById<{ success: boolean }>(account, 'campaign-id', payload, ['ads_management']);
   */
  private async postById<T>(
    account: AdAccount,
    externalId: string,
    payload: Record<string, unknown>,
    requiredScopes: string[]
  ): Promise<{ ok: boolean; data?: T; error?: string }> {
    const scopeCheck = validateAdsScopes(account, requiredScopes);
    if (!scopeCheck.ok) return { ok: false, error: scopeCheck.error };

    const token = this.getAccessToken(account);
    if (!token) return { ok: false, error: 'Token de acceso no disponible' };

    try {
      const url = `${this.baseUrl}/${externalId}`;
      const body = this.buildPostBody({ ...payload, access_token: token });
      const res = await fetchWithBackoff<T>(url, { method: 'POST', body }, this.network);
      if (res.error) {
        const msg = typeof res.error === 'object' ? JSON.stringify(res.error) : String(res.error);
        return { ok: false, error: msg };
      }
      return { ok: true, data: res.body ?? undefined };
    } catch (err: any) {
      return { ok: false, error: err?.message || String(err) };
    }
  }

  /**
   * Creates a campaign in the Meta Ads ad account.
   * @param account - Ads account where the campaign will be created.
   * @param payload - Optional campaign creation payload.
   * @returns Object indicating success, a message, the new external ID, and an optional error.
   */
  async createCampaign(
    account: AdAccount,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    const res = await this.post<{ id?: string }>(account, '/campaigns', {
      name: payload?.name ?? 'Campaña sin nombre',
      objective: this.mapObjective(String(payload?.objective || '')),
      status: payload?.status ?? 'PAUSED',
      special_ad_categories: JSON.stringify(payload?.special_ad_categories ?? []),
      daily_budget: payload?.daily_budget,
      lifetime_budget: payload?.lifetime_budget,
      bid_strategy: payload?.bid_strategy,
      start_time: payload?.start_time,
      stop_time: payload?.stop_time,
    }, ['ads_management', 'ads_read']);
    if (!res.ok) return { ok: false, message: `No se pudo crear la campaña en Meta: ${res.error}`, error: res.error };
    const externalId = res.data?.id;
    if (!externalId) return { ok: false, message: 'Meta no devolvió ID de campaña', error: 'No campaign id' };
    return { ok: true, externalId, message: `Campaña creada en Meta con ID ${externalId}` };
  }

  /**
   * Creates an ad set (or equivalent entity) in the Meta Ads ad account.
   * @param account - Ads account where the ad set will be created.
   * @param campaignExternalId - Optional parent campaign external ID.
   * @param payload - Optional ad set creation payload.
   * @returns Object indicating success, a message, the new external ID, and an optional error.
   */
  async createAdSet(
    account: AdAccount,
    campaignExternalId?: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    const res = await this.post<{ id?: string }>(account, '/adsets', {
      name: payload?.name ?? 'Ad Set sin nombre',
      campaign_id: campaignExternalId ?? payload?.campaign_id,
      status: payload?.status ?? 'PAUSED',
      daily_budget: payload?.daily_budget,
      lifetime_budget: payload?.lifetime_budget,
      bid_amount: payload?.bid_amount,
      billing_event: payload?.billing_event ?? 'IMPRESSIONS',
      optimization_goal: payload?.optimization_goal ?? 'REACH',
      targeting: payload?.targeting,
      publisher_platforms: payload?.publisher_platforms,
      facebook_positions: payload?.facebook_positions,
      instagram_positions: payload?.instagram_positions,
      messenger_positions: payload?.messenger_positions,
      audience_network_positions: payload?.audience_network_positions,
      device_platforms: payload?.device_platforms,
      start_time: payload?.start_time,
      end_time: payload?.end_time,
    }, ['ads_management', 'ads_read']);
    if (!res.ok) return { ok: false, message: `No se pudo crear el ad set en Meta: ${res.error}`, error: res.error };
    const externalId = res.data?.id;
    if (!externalId) return { ok: false, message: 'Meta no devolvió ID de ad set', error: 'No adset id' };
    return { ok: true, externalId, message: `Ad Set creado en Meta con ID ${externalId}` };
  }

  /**
   * Creates an ad in the Meta Ads ad account.
   * @param account - Ads account where the ad will be created.
   * @param adSetExternalId - Optional parent ad set external ID.
   * @param creativeExternalId - Optional creative external ID to associate.
   * @param payload - Optional ad creation payload.
   * @returns Object indicating success, a message, the new external ID, and an optional error.
   */
  async createAd(
    account: AdAccount,
    adSetExternalId?: string,
    creativeExternalId?: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    const res = await this.post<{ id?: string }>(account, '/ads', {
      name: payload?.name ?? 'Ad sin nombre',
      adset_id: adSetExternalId ?? payload?.adset_id,
      creative_id: creativeExternalId ?? payload?.creative_id,
      status: payload?.status ?? 'PAUSED',
      tracking_specs: payload?.tracking_specs,
    }, ['ads_management', 'ads_read']);
    if (!res.ok) return { ok: false, message: `No se pudo crear el ad en Meta: ${res.error}`, error: res.error };
    const externalId = res.data?.id;
    if (!externalId) return { ok: false, message: 'Meta no devolvió ID de ad', error: 'No ad id' };
    return { ok: true, externalId, message: `Ad creado en Meta con ID ${externalId}` };
  }

  /**
   * Creates a creative in the Meta Ads ad account.
   * @param account - Ads account where the creative will be created.
   * @param payload - Optional creative creation payload.
   * @returns Object indicating success, a message, the new external ID, and an optional error.
   */
  async createCreative(
    account: AdAccount,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    const res = await this.post<{ id?: string; creative_id?: string }>(account, '/adcreatives', {
      name: payload?.name ?? 'Creativo sin nombre',
      object_story_spec: payload?.object_story_spec,
      object_story_id: payload?.object_story_id,
      asset_spec: payload?.asset_spec,
      degrees_of_freedom_spec: payload?.degrees_of_freedom_spec,
    }, ['ads_management', 'ads_read']);
    if (!res.ok) return { ok: false, message: `No se pudo crear el creativo en Meta: ${res.error}`, error: res.error };
    const externalId = res.data?.id ?? res.data?.creative_id;
    if (!externalId) return { ok: false, message: 'Meta no devolvió ID de creativo', error: 'No creative id' };
    return { ok: true, externalId, message: `Creativo creado en Meta con ID ${externalId}` };
  }

  /**
   * Updates an existing campaign in the Meta Ads ad account.
   * @param account - Ads account that owns the campaign.
   * @param externalId - External identifier of the campaign to update.
   * @param payload - Optional update payload.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateCampaign(
    account: AdAccount,
    externalId: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    const res = await this.postById<{ success?: boolean }>(account, externalId, {
      name: payload?.name,
      objective: payload?.objective ? this.mapObjective(String(payload.objective)) : undefined,
      status: payload?.status,
      daily_budget: payload?.daily_budget,
      lifetime_budget: payload?.lifetime_budget,
      bid_strategy: payload?.bid_strategy,
      start_time: payload?.start_time,
      stop_time: payload?.stop_time,
    }, ['ads_management']);
    if (!res.ok) return { ok: false, message: `No se pudo actualizar la campaña en Meta: ${res.error}`, error: res.error, externalId };
    const statusLabel = payload?.status ? String(payload.status) : '';
    return { ok: true, externalId, message: `Campaña ${externalId} actualizada${statusLabel ? ` a ${statusLabel}` : ''}` };
  }

  /**
   * Updates an existing ad set (or equivalent entity) in the Meta Ads ad account.
   * @param account - Ads account that owns the ad set.
   * @param externalId - External identifier of the ad set to update.
   * @param payload - Optional update payload.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateAdSet(
    account: AdAccount,
    externalId: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    const res = await this.postById<{ success?: boolean }>(account, externalId, {
      name: payload?.name,
      status: payload?.status,
      daily_budget: payload?.daily_budget,
      lifetime_budget: payload?.lifetime_budget,
      bid_amount: payload?.bid_amount,
      optimization_goal: payload?.optimization_goal,
      targeting: payload?.targeting,
    }, ['ads_management']);
    if (!res.ok) return { ok: false, message: `No se pudo actualizar el ad set en Meta: ${res.error}`, error: res.error, externalId };
    return { ok: true, externalId, message: `Ad Set ${externalId} actualizado` };
  }

  /**
   * Updates an existing ad in the Meta Ads ad account.
   * @param account - Ads account that owns the ad.
   * @param externalId - External identifier of the ad to update.
   * @param payload - Optional update payload.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateAd(
    account: AdAccount,
    externalId: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    const res = await this.postById<{ success?: boolean }>(account, externalId, {
      name: payload?.name,
      status: payload?.status,
      adset_id: payload?.adset_id,
      creative_id: payload?.creative_id,
      tracking_specs: payload?.tracking_specs,
    }, ['ads_management']);
    if (!res.ok) return { ok: false, message: `No se pudo actualizar el ad en Meta: ${res.error}`, error: res.error, externalId };
    return { ok: true, externalId, message: `Ad ${externalId} actualizado` };
  }

  /**
   * Updates an existing creative in the Meta Ads ad account.
   * @param account - Ads account that owns the creative.
   * @param externalId - External identifier of the creative to update.
   * @param payload - Optional update payload.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateCreative(
    account: AdAccount,
    externalId: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    const res = await this.postById<{ success?: boolean }>(account, externalId, {
      name: payload?.name,
      object_story_spec: payload?.object_story_spec,
      asset_spec: payload?.asset_spec,
      degrees_of_freedom_spec: payload?.degrees_of_freedom_spec,
    }, ['ads_management']);
    if (!res.ok) return { ok: false, message: `No se pudo actualizar el creativo en Meta: ${res.error}`, error: res.error, externalId };
    return { ok: true, externalId, message: `Creativo ${externalId} actualizado` };
  }

  /**
   * Updates the status of an existing campaign in the Meta Ads ad account.
   * @param account - Ads account that owns the campaign.
   * @param externalId - External identifier of the campaign to update.
   * @param status - Target status for the campaign.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateCampaignStatus(
    account: AdAccount,
    externalId: string,
    status: string
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return this.updateCampaign(account, externalId, { status });
  }

  /**
   * Updates the status of an existing ad set (or equivalent entity) in the Meta Ads ad account.
   * @param account - Ads account that owns the ad set.
   * @param externalId - External identifier of the ad set to update.
   * @param status - Target status for the ad set.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateAdSetStatus(
    account: AdAccount,
    externalId: string,
    status: string
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return this.updateAdSet(account, externalId, { status });
  }

  /**
   * Updates the status of an existing ad in the Meta Ads ad account.
   * @param account - Ads account that owns the ad.
   * @param externalId - External identifier of the ad to update.
   * @param status - Target status for the ad.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateAdStatus(
    account: AdAccount,
    externalId: string,
    status: string
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return this.updateAd(account, externalId, { status });
  }

  /**
   * Updates the status of an existing creative in the Meta Ads ad account.
   * @param account - Ads account that owns the creative.
   * @param externalId - External identifier of the creative to update.
   * @param status - Target status for the creative.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateCreativeStatus(
    account: AdAccount,
    externalId: string,
    status: string
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return this.updateCreative(account, externalId, { status });
  }

  /**
   * Uploads a video to the Meta Ads ad account using a resumable upload session.
   *
   * @summary Opens a resumable session against `/{act}/advideos` with
   *   `upload_phase=start`, streams the file in ~4MB chunks with
   *   `upload_phase=transfer`, then closes it with `upload_phase=finish`.
   *   Reads the bytes from disk when only a path is provided.
   * @param account - Ads account owning the video library.
   * @param video - Video bytes or an on-disk path to read them from.
   * @param meta - Optional upload metadata (original filename).
   * @returns Object indicating success and the Meta video id on success.
   * @example
   * const res = await connector.uploadVideo(account, { path: '/tmp/spot.mp4' }, { filename: 'spot.mp4' });
   */
  async uploadVideo(
    account: AdAccount,
    video: { buffer?: Uint8Array; path?: string },
    meta?: { filename?: string }
  ): Promise<{ ok: boolean; videoId?: string; error?: string }> {
    let bytes: Uint8Array;
    try {
      if (video.buffer) {
        bytes = video.buffer;
      } else if (video.path) {
        bytes = new Uint8Array(readFileSync(video.path));
      } else {
        return { ok: false, error: 'No se recibió el contenido del video' };
      }
    } catch (err: any) {
      return { ok: false, error: `No se pudo leer el video: ${err?.message || String(err)}` };
    }
    if (!bytes.byteLength) return { ok: false, error: 'El video está vacío' };

    const scopeCheck = validateAdsScopes(account, ['ads_management']);
    if (!scopeCheck.ok) return { ok: false, error: scopeCheck.error };

    const token = this.getAccessToken(account);
    if (!token) return { ok: false, error: 'Token de acceso no disponible' };

    // Fase start: abrir la sesión resumible y obtener el video_id reservado.
    const start = await this.post<{
      upload_session_id?: string;
      video_id?: string;
      start_offset?: number;
    }>(
      account,
      '/advideos',
      {
        upload_phase: 'start',
        file_size: bytes.byteLength,
        file_name: meta?.filename,
      },
      ['ads_management']
    );
    if (!start.ok) return { ok: false, error: `No se pudo iniciar la subida del video: ${start.error}` };

    const sessionId = String(start.data?.upload_session_id || '');
    if (!sessionId) return { ok: false, error: 'Meta no devolvió una sesión de subida' };

    // Fase transfer: enviar el archivo en chunks de ~4MB siguiendo los offsets.
    const chunkSize = 4 * 1024 * 1024;
    const actId = this.actAccountId(account);
    const uploadUrl = `${this.baseUrl}/${actId}/advideos?access_token=${encodeURIComponent(token)}`;
    let offset = Number(start.data?.start_offset ?? 0);
    if (!Number.isFinite(offset) || offset < 0) offset = 0;

    while (offset < bytes.byteLength) {
      const end = Math.min(offset + chunkSize, bytes.byteLength);
      const form = new FormData();
      form.append('upload_phase', 'transfer');
      form.append('upload_session_id', sessionId);
      form.append('start_offset', String(offset));
      form.append(
        'video_file_chunk',
        new Blob([new Uint8Array(bytes.subarray(offset, end))], { type: 'video/mp4' }),
        meta?.filename || 'video.mp4'
      );
      let data: any = null;
      try {
        const res = await fetch(uploadUrl, { method: 'POST', body: form });
        data = await res.json().catch(() => null);
        if (!res.ok) {
          return {
            ok: false,
            error: `Falló la subida del video (offset ${offset}): ${JSON.stringify(data?.error || data || res.status)}`,
          };
        }
      } catch (err: any) {
        return { ok: false, error: `Falló la subida del video (offset ${offset}): ${err?.message || String(err)}` };
      }
      const next = Number(data?.start_offset ?? end);
      if (!Number.isFinite(next) || next <= offset) {
        return { ok: false, error: 'Meta no avanzó el offset de subida del video' };
      }
      offset = next;
    }

    // Fase finish: cerrar la sesión y confirmar el video.
    const finish = await this.post<{ success?: boolean; video_id?: string }>(
      account,
      '/advideos',
      { upload_phase: 'finish', upload_session_id: sessionId },
      ['ads_management']
    );
    if (!finish.ok) return { ok: false, error: `No se pudo finalizar la subida del video: ${finish.error}` };

    const videoId = String(finish.data?.video_id || start.data?.video_id || '');
    if (!videoId) return { ok: false, error: 'Meta no devolvió el ID del video' };
    return { ok: true, videoId };
  }

  /**
   * Creates an audience in the Meta Ads ad account.
   * @param account - Ads account where the audience will be created.
   * @param payload - Optional audience creation payload.
   * @returns Object indicating success, a message, the new external ID, and an optional error.
   */
  async createAudience(
    account: AdAccount,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    const res = await this.post<{ id?: string }>(account, '/customaudiences', {
      name: payload?.name ?? 'Audiencia sin nombre',
      subtype: payload?.subtype ?? 'CUSTOM',
      description: payload?.description,
      customer_file_source: payload?.customer_file_source ?? 'BOTH_USER_AND_PARTNER_PROVIDED',
    }, ['ads_management']);
    if (!res.ok) return { ok: false, message: `No se pudo crear la audiencia en Meta: ${res.error}`, error: res.error };
    const externalId = res.data?.id;
    if (!externalId) return { ok: false, message: 'Meta no devolvió ID de audiencia', error: 'No audience id' };
    return { ok: true, externalId, message: `Audiencia creada en Meta con ID ${externalId}` };
  }

  /**
   * Creates an audience segment in the Meta Ads ad account.
   * @param account - Ads account where the audience segment will be created.
   * @param payload - Optional audience segment creation payload.
   * @returns Object indicating success, a message, the new external ID, and an optional error.
   */
  async createAudienceSegment(
    account: AdAccount,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return this.createAudience(account, payload);
  }

  /**
   * Updates an existing audience in the Meta Ads ad account.
   * @param account - Ads account that owns the audience.
   * @param externalId - External identifier of the audience to update.
   * @param payload - Optional update payload.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateAudience(
    account: AdAccount,
    externalId: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    const res = await this.postById<{ success?: boolean }>(account, externalId, {
      name: payload?.name,
      description: payload?.description,
    }, ['ads_management']);
    if (!res.ok) return { ok: false, message: `No se pudo actualizar la audiencia en Meta: ${res.error}`, error: res.error, externalId };
    return { ok: true, externalId, message: `Audiencia ${externalId} actualizada` };
  }

  /**
   * Updates an existing audience segment in the Meta Ads ad account.
   * @param account - Ads account that owns the audience segment.
   * @param externalId - External identifier of the audience segment to update.
   * @param payload - Optional update payload.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateAudienceSegment(
    account: AdAccount,
    externalId: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return this.updateAudience(account, externalId, payload);
  }

  /**
   * Adds users to an existing audience in the Meta Ads ad account.
   * @param account - Ads account that owns the audience.
   * @param externalAudienceId - External identifier of the audience to update.
   * @param users - List of users to add to the audience.
   * @returns Object indicating success, a message, and an optional error.
   */
  async addAudienceUsers(
    account: AdAccount,
    externalAudienceId: string,
    users: any[]
  ): Promise<{ ok: boolean; message: string; error?: string }> {
    const payload = {
      payload: {
        schema: ['EMAIL', 'PHONE'],
        data: users.map((u) => [u.email, u.phone]),
      },
    };
    const res = await this.postById<{ success?: boolean }>(account, externalAudienceId, payload, ['ads_management']);
    if (!res.ok) return { ok: false, message: `No se pudo agregar usuarios a la audiencia: ${res.error}`, error: res.error };
    return { ok: true, message: `Usuarios agregados a la audiencia ${externalAudienceId}` };
  }
}

/**
 * Connector for LinkedIn Advertising API.
 *
 * @summary Uses OAuth 2.0 bearer tokens against the LinkedIn REST API.
 *   Campaign groups stand in for campaigns; creatives are LinkedIn's ad entities.
 * @example
 * const connector = new LinkedInAdsConnector();
 * const campaigns = await connector.listCampaigns(account);
 */
export class LinkedInAdsConnector extends BaseAdsConnector {
  protected readonly network = 'linkedin_ads';
  private readonly baseUrl = 'https://api.linkedin.com/rest';

  private authHeaders(token: string): Record<string, string> {
    // LinkedIn REST API requires version headers in addition to the bearer token.
    return {
      Authorization: `Bearer ${token}`,
      'LinkedIn-Version': '202507',
      'X-Restli-Protocol-Version': '2.0.0',
    };
  }

  private accountPath(account: AdAccount): string {
    // LinkedIn uses URN syntax to identify sponsored accounts.
    return `(urn:li:sponsoredAccount:${account.ad_account_id})`;
  }

  /**
   * Verifies that the connector can authenticate against LinkedIn Ads.
   * @param account - Ads account to test.
   * @returns Object indicating whether the connection succeeded and a message or error.
   */
  async testConnection(account: AdAccount): Promise<{ ok: boolean; message?: string; error?: string }> {
    try {
      const token = this.getAccessToken(account);
      if (!token) return { ok: false, error: 'Token de acceso no disponible' };

      const url = `${this.baseUrl}/adAccounts/${this.accountPath(account)}`;
      const res = await this.fetchJson<any>(url, { headers: this.authHeaders(token) });
      if (res.error) return { ok: false, error: JSON.stringify(res.error) };
      return { ok: true, message: `Conectado a LinkedIn Ads: ${res.data?.name || account.ad_account_id}` };
    } catch (err: any) {
      return { ok: false, error: err?.message || String(err) };
    }
  }

  /**
   * Lists campaigns from the LinkedIn Ads ad account.
   * @param account - Ads account whose campaigns will be listed.
   * @returns Object indicating success, the campaign items, and an optional error.
   */
  async listCampaigns(account: AdAccount): Promise<{ ok: boolean; items: any[]; error?: string }> {
    try {
      const token = this.getAccessToken(account);
      if (!token) return { ok: false, items: [], error: 'Token de acceso no disponible' };

      const url = `${this.baseUrl}/adAccounts/${this.accountPath(account)}/campaigns`;
      const res = await this.fetchJson<{ elements?: any[] }>(url, { headers: this.authHeaders(token) });
      if (res.error) return { ok: false, items: [], error: JSON.stringify(res.error) };
      return { ok: true, items: res.data?.elements ?? [] };
    } catch (err: any) {
      return listFail(err);
    }
  }

  /**
   * Lists ad sets (or equivalent entities) from the LinkedIn Ads ad account.
   * @param account - Ads account whose ad sets will be listed.
   * @param campaignExternalId - Optional campaign external ID to filter ad sets.
   * @returns Object indicating success, the ad set items, and an optional error.
   */
  async listAdSets(
    account: AdAccount,
    campaignExternalId?: string
  ): Promise<{ ok: boolean; items: any[]; error?: string }> {
    return {
      ok: true,
      items: [],
      error: 'LinkedIn no tiene ad sets; usá campaign groups/creativos.',
    };
  }

  /**
   * Lists ads from the LinkedIn Ads ad account.
   * @param account - Ads account whose ads will be listed.
   * @param adSetExternalId - Optional ad set external ID to filter ads.
   * @returns Object indicating success, the ad items, and an optional error.
   */
  async listAds(account: AdAccount, adSetExternalId?: string): Promise<{ ok: boolean; items: any[]; error?: string }> {
    try {
      const token = this.getAccessToken(account);
      if (!token) return { ok: false, items: [], error: 'Token de acceso no disponible' };

      const url = `${this.baseUrl}/adAccounts/${this.accountPath(account)}/creatives`;
      const res = await this.fetchJson<{ elements?: any[] }>(url, { headers: this.authHeaders(token) });
      if (res.error) return { ok: false, items: [], error: JSON.stringify(res.error) };
      return { ok: true, items: res.data?.elements ?? [] };
    } catch (err: any) {
      return listFail(err);
    }
  }

  /**
   * Lists creatives from the LinkedIn Ads ad account.
   * @param account - Ads account whose creatives will be listed.
   * @returns Object indicating success, the creative items, and an optional error.
   */
  async listCreatives(account: AdAccount): Promise<{ ok: boolean; items: any[]; error?: string }> {
    // LinkedIn expone creativos bajo el mismo endpoint que listAds.
    return this.listAds(account);
  }

  /**
   * Fetches performance metrics from LinkedIn Ads for the requested date range and filters.
   * @param account - Ads account to fetch metrics from.
   * @param params - Date range and optional entity filters.
   * @returns Object indicating success, the metric rows, and an optional error.
   */
  async getMetrics(
    account: AdAccount,
    params: {
      since: string;
      until: string;
      campaignExternalId?: string;
      adSetExternalId?: string;
      adExternalId?: string;
    }
  ): Promise<{ ok: boolean; metrics: AdsMetricRow[]; error?: string }> {
    try {
      const token = this.getAccessToken(account);
      if (!token) return { ok: false, metrics: [], error: 'Token de acceso no disponible' };

      // LinkedIn analytics expects date range broken into day/month/year components.
      const start = params.since.split('-');
      const end = params.until.split('-');
      if (start.length !== 3 || end.length !== 3) {
        return { ok: false, metrics: [], error: 'Formato de fecha inválido (esperado YYYY-MM-DD)' };
      }

      let url =
        `${this.baseUrl}/adAnalytics?q=analytics&pivot=CAMPAIGN` +
        `&dateRange.start.day=${start[2]}&dateRange.start.month=${start[1]}&dateRange.start.year=${start[0]}` +
        `&dateRange.end.day=${end[2]}&dateRange.end.month=${end[1]}&dateRange.end.year=${end[0]}` +
        `&accounts[0]=urn:li:sponsoredAccount:${encodeURIComponent(account.ad_account_id)}` +
        `&fields=externalWebsiteConversions,clicks,impressions,spentInLocalCurrency`;

      if (params.campaignExternalId) {
        url += `&campaigns[0]=urn:li:sponsoredCampaign:${encodeURIComponent(params.campaignExternalId)}`;
      }

      const res = await this.fetchJson<{ elements?: any[] }>(url, { headers: this.authHeaders(token) });
      if (res.error) return { ok: false, metrics: [], error: JSON.stringify(res.error) };

      const metrics: AdsMetricRow[] = (res.data?.elements ?? []).map((row: any) => ({
        date: params.since,
        network: this.network,
        impressions: Number(row.impressions || 0),
        clicks: Number(row.clicks || 0),
        spend: Number(row.spentInLocalCurrency || 0),
        conversions: Number(row.externalWebsiteConversions || 0),
        ctr: row.ctr != null ? Number(row.ctr) : null,
        cpc: row.cpc != null ? Number(row.cpc) : null,
        cpm: row.cpm != null ? Number(row.cpm) : null,
        reach: row.reach != null ? Number(row.reach) : null,
        frequency: row.frequency != null ? Number(row.frequency) : null,
        video_views: row.videoViews != null ? Number(row.videoViews) : null,
        engagement: row.engagement != null ? Number(row.engagement) : null,
        raw: row,
      }));

      return { ok: true, metrics };
    } catch (err: any) {
      return { ok: false, metrics: [], error: err?.message || String(err) };
    }
  }

  private mapObjective(objective?: string): string {
    const map: Record<string, string> = {
      AWARENESS: 'BRAND_AWARENESS',
      CONSIDERATION: 'WEBSITE_VISIT',
      CONVERSION: 'WEBSITE_CONVERSION',
    };
    return map[String(objective || '').toUpperCase()] || 'BRAND_AWARENESS';
  }

  private statusValue(status?: string): string {
    const s = String(status || '').toUpperCase();
    if (s === 'ACTIVE') return 'ACTIVE';
    if (s === 'ARCHIVED') return 'ARCHIVED';
    return 'PAUSED';
  }

  /**
   * POST JSON to a LinkedIn REST endpoint with scope enforcement and retries.
   *
   * @summary Validates required scopes, attaches auth/version headers and
   *   delegates to fetchWithBackoff.
   * @param account - Ads account owning the resource.
   * @param path - API path.
   * @param payload - JSON-serializable request body.
   * @param requiredScopes - OAuth scopes required for the write operation.
   * @returns Operation result with parsed data or error.
   * @example
   * const res = await this.postJson<{ id: string }>(account, '/campaigns', bodyObj, ['rw_ads']);
   */
  private async postJson<T>(
    account: AdAccount,
    path: string,
    payload: Record<string, unknown>,
    requiredScopes: string[]
  ): Promise<{ ok: boolean; data?: T; error?: string }> {
    const scopeCheck = validateAdsScopes(account, requiredScopes);
    if (!scopeCheck.ok) return { ok: false, error: scopeCheck.error };

    const token = this.getAccessToken(account);
    if (!token) return { ok: false, error: 'Token de acceso no disponible' };

    try {
      const url = `${this.baseUrl}${path.startsWith('/') ? path : '/' + path}`;
      const body = JSON.stringify(payload);
      const res = await fetchWithBackoff<T>(url, { method: 'POST', headers: { ...this.authHeaders(token), 'Content-Type': 'application/json' }, body }, this.network);
      if (res.error) {
        const msg = typeof res.error === 'object' ? JSON.stringify(res.error) : String(res.error);
        return { ok: false, error: msg };
      }
      return { ok: true, data: res.body ?? undefined };
    } catch (err: any) {
      return { ok: false, error: err?.message || String(err) };
    }
  }

  /**
   * Create a LinkedIn campaign group (container for campaigns).
   *
   * @summary LinkedIn campaigns require a campaign group. This helper creates
   *   one on demand when the caller does not supply an existing group id.
   * @param account - Ads account where the group will be created.
   * @param name - Campaign group name.
   * @returns Operation result with the new group external id.
   * @example
   * const group = await this.createCampaignGroup(account, 'My Group');
   */
  private async createCampaignGroup(
    account: AdAccount,
    name: string
  ): Promise<{ ok: boolean; externalId?: string; error?: string }> {
    const res = await this.postJson<{ id?: string }>(
      account,
      `/adAccounts/${this.accountPath(account)}/campaignGroups`,
      {
        account: `urn:li:sponsoredAccount:${account.ad_account_id}`,
        name,
        status: 'ACTIVE',
        startDate: { year: new Date().getFullYear(), month: new Date().getMonth() + 1, day: new Date().getDate() },
      },
      ['rw_ads']
    );
    if (!res.ok) return { ok: false, error: res.error };
    const id = res.data?.id;
    if (!id) return { ok: false, error: 'LinkedIn no devolvió ID de campaign group' };
    return { ok: true, externalId: id };
  }

  /**
   * Lists audiences from the LinkedIn Ads ad account.
   * @param account - Ads account whose audiences will be listed.
   * @returns Object indicating success, the audience items, and an optional error.
   */
  async listAudiences(account: AdAccount): Promise<{ ok: boolean; items: any[]; error?: string }> {
    try {
      const token = this.getAccessToken(account);
      if (!token) return { ok: false, items: [], error: 'Token de acceso no disponible' };

      const url =
        `${this.baseUrl}/matchedAudiences?q=account` +
        `&account=urn:li:sponsoredAccount:${encodeURIComponent(account.ad_account_id)}`;
      const res = await fetchWithBackoff<{ elements?: any[] }>(url, { method: 'GET', headers: this.authHeaders(token) }, this.network);
      if (res.error) return { ok: false, items: [], error: JSON.stringify(res.error) };
      return { ok: true, items: res.body?.elements ?? [] };
    } catch (err: any) {
      return listFail(err);
    }
  }

  /**
   * Creates a campaign in the LinkedIn Ads ad account.
   * @param account - Ads account where the campaign will be created.
   * @param payload - Optional campaign creation payload.
   * @returns Object indicating success, a message, the new external ID, and an optional error.
   */
  async createCampaign(
    account: AdAccount,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    let campaignGroupId = payload?.campaign_group_id ?? payload?.campaignGroupExternalId;
    if (!campaignGroupId) {
      const groupResult = await this.createCampaignGroup(account, `${payload?.name ?? 'Campaña'} - Grupo`);
      if (!groupResult.ok) {
        return { ok: false, message: `No se pudo crear campaign group: ${groupResult.error}`, error: groupResult.error };
      }
      campaignGroupId = groupResult.externalId;
    }

    const bodyObj: Record<string, unknown> = {
      account: `urn:li:sponsoredAccount:${account.ad_account_id}`,
      campaignGroup: campaignGroupId,
      name: payload?.name ?? 'Campaña sin nombre',
      objectiveType: this.mapObjective(String(payload?.objective || '')),
      status: this.statusValue(String(payload?.status || 'PAUSED')),
      type: 'SPONSORED_UPDATES',
      locale: payload?.locale ?? { language: 'es', country: 'AR' },
    };
    if (payload?.daily_budget || payload?.total_budget) {
      if (payload?.daily_budget) {
        bodyObj.dailyBudget = { amount: payload.daily_budget, currencyCode: payload?.currency ?? 'USD' };
      }
      if (payload?.total_budget) {
        bodyObj.totalBudget = { amount: payload.total_budget, currencyCode: payload?.currency ?? 'USD' };
      }
    }
    if (payload?.run_schedule || (payload?.start_time && payload?.stop_time)) {
      bodyObj.runSchedule = payload?.run_schedule ?? { start: payload?.start_time, end: payload?.stop_time };
    }

    const res = await this.postJson<{ id?: string }>(account, `/adAccounts/${this.accountPath(account)}/campaigns`, bodyObj, ['rw_ads', 'r_ads']);
    if (!res.ok) return { ok: false, message: `No se pudo crear la campaña en LinkedIn: ${res.error}`, error: res.error };
    const externalId = res.data?.id;
    if (!externalId) return { ok: false, message: 'LinkedIn no devolvió ID de campaña', error: 'No campaign id' };
    return { ok: true, externalId, message: `Campaña creada en LinkedIn con ID ${externalId}` };
  }

  /**
   * Creates an ad set (or equivalent entity) in the LinkedIn Ads ad account.
   * @param account - Ads account where the ad set will be created.
   * @param campaignExternalId - Optional parent campaign external ID.
   * @param payload - Optional ad set creation payload.
   * @returns Object indicating success, a message, the new external ID, and an optional error.
   */
  async createAdSet(
    account: AdAccount,
    campaignExternalId?: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return {
      ok: false,
      message: 'LinkedIn Ads no utiliza ad sets. Los ads se asocian directamente a una campaña mediante creativos.',
      externalId: undefined,
    };
  }

  /**
   * Creates an ad in the LinkedIn Ads ad account.
   * @param account - Ads account where the ad will be created.
   * @param adSetExternalId - Optional parent ad set external ID.
   * @param creativeExternalId - Optional creative external ID to associate.
   * @param payload - Optional ad creation payload.
   * @returns Object indicating success, a message, the new external ID, and an optional error.
   */
  async createAd(
    account: AdAccount,
    adSetExternalId?: string,
    creativeExternalId?: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return this.createCreative(account, {
      ...payload,
      campaign_id: payload?.campaign_id,
      reference_creative_id: creativeExternalId,
    });
  }

  /**
   * Creates a creative in the LinkedIn Ads ad account.
   * @param account - Ads account where the creative will be created.
   * @param payload - Optional creative creation payload.
   * @returns Object indicating success, a message, the new external ID, and an optional error.
   */
  async createCreative(
    account: AdAccount,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    const campaignId = payload?.campaign_id ?? payload?.campaignExternalId;
    if (!campaignId) {
      return { ok: false, message: 'Se requiere campaign_id para crear un creativo en LinkedIn', error: 'Missing campaign_id' };
    }

    const bodyObj: Record<string, unknown> = {
      campaign: campaignId,
      status: this.statusValue(String(payload?.status || 'PAUSED')),
      type: 'SPONSORED_STATUS_UPDATE',
      content: {
        reference: payload?.content_reference ?? `urn:li:share:${payload?.reference_share_id ?? 'new'}`,
        title: payload?.title ?? payload?.name ?? 'Creativo sin nombre',
        description: payload?.body ?? '',
      },
    };

    const res = await this.postJson<{ id?: string }>(account, `/adAccounts/${this.accountPath(account)}/creatives`, bodyObj, ['rw_ads', 'r_ads']);
    if (!res.ok) return { ok: false, message: `No se pudo crear el creativo en LinkedIn: ${res.error}`, error: res.error };
    const externalId = res.data?.id;
    if (!externalId) return { ok: false, message: 'LinkedIn no devolvió ID de creativo', error: 'No creative id' };
    return { ok: true, externalId, message: `Creativo creado en LinkedIn con ID ${externalId}` };
  }

  /**
   * Updates an existing campaign in the LinkedIn Ads ad account.
   * @param account - Ads account that owns the campaign.
   * @param externalId - External identifier of the campaign to update.
   * @param payload - Optional update payload.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateCampaign(
    account: AdAccount,
    externalId: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    const bodyObj: Record<string, unknown> = {};
    if (payload?.name) bodyObj.name = payload.name;
    if (payload?.status) bodyObj.status = this.statusValue(String(payload.status));
    if (payload?.daily_budget) bodyObj.dailyBudget = { amount: payload.daily_budget, currencyCode: payload?.currency ?? 'USD' };
    if (payload?.total_budget) bodyObj.totalBudget = { amount: payload.total_budget, currencyCode: payload?.currency ?? 'USD' };

    const res = await this.postJson<{ id?: string }>(account, `/campaigns/${encodeURIComponent(externalId)}`, bodyObj, ['rw_ads']);
    if (!res.ok) return { ok: false, message: `No se pudo actualizar la campaña en LinkedIn: ${res.error}`, error: res.error, externalId };
    return { ok: true, externalId, message: `Campaña ${externalId} actualizada a ${bodyObj.status || 'estado anterior'}` };
  }

  /**
   * Updates an existing ad in the LinkedIn Ads ad account.
   * @param account - Ads account that owns the ad.
   * @param externalId - External identifier of the ad to update.
   * @param payload - Optional update payload.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateAd(
    account: AdAccount,
    externalId: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return this.updateCreative(account, externalId, payload);
  }

  /**
   * Updates the status of an existing campaign in the LinkedIn Ads ad account.
   * @param account - Ads account that owns the campaign.
   * @param externalId - External identifier of the campaign to update.
   * @param status - Target status for the campaign.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateCampaignStatus(
    account: AdAccount,
    externalId: string,
    status: string
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return this.updateCampaign(account, externalId, { status });
  }

  /**
   * Updates the status of an existing ad in the LinkedIn Ads ad account.
   * @param account - Ads account that owns the ad.
   * @param externalId - External identifier of the ad to update.
   * @param status - Target status for the ad.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateAdStatus(
    account: AdAccount,
    externalId: string,
    status: string
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return this.updateCreative(account, externalId, { status });
  }

  /**
   * Updates an existing creative in the LinkedIn Ads ad account.
   * @param account - Ads account that owns the creative.
   * @param externalId - External identifier of the creative to update.
   * @param payload - Optional update payload.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateCreative(
    account: AdAccount,
    externalId: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    const bodyObj: Record<string, unknown> = {};
    if (payload?.name) bodyObj.name = payload.name;
    if (payload?.status) bodyObj.status = this.statusValue(String(payload.status));
    if (payload?.content) bodyObj.content = payload.content;

    const res = await this.postJson<{ id?: string }>(account, `/creatives/${encodeURIComponent(externalId)}`, bodyObj, ['rw_ads']);
    if (!res.ok) return { ok: false, message: `No se pudo actualizar el ad/creativo en LinkedIn: ${res.error}`, error: res.error, externalId };
    return { ok: true, externalId, message: `Ad/Creativo ${externalId} actualizado` };
  }

  /**
   * Updates the status of an existing creative in the LinkedIn Ads ad account.
   * @param account - Ads account that owns the creative.
   * @param externalId - External identifier of the creative to update.
   * @param status - Target status for the creative.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateCreativeStatus(
    account: AdAccount,
    externalId: string,
    status: string
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return this.updateCreative(account, externalId, { status });
  }

  /**
   * Creates an audience in the LinkedIn Ads ad account.
   * @param account - Ads account where the audience will be created.
   * @param payload - Optional audience creation payload.
   * @returns Object indicating success, a message, the new external ID, and an optional error.
   */
  async createAudience(
    account: AdAccount,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return this.createAudienceSegment(account, payload);
  }

  /**
   * Creates an audience segment in the LinkedIn Ads ad account.
   * @param account - Ads account where the audience segment will be created.
   * @param payload - Optional audience segment creation payload.
   * @returns Object indicating success, a message, the new external ID, and an optional error.
   */
  async createAudienceSegment(
    account: AdAccount,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    try {
      const token = this.getAccessToken(account);
      if (!token) return { ok: false, message: 'Token de acceso no disponible', error: 'missing_token' };

      const url = `${this.baseUrl}/dmpSegments`;
      const body = {
        name: payload?.name || 'Audience sin nombre',
        account: `urn:li:sponsoredAccount:${account.ad_account_id}`,
        type: payload?.type || 'USER',
      };
      const res = await this.fetchJson<{ id?: string }>(url, {
        method: 'POST',
        headers: { ...this.authHeaders(token), 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.error) return { ok: false, message: `Error creando audiencia en LinkedIn: ${JSON.stringify(res.error)}`, error: JSON.stringify(res.error) };
      const externalId = res.data?.id;
      if (!externalId) return { ok: false, message: 'LinkedIn no devolvió ID de audiencia', error: 'No audience id' };
      return { ok: true, externalId, message: `Audiencia creada en LinkedIn con ID ${externalId}` };
    } catch (err: any) {
      return { ok: false, message: 'Error creando audiencia en LinkedIn', error: err?.message || String(err) };
    }
  }

  /**
   * Updates an existing audience in the LinkedIn Ads ad account.
   * @param account - Ads account that owns the audience.
   * @param externalId - External identifier of the audience to update.
   * @param payload - Optional update payload.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateAudience(
    account: AdAccount,
    externalId: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    const res = await this.postJson<{ id?: string }>(
      account,
      `/dmpSegments/${encodeURIComponent(externalId)}`,
      {
        name: payload?.name,
        description: payload?.description,
      },
      ['rw_ads']
    );
    if (!res.ok) return { ok: false, message: `No se pudo actualizar la audiencia en LinkedIn: ${res.error}`, error: res.error, externalId };
    return { ok: true, externalId, message: `Audiencia ${externalId} actualizada` };
  }

  /**
   * Updates an existing audience segment in the LinkedIn Ads ad account.
   * @param account - Ads account that owns the audience segment.
   * @param externalId - External identifier of the audience segment to update.
   * @param payload - Optional update payload.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateAudienceSegment(
    account: AdAccount,
    externalId: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return this.updateAudience(account, externalId, payload);
  }

  /**
   * Adds users to an existing audience in the LinkedIn Ads ad account.
   * @param account - Ads account that owns the audience.
   * @param externalAudienceId - External identifier of the audience to update.
   * @param users - List of users to add to the audience.
   * @returns Object indicating success, a message, and an optional error.
   */
  async addAudienceUsers(
    account: AdAccount,
    externalAudienceId: string,
    users: any[]
  ): Promise<{ ok: boolean; message: string; error?: string }> {
    const res = await this.postJson<{ id?: string }>(
      account,
      `/dmpSegments/${encodeURIComponent(externalAudienceId)}`,
      {
        users: users.map((u) => ({ email: u.email, phone: u.phone })),
      },
      ['rw_ads']
    );
    if (!res.ok) return { ok: false, message: `No se pudo agregar usuarios a la audiencia: ${res.error}`, error: res.error };
    return { ok: true, message: `Usuarios agregados a la audiencia ${externalAudienceId}` };
  }
}

// --------------------------------------------------------------------------
// X (Twitter) Ads Connector
// --------------------------------------------------------------------------

/**
 * Connector for X (Twitter) Ads API.
 *
 * @summary Uses OAuth 1.0a user context against X Ads API v12. Requires
 *   consumer key/secret plus access token/secret stored in account metadata.
 * @example
 * const connector = new XAdsConnector();
 * const campaigns = await connector.listCampaigns(account);
 */
export class XAdsConnector extends BaseAdsConnector {
  protected readonly network = 'x_ads';
  private readonly baseUrl = 'https://ads-api.twitter.com/12';

  private authHeaders(token: string): Record<string, string> {
    return { Authorization: `Bearer ${token}` };
  }

  private getCreds(account: AdAccount): OAuth1Credentials | null {
    // X Ads uses OAuth 1.0a credentials stored in encrypted account metadata.
    return getXOAuth1Credentials(account);
  }

  /**
   * Extract a human-readable message from an X Ads API error payload.
   *
   * @summary X returns errors under `errors` or nested shapes; flatten them.
   * @param error - Raw error value returned by the API.
   * @returns Human-readable error string.
   * @example
   * const msg = this.apiErrorMessage(res.error);
   */
  /**
   * Extract a human-readable message from a TikTok Ads API error payload.
   *
   * @summary TikTok errors may contain `message` or `msg` fields.
   * @param error - Raw error value returned by the API.
   * @returns Human-readable error string.
   * @example
   * const msg = this.apiErrorMessage(res.error);
   */
  /**
   * Extract a human-readable message from a Pinterest API error payload.
   *
   * @summary Pinterest errors may expose `message`, `detail` or `title`.
   * @param error - Raw error value returned by the API.
   * @returns Human-readable error string.
   * @example
   * const msg = this.apiErrorMessage(res.error);
   */
  private apiErrorMessage(error: any): string {
    if (!error) return 'Error desconocido';
    if (typeof error === 'string') return error;
    const errors = error.errors || error.error?.errors;
    if (Array.isArray(errors) && errors.length > 0) {
      return errors.map((e: any) => e.message || String(e)).join('; ');
    }
    return error.message || JSON.stringify(error);
  }

  /**
   * Verifies that the connector can authenticate against X Ads.
   * @param account - Ads account to test.
   * @returns Object indicating whether the connection succeeded and a message or error.
   */
  async testConnection(account: AdAccount): Promise<{ ok: boolean; message?: string; error?: string }> {
    try {
      const creds = this.getCreds(account);
      if (!creds) return { ok: false, error: 'Credenciales OAuth 1.0a de X Ads no configuradas' };

      const url = `${this.baseUrl}/accounts/${encodeURIComponent(account.ad_account_id)}`;
      const res = await xSignedFetch<any>('GET', url, creds);
      if (res.error || res.status >= 400) {
        return {
          ok: false,
          error: `No se pudo conectar con X Ads. Verificá las credenciales OAuth 1.0a. Detalle: ${this.apiErrorMessage(res.error)}`,
        };
      }
      return { ok: true, message: `Conectado a X Ads: ${res.body?.data?.name || account.ad_account_id}` };
    } catch (err: any) {
      return { ok: false, error: err?.message || String(err) };
    }
  }

  /**
   * Lists campaigns from the X Ads ad account.
   * @param account - Ads account whose campaigns will be listed.
   * @returns Object indicating success, the campaign items, and an optional error.
   */
  async listCampaigns(account: AdAccount): Promise<{ ok: boolean; items: any[]; error?: string }> {
    try {
      const creds = this.getCreds(account);
      if (!creds) return { ok: false, items: [], error: 'Credenciales OAuth 1.0a de X Ads no configuradas' };

      const url = `${this.baseUrl}/accounts/${encodeURIComponent(account.ad_account_id)}/campaigns`;
      const res = await xSignedFetch<{ data?: any[] }>('GET', url, creds);
      if (res.error || res.status >= 400) return { ok: false, items: [], error: this.apiErrorMessage(res.error) };
      return { ok: true, items: res.body?.data ?? [] };
    } catch (err: any) {
      return listFail(err);
    }
  }

  /**
   * Lists ad sets (or equivalent entities) from the X Ads ad account.
   * @param account - Ads account whose ad sets will be listed.
   * @param campaignExternalId - Optional campaign external ID to filter ad sets.
   * @returns Object indicating success, the ad set items, and an optional error.
   */
  async listAdSets(
    account: AdAccount,
    campaignExternalId?: string
  ): Promise<{ ok: boolean; items: any[]; error?: string }> {
    try {
      const creds = this.getCreds(account);
      if (!creds) return { ok: false, items: [], error: 'Credenciales OAuth 1.0a de X Ads no configuradas' };

      let url = `${this.baseUrl}/accounts/${encodeURIComponent(account.ad_account_id)}/line_items`;
      if (campaignExternalId) url += `?campaign_ids=${encodeURIComponent(campaignExternalId)}`;

      const res = await xSignedFetch<{ data?: any[] }>('GET', url, creds);
      if (res.error || res.status >= 400) return { ok: false, items: [], error: this.apiErrorMessage(res.error) };
      return { ok: true, items: res.body?.data ?? [] };
    } catch (err: any) {
      return listFail(err);
    }
  }

  /**
   * Lists ads from the X Ads ad account.
   * @param account - Ads account whose ads will be listed.
   * @param adSetExternalId - Optional ad set external ID to filter ads.
   * @returns Object indicating success, the ad items, and an optional error.
   */
  async listAds(account: AdAccount, adSetExternalId?: string): Promise<{ ok: boolean; items: any[]; error?: string }> {
    try {
      const creds = this.getCreds(account);
      if (!creds) return { ok: false, items: [], error: 'Credenciales OAuth 1.0a de X Ads no configuradas' };

      let url = `${this.baseUrl}/accounts/${encodeURIComponent(account.ad_account_id)}/promoted_tweets`;
      if (adSetExternalId) url += `?line_item_ids=${encodeURIComponent(adSetExternalId)}`;

      const res = await xSignedFetch<{ data?: any[] }>('GET', url, creds);
      if (res.error || res.status >= 400) return { ok: false, items: [], error: this.apiErrorMessage(res.error) };
      return { ok: true, items: res.body?.data ?? [] };
    } catch (err: any) {
      return listFail(err);
    }
  }

  /**
   * Lists creatives from the X Ads ad account.
   * @param account - Ads account whose creatives will be listed.
   * @returns Object indicating success, the creative items, and an optional error.
   */
  async listCreatives(account: AdAccount): Promise<{ ok: boolean; items: any[]; error?: string }> {
    try {
      const creds = this.getCreds(account);
      if (!creds) return { ok: false, items: [], error: 'Credenciales OAuth 1.0a de X Ads no configuradas' };

      const url = `${this.baseUrl}/accounts/${encodeURIComponent(account.ad_account_id)}/cards`;
      const res = await xSignedFetch<{ data?: any[] }>('GET', url, creds);
      if (res.error || res.status >= 400) return { ok: false, items: [], error: this.apiErrorMessage(res.error) };
      return { ok: true, items: res.body?.data ?? [] };
    } catch (err: any) {
      return listFail(err);
    }
  }

  /**
   * Lists audiences from the X Ads ad account.
   * @param account - Ads account whose audiences will be listed.
   * @returns Object indicating success, the audience items, and an optional error.
   */
  async listAudiences(account: AdAccount): Promise<{ ok: boolean; items: any[]; error?: string }> {
    try {
      const creds = this.getCreds(account);
      if (!creds) return { ok: false, items: [], error: 'Credenciales OAuth 1.0a de X Ads no configuradas' };

      const url = `${this.baseUrl}/accounts/${encodeURIComponent(account.ad_account_id)}/tailored_audiences`;
      const res = await xSignedFetch<{ data?: any[] }>('GET', url, creds);
      if (res.error || res.status >= 400) return { ok: false, items: [], error: this.apiErrorMessage(res.error) };
      return { ok: true, items: res.body?.data ?? [] };
    } catch (err: any) {
      return listFail(err);
    }
  }

  /**
   * Fetches performance metrics from X Ads for the requested date range and filters.
   * @param account - Ads account to fetch metrics from.
   * @param params - Date range and optional entity filters.
   * @returns Object indicating success, the metric rows, and an optional error.
   */
  async getMetrics(
    account: AdAccount,
    params: {
      since: string;
      until: string;
      campaignExternalId?: string;
      adSetExternalId?: string;
      adExternalId?: string;
    }
  ): Promise<{ ok: boolean; metrics: AdsMetricRow[]; error?: string }> {
    return {
      ok: false,
      metrics: [],
      error:
        'X Ads API requiere acceso de nivel básico/enterprise y scopes ads:read para descargar métricas.',
    };
  }

  private mapObjective(objective?: string): string {
    const map: Record<string, string> = {
      AWARENESS: 'REACH',
      TRAFFIC: 'WEBSITE_CLICKS',
      ENGAGEMENT: 'ENGAGEMENTS',
      LEADS: 'WEBSITE_CLICKS',
      SALES: 'WEBSITE_CLICKS',
      APP_INSTALLS: 'APP_INSTALLS',
      VIDEO_VIEWS: 'VIDEO_VIEWS',
      REACH: 'REACH',
      WEBSITE_CLICKS: 'WEBSITE_CLICKS',
      FOLLOWERS: 'FOLLOWERS',
    };
    return map[String(objective || '').toUpperCase()] || String(objective || 'REACH');
  }

  private mapStatus(status?: string): string {
    const s = String(status || '').toUpperCase();
    if (s === 'ACTIVE') return 'ACTIVE';
    if (s === 'PAUSED') return 'PAUSED';
    if (s === 'ARCHIVED') return 'DELETED';
    return 'ACTIVE';
  }

  /**
   * Convert a budget amount to X Ads micro-currency string.
   *
   * @summary X Ads API v12 expects some budget fields in micro-units of the
   *   local currency (value * 1,000,000). Invalid or negative amounts return undefined.
   * @param amount - Budget amount.
   * @returns Micro-unit string or undefined.
   * @example
   * const micro = this.normalizeBudget(10.5);
   */
  private normalizeBudget(amount?: number | string | null): string | undefined {
    if (amount == null) return undefined;
    const v = Number(amount);
    if (!Number.isFinite(v) || v < 0) return undefined;
    // X Ads API v12 espera micro-unidades de moneda local para algunos campos
    return String(Math.round(v * 1000000));
  }

  /**
   * Creates a campaign in the X Ads ad account.
   * @param account - Ads account where the campaign will be created.
   * @param payload - Optional campaign creation payload.
   * @returns Object indicating success, a message, the new external ID, and an optional error.
   */
  async createCampaign(
    account: AdAccount,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    try {
      const creds = this.getCreds(account);
      if (!creds) return { ok: false, message: 'Credenciales OAuth 1.0a de X Ads no configuradas', error: 'missing_credentials' };

      const url = `${this.baseUrl}/accounts/${encodeURIComponent(account.ad_account_id)}/campaigns`;
      const body: Record<string, any> = {
        name: payload?.name || 'Campaña sin nombre',
        objective: this.mapObjective(String(payload?.objective || '')),
      };
      if (payload?.status) body.entity_status = this.mapStatus(String(payload.status));
      if (payload?.budget_amount != null) {
        const mode = String(payload?.budget_type || 'daily').toLowerCase();
        if (mode === 'lifetime') {
          body.total_budget_amount_local_micro = this.normalizeBudget(payload.budget_amount as any);
        } else {
          body.daily_budget_amount_local_micro = this.normalizeBudget(payload.budget_amount as any);
        }
      }
      if (payload?.start_date) body.start_time = payload.start_date;
      if (payload?.end_date) body.end_time = payload.end_date;

      const res = await xSignedFetch<any>('POST', url, creds, body);
      if (res.error || res.status >= 400) {
        return apiFail('Error creando campaña en X', this.apiErrorMessage(res.error));
      }
      const externalId = res.body?.data?.id || res.body?.id || '';
      return { ok: true, message: 'Campaña creada en X Ads', externalId: String(externalId) };
    } catch (err: any) {
      return { ok: false, message: 'Error creando campaña en X Ads', error: err?.message || String(err) };
    }
  }

  /**
   * Updates an existing campaign in the X Ads ad account.
   * @param account - Ads account that owns the campaign.
   * @param externalId - External identifier of the campaign to update.
   * @param payload - Optional update payload.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateCampaign(
    account: AdAccount,
    externalId: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    try {
      const creds = this.getCreds(account);
      if (!creds) return { ok: false, message: 'Credenciales OAuth 1.0a de X Ads no configuradas', error: 'missing_credentials' };

      const url = `${this.baseUrl}/accounts/${encodeURIComponent(account.ad_account_id)}/campaigns/${encodeURIComponent(externalId)}`;
      const body: Record<string, any> = {};
      if (payload?.name) body.name = payload.name;
      if (payload?.status) body.entity_status = this.mapStatus(String(payload.status));
      if (payload?.budget_amount != null) {
        const mode = String(payload?.budget_type || 'daily').toLowerCase();
        if (mode === 'lifetime') {
          body.total_budget_amount_local_micro = this.normalizeBudget(payload.budget_amount as any);
        } else {
          body.daily_budget_amount_local_micro = this.normalizeBudget(payload.budget_amount as any);
        }
      }

      const res = await xSignedFetch<any>('PUT', url, creds, body);
      if (res.error || res.status >= 400) {
        return apiFail('Error actualizando campaña en X', this.apiErrorMessage(res.error));
      }
      return { ok: true, message: 'Campaña actualizada en X Ads', externalId };
    } catch (err: any) {
      return { ok: false, message: 'Error actualizando campaña en X Ads', error: err?.message || String(err) };
    }
  }

  /**
   * Creates an ad set (or equivalent entity) in the X Ads ad account.
   * @param account - Ads account where the ad set will be created.
   * @param campaignExternalId - Optional parent campaign external ID.
   * @param payload - Optional ad set creation payload.
   * @returns Object indicating success, a message, the new external ID, and an optional error.
   */
  async createAdSet(
    account: AdAccount,
    campaignExternalId?: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    try {
      const creds = this.getCreds(account);
      if (!creds) return { ok: false, message: 'Credenciales OAuth 1.0a de X Ads no configuradas', error: 'missing_credentials' };

      const url = `${this.baseUrl}/accounts/${encodeURIComponent(account.ad_account_id)}/line_items`;
      const body: Record<string, any> = {
        name: payload?.name || 'Line Item sin nombre',
        campaign_id: campaignExternalId || payload?.campaign_id,
        objective: this.mapObjective(String(payload?.objective || '')),
      };
      if (payload?.status) body.entity_status = this.mapStatus(String(payload.status));
      if (payload?.budget_amount != null) body.bid_amount_local_micro = this.normalizeBudget(payload.budget_amount as any);
      if (payload?.bid_amount != null) body.bid_amount_local_micro = this.normalizeBudget(payload.bid_amount as any);

      const res = await xSignedFetch<any>('POST', url, creds, body);
      if (res.error || res.status >= 400) {
        return apiFail('Error creando line item en X', this.apiErrorMessage(res.error));
      }
      const externalId = res.body?.data?.id || res.body?.id || '';
      return { ok: true, message: 'Line Item creado en X Ads', externalId: String(externalId) };
    } catch (err: any) {
      return { ok: false, message: 'Error creando line item en X Ads', error: err?.message || String(err) };
    }
  }

  /**
   * Updates an existing ad set (or equivalent entity) in the X Ads ad account.
   * @param account - Ads account that owns the ad set.
   * @param externalId - External identifier of the ad set to update.
   * @param payload - Optional update payload.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateAdSet(
    account: AdAccount,
    externalId: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    try {
      const creds = this.getCreds(account);
      if (!creds) return { ok: false, message: 'Credenciales OAuth 1.0a de X Ads no configuradas', error: 'missing_credentials' };

      const url = `${this.baseUrl}/accounts/${encodeURIComponent(account.ad_account_id)}/line_items/${encodeURIComponent(externalId)}`;
      const body: Record<string, any> = {};
      if (payload?.name) body.name = payload.name;
      if (payload?.status) body.entity_status = this.mapStatus(String(payload.status));
      if (payload?.budget_amount != null) body.bid_amount_local_micro = this.normalizeBudget(payload.budget_amount as any);
      if (payload?.bid_amount != null) body.bid_amount_local_micro = this.normalizeBudget(payload.bid_amount as any);

      const res = await xSignedFetch<any>('PUT', url, creds, body);
      if (res.error || res.status >= 400) {
        return apiFail('Error actualizando line item en X', this.apiErrorMessage(res.error));
      }
      return { ok: true, message: 'Line Item actualizado en X Ads', externalId };
    } catch (err: any) {
      return { ok: false, message: 'Error actualizando line item en X Ads', error: err?.message || String(err) };
    }
  }

  /**
   * Creates an ad in the X Ads ad account.
   * @param account - Ads account where the ad will be created.
   * @param adSetExternalId - Optional parent ad set external ID.
   * @param creativeExternalId - Optional creative external ID to associate.
   * @param payload - Optional ad creation payload.
   * @returns Object indicating success, a message, the new external ID, and an optional error.
   */
  async createAd(
    account: AdAccount,
    adSetExternalId?: string,
    creativeExternalId?: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    try {
      const creds = this.getCreds(account);
      if (!creds) return { ok: false, message: 'Credenciales OAuth 1.0a de X Ads no configuradas', error: 'missing_credentials' };

      let tweetId = payload?.tweet_id || creativeExternalId;
      // Fallback: if no tweet_id is provided but text is, publish a draft tweet and promote it.
      if (!tweetId && payload?.text) {
        const tweetRes = await this.createTweet(creds, String(payload.text));
        if (!tweetRes.ok) return { ok: false, message: tweetRes.message, error: tweetRes.error };
        tweetId = tweetRes.externalId;
      }
      if (!tweetId) {
        return { ok: false, message: 'Se requiere tweet_id o text para crear un Promoted Tweet en X', error: 'missing_tweet_id' };
      }

      const url = `${this.baseUrl}/accounts/${encodeURIComponent(account.ad_account_id)}/promoted_tweets`;
      const body: Record<string, any> = {
        line_item_id: adSetExternalId || payload?.line_item_id,
        tweet_id: tweetId,
      };
      if (payload?.status) body.entity_status = this.mapStatus(String(payload.status));

      const res = await xSignedFetch<any>('POST', url, creds, body);
      if (res.error || res.status >= 400) {
        return apiFail('Error creando Promoted Tweet en X', this.apiErrorMessage(res.error));
      }
      const externalId = res.body?.data?.id || res.body?.id || '';
      return { ok: true, message: 'Promoted Tweet creado en X Ads', externalId: String(externalId) };
    } catch (err: any) {
      return { ok: false, message: 'Error creando Promoted Tweet en X Ads', error: err?.message || String(err) };
    }
  }

  /**
   * Updates an existing ad in the X Ads ad account.
   * @param account - Ads account that owns the ad.
   * @param externalId - External identifier of the ad to update.
   * @param payload - Optional update payload.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateAd(
    account: AdAccount,
    externalId: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    try {
      const creds = this.getCreds(account);
      if (!creds) return { ok: false, message: 'Credenciales OAuth 1.0a de X Ads no configuradas', error: 'missing_credentials' };

      const url = `${this.baseUrl}/accounts/${encodeURIComponent(account.ad_account_id)}/promoted_tweets/${encodeURIComponent(externalId)}`;
      const body: Record<string, any> = {};
      if (payload?.status) body.entity_status = this.mapStatus(String(payload.status));

      const res = await xSignedFetch<any>('PUT', url, creds, body);
      if (res.error || res.status >= 400) {
        return apiFail('Error actualizando Promoted Tweet en X', this.apiErrorMessage(res.error));
      }
      return { ok: true, message: 'Promoted Tweet actualizado en X Ads', externalId };
    } catch (err: any) {
      return { ok: false, message: 'Error actualizando Promoted Tweet en X Ads', error: err?.message || String(err) };
    }
  }

  /**
   * Publish a tweet on behalf of the user to use as promoted tweet creative.
   *
   * @summary Called as a fallback when createAd receives text but no tweet_id.
   * @param creds - OAuth 1.0a credentials.
   * @param text - Tweet text, truncated to X's 280-character limit.
   * @returns Operation result with the new tweet id.
   * @example
   * const tweet = await this.createTweet(creds, 'Hello world');
   */
  private async createTweet(
    creds: OAuth1Credentials,
    text: string
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    try {
      const url = 'https://api.twitter.com/2/tweets';
      const body = { text: text.slice(0, 280) };
      const res = await xSignedFetch<any>('POST', url, creds, body as any);
      if (res.error || res.status >= 400) {
        return apiFail('Error publicando tweet en X', this.apiErrorMessage(res.error));
      }
      const externalId = res.body?.data?.id || '';
      return { ok: true, message: 'Tweet publicado', externalId: String(externalId) };
    } catch (err: any) {
      return { ok: false, message: 'Error publicando tweet en X', error: err?.message || String(err) };
    }
  }

  /**
   * Creates a creative in the X Ads ad account.
   * @param account - Ads account where the creative will be created.
   * @param payload - Optional creative creation payload.
   * @returns Object indicating success, a message, the new external ID, and an optional error.
   */
  async createCreative(
    account: AdAccount,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    try {
      const creds = this.getCreds(account);
      if (!creds) return { ok: false, message: 'Credenciales OAuth 1.0a de X Ads no configuradas', error: 'missing_credentials' };

      const url = `${this.baseUrl}/accounts/${encodeURIComponent(account.ad_account_id)}/cards`;
      const body: Record<string, any> = {
        name: payload?.name || 'Card sin nombre',
      };
      const cardType = String(payload?.card_type || 'WEBSITE').toUpperCase();
      if (cardType === 'VIDEO_WEBSITE' || payload?.video_url) {
        body.components = payload?.components || [
          { type: 'MEDIA', media_key: payload?.media_key || '' },
          { type: 'DETAILS', title: payload?.title || '', destination: { type: 'WEBSITE', url: payload?.url || '' } },
          { type: 'CTA', cta: payload?.call_to_action || 'LEARN_MORE' },
        ];
      } else {
        body.components = payload?.components || [
          { type: 'MEDIA', media_key: payload?.media_key || '' },
          { type: 'DETAILS', title: payload?.title || '', destination: { type: 'WEBSITE', url: payload?.url || '' } },
          { type: 'CTA', cta: payload?.call_to_action || 'LEARN_MORE' },
        ];
      }

      const res = await xSignedFetch<any>('POST', url, creds, body);
      if (res.error || res.status >= 400) {
        return apiFail('Error creando Card en X', this.apiErrorMessage(res.error));
      }
      const externalId = res.body?.data?.id || res.body?.id || res.body?.data?.card_uri || '';
      return { ok: true, message: 'Card creada en X Ads', externalId: String(externalId) };
    } catch (err: any) {
      return { ok: false, message: 'Error creando Card en X Ads', error: err?.message || String(err) };
    }
  }

  /**
   * Updates an existing creative in the X Ads ad account.
   * @param account - Ads account that owns the creative.
   * @param externalId - External identifier of the creative to update.
   * @param payload - Optional update payload.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateCreative(
    account: AdAccount,
    externalId: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    try {
      const creds = this.getCreds(account);
      if (!creds) return { ok: false, message: 'Credenciales OAuth 1.0a de X Ads no configuradas', error: 'missing_credentials' };

      const url = `${this.baseUrl}/accounts/${encodeURIComponent(account.ad_account_id)}/cards/${encodeURIComponent(externalId)}`;
      const body: Record<string, any> = {};
      if (payload?.name) body.name = payload.name;
      if (payload?.components) body.components = payload.components;

      const res = await xSignedFetch<any>('PUT', url, creds, body);
      if (res.error || res.status >= 400) {
        return apiFail('Error actualizando Card en X', this.apiErrorMessage(res.error));
      }
      return { ok: true, message: 'Card actualizada en X Ads', externalId };
    } catch (err: any) {
      return { ok: false, message: 'Error actualizando Card en X Ads', error: err?.message || String(err) };
    }
  }

  /**
   * Updates the status of an existing campaign in the X Ads ad account.
   * @param account - Ads account that owns the campaign.
   * @param externalId - External identifier of the campaign to update.
   * @param status - Target status for the campaign.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateCampaignStatus(
    account: AdAccount,
    externalId: string,
    status: string
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return this.updateCampaign(account, externalId, { status });
  }

  /**
   * Updates the status of an existing ad set (or equivalent entity) in the X Ads ad account.
   * @param account - Ads account that owns the ad set.
   * @param externalId - External identifier of the ad set to update.
   * @param status - Target status for the ad set.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateAdSetStatus(
    account: AdAccount,
    externalId: string,
    status: string
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return this.updateAdSet(account, externalId, { status });
  }

  /**
   * Updates the status of an existing ad in the X Ads ad account.
   * @param account - Ads account that owns the ad.
   * @param externalId - External identifier of the ad to update.
   * @param status - Target status for the ad.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateAdStatus(
    account: AdAccount,
    externalId: string,
    status: string
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return this.updateAd(account, externalId, { status });
  }

  /**
   * Updates the status of an existing creative in the X Ads ad account.
   * @param account - Ads account that owns the creative.
   * @param externalId - External identifier of the creative to update.
   * @param status - Target status for the creative.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateCreativeStatus(
    account: AdAccount,
    externalId: string,
    status: string
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return this.updateCreative(account, externalId, { status });
  }

  /**
   * Creates an audience in the X Ads ad account.
   * @param account - Ads account where the audience will be created.
   * @param payload - Optional audience creation payload.
   * @returns Object indicating success, a message, the new external ID, and an optional error.
   */
  async createAudience(
    account: AdAccount,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    try {
      const creds = this.getCreds(account);
      if (!creds) return { ok: false, message: 'Credenciales OAuth 1.0a de X Ads no configuradas', error: 'missing_credentials' };

      const url = `${this.baseUrl}/accounts/${encodeURIComponent(account.ad_account_id)}/tailored_audiences`;
      const body: Record<string, any> = {
        name: payload?.name || 'Audiencia X sin nombre',
        list_type: payload?.list_type || 'EMAIL',
      };

      const res = await xSignedFetch<any>('POST', url, creds, body);
      if (res.error || res.status >= 400) {
        return apiFail('Error creando Tailored Audience en X', this.apiErrorMessage(res.error));
      }
      const externalId = res.body?.data?.id || res.body?.id || '';
      return { ok: true, message: 'Tailored Audience creada en X Ads', externalId: String(externalId) };
    } catch (err: any) {
      return { ok: false, message: 'Error creando Tailored Audience en X Ads', error: err?.message || String(err) };
    }
  }

  /**
   * Adds users to an existing audience in the X Ads ad account.
   * @param account - Ads account that owns the audience.
   * @param externalAudienceId - External identifier of the audience to update.
   * @param users - List of users to add to the audience.
   * @returns Object indicating success, a message, and an optional error.
   */
  async addAudienceUsers(
    account: AdAccount,
    externalAudienceId: string,
    users: any[]
  ): Promise<{ ok: boolean; message: string; error?: string }> {
    try {
      const creds = this.getCreds(account);
      if (!creds) return { ok: false, message: 'Credenciales OAuth 1.0a de X Ads no configuradas', error: 'missing_credentials' };

      const url = `${this.baseUrl}/accounts/${encodeURIComponent(account.ad_account_id)}/tailored_audiences/${encodeURIComponent(externalAudienceId)}/users`;
      const body: Record<string, any> = {
        operation_type: 'Update',
        params: {
          users: users.map((u) => (typeof u === 'string' ? u : u.id || u.email || u.handle)).filter(Boolean),
        },
      };

      const res = await xSignedFetch<any>('POST', url, creds, body);
      if (res.error || res.status >= 400) {
        return apiFail('Error agregando usuarios a Tailored Audience en X', this.apiErrorMessage(res.error));
      }
      return { ok: true, message: 'Usuarios agregados a Tailored Audience en X Ads' };
    } catch (err: any) {
      return { ok: false, message: 'Error agregando usuarios a Tailored Audience en X Ads', error: err?.message || String(err) };
    }
  }
}

// --------------------------------------------------------------------------
// TikTok Ads Connector
// --------------------------------------------------------------------------

/**
 * Connector for TikTok for Business Ads API.
 *
 * @summary Uses OAuth 2.0 access tokens against TikTok Business API v1.3.
 *   Exposes static helpers for authorization, code exchange and token refresh.
 * @example
 * const connector = new TikTokAdsConnector();
 * const campaigns = await connector.listCampaigns(account);
 */
export class TikTokAdsConnector extends BaseAdsConnector {
  protected readonly network = 'tiktok_ads';
  private readonly baseUrl = 'https://business-api.tiktok.com/open_api/v1.3';
  private readonly authUrl = 'https://business-api.tiktok.com/open_api/v1.3/oauth/authorize';
  private readonly tokenUrl = 'https://business-api.tiktok.com/open_api/v1.3/oauth/access_token';
  private readonly refreshUrl = 'https://business-api.tiktok.com/open_api/v1.3/oauth/refresh_token';

  private authHeaders(token: string): Record<string, string> {
    return { 'Access-Token': token };
  }

  private apiErrorMessage(error: any): string {
    if (!error) return 'Error desconocido';
    if (typeof error === 'string') return error;
    const msg = error.message || error.msg;
    if (msg) return msg;
    return JSON.stringify(error);
  }

  /**
   * Builds the OAuth authorization URL for TikTok Ads.
   * @param state - OAuth state parameter to include in the URL.
   * @returns Authorization URL string.
   */
  /**
   * Build the TikTok OAuth authorization URL.
   *
   * @summary Constructs the /oauth/authorize URL with app id, redirect URI,
   *   state and requested scopes.
   * @param state - OAuth state parameter to protect against CSRF.
   * @returns Authorization URL string.
   * @example
   * const url = TikTokAdsConnector.getAuthUrl('random-state');
   */
  /**
   * Build the Pinterest OAuth authorization URL.
   *
   * @summary Constructs the /oauth URL with client id, redirect URI,
   *   response_type, scopes and state.
   * @param state - OAuth state parameter to protect against CSRF.
   * @returns Authorization URL string.
   * @example
   * const url = PinterestAdsConnector.getAuthUrl('random-state');
   */
  static getAuthUrl(state: string): string {
    const params = new URLSearchParams({
      app_id: config.tiktok.clientKey,
      redirect_uri: config.tiktok.redirectUri,
      state,
      scope: 'ads_read,ads_management',
    });
    return `https://business-api.tiktok.com/open_api/v1.3/oauth/authorize?${params.toString()}`;
  }

  /**
   * Exchanges an OAuth authorization code for access and refresh tokens for TikTok Ads.
   * @param code - Authorization code returned by the OAuth provider.
   * @returns Object indicating success, token details, and an optional error.
   */
  /**
   * Exchange an OAuth authorization code for TikTok access/refresh tokens.
   *
   * @summary Implements TikTok's app_id/secret/auth_code token exchange.
   * @param code - Authorization code returned by TikTok.
   * @returns Token details or an error description.
   * @example
   * const tokens = await TikTokAdsConnector.exchangeCode('auth-code');
   */
  static async exchangeCode(code: string): Promise<{ ok: boolean; accessToken?: string; refreshToken?: string; advertiserId?: string; error?: string }> {
    try {
      if (!config.tiktok.clientKey || !config.tiktok.clientSecret) {
        return { ok: false, error: 'TikTok credentials no configuradas' };
      }
      const res = await fetchWithBackoff<any>(
        'https://business-api.tiktok.com/open_api/v1.3/oauth/access_token',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            app_id: config.tiktok.clientKey,
            secret: config.tiktok.clientSecret,
            auth_code: code,
          }),
        },
        'tiktok_ads'
      );
      if (res.error || res.status >= 400 || !res.body) {
        return { ok: false, error: JSON.stringify(res.error || res.body) };
      }
      const data = res.body.data || res.body;
      return {
        ok: true,
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
        advertiserId: data.advertiser_id,
      };
    } catch (err: any) {
      return { ok: false, error: err?.message || String(err) };
    }
  }

  /**
   * Refreshes an OAuth access token for TikTok Ads using a refresh token.
   * @param refreshToken - Refresh token returned by a previous token exchange.
   * @returns Object indicating success, the new token details, and an optional error.
   */
  /**
   * Refresh a TikTok OAuth access token.
   *
   * @summary Calls TikTok's /oauth/refresh_token endpoint using app credentials.
   * @param refreshToken - Refresh token from a previous exchange.
   * @returns New token details or an error description.
   * @example
   * const tokens = await TikTokAdsConnector.refreshToken('refresh-token');
   */
  static async refreshToken(refreshToken: string): Promise<{ ok: boolean; accessToken?: string; refreshToken?: string; error?: string }> {
    try {
      if (!config.tiktok.clientKey || !config.tiktok.clientSecret) {
        return { ok: false, error: 'TikTok credentials no configuradas' };
      }
      const res = await fetchWithBackoff<any>(
        'https://business-api.tiktok.com/open_api/v1.3/oauth/refresh_token',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            app_id: config.tiktok.clientKey,
            secret: config.tiktok.clientSecret,
            refresh_token: refreshToken,
          }),
        },
        'tiktok_ads'
      );
      if (res.error || res.status >= 400 || !res.body) {
        return { ok: false, error: JSON.stringify(res.error || res.body) };
      }
      const data = res.body.data || res.body;
      return {
        ok: true,
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
      };
    } catch (err: any) {
      return { ok: false, error: err?.message || String(err) };
    }
  }

  /**
   * Verifies that the connector can authenticate against TikTok Ads.
   * @param account - Ads account to test.
   * @returns Object indicating whether the connection succeeded and a message or error.
   */
  async testConnection(account: AdAccount): Promise<{ ok: boolean; message?: string; error?: string }> {
    try {
      const token = this.getAccessToken(account);
      if (!token) return { ok: false, error: 'Token de acceso no disponible' };

      const url = `${this.baseUrl}/advertiser/info?advertiser_ids=${encodeURIComponent(
        JSON.stringify([account.ad_account_id])
      )}`;
      const res = await fetchWithBackoff<{ data?: { list?: any[] } }>(url, { headers: this.authHeaders(token) }, 'tiktok_ads');
      if (res.error || res.status >= 400) return { ok: false, error: this.apiErrorMessage(res.error) };
      return {
        ok: true,
        message: `Conectado a TikTok Ads: ${res.body?.data?.list?.[0]?.name || account.ad_account_id}`,
      };
    } catch (err: any) {
      return { ok: false, error: err?.message || String(err) };
    }
  }

  /**
   * Lists campaigns from the TikTok Ads ad account.
   * @param account - Ads account whose campaigns will be listed.
   * @returns Object indicating success, the campaign items, and an optional error.
   */
  async listCampaigns(account: AdAccount): Promise<{ ok: boolean; items: any[]; error?: string }> {
    try {
      const token = this.getAccessToken(account);
      if (!token) return { ok: false, items: [], error: 'Token de acceso no disponible' };

      const url = `${this.baseUrl}/campaign/get?advertiser_id=${encodeURIComponent(account.ad_account_id)}`;
      const res = await fetchWithBackoff<{ data?: { list?: any[] } }>(url, { headers: this.authHeaders(token) }, 'tiktok_ads');
      if (res.error || res.status >= 400) return { ok: false, items: [], error: this.apiErrorMessage(res.error) };
      return { ok: true, items: res.body?.data?.list ?? [] };
    } catch (err: any) {
      return listFail(err);
    }
  }

  /**
   * Lists ad sets (or equivalent entities) from the TikTok Ads ad account.
   * @param account - Ads account whose ad sets will be listed.
   * @param campaignExternalId - Optional campaign external ID to filter ad sets.
   * @returns Object indicating success, the ad set items, and an optional error.
   */
  async listAdSets(
    account: AdAccount,
    campaignExternalId?: string
  ): Promise<{ ok: boolean; items: any[]; error?: string }> {
    try {
      const token = this.getAccessToken(account);
      if (!token) return { ok: false, items: [], error: 'Token de acceso no disponible' };

      let url = `${this.baseUrl}/adgroup/get?advertiser_id=${encodeURIComponent(account.ad_account_id)}`;
      if (campaignExternalId) url += `&campaign_ids=${encodeURIComponent(JSON.stringify([campaignExternalId]))}`;

      const res = await fetchWithBackoff<{ data?: { list?: any[] } }>(url, { headers: this.authHeaders(token) }, 'tiktok_ads');
      if (res.error || res.status >= 400) return { ok: false, items: [], error: this.apiErrorMessage(res.error) };
      return { ok: true, items: res.body?.data?.list ?? [] };
    } catch (err: any) {
      return listFail(err);
    }
  }

  /**
   * Lists ads from the TikTok Ads ad account.
   * @param account - Ads account whose ads will be listed.
   * @param adSetExternalId - Optional ad set external ID to filter ads.
   * @returns Object indicating success, the ad items, and an optional error.
   */
  async listAds(account: AdAccount, adSetExternalId?: string): Promise<{ ok: boolean; items: any[]; error?: string }> {
    try {
      const token = this.getAccessToken(account);
      if (!token) return { ok: false, items: [], error: 'Token de acceso no disponible' };

      let url = `${this.baseUrl}/ad/get?advertiser_id=${encodeURIComponent(account.ad_account_id)}`;
      if (adSetExternalId) url += `&adgroup_ids=${encodeURIComponent(JSON.stringify([adSetExternalId]))}`;

      const res = await fetchWithBackoff<{ data?: { list?: any[] } }>(url, { headers: this.authHeaders(token) }, 'tiktok_ads');
      if (res.error || res.status >= 400) return { ok: false, items: [], error: this.apiErrorMessage(res.error) };
      return { ok: true, items: res.body?.data?.list ?? [] };
    } catch (err: any) {
      return listFail(err);
    }
  }

  /**
   * Lists creatives from the TikTok Ads ad account.
   * @param account - Ads account whose creatives will be listed.
   * @returns Object indicating success, the creative items, and an optional error.
   */
  async listCreatives(account: AdAccount): Promise<{ ok: boolean; items: any[]; error?: string }> {
    try {
      const token = this.getAccessToken(account);
      if (!token) return { ok: false, items: [], error: 'Token de acceso no disponible' };

      const url = `${this.baseUrl}/creative/get?advertiser_id=${encodeURIComponent(account.ad_account_id)}`;
      const res = await fetchWithBackoff<{ data?: { list?: any[] } }>(url, { headers: this.authHeaders(token) }, 'tiktok_ads');
      if (res.error || res.status >= 400) return { ok: false, items: [], error: this.apiErrorMessage(res.error) };
      return { ok: true, items: res.body?.data?.list ?? [] };
    } catch (err: any) {
      return listFail(err);
    }
  }

  /**
   * Lists audiences from the TikTok Ads ad account.
   * @param account - Ads account whose audiences will be listed.
   * @returns Object indicating success, the audience items, and an optional error.
   */
  async listAudiences(account: AdAccount): Promise<{ ok: boolean; items: any[]; error?: string }> {
    try {
      const token = this.getAccessToken(account);
      if (!token) return { ok: false, items: [], error: 'Token de acceso no disponible' };

      const url = `${this.baseUrl}/dmp/custom_audience/list?advertiser_id=${encodeURIComponent(
        account.ad_account_id
      )}`;
      const res = await fetchWithBackoff<{ data?: { list?: any[] } }>(url, { headers: this.authHeaders(token) }, 'tiktok_ads');
      if (res.error || res.status >= 400) return { ok: false, items: [], error: this.apiErrorMessage(res.error) };
      return { ok: true, items: res.body?.data?.list ?? [] };
    } catch (err: any) {
      return listFail(err);
    }
  }

  /**
   * Fetches performance metrics from TikTok Ads for the requested date range and filters.
   * @param account - Ads account to fetch metrics from.
   * @param params - Date range and optional entity filters.
   * @returns Object indicating success, the metric rows, and an optional error.
   */
  async getMetrics(
    account: AdAccount,
    params: {
      since: string;
      until: string;
      campaignExternalId?: string;
      adSetExternalId?: string;
      adExternalId?: string;
    }
  ): Promise<{ ok: boolean; metrics: AdsMetricRow[]; error?: string }> {
    try {
      const token = this.getAccessToken(account);
      if (!token) return { ok: false, metrics: [], error: 'Token de acceso no disponible' };

      const metrics = JSON.stringify([
        'spend',
        'cpc',
        'cpm',
        'ctr',
        'impressions',
        'clicks',
        'reach',
        'conversion',
        'video_views',
      ]);
      const dimensions = JSON.stringify(['ad_id']);
      let url =
        `${this.baseUrl}/report/integrated/get?advertiser_id=${encodeURIComponent(account.ad_account_id)}` +
        `&data_level=AUCTION_AD&start_date=${encodeURIComponent(params.since)}` +
        `&end_date=${encodeURIComponent(params.until)}` +
        `&metrics=${encodeURIComponent(metrics)}` +
        `&dimensions=${encodeURIComponent(dimensions)}`;

      if (params.campaignExternalId) {
        url += `&filtering=${encodeURIComponent(
          JSON.stringify([{ field_name: 'campaign_id', filter_type: 'IN', filter_value: [params.campaignExternalId] }])
        )}`;
      }

      const res = await fetchWithBackoff<{ data?: { list?: any[] } }>(url, { headers: this.authHeaders(token) }, 'tiktok_ads');
      if (res.error || res.status >= 400) return { ok: false, metrics: [], error: this.apiErrorMessage(res.error) };

      const rows: AdsMetricRow[] = (res.body?.data?.list ?? []).map((item: any) => {
        const m = item.metrics || {};
        const d = item.dimensions || {};
        return {
          date: d.stat_time_day || params.since,
          network: this.network,
          impressions: Number(m.impressions || 0),
          clicks: Number(m.clicks || 0),
          spend: Number(m.spend || 0),
          conversions: Number(m.conversion || 0),
          ctr: m.ctr != null ? Number(m.ctr) : null,
          cpc: m.cpc != null ? Number(m.cpc) : null,
          cpm: m.cpm != null ? Number(m.cpm) : null,
          reach: m.reach != null ? Number(m.reach) : null,
          frequency: m.frequency != null ? Number(m.frequency) : null,
          video_views: m.video_views != null ? Number(m.video_views) : null,
          engagement: m.engagement != null ? Number(m.engagement) : null,
          raw: item,
        };
      });

      return { ok: true, metrics: rows };
    } catch (err: any) {
      return { ok: false, metrics: [], error: err?.message || String(err) };
    }
  }

  private mapObjective(objective?: string): string {
    const map: Record<string, string> = {
      AWARENESS: 'REACH',
      TRAFFIC: 'LANDING_PAGE',
      ENGAGEMENT: 'TRAFFIC',
      LEADS: 'CONVERSIONS',
      SALES: 'CONVERSIONS',
      APP_INSTALLS: 'APP_PROMOTION',
      CONVERSIONS: 'CONVERSIONS',
      APP_PROMOTION: 'APP_PROMOTION',
      VIDEO_VIEWS: 'VIDEO_VIEW',
      REACH: 'REACH',
    };
    return map[String(objective || '').toUpperCase()] || String(objective || 'REACH');
  }

  private mapStatus(status?: string): string {
    const s = String(status || '').toUpperCase();
    if (s === 'ACTIVE') return 'ENABLE';
    if (s === 'PAUSED') return 'DISABLE';
    if (s === 'ARCHIVED') return 'DELETE';
    return 'ENABLE';
  }

  /**
   * Normalize a budget amount for TikTok Ads.
   *
   * @summary Validates the value and returns it as a finite non-negative number.
   * @param amount - Budget amount.
   * @returns Normalized number or undefined.
   * @example
   * const budget = this.normalizeBudget(50);
   */
  /**
   * Convert a budget amount to Pinterest micro-currency integer.
   *
   * @summary Pinterest expects spend caps in micro-units (value * 1,000,000).
   * @param amount - Budget amount.
   * @returns Micro-unit integer or undefined.
   * @example
   * const micro = this.normalizeBudget(10.5);
   */
  private normalizeBudget(amount?: number | string | null): number | undefined {
    if (amount == null) return undefined;
    const v = Number(amount);
    return Number.isFinite(v) && v >= 0 ? v : undefined;
  }

  /**
   * POST JSON to a TikTok Business API endpoint with retries.
   *
   * @summary Attaches the Access-Token header and delegates to fetchWithBackoff.
   * @param path - API path (e.g. '/campaign/create/').
   * @param account - Ads account whose token will be used.
   * @param body - JSON-serializable request body.
   * @returns Raw response details.
   * @example
   * const res = await this.postJson<any>('/campaign/create/', account, body);
   */
  private async postJson<T>(path: string, account: AdAccount, body: Record<string, any>): Promise<{ response: Response; body: T | null; error?: any; status: number }> {
    const token = this.getAccessToken(account);
    if (!token) return { response: null as any, body: null, error: 'Token de acceso no disponible', status: 0 };
    const url = `${this.baseUrl}${path}`;
    return fetchWithBackoff<T>(
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Access-Token': token,
        },
        body: JSON.stringify(body),
      },
      'tiktok_ads'
    );
  }

  /**
   * Creates a campaign in the TikTok Ads ad account.
   * @param account - Ads account where the campaign will be created.
   * @param payload - Optional campaign creation payload.
   * @returns Object indicating success, a message, the new external ID, and an optional error.
   */
  async createCampaign(
    account: AdAccount,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    try {
      const body: Record<string, any> = {
        advertiser_id: account.ad_account_id,
        campaign_name: payload?.name || 'Campaña TikTok sin nombre',
        objective_type: this.mapObjective(String(payload?.objective || '')),
        budget_mode: String(payload?.budget_type || 'daily').toUpperCase() === 'LIFETIME' ? 'BUDGET_MODE_TOTAL' : 'BUDGET_MODE_DAY',
        budget: this.normalizeBudget(payload?.budget_amount as any) ?? 0,
      };
      if (payload?.status) body.status = this.mapStatus(String(payload.status));

      const res = await this.postJson<any>('/campaign/create/', account, body);
      if (res.error || res.status >= 400) {
        return apiFail('Error creando campaña en TikTok', this.apiErrorMessage(res.error));
      }
      const externalId = res.body?.data?.campaign_id || res.body?.data?.id || '';
      return { ok: true, message: 'Campaña creada en TikTok Ads', externalId: String(externalId) };
    } catch (err: any) {
      return { ok: false, message: 'Error creando campaña en TikTok Ads', error: err?.message || String(err) };
    }
  }

  /**
   * Updates an existing campaign in the TikTok Ads ad account.
   * @param account - Ads account that owns the campaign.
   * @param externalId - External identifier of the campaign to update.
   * @param payload - Optional update payload.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateCampaign(
    account: AdAccount,
    externalId: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    try {
      const body: Record<string, any> = {
        advertiser_id: account.ad_account_id,
        campaign_id: externalId,
      };
      if (payload?.name) body.campaign_name = payload.name;
      if (payload?.status) body.status = this.mapStatus(String(payload.status));
      if (payload?.budget_amount != null) body.budget = this.normalizeBudget(payload.budget_amount as any);

      const res = await this.postJson<any>('/campaign/update/', account, body);
      if (res.error || res.status >= 400) {
        return apiFail('Error actualizando campaña en TikTok', this.apiErrorMessage(res.error));
      }
      return { ok: true, message: 'Campaña actualizada en TikTok Ads', externalId };
    } catch (err: any) {
      return { ok: false, message: 'Error actualizando campaña en TikTok Ads', error: err?.message || String(err) };
    }
  }

  /**
   * Creates an ad set (or equivalent entity) in the TikTok Ads ad account.
   * @param account - Ads account where the ad set will be created.
   * @param campaignExternalId - Optional parent campaign external ID.
   * @param payload - Optional ad set creation payload.
   * @returns Object indicating success, a message, the new external ID, and an optional error.
   */
  async createAdSet(
    account: AdAccount,
    campaignExternalId?: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    try {
      const body: Record<string, any> = {
        advertiser_id: account.ad_account_id,
        campaign_id: campaignExternalId || payload?.campaign_id,
        adgroup_name: payload?.name || 'Ad Group TikTok sin nombre',
      };
      if (payload?.status) body.status = this.mapStatus(String(payload.status));
      if (payload?.budget_amount != null) body.budget = this.normalizeBudget(payload.budget_amount as any);
      if (payload?.bid_amount != null) body.bid_price = this.normalizeBudget(payload.bid_amount as any);
      if (payload?.optimization_goal) body.optimization_goal = payload.optimization_goal;
      if (payload?.targeting) body.targeting = payload.targeting;
      if (payload?.placement) body.placement = payload.placement;

      const res = await this.postJson<any>('/adgroup/create/', account, body);
      if (res.error || res.status >= 400) {
        return apiFail('Error creando ad group en TikTok', this.apiErrorMessage(res.error));
      }
      const externalId = res.body?.data?.adgroup_id || res.body?.data?.id || '';
      return { ok: true, message: 'Ad Group creado en TikTok Ads', externalId: String(externalId) };
    } catch (err: any) {
      return { ok: false, message: 'Error creando ad group en TikTok Ads', error: err?.message || String(err) };
    }
  }

  /**
   * Updates an existing ad set (or equivalent entity) in the TikTok Ads ad account.
   * @param account - Ads account that owns the ad set.
   * @param externalId - External identifier of the ad set to update.
   * @param payload - Optional update payload.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateAdSet(
    account: AdAccount,
    externalId: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    try {
      const body: Record<string, any> = {
        advertiser_id: account.ad_account_id,
        adgroup_id: externalId,
      };
      if (payload?.name) body.adgroup_name = payload.name;
      if (payload?.status) body.status = this.mapStatus(String(payload.status));
      if (payload?.budget_amount != null) body.budget = this.normalizeBudget(payload.budget_amount as any);
      if (payload?.bid_amount != null) body.bid_price = this.normalizeBudget(payload.bid_amount as any);

      const res = await this.postJson<any>('/adgroup/update/', account, body);
      if (res.error || res.status >= 400) {
        return apiFail('Error actualizando ad group en TikTok', this.apiErrorMessage(res.error));
      }
      return { ok: true, message: 'Ad Group actualizado en TikTok Ads', externalId };
    } catch (err: any) {
      return { ok: false, message: 'Error actualizando ad group en TikTok Ads', error: err?.message || String(err) };
    }
  }

  /**
   * Creates an ad in the TikTok Ads ad account.
   * @param account - Ads account where the ad will be created.
   * @param adSetExternalId - Optional parent ad set external ID.
   * @param creativeExternalId - Optional creative external ID to associate.
   * @param payload - Optional ad creation payload.
   * @returns Object indicating success, a message, the new external ID, and an optional error.
   */
  async createAd(
    account: AdAccount,
    adSetExternalId?: string,
    creativeExternalId?: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    try {
      const body: Record<string, any> = {
        advertiser_id: account.ad_account_id,
        adgroup_id: adSetExternalId || payload?.adgroup_id,
        ad_name: payload?.name || 'Ad TikTok sin nombre',
      };
      if (payload?.status) body.status = this.mapStatus(String(payload.status));
      if (creativeExternalId || payload?.creative_id) body.creative_id = creativeExternalId || payload?.creative_id;
      if (payload?.identity_id) body.identity_id = payload.identity_id;
      if (payload?.ad_format) body.ad_format = payload.ad_format;

      const res = await this.postJson<any>('/ad/create/', account, body);
      if (res.error || res.status >= 400) {
        return apiFail('Error creando ad en TikTok', this.apiErrorMessage(res.error));
      }
      const externalId = res.body?.data?.ad_id || res.body?.data?.id || '';
      return { ok: true, message: 'Ad creado en TikTok Ads', externalId: String(externalId) };
    } catch (err: any) {
      return { ok: false, message: 'Error creando ad en TikTok Ads', error: err?.message || String(err) };
    }
  }

  /**
   * Updates an existing ad in the TikTok Ads ad account.
   * @param account - Ads account that owns the ad.
   * @param externalId - External identifier of the ad to update.
   * @param payload - Optional update payload.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateAd(
    account: AdAccount,
    externalId: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    try {
      const body: Record<string, any> = {
        advertiser_id: account.ad_account_id,
        ad_id: externalId,
      };
      if (payload?.name) body.ad_name = payload.name;
      if (payload?.status) body.status = this.mapStatus(String(payload.status));

      const res = await this.postJson<any>('/ad/update/', account, body);
      if (res.error || res.status >= 400) {
        return apiFail('Error actualizando ad en TikTok', this.apiErrorMessage(res.error));
      }
      return { ok: true, message: 'Ad actualizado en TikTok Ads', externalId };
    } catch (err: any) {
      return { ok: false, message: 'Error actualizando ad en TikTok Ads', error: err?.message || String(err) };
    }
  }

  /**
   * Creates a creative in the TikTok Ads ad account.
   * @param account - Ads account where the creative will be created.
   * @param payload - Optional creative creation payload.
   * @returns Object indicating success, a message, the new external ID, and an optional error.
   */
  async createCreative(
    account: AdAccount,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    try {
      const body: Record<string, any> = {
        advertiser_id: account.ad_account_id,
        creative_name: payload?.name || 'Creativo TikTok sin nombre',
      };
      if (payload?.title) body.title = payload.title;
      if (payload?.body) body.ad_text = payload.body;
      if (payload?.call_to_action) body.call_to_action = payload.call_to_action;
      if (payload?.image_url) body.image_url = payload.image_url;
      if (payload?.video_id) body.video_id = payload.video_id;
      if (payload?.landing_page_url) body.landing_page_url = payload.landing_page_url;

      const res = await this.postJson<any>('/creative/create/', account, body);
      if (res.error || res.status >= 400) {
        return apiFail('Error creando creativo en TikTok', this.apiErrorMessage(res.error));
      }
      const externalId = res.body?.data?.creative_id || res.body?.data?.id || '';
      return { ok: true, message: 'Creativo creado en TikTok Ads', externalId: String(externalId) };
    } catch (err: any) {
      return { ok: false, message: 'Error creando creativo en TikTok Ads', error: err?.message || String(err) };
    }
  }

  /**
   * Updates an existing creative in the TikTok Ads ad account.
   * @param account - Ads account that owns the creative.
   * @param externalId - External identifier of the creative to update.
   * @param payload - Optional update payload.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateCreative(
    account: AdAccount,
    externalId: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    try {
      const body: Record<string, any> = {
        advertiser_id: account.ad_account_id,
        creative_id: externalId,
      };
      if (payload?.name) body.creative_name = payload.name;
      if (payload?.title) body.title = payload.title;
      if (payload?.body) body.ad_text = payload.body;

      const res = await this.postJson<any>('/creative/update/', account, body);
      if (res.error || res.status >= 400) {
        return apiFail('Error actualizando creativo en TikTok', this.apiErrorMessage(res.error));
      }
      return { ok: true, message: 'Creativo actualizado en TikTok Ads', externalId };
    } catch (err: any) {
      return { ok: false, message: 'Error actualizando creativo en TikTok Ads', error: err?.message || String(err) };
    }
  }

  /**
   * Updates the status of an existing campaign in the TikTok Ads ad account.
   * @param account - Ads account that owns the campaign.
   * @param externalId - External identifier of the campaign to update.
   * @param status - Target status for the campaign.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateCampaignStatus(
    account: AdAccount,
    externalId: string,
    status: string
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return this.updateCampaign(account, externalId, { status });
  }

  /**
   * Updates the status of an existing ad set (or equivalent entity) in the TikTok Ads ad account.
   * @param account - Ads account that owns the ad set.
   * @param externalId - External identifier of the ad set to update.
   * @param status - Target status for the ad set.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateAdSetStatus(
    account: AdAccount,
    externalId: string,
    status: string
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return this.updateAdSet(account, externalId, { status });
  }

  /**
   * Updates the status of an existing ad in the TikTok Ads ad account.
   * @param account - Ads account that owns the ad.
   * @param externalId - External identifier of the ad to update.
   * @param status - Target status for the ad.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateAdStatus(
    account: AdAccount,
    externalId: string,
    status: string
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return this.updateAd(account, externalId, { status });
  }

  /**
   * Updates the status of an existing creative in the TikTok Ads ad account.
   * @param account - Ads account that owns the creative.
   * @param externalId - External identifier of the creative to update.
   * @param status - Target status for the creative.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateCreativeStatus(
    account: AdAccount,
    externalId: string,
    status: string
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return this.updateCreative(account, externalId, { status });
  }

  /**
   * Creates an audience in the TikTok Ads ad account.
   * @param account - Ads account where the audience will be created.
   * @param payload - Optional audience creation payload.
   * @returns Object indicating success, a message, the new external ID, and an optional error.
   */
  async createAudience(
    account: AdAccount,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    try {
      const body: Record<string, any> = {
        advertiser_id: account.ad_account_id,
        custom_audience_name: payload?.name || 'Audiencia TikTok sin nombre',
        audience_type: payload?.audience_type || 'EMAIL_SHA256',
      };

      const res = await this.postJson<any>('/dmp/custom_audience/create/', account, body);
      if (res.error || res.status >= 400) {
        return apiFail('Error creando Custom Audience en TikTok', this.apiErrorMessage(res.error));
      }
      const externalId = res.body?.data?.audience_id || res.body?.data?.id || '';
      return { ok: true, message: 'Custom Audience creada en TikTok Ads', externalId: String(externalId) };
    } catch (err: any) {
      return { ok: false, message: 'Error creando Custom Audience en TikTok Ads', error: err?.message || String(err) };
    }
  }

  /**
   * Updates an existing audience in the TikTok Ads ad account.
   * @param account - Ads account that owns the audience.
   * @param externalId - External identifier of the audience to update.
   * @param payload - Optional update payload.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateAudience(
    account: AdAccount,
    externalId: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    try {
      const body: Record<string, any> = {
        advertiser_id: account.ad_account_id,
        audience_id: externalId,
      };
      if (payload?.name) body.custom_audience_name = payload.name;

      const res = await this.postJson<any>('/dmp/custom_audience/update/', account, body);
      if (res.error || res.status >= 400) {
        return apiFail('Error actualizando Custom Audience en TikTok', this.apiErrorMessage(res.error));
      }
      return { ok: true, message: 'Custom Audience actualizada en TikTok Ads', externalId };
    } catch (err: any) {
      return { ok: false, message: 'Error actualizando Custom Audience en TikTok Ads', error: err?.message || String(err) };
    }
  }

  /**
   * Adds users to an existing audience in the TikTok Ads ad account.
   * @param account - Ads account that owns the audience.
   * @param externalAudienceId - External identifier of the audience to update.
   * @param users - List of users to add to the audience.
   * @returns Object indicating success, a message, and an optional error.
   */
  async addAudienceUsers(
    account: AdAccount,
    externalAudienceId: string,
    users: any[]
  ): Promise<{ ok: boolean; message: string; error?: string }> {
    try {
      const body: Record<string, any> = {
        advertiser_id: account.ad_account_id,
        audience_id: externalAudienceId,
        calculate_type: payloadCalculateType(users),
        data: users.map((u) => (typeof u === 'string' ? u : u.id || u.email || u.handle)).filter(Boolean),
      };

      const res = await this.postJson<any>('/dmp/custom_audience/user/upload/', account, body);
      if (res.error || res.status >= 400) {
        return apiFail('Error agregando usuarios a Custom Audience en TikTok', this.apiErrorMessage(res.error));
      }
      return { ok: true, message: 'Usuarios agregados a Custom Audience en TikTok Ads' };
    } catch (err: any) {
      return { ok: false, message: 'Error agregando usuarios a Custom Audience en TikTok Ads', error: err?.message || String(err) };
    }
  }
}

/**
 * Determine whether audience user data is already SHA-256 hashed.
 *
 * @summary TikTok requires the calculate_type to match the input format.
 * @param users - List of user records or hashed strings.
 * @returns 'HASH' if values look like SHA-256 hashes, otherwise 'NORMAL'.
 * @example
 * const type = payloadCalculateType(['abc...']);
 */
function payloadCalculateType(users: any[]): string {
  if (users.length === 0) return 'HASH';
  const first = users[0];
  const value = typeof first === 'string' ? first : first.id || first.email || first.handle || '';
  return /^[a-f0-9]{64}$/i.test(value) ? 'HASH' : 'NORMAL';
}

// --------------------------------------------------------------------------
// Pinterest Ads Connector
// --------------------------------------------------------------------------

/**
 * Connector for Pinterest Ads API.
 *
 * @summary Uses OAuth 2.0 bearer tokens against Pinterest API v5. Supports
 *   campaigns, ad groups, ads, pins as creatives and audience management.
 * @example
 * const connector = new PinterestAdsConnector();
 * const campaigns = await connector.listCampaigns(account);
 */
export class PinterestAdsConnector extends BaseAdsConnector {
  protected readonly network = 'pinterest_ads';
  private readonly baseUrl = 'https://api.pinterest.com/v5';
  private readonly authUrl = 'https://www.pinterest.com/oauth/';
  private readonly tokenUrl = 'https://api.pinterest.com/v5/oauth/token';

  private authHeaders(token: string): Record<string, string> {
    return { Authorization: `Bearer ${token}` };
  }

  private apiErrorMessage(error: any): string {
    if (!error) return 'Error desconocido';
    if (typeof error === 'string') return error;
    const msg = error.message || error.detail || error.title;
    if (msg) return msg;
    return JSON.stringify(error);
  }

  /**
   * Builds the OAuth authorization URL for Pinterest Ads.
   * @param state - OAuth state parameter to include in the URL.
   * @returns Authorization URL string.
   */
  static getAuthUrl(state: string): string {
    const params = new URLSearchParams({
      client_id: config.pinterest.appId,
      redirect_uri: config.pinterest.redirectUri,
      response_type: 'code',
      scope: 'ads:read,ads:write,pins:read,pins:write,user_accounts:read',
      state,
    });
    return `${'https://www.pinterest.com/oauth/'}?${params.toString()}`;
  }

  /**
   * Exchanges an OAuth authorization code for access and refresh tokens for Pinterest Ads.
   * @param code - Authorization code returned by the OAuth provider.
   * @returns Object indicating success, token details, and an optional error.
   */
  /**
   * Exchange a Pinterest OAuth authorization code for tokens.
   *
   * @summary Delegates to the shared OAuth 2.0 code exchange helper.
   * @param code - Authorization code returned by Pinterest.
   * @returns Token details or an error description.
   * @example
   * const tokens = await PinterestAdsConnector.exchangeCode('auth-code');
   */
  static async exchangeCode(code: string): Promise<{ ok: boolean; accessToken?: string; refreshToken?: string; expiresIn?: number; error?: string }> {
    return exchangeOAuth2Code(
      'https://api.pinterest.com/v5/oauth/token',
      config.pinterest.appId,
      config.pinterest.appSecret,
      config.pinterest.redirectUri,
      code
    );
  }

  /**
   * Refreshes an OAuth access token for Pinterest Ads using a refresh token.
   * @param refreshToken - Refresh token returned by a previous token exchange.
   * @returns Object indicating success, the new token details, and an optional error.
   */
  /**
   * Refresh a Pinterest OAuth access token.
   *
   * @summary Delegates to the shared OAuth 2.0 refresh helper.
   * @param refreshToken - Refresh token from a previous exchange.
   * @returns New token details or an error description.
   * @example
   * const tokens = await PinterestAdsConnector.refreshToken('refresh-token');
   */
  static async refreshToken(refreshToken: string): Promise<{ ok: boolean; accessToken?: string; refreshToken?: string; expiresIn?: number; error?: string }> {
    return refreshOAuth2Token(
      'https://api.pinterest.com/v5/oauth/token',
      config.pinterest.appId,
      config.pinterest.appSecret,
      refreshToken
    );
  }

  /**
   * Make an authenticated Pinterest API request with retries.
   *
   * @summary Attaches the bearer token and optional JSON body, then delegates
   *   to fetchWithBackoff.
   * @param method - HTTP method.
   * @param path - API path.
   * @param account - Ads account whose token will be used.
   * @param body - Optional JSON-serializable request body.
   * @returns Raw response details.
   * @example
   * const res = await this.request<any>('POST', '/pins', account, body);
   */
  private async request<T>(
    method: string,
    path: string,
    account: AdAccount,
    body?: Record<string, any>
  ): Promise<{ response: Response; body: T | null; error?: any; status: number }> {
    const token = this.getAccessToken(account);
    if (!token) return { response: null as any, body: null, error: 'Token de acceso no disponible', status: 0 };
    const url = `${this.baseUrl}${path}`;
    const options: RequestInit = {
      method,
      headers: this.authHeaders(token),
    };
    if (body) {
      options.headers = { ...options.headers, 'Content-Type': 'application/json' };
      options.body = JSON.stringify(body);
    }
    return fetchWithBackoff<T>(url, options, 'pinterest_ads');
  }

  /**
   * Verifies that the connector can authenticate against Pinterest Ads.
   * @param account - Ads account to test.
   * @returns Object indicating whether the connection succeeded and a message or error.
   */
  async testConnection(account: AdAccount): Promise<{ ok: boolean; message?: string; error?: string }> {
    try {
      const token = this.getAccessToken(account);
      if (!token) return { ok: false, error: 'Token de acceso no disponible' };

      const url = `${this.baseUrl}/ad_accounts/${encodeURIComponent(account.ad_account_id)}`;
      const res = await fetchWithBackoff<any>(url, { headers: this.authHeaders(token) }, 'pinterest_ads');
      if (res.error || res.status >= 400) return { ok: false, error: this.apiErrorMessage(res.error) };
      return { ok: true, message: `Conectado a Pinterest Ads: ${res.body?.name || account.ad_account_id}` };
    } catch (err: any) {
      return { ok: false, error: err?.message || String(err) };
    }
  }

  /**
   * Lists campaigns from the Pinterest Ads ad account.
   * @param account - Ads account whose campaigns will be listed.
   * @returns Object indicating success, the campaign items, and an optional error.
   */
  async listCampaigns(account: AdAccount): Promise<{ ok: boolean; items: any[]; error?: string }> {
    try {
      const token = this.getAccessToken(account);
      if (!token) return { ok: false, items: [], error: 'Token de acceso no disponible' };

      const url = `${this.baseUrl}/ad_accounts/${encodeURIComponent(account.ad_account_id)}/campaigns`;
      const res = await fetchWithBackoff<{ items?: any[] }>(url, { headers: this.authHeaders(token) }, 'pinterest_ads');
      if (res.error || res.status >= 400) return { ok: false, items: [], error: this.apiErrorMessage(res.error) };
      return { ok: true, items: res.body?.items ?? [] };
    } catch (err: any) {
      return listFail(err);
    }
  }

  /**
   * Lists ad sets (or equivalent entities) from the Pinterest Ads ad account.
   * @param account - Ads account whose ad sets will be listed.
   * @param campaignExternalId - Optional campaign external ID to filter ad sets.
   * @returns Object indicating success, the ad set items, and an optional error.
   */
  async listAdSets(
    account: AdAccount,
    campaignExternalId?: string
  ): Promise<{ ok: boolean; items: any[]; error?: string }> {
    try {
      const token = this.getAccessToken(account);
      if (!token) return { ok: false, items: [], error: 'Token de acceso no disponible' };

      let url = `${this.baseUrl}/ad_accounts/${encodeURIComponent(account.ad_account_id)}/ad_groups`;
      if (campaignExternalId) url += `?campaign_ids=${encodeURIComponent(campaignExternalId)}`;

      const res = await fetchWithBackoff<{ items?: any[] }>(url, { headers: this.authHeaders(token) }, 'pinterest_ads');
      if (res.error || res.status >= 400) return { ok: false, items: [], error: this.apiErrorMessage(res.error) };
      return { ok: true, items: res.body?.items ?? [] };
    } catch (err: any) {
      return listFail(err);
    }
  }

  /**
   * Lists ads from the Pinterest Ads ad account.
   * @param account - Ads account whose ads will be listed.
   * @param adSetExternalId - Optional ad set external ID to filter ads.
   * @returns Object indicating success, the ad items, and an optional error.
   */
  async listAds(account: AdAccount, adSetExternalId?: string): Promise<{ ok: boolean; items: any[]; error?: string }> {
    try {
      const token = this.getAccessToken(account);
      if (!token) return { ok: false, items: [], error: 'Token de acceso no disponible' };

      let url = `${this.baseUrl}/ad_accounts/${encodeURIComponent(account.ad_account_id)}/ads`;
      if (adSetExternalId) url += `?ad_group_ids=${encodeURIComponent(adSetExternalId)}`;

      const res = await fetchWithBackoff<{ items?: any[] }>(url, { headers: this.authHeaders(token) }, 'pinterest_ads');
      if (res.error || res.status >= 400) return { ok: false, items: [], error: this.apiErrorMessage(res.error) };
      return { ok: true, items: res.body?.items ?? [] };
    } catch (err: any) {
      return listFail(err);
    }
  }

  /**
   * Lists creatives from the Pinterest Ads ad account.
   * @param account - Ads account whose creatives will be listed.
   * @returns Object indicating success, the creative items, and an optional error.
   */
  async listCreatives(account: AdAccount): Promise<{ ok: boolean; items: any[]; error?: string }> {
    try {
      const token = this.getAccessToken(account);
      if (!token) return { ok: false, items: [], error: 'Token de acceso no disponible' };

      const url = `${this.baseUrl}/pins`;
      const res = await fetchWithBackoff<{ items?: any[] }>(url, { headers: this.authHeaders(token) }, 'pinterest_ads');
      if (res.error || res.status >= 400) return { ok: false, items: [], error: this.apiErrorMessage(res.error) };
      return { ok: true, items: res.body?.items ?? [] };
    } catch (err: any) {
      return listFail(err);
    }
  }

  /**
   * Lists audiences from the Pinterest Ads ad account.
   * @param account - Ads account whose audiences will be listed.
   * @returns Object indicating success, the audience items, and an optional error.
   */
  async listAudiences(account: AdAccount): Promise<{ ok: boolean; items: any[]; error?: string }> {
    try {
      const token = this.getAccessToken(account);
      if (!token) return { ok: false, items: [], error: 'Token de acceso no disponible' };

      const url = `${this.baseUrl}/ad_accounts/${encodeURIComponent(account.ad_account_id)}/audiences`;
      const res = await fetchWithBackoff<{ items?: any[] }>(url, { headers: this.authHeaders(token) }, 'pinterest_ads');
      if (res.error || res.status >= 400) return { ok: false, items: [], error: this.apiErrorMessage(res.error) };
      return { ok: true, items: res.body?.items ?? [] };
    } catch (err: any) {
      return listFail(err);
    }
  }

  /**
   * Fetches performance metrics from Pinterest Ads for the requested date range and filters.
   * @param account - Ads account to fetch metrics from.
   * @param params - Date range and optional entity filters.
   * @returns Object indicating success, the metric rows, and an optional error.
   */
  async getMetrics(
    account: AdAccount,
    params: {
      since: string;
      until: string;
      campaignExternalId?: string;
      adSetExternalId?: string;
      adExternalId?: string;
    }
  ): Promise<{ ok: boolean; metrics: AdsMetricRow[]; error?: string }> {
    try {
      const token = this.getAccessToken(account);
      if (!token) return { ok: false, metrics: [], error: 'Token de acceso no disponible' };

      const columns = JSON.stringify([
        'SPEND',
        'IMPRESSION',
        'CLICK',
        'CONVERSION',
        'CTR',
        'CPC',
        'CPM',
        'REACH',
        'FREQUENCY',
        'VIDEO_VIEW',
        'ENGAGEMENT',
      ]);
      let url =
        `${this.baseUrl}/ad_accounts/${encodeURIComponent(account.ad_account_id)}/analytics` +
        `?start_date=${encodeURIComponent(params.since)}` +
        `&end_date=${encodeURIComponent(params.until)}` +
        `&columns=${encodeURIComponent(columns)}`;

      if (params.campaignExternalId) url += `&campaign_ids=${encodeURIComponent(params.campaignExternalId)}`;

      const res = await fetchWithBackoff<any>(url, { headers: this.authHeaders(token) }, 'pinterest_ads');
      if (res.error || res.status >= 400) return { ok: false, metrics: [], error: this.apiErrorMessage(res.error) };

      const items = Array.isArray(res.body) ? res.body : res.body?.items ?? [];
      const metrics: AdsMetricRow[] = items.map((row: any) => ({
        date: row.date || params.since,
        network: this.network,
        impressions: Number(row.IMPRESSION ?? row.impressions ?? 0),
        clicks: Number(row.CLICK ?? row.clicks ?? 0),
        spend: Number(row.SPEND ?? row.spend ?? 0),
        conversions: Number(row.CONVERSION ?? row.conversions ?? 0),
        ctr: row.CTR != null ? Number(row.CTR) : row.ctr != null ? Number(row.ctr) : null,
        cpc: row.CPC != null ? Number(row.CPC) : row.cpc != null ? Number(row.cpc) : null,
        cpm: row.CPM != null ? Number(row.CPM) : row.cpm != null ? Number(row.cpm) : null,
        reach: row.REACH != null ? Number(row.REACH) : row.reach != null ? Number(row.reach) : null,
        frequency: row.FREQUENCY != null ? Number(row.FREQUENCY) : row.frequency != null ? Number(row.frequency) : null,
        video_views: row.VIDEO_VIEW != null ? Number(row.VIDEO_VIEW) : row.video_views != null ? Number(row.video_views) : null,
        engagement: row.ENGAGEMENT != null ? Number(row.ENGAGEMENT) : row.engagement != null ? Number(row.engagement) : null,
        raw: row,
      }));

      if (metrics.length === 0 && !res.error) {
        metrics.push({
          date: params.since,
          network: this.network,
          impressions: 0,
          clicks: 0,
          spend: 0,
          conversions: 0,
          ctr: null,
          cpc: null,
          cpm: null,
          reach: null,
          frequency: null,
          video_views: null,
          engagement: null,
          raw: res.body,
        });
      }

      return { ok: true, metrics };
    } catch (err: any) {
      return { ok: false, metrics: [], error: err?.message || String(err) };
    }
  }

  private mapObjective(objective?: string): string {
    const map: Record<string, string> = {
      AWARENESS: 'AWARENESS',
      TRAFFIC: 'CONSIDERATION',
      ENGAGEMENT: 'CONSIDERATION',
      LEADS: 'CONVERSION',
      SALES: 'CONVERSION',
      APP_INSTALLS: 'CONSIDERATION',
      CONVERSION: 'CONVERSION',
      CONSIDERATION: 'CONSIDERATION',
      OFFLINE_SALES: 'OFFLINE_SALES',
    };
    return map[String(objective || '').toUpperCase()] || String(objective || 'AWARENESS');
  }

  private mapStatus(status?: string): string {
    const s = String(status || '').toUpperCase();
    if (s === 'ACTIVE') return 'ACTIVE';
    if (s === 'PAUSED') return 'PAUSED';
    if (s === 'ARCHIVED') return 'ARCHIVED';
    return 'ACTIVE';
  }

  private normalizeBudget(amount?: number | string | null): number | undefined {
    if (amount == null) return undefined;
    const v = Number(amount);
    return Number.isFinite(v) && v >= 0 ? Math.round(v * 1000000) : undefined;
  }

  /**
   * Creates a campaign in the Pinterest Ads ad account.
   * @param account - Ads account where the campaign will be created.
   * @param payload - Optional campaign creation payload.
   * @returns Object indicating success, a message, the new external ID, and an optional error.
   */
  async createCampaign(
    account: AdAccount,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    try {
      const body: Record<string, any> = {
        name: payload?.name || 'Campaña Pinterest sin nombre',
        objective_type: this.mapObjective(String(payload?.objective || '')),
        status: this.mapStatus(String(payload?.status || 'ACTIVE')),
      };
      if (payload?.budget_amount != null) {
        const mode = String(payload?.budget_type || 'daily').toLowerCase();
        if (mode === 'lifetime') {
          body.lifetime_spend_cap = this.normalizeBudget(payload.budget_amount as any);
        } else {
          body.daily_spend_cap = this.normalizeBudget(payload.budget_amount as any);
        }
      }
      if (payload?.start_date) body.start_time = payload.start_date;
      if (payload?.end_date) body.end_time = payload.end_date;

      const res = await this.request<any>('POST', `/ad_accounts/${encodeURIComponent(account.ad_account_id)}/campaigns`, account, body);
      if (res.error || res.status >= 400) {
        return apiFail('Error creando campaña en Pinterest', this.apiErrorMessage(res.error));
      }
      const externalId = res.body?.id || '';
      return { ok: true, message: 'Campaña creada en Pinterest Ads', externalId: String(externalId) };
    } catch (err: any) {
      return { ok: false, message: 'Error creando campaña en Pinterest Ads', error: err?.message || String(err) };
    }
  }

  /**
   * Updates an existing campaign in the Pinterest Ads ad account.
   * @param account - Ads account that owns the campaign.
   * @param externalId - External identifier of the campaign to update.
   * @param payload - Optional update payload.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateCampaign(
    account: AdAccount,
    externalId: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    try {
      const body: Record<string, any> = {};
      if (payload?.name) body.name = payload.name;
      if (payload?.status) body.status = this.mapStatus(String(payload.status));
      if (payload?.budget_amount != null) {
        const mode = String(payload?.budget_type || 'daily').toLowerCase();
        if (mode === 'lifetime') {
          body.lifetime_spend_cap = this.normalizeBudget(payload.budget_amount as any);
        } else {
          body.daily_spend_cap = this.normalizeBudget(payload.budget_amount as any);
        }
      }

      const res = await this.request<any>('PATCH', `/ad_accounts/${encodeURIComponent(account.ad_account_id)}/campaigns/${encodeURIComponent(externalId)}`, account, body);
      if (res.error || res.status >= 400) {
        return apiFail('Error actualizando campaña en Pinterest', this.apiErrorMessage(res.error));
      }
      return { ok: true, message: 'Campaña actualizada en Pinterest Ads', externalId };
    } catch (err: any) {
      return { ok: false, message: 'Error actualizando campaña en Pinterest Ads', error: err?.message || String(err) };
    }
  }

  /**
   * Creates an ad set (or equivalent entity) in the Pinterest Ads ad account.
   * @param account - Ads account where the ad set will be created.
   * @param campaignExternalId - Optional parent campaign external ID.
   * @param payload - Optional ad set creation payload.
   * @returns Object indicating success, a message, the new external ID, and an optional error.
   */
  async createAdSet(
    account: AdAccount,
    campaignExternalId?: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    try {
      const body: Record<string, any> = {
        name: payload?.name || 'Ad Group Pinterest sin nombre',
        campaign_id: campaignExternalId || payload?.campaign_id,
        status: this.mapStatus(String(payload?.status || 'ACTIVE')),
      };
      if (payload?.budget_amount != null) body.bid_in_micro_currency = this.normalizeBudget(payload.budget_amount as any);
      if (payload?.bid_amount != null) body.bid_in_micro_currency = this.normalizeBudget(payload.bid_amount as any);
      if (payload?.targeting) body.targeting_spec = payload.targeting;

      const res = await this.request<any>('POST', `/ad_accounts/${encodeURIComponent(account.ad_account_id)}/ad_groups`, account, body);
      if (res.error || res.status >= 400) {
        return apiFail('Error creando ad group en Pinterest', this.apiErrorMessage(res.error));
      }
      const externalId = res.body?.id || '';
      return { ok: true, message: 'Ad Group creado en Pinterest Ads', externalId: String(externalId) };
    } catch (err: any) {
      return { ok: false, message: 'Error creando ad group en Pinterest Ads', error: err?.message || String(err) };
    }
  }

  /**
   * Updates an existing ad set (or equivalent entity) in the Pinterest Ads ad account.
   * @param account - Ads account that owns the ad set.
   * @param externalId - External identifier of the ad set to update.
   * @param payload - Optional update payload.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateAdSet(
    account: AdAccount,
    externalId: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    try {
      const body: Record<string, any> = {};
      if (payload?.name) body.name = payload.name;
      if (payload?.status) body.status = this.mapStatus(String(payload.status));
      if (payload?.budget_amount != null) body.bid_in_micro_currency = this.normalizeBudget(payload.budget_amount as any);
      if (payload?.bid_amount != null) body.bid_in_micro_currency = this.normalizeBudget(payload.bid_amount as any);

      const res = await this.request<any>('PATCH', `/ad_accounts/${encodeURIComponent(account.ad_account_id)}/ad_groups/${encodeURIComponent(externalId)}`, account, body);
      if (res.error || res.status >= 400) {
        return apiFail('Error actualizando ad group en Pinterest', this.apiErrorMessage(res.error));
      }
      return { ok: true, message: 'Ad Group actualizado en Pinterest Ads', externalId };
    } catch (err: any) {
      return { ok: false, message: 'Error actualizando ad group en Pinterest Ads', error: err?.message || String(err) };
    }
  }

  /**
   * Creates an ad in the Pinterest Ads ad account.
   * @param account - Ads account where the ad will be created.
   * @param adSetExternalId - Optional parent ad set external ID.
   * @param creativeExternalId - Optional creative external ID to associate.
   * @param payload - Optional ad creation payload.
   * @returns Object indicating success, a message, the new external ID, and an optional error.
   */
  async createAd(
    account: AdAccount,
    adSetExternalId?: string,
    creativeExternalId?: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    try {
      const pinId = creativeExternalId || payload?.pin_id || payload?.creative_id;
      if (!pinId) {
        return { ok: false, message: 'Se requiere pin_id (creative) para crear un Ad en Pinterest', error: 'missing_pin_id' };
      }
      const body: Record<string, any> = {
        ad_group_id: adSetExternalId || payload?.ad_group_id,
        creative_type: payload?.creative_type || 'REGULAR',
        pin_id: pinId,
        status: this.mapStatus(String(payload?.status || 'ACTIVE')),
        name: payload?.name || 'Ad Pinterest sin nombre',
      };

      const res = await this.request<any>('POST', `/ad_accounts/${encodeURIComponent(account.ad_account_id)}/ads`, account, body);
      if (res.error || res.status >= 400) {
        return apiFail('Error creando ad en Pinterest', this.apiErrorMessage(res.error));
      }
      const externalId = res.body?.id || '';
      return { ok: true, message: 'Ad creado en Pinterest Ads', externalId: String(externalId) };
    } catch (err: any) {
      return { ok: false, message: 'Error creando ad en Pinterest Ads', error: err?.message || String(err) };
    }
  }

  /**
   * Updates an existing ad in the Pinterest Ads ad account.
   * @param account - Ads account that owns the ad.
   * @param externalId - External identifier of the ad to update.
   * @param payload - Optional update payload.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateAd(
    account: AdAccount,
    externalId: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    try {
      const body: Record<string, any> = {};
      if (payload?.name) body.name = payload.name;
      if (payload?.status) body.status = this.mapStatus(String(payload.status));
      if (payload?.pin_id) body.pin_id = payload.pin_id;

      const res = await this.request<any>('PATCH', `/ad_accounts/${encodeURIComponent(account.ad_account_id)}/ads/${encodeURIComponent(externalId)}`, account, body);
      if (res.error || res.status >= 400) {
        return apiFail('Error actualizando ad en Pinterest', this.apiErrorMessage(res.error));
      }
      return { ok: true, message: 'Ad actualizado en Pinterest Ads', externalId };
    } catch (err: any) {
      return { ok: false, message: 'Error actualizando ad en Pinterest Ads', error: err?.message || String(err) };
    }
  }

  /**
   * Creates a creative in the Pinterest Ads ad account.
   * @param account - Ads account where the creative will be created.
   * @param payload - Optional creative creation payload.
   * @returns Object indicating success, a message, the new external ID, and an optional error.
   */
  async createCreative(
    account: AdAccount,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    try {
      const body: Record<string, any> = {
        title: payload?.title || payload?.name || 'Pin Pinterest sin nombre',
        description: payload?.body || payload?.description || '',
        link: payload?.url || payload?.link || '',
      };
      if (payload?.board_id) body.board_id = payload.board_id;
      if (payload?.image_url || payload?.media_source) {
        body.media_source = payload?.media_source || { source_type: 'image_url', url: payload?.image_url };
      } else if (payload?.image_base64) {
        body.media_source = { source_type: 'image_base64', data: payload.image_base64, content_type: 'image/webp' };
      }

      const res = await this.request<any>('POST', '/pins', account, body);
      if (res.error || res.status >= 400) {
        return apiFail('Error creando Pin en Pinterest', this.apiErrorMessage(res.error));
      }
      const externalId = res.body?.id || '';
      return { ok: true, message: 'Pin creativo creado en Pinterest Ads', externalId: String(externalId) };
    } catch (err: any) {
      return { ok: false, message: 'Error creando Pin creativo en Pinterest Ads', error: err?.message || String(err) };
    }
  }

  /**
   * Updates an existing creative in the Pinterest Ads ad account.
   * @param account - Ads account that owns the creative.
   * @param externalId - External identifier of the creative to update.
   * @param payload - Optional update payload.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateCreative(
    account: AdAccount,
    externalId: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    try {
      const body: Record<string, any> = {};
      if (payload?.title || payload?.name) body.title = payload.title || payload.name;
      if (payload?.body || payload?.description) body.description = payload.body || payload.description;
      if (payload?.url || payload?.link) body.link = payload.url || payload.link;

      const res = await this.request<any>('PATCH', `/pins/${encodeURIComponent(externalId)}`, account, body);
      if (res.error || res.status >= 400) {
        return apiFail('Error actualizando Pin en Pinterest', this.apiErrorMessage(res.error));
      }
      return { ok: true, message: 'Pin creativo actualizado en Pinterest Ads', externalId };
    } catch (err: any) {
      return { ok: false, message: 'Error actualizando Pin creativo en Pinterest Ads', error: err?.message || String(err) };
    }
  }

  /**
   * Updates the status of an existing campaign in the Pinterest Ads ad account.
   * @param account - Ads account that owns the campaign.
   * @param externalId - External identifier of the campaign to update.
   * @param status - Target status for the campaign.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateCampaignStatus(
    account: AdAccount,
    externalId: string,
    status: string
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return this.updateCampaign(account, externalId, { status });
  }

  /**
   * Updates the status of an existing ad set (or equivalent entity) in the Pinterest Ads ad account.
   * @param account - Ads account that owns the ad set.
   * @param externalId - External identifier of the ad set to update.
   * @param status - Target status for the ad set.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateAdSetStatus(
    account: AdAccount,
    externalId: string,
    status: string
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return this.updateAdSet(account, externalId, { status });
  }

  /**
   * Updates the status of an existing ad in the Pinterest Ads ad account.
   * @param account - Ads account that owns the ad.
   * @param externalId - External identifier of the ad to update.
   * @param status - Target status for the ad.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateAdStatus(
    account: AdAccount,
    externalId: string,
    status: string
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return this.updateAd(account, externalId, { status });
  }

  /**
   * Updates the status of an existing creative in the Pinterest Ads ad account.
   * @param account - Ads account that owns the creative.
   * @param externalId - External identifier of the creative to update.
   * @param status - Target status for the creative.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateCreativeStatus(
    account: AdAccount,
    externalId: string,
    status: string
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    return this.updateCreative(account, externalId, { status });
  }

  /**
   * Creates an audience in the Pinterest Ads ad account.
   * @param account - Ads account where the audience will be created.
   * @param payload - Optional audience creation payload.
   * @returns Object indicating success, a message, the new external ID, and an optional error.
   */
  async createAudience(
    account: AdAccount,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    try {
      const body: Record<string, any> = {
        ad_account_id: account.ad_account_id,
        name: payload?.name || 'Audiencia Pinterest sin nombre',
        type: payload?.audience_type || 'customer_list',
      };
      if (payload?.lookalike_audience) body.lookalike_audience = payload.lookalike_audience;

      const res = await this.request<any>('POST', `/ad_accounts/${encodeURIComponent(account.ad_account_id)}/audiences`, account, body);
      if (res.error || res.status >= 400) {
        return apiFail('Error creando audiencia en Pinterest', this.apiErrorMessage(res.error));
      }
      const externalId = res.body?.id || '';
      return { ok: true, message: 'Audiencia creada en Pinterest Ads', externalId: String(externalId) };
    } catch (err: any) {
      return { ok: false, message: 'Error creando audiencia en Pinterest Ads', error: err?.message || String(err) };
    }
  }

  /**
   * Updates an existing audience in the Pinterest Ads ad account.
   * @param account - Ads account that owns the audience.
   * @param externalId - External identifier of the audience to update.
   * @param payload - Optional update payload.
   * @returns Object indicating success, a message, the external ID, and an optional error.
   */
  async updateAudience(
    account: AdAccount,
    externalId: string,
    payload?: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; externalId?: string; error?: string }> {
    try {
      const body: Record<string, any> = {};
      if (payload?.name) body.name = payload.name;

      const res = await this.request<any>('PATCH', `/ad_accounts/${encodeURIComponent(account.ad_account_id)}/audiences/${encodeURIComponent(externalId)}`, account, body);
      if (res.error || res.status >= 400) {
        return apiFail('Error actualizando audiencia en Pinterest', this.apiErrorMessage(res.error));
      }
      return { ok: true, message: 'Audiencia actualizada en Pinterest Ads', externalId };
    } catch (err: any) {
      return { ok: false, message: 'Error actualizando audiencia en Pinterest Ads', error: err?.message || String(err) };
    }
  }

  /**
   * Adds users to an existing audience in the Pinterest Ads ad account.
   * @param account - Ads account that owns the audience.
   * @param externalAudienceId - External identifier of the audience to update.
   * @param users - List of users to add to the audience.
   * @returns Object indicating success, a message, and an optional error.
   */
  async addAudienceUsers(
    account: AdAccount,
    externalAudienceId: string,
    users: any[]
  ): Promise<{ ok: boolean; message: string; error?: string }> {
    try {
      const body: Record<string, any> = {
        records: users.map((u) => (typeof u === 'string' ? { email: [u] } : { email: [u.email || u.id || u.handle] })),
      };

      const res = await this.request<any>('POST', `/ad_accounts/${encodeURIComponent(account.ad_account_id)}/audiences/${encodeURIComponent(externalAudienceId)}/customer_lists`, account, body);
      if (res.error || res.status >= 400) {
        return apiFail('Error agregando usuarios a audiencia en Pinterest', this.apiErrorMessage(res.error));
      }
      return { ok: true, message: 'Usuarios agregados a audiencia en Pinterest Ads' };
    } catch (err: any) {
      return { ok: false, message: 'Error agregando usuarios a audiencia en Pinterest Ads', error: err?.message || String(err) };
    }
  }
}

/**
 * Registry of instantiated ads connectors keyed by network name.
 *
 * @summary Maps `meta_ads`, `linkedin_ads`, `x_ads`, `tiktok_ads` and
 *   `pinterest_ads` to their connector singletons.
 */
const connectors: Record<string, AdsConnector> = {
  meta_ads: new MetaAdsConnector(),
  linkedin_ads: new LinkedInAdsConnector(),
  x_ads: new XAdsConnector(),
  tiktok_ads: new TikTokAdsConnector(),
  pinterest_ads: new PinterestAdsConnector(),
};

/**
 * Returns the connector instance for the requested ads network.
 *
 * @summary Normalizes the network name and looks it up in the connectors registry.
 * @param network - Network key used to look up a connector (e.g. 'meta_ads').
 * @returns Connector instance or undefined if the network is not supported.
 * @example
 * const connector = getAdsConnector('meta_ads');
 */
export function getAdsConnector(network: string): AdsConnector | undefined {
  const normalized = network.toLowerCase().replace(/_ads$/, '');
  const key = `${normalized}_ads`;
  return connectors[key];
}