import { isAgentEnabled } from '../agent-killswitch';
import {
  db,
  getAllLinkedInAccounts,
  getAllTwitterAccounts,
  getAllFacebookAccounts,
  getAllInstagramAccounts,
  getAllBlueskyAccounts,
  getAllTiktokAccounts,
  getAllPinterestAccounts,
  getAllGoogleBusinessAccounts,
  getAllYoutubeAccounts,
  getAllThreadsAccounts,
  getAllMastodonAccounts,
  getLinkedInAccountById,
  getTwitterAccountById,
  getFacebookAccountById,
  getInstagramAccountById,
  getBlueskyAccountById,
  getTiktokAccountById,
  getPinterestAccountById,
  getGoogleBusinessAccountById,
  getYoutubeAccountById,
  getThreadsAccountById,
  getMastodonAccountById,
  updateLinkedInAccount,
  updateTwitterAccount,
  updateFacebookAccount,
  updateInstagramAccount,
  updateBlueskyAccount,
  updateTiktokAccount,
  updatePinterestAccount,
  updateGoogleBusinessAccount,
  updateYoutubeAccount,
  updateThreadsAccount,
  updateMastodonAccount,
  createAccountHealthLog,
  getLatestAccountHealthLog,
  getAccountHealthLogs,
  type PublicationChannel,
} from '../db';
import { refreshLinkedInToken } from '../linkedin';
import { refreshFacebookAccount } from '../facebook';
import { refreshTiktokToken } from '../tiktok';
import { refreshPinterestToken } from '../pinterest';
import { refreshGoogleBusinessToken } from '../google-business';
import { refreshYouTubeToken } from '../youtube';
import { logger } from '../logger';

export type UnifiedAccountChannel = PublicationChannel;

export interface UnifiedAccount {
  id: number;
  channel: UnifiedAccountChannel;
  account_id: number;
  name: string;
  handle: string | null;
  status: 'active' | 'inactive' | 'expired';
  expires_at: string | null;
  scopes: string | null;
  profile_url: string | null;
  metrics_summary: {
    total_posts: number;
    last_30_days_posts: number;
  };
}

export interface AccountHealth {
  channel: UnifiedAccountChannel;
  account_id: number;
  status: 'ok' | 'warning' | 'error' | 'inactive';
  token_valid: boolean;
  scopes: string[];
  expires_at: string | null;
  last_error: string | null;
  checked_at: string | null;
}

const CHANNEL_LABELS: Record<string, string> = {
  linkedin_personal: 'LinkedIn Personal',
  linkedin_page: 'LinkedIn Página',
  linkedin_community: 'LinkedIn Community',
  twitter: 'X / Twitter',
  facebook_page: 'Facebook',
  instagram: 'Instagram',
  bluesky: 'Bluesky',
  tiktok: 'TikTok',
  pinterest: 'Pinterest',
  google_business: 'Google Business',
  youtube: 'YouTube',
  threads: 'Threads',
  mastodon: 'Mastodon',
};

const TOKEN_THRESHOLD_MS = 24 * 60 * 60 * 1000;

export function listAllAccounts(): UnifiedAccount[] {
  const accounts: UnifiedAccount[] = [];

  for (const account of getAllLinkedInAccounts()) {
    const linkedInChannel: UnifiedAccountChannel =
      account.account_type === 'page'
        ? 'linkedin_page'
        : account.account_type === 'community'
        ? 'linkedin_community'
        : 'linkedin_personal';
    accounts.push({
      id: account.id,
      channel: linkedInChannel,
      account_id: account.id,
      name: account.name,
      handle: account.linkedin_id || null,
      status: account.status,
      expires_at: account.expires_at,
      scopes: account.scopes,
      profile_url: account.profile_url || null,
      metrics_summary: getMetricsSummary('linkedin_accounts', account.id),
    });
  }

  for (const account of getAllTwitterAccounts()) {
    accounts.push({
      id: account.id,
      channel: 'twitter',
      account_id: account.id,
      name: account.name,
      handle: account.username || null,
      status: account.status,
      expires_at: account.expires_at,
      scopes: null,
      profile_url: account.username ? `https://x.com/${account.username}` : null,
      metrics_summary: getMetricsSummary('twitter_accounts', account.id),
    });
  }

  for (const account of getAllFacebookAccounts()) {
    accounts.push({
      id: account.id,
      channel: 'facebook_page',
      account_id: account.id,
      name: account.name,
      handle: account.page_id || null,
      status: account.status,
      expires_at: account.expires_at,
      scopes: account.scopes,
      profile_url: account.page_id ? `https://facebook.com/${account.page_id}` : null,
      metrics_summary: getMetricsSummary('facebook_accounts', account.id),
    });
  }

  for (const account of getAllInstagramAccounts()) {
    accounts.push({
      id: account.id,
      channel: 'instagram',
      account_id: account.id,
      name: account.name,
      handle: account.instagram_id || null,
      status: account.status,
      expires_at: null,
      scopes: null,
      profile_url: account.instagram_id ? `https://instagram.com/${account.instagram_id}` : null,
      metrics_summary: getMetricsSummary('instagram_accounts', account.id),
    });
  }

  for (const account of getAllBlueskyAccounts()) {
    accounts.push({
      id: account.id,
      channel: 'bluesky',
      account_id: account.id,
      name: account.handle,
      handle: account.handle,
      status: account.status,
      expires_at: null,
      scopes: null,
      profile_url: account.handle ? `https://bsky.app/profile/${account.handle}` : null,
      metrics_summary: getMetricsSummary('bluesky_accounts', account.id),
    });
  }

  for (const account of getAllTiktokAccounts()) {
    accounts.push({
      id: account.id,
      channel: 'tiktok',
      account_id: account.id,
      name: account.name,
      handle: account.open_id || null,
      status: account.status,
      expires_at: account.expires_at,
      scopes: account.scopes,
      profile_url: null,
      metrics_summary: getMetricsSummary('tiktok_accounts', account.id),
    });
  }

  for (const account of getAllPinterestAccounts()) {
    accounts.push({
      id: account.id,
      channel: 'pinterest',
      account_id: account.id,
      name: account.name,
      handle: account.board_id || null,
      status: account.status,
      expires_at: account.expires_at,
      scopes: account.scopes,
      profile_url: null,
      metrics_summary: getMetricsSummary('pinterest_accounts', account.id),
    });
  }

  for (const account of getAllGoogleBusinessAccounts()) {
    accounts.push({
      id: account.id,
      channel: 'google_business',
      account_id: account.id,
      name: account.name,
      handle: account.location_id || null,
      status: account.status,
      expires_at: account.expires_at,
      scopes: account.scopes,
      profile_url: account.location_id ? `https://business.google.com/posts/l/${account.location_id}` : null,
      metrics_summary: getMetricsSummary('google_business_accounts', account.id),
    });
  }

  for (const account of getAllYoutubeAccounts()) {
    accounts.push({
      id: account.id,
      channel: 'youtube',
      account_id: account.id,
      name: account.name,
      handle: account.channel_id || null,
      status: account.status,
      expires_at: account.expires_at,
      scopes: account.scopes,
      profile_url: account.channel_id ? `https://www.youtube.com/channel/${account.channel_id}` : null,
      metrics_summary: getMetricsSummary('youtube_accounts', account.id),
    });
  }

  for (const account of getAllThreadsAccounts()) {
    accounts.push({
      id: account.id,
      channel: 'threads',
      account_id: account.id,
      name: account.name,
      handle: account.username || account.threads_id || null,
      status: account.status,
      expires_at: account.expires_at,
      scopes: account.scopes,
      profile_url: account.username ? `https://www.threads.net/@${account.username}` : null,
      metrics_summary: getMetricsSummary('threads_accounts', account.id),
    });
  }

  for (const account of getAllMastodonAccounts()) {
    accounts.push({
      id: account.id,
      channel: 'mastodon',
      account_id: account.id,
      name: account.name,
      handle: account.username || null,
      status: account.status,
      expires_at: null,
      scopes: account.scopes,
      profile_url: account.profile_url || null,
      metrics_summary: getMetricsSummary('mastodon_accounts', account.id),
    });
  }

  return accounts.sort((a, b) => a.channel.localeCompare(b.channel) || a.name.localeCompare(b.name));
}

function getMetricsSummary(tableName: string, accountId: number) {
  const total = (db.prepare(`SELECT COUNT(*) as c FROM publications WHERE account_id = ?`).get(accountId) as any)?.c || 0;
  const last30 = (db.prepare(`SELECT COUNT(*) as c FROM publications WHERE account_id = ? AND published_at >= datetime('now', '-30 days')`).get(accountId) as any)?.c || 0;
  return { total_posts: total, last_30_days_posts: last30 };
}

export function getAccountHealth(channel: UnifiedAccountChannel, accountId: number): AccountHealth {
  const account = findAccount(channel, accountId);
  const log = getLatestAccountHealthLog(channel, accountId);
  const status = computeHealthStatus(account, log);
  return {
    channel,
    account_id: accountId,
    status,
    token_valid: status !== 'error' && status !== 'inactive',
    scopes: parseScopes(account?.scopes),
    expires_at: account?.expires_at || null,
    last_error: log?.error_message || null,
    checked_at: log?.checked_at || null,
  };
}

function findAccount(channel: UnifiedAccountChannel, accountId: number): any {
  switch (channel) {
    case 'linkedin_personal':
    case 'linkedin_page':
    case 'linkedin_community':
      return getLinkedInAccountById(accountId);
    case 'twitter':
      return getTwitterAccountById(accountId);
    case 'facebook_page':
      return getFacebookAccountById(accountId);
    case 'instagram':
      return getInstagramAccountById(accountId);
    case 'bluesky':
      return getBlueskyAccountById(accountId);
    case 'tiktok':
      return getTiktokAccountById(accountId);
    case 'pinterest':
      return getPinterestAccountById(accountId);
    case 'google_business':
      return getGoogleBusinessAccountById(accountId);
    case 'youtube':
      return getYoutubeAccountById(accountId);
    case 'threads':
      return getThreadsAccountById(accountId);
    case 'mastodon':
      return getMastodonAccountById(accountId);
    default:
      return undefined;
  }
}

function parseScopes(scopes: string | null | undefined): string[] {
  if (!scopes) return [];
  return scopes.split(/[\s,]+/).filter(Boolean);
}

function computeHealthStatus(account: any, log: any): AccountHealth['status'] {
  if (!account) return 'error';
  if (account.status === 'inactive') return 'inactive';
  if (account.status === 'expired') return 'error';

  const hasToken = hasValidTokenField(account);
  if (!hasToken) return 'error';

  if (isExpiringSoon(account.expires_at)) return 'warning';
  if (log?.status === 'error') return 'error';
  return 'ok';
}

function hasValidTokenField(account: any): boolean {
  if (!account) return false;
  if (account.access_token) return true;
  if (account.app_password) return true;
  if (account.page_access_token) return true;
  return false;
}

function isExpiringSoon(expiresAt: string | null | undefined): boolean {
  if (!expiresAt) return false;
  const date = new Date(expiresAt);
  if (isNaN(date.getTime())) return false;
  return date.getTime() - Date.now() < TOKEN_THRESHOLD_MS;
}

export async function refreshAccountIfNeeded(channel: UnifiedAccountChannel, accountId: number): Promise<{ success: boolean; message: string; error?: string }> {
  const account = findAccount(channel, accountId);
  if (!account) return { success: false, message: 'Cuenta no encontrada' };

  if (account.status === 'inactive') {
    return { success: true, message: 'Cuenta inactiva, no se requiere refresh' };
  }

  // Twitter, Instagram, Bluesky, Threads y Mastodon no tienen refresh automático implementado.
  if (channel === 'twitter' || channel === 'instagram' || channel === 'bluesky' || channel === 'threads' || channel === 'mastodon') {
    const msg = `Refresh automático no implementado para ${CHANNEL_LABELS[channel] || channel}. Reconectá la cuenta manualmente.`;
    logger.info(`[UnifiedAccounts] ${msg} (account ${accountId})`);
    return { success: true, message: msg };
  }

  if (!isExpiringSoon(account.expires_at)) {
    return { success: true, message: 'Token vigente, no requiere refresh' };
  }

  try {
    switch (channel) {
      case 'linkedin_personal':
      case 'linkedin_page':
      case 'linkedin_community': {
        if (!account.refresh_token) {
          return { success: false, message: 'No hay refresh token', error: 'Missing refresh_token' };
        }
        const type = channel === 'linkedin_page' ? 'page' : channel === 'linkedin_community' ? 'community' : 'personal';
        const tokens = await refreshLinkedInToken(type, account.refresh_token);
        if (!tokens) {
          return { success: false, message: 'No se pudo refrescar LinkedIn' };
        }
        updateLinkedInAccount(account.id, {
          accessToken: tokens.access_token,
          refreshToken: tokens.refresh_token,
          expiresAt: tokens.expires_in ? new Date(Date.now() + tokens.expires_in * 1000).toISOString() : null,
        });
        return { success: true, message: 'LinkedIn token refrescado' };
      }
      case 'facebook_page': {
        if (!account.user_access_token) {
          return { success: false, message: 'No hay user token de Facebook', error: 'Missing user_access_token' };
        }
        const refresh = await refreshFacebookAccount({ user_access_token: account.user_access_token, page_id: account.page_id });
        if (!refresh.success) {
          return { success: false, message: refresh.error || 'No se pudo refrescar Facebook' };
        }
        updateFacebookAccount(account.id, {
          user_access_token: refresh.userAccessToken,
          page_access_token: refresh.pageAccessToken,
          expires_at: refresh.expiresIn ? new Date(Date.now() + refresh.expiresIn * 1000).toISOString() : null,
        });
        return { success: true, message: 'Facebook token refrescado' };
      }
      case 'tiktok': {
        if (!account.refresh_token) {
          return { success: false, message: 'No hay refresh token de TikTok', error: 'Missing refresh_token' };
        }
        const tokens = await refreshTiktokToken(account.refresh_token);
        if (!tokens.success) {
          return { success: false, message: tokens.error || 'No se pudo refrescar TikTok' };
        }
        updateTiktokAccount(account.id, {
          access_token: tokens.accessToken,
          refresh_token: tokens.refreshToken,
          expires_at: tokens.expiresIn ? new Date(Date.now() + tokens.expiresIn * 1000).toISOString() : null,
        });
        return { success: true, message: 'TikTok token refrescado' };
      }
      case 'pinterest': {
        if (!account.refresh_token) {
          return { success: false, message: 'No hay refresh token de Pinterest', error: 'Missing refresh_token' };
        }
        const tokens = await refreshPinterestToken(account.refresh_token);
        if (!tokens.success) {
          return { success: false, message: tokens.error || 'No se pudo refrescar Pinterest' };
        }
        updatePinterestAccount(account.id, {
          access_token: tokens.accessToken,
          refresh_token: tokens.refreshToken,
          expires_at: tokens.expiresIn ? new Date(Date.now() + tokens.expiresIn * 1000).toISOString() : null,
        });
        return { success: true, message: 'Pinterest token refrescado' };
      }
      case 'google_business': {
        if (!account.refresh_token) {
          return { success: true, message: 'Refresh automático no implementado para Google Business sin refresh token. Reconectá la cuenta manualmente.' };
        }
        const tokens = await refreshGoogleBusinessToken(account.refresh_token);
        if (!tokens.success) {
          return { success: false, message: tokens.error || 'No se pudo refrescar Google Business' };
        }
        updateGoogleBusinessAccount(account.id, {
          access_token: tokens.accessToken,
          refresh_token: tokens.refreshToken || account.refresh_token,
          expires_at: tokens.expiresIn ? new Date(Date.now() + tokens.expiresIn * 1000).toISOString() : null,
        });
        return { success: true, message: 'Google Business token refrescado' };
      }
      case 'youtube': {
        if (!account.refresh_token) {
          return { success: false, message: 'No hay refresh token de YouTube', error: 'Missing refresh_token' };
        }
        const tokens = await refreshYouTubeToken(account.refresh_token);
        if (!tokens.success) {
          return { success: false, message: tokens.error || 'No se pudo refrescar YouTube' };
        }
        updateYoutubeAccount(account.id, {
          access_token: tokens.accessToken,
          refresh_token: tokens.refreshToken || account.refresh_token,
          expires_at: tokens.expiresIn ? new Date(Date.now() + tokens.expiresIn * 1000).toISOString() : null,
        });
        return { success: true, message: 'YouTube token refrescado' };
      }
      default: {
        const msg = `Refresh automático no implementado para ${CHANNEL_LABELS[channel] || channel}. Reconectá la cuenta manualmente.`;
        logger.info(`[UnifiedAccounts] ${msg} (account ${accountId})`);
        return { success: true, message: msg };
      }
    }
  } catch (err: any) {
    const error = err.message || String(err);
    logger.warn(`[UnifiedAccounts] Error refrescando ${channel}:${accountId}:`, error);
    return { success: false, message: 'Error al refrescar token', error };
  }
}

export async function checkAllAccountsHealth(): Promise<{ checked: number; issues: number; refreshed: number }> {
  const accounts = listAllAccounts();
  let issues = 0;
  let refreshed = 0;

  for (const account of accounts) {
    try {
      if (account.status === 'inactive') {
        createAccountHealthLog({
          channel: account.channel,
          accountId: account.account_id,
          status: 'inactive',
          scopes: parseScopes(account.scopes),
          expiresAt: account.expires_at,
        });
        continue;
      }

      const health = getAccountHealth(account.channel, account.account_id);
      if (health.status === 'warning' || health.status === 'error') {
        issues++;
      }

      let errorMessage = health.last_error;
      if (health.status === 'warning' && !errorMessage) {
        errorMessage = 'Token próximo a vencer';
      }
      if (health.status === 'error' && !errorMessage) {
        errorMessage = 'Token inválido o faltante';
      }

      createAccountHealthLog({
        channel: account.channel,
        accountId: account.account_id,
        status: health.status,
        scopes: health.scopes,
        expiresAt: account.expires_at,
        errorMessage,
      });

      if (health.status === 'warning') {
        const refresh = await refreshAccountIfNeeded(account.channel, account.account_id);
        if (refresh.success) refreshed++;
      }
    } catch (err: any) {
      issues++;
      createAccountHealthLog({
        channel: account.channel,
        accountId: account.account_id,
        status: 'error',
        scopes: parseScopes(account.scopes),
        expiresAt: account.expires_at,
        errorMessage: err.message || String(err),
      });
    }
  }

  return { checked: accounts.length, issues, refreshed };
}

export function scheduleHealthCheck(intervalMs = 6 * 60 * 60 * 1000): NodeJS.Timeout {
  logger.info(`[UnifiedAccounts] Health check programado cada ${intervalMs / 1000 / 60} minutos`);
  return setInterval(() => {
    if (!isAgentEnabled()) return; // GNORM CW1: no background job while the agent is off
    checkAllAccountsHealth().catch(err => logger.error('[UnifiedAccounts] Health check error:', err));
  }, intervalMs);
}

export { getAccountHealthLogs };
