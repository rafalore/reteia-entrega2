import {
  getAdAccountById,
  getAdAccounts,
  getAdCommentById,
  createAdComment,
  setAdAccountError,
  updateAdAccount,
  markAdCommentReplied,
  markAdCommentStatus,
  syncAdCommentToSocialInbox,
  type AdAccount,
  type AdComment,
  type AdCommentStatus,
} from './db';
import { logger } from './logger';

export interface FetchedAdComment {
  external_comment_id: string;
  ad_id?: string | null;
  post_id?: string | null;
  author_name?: string | null;
  author_id?: string | null;
  message?: string | null;
  parent_id?: string | null;
  raw_json?: Record<string, unknown>;
}

export interface FetchAdCommentsResult {
  comments: FetchedAdComment[];
  error?: string;
}

export interface AdCommentsAdapter {
  channel: string;
  fetchComments(account: AdAccount): Promise<FetchAdCommentsResult>;
  replyToComment(account: AdAccount, comment: AdComment, replyText: string): Promise<{ success: boolean; error?: string; remote_reply_id?: string }>;
}

// === Mock adapters (for tests / demos) ===

export const metaAdsMockAdapter: AdCommentsAdapter = {
  channel: 'meta_ads',
  async fetchComments(account) {
    logger.info(`[AdComments][mock] Meta fetch para ad_account_id=${account.ad_account_id}`);
    return {
      comments: [
        {
          external_comment_id: `meta_mock_${account.id}_1`,
          ad_id: `ad_${account.ad_account_id}_1`,
          post_id: `post_${account.ad_account_id}_1`,
          author_name: 'Usuario Demo',
          author_id: '123456',
          message: '¿Tienen descuento para empresas?',
          parent_id: null,
          raw_json: { mock: true, source: 'meta' },
        },
        {
          external_comment_id: `meta_mock_${account.id}_2`,
          ad_id: `ad_${account.ad_account_id}_1`,
          post_id: `post_${account.ad_account_id}_1`,
          author_name: 'Lead Calificado',
          author_id: '789012',
          message: 'Me interesa, ¿cómo contacto a ventas?',
          parent_id: null,
          raw_json: { mock: true, source: 'meta' },
        },
      ],
    };
  },
  async replyToComment(_account, comment, replyText) {
    logger.info(`[AdComments][mock] Meta reply comment=${comment.external_comment_id}`);
    return { success: true, remote_reply_id: `meta_reply_${Date.now()}` };
  },
};

export const linkedInAdsMockAdapter: AdCommentsAdapter = {
  channel: 'linkedin_ads',
  async fetchComments(account) {
    logger.info(`[AdComments][mock] LinkedIn fetch para ad_account_id=${account.ad_account_id}`);
    return {
      comments: [
        {
          external_comment_id: `li_mock_${account.id}_1`,
          ad_id: `urn:li:sponsoredCreative:${account.ad_account_id}_1`,
          post_id: `urn:li:share:${account.ad_account_id}_1`,
          author_name: 'Profesional Demo',
          author_id: 'urn:li:person:ABC',
          message: '¿Cuentan con soporte en LATAM?',
          parent_id: null,
          raw_json: { mock: true, source: 'linkedin' },
        },
      ],
    };
  },
  async replyToComment(_account, comment, replyText) {
    logger.info(`[AdComments][mock] LinkedIn reply comment=${comment.external_comment_id}`);
    return { success: true, remote_reply_id: `li_reply_${Date.now()}` };
  },
};

// === Real adapters (best-effort API calls) ===

async function graphApiRequest<T>(path: string, accessToken: string, options?: RequestInit): Promise<{ success: true; data: T } | { success: false; error: string }> {
  const url = `https://graph.facebook.com/v19.0${path.startsWith('/') ? path : '/' + path}`;
  const separator = url.includes('?') ? '&' : '?';
  const fullUrl = `${url}${separator}access_token=${encodeURIComponent(accessToken)}`;
  try {
    const res = await fetch(fullUrl, { ...options, timeout: 20000 } as any);
    const data = await res.json().catch(() => ({})) as any;
    if (!res.ok) {
      return { success: false, error: data?.error?.message || `HTTP ${res.status}` };
    }
    return { success: true, data };
  } catch (err: any) {
    return { success: false, error: err.message || String(err) };
  }
}

export const metaAdsAdapter: AdCommentsAdapter = {
  channel: 'meta_ads',
  async fetchComments(account) {
    if (!account.access_token) {
      return { comments: [], error: 'Falta access_token de Meta Ads.' };
    }
    logger.info(`[AdComments][real] Meta fetch para act_${account.ad_account_id}`);

    const adsResult = await graphApiRequest<{ data?: any[]; paging?: any }>(
      `/act_${account.ad_account_id}/ads?fields=id,creative{effective_object_story_id}&limit=25`,
      account.access_token
    );
    if (!adsResult.success) {
      return { comments: [], error: `No se pudieron listar ads: ${adsResult.error}` };
    }

    const ads = adsResult.data.data || [];
    const comments: FetchedAdComment[] = [];

    for (const ad of ads) {
      const storyId = ad.creative?.effective_object_story_id;
      if (!storyId) continue;
      const commentsResult = await graphApiRequest<{ data?: any[]; paging?: any }>(
        `/${storyId}/comments?fields=id,from{name,id},message,parent,created_time&limit=100`,
        account.access_token
      );
      if (!commentsResult.success) {
        logger.warn(`[AdComments][real] No se pudieron obtener comentarios de ${storyId}: ${commentsResult.error}`);
        continue;
      }
      for (const c of commentsResult.data.data || []) {
        comments.push({
          external_comment_id: c.id,
          ad_id: String(ad.id || ''),
          post_id: String(storyId || ''),
          author_name: c.from?.name || null,
          author_id: c.from?.id || null,
          message: c.message || null,
          parent_id: c.parent?.id || null,
          raw_json: { source: 'meta', ad_id: ad.id, post_id: storyId, ...c },
        });
      }
    }

    return { comments };
  },
  async replyToComment(account, comment, replyText) {
    if (!account.access_token) {
      return { success: false, error: 'Falta access_token de Meta Ads.' };
    }
    if (!comment.post_id) {
      return { success: false, error: 'El comentario no tiene post_id.' };
    }
    const result = await graphApiRequest<{ id?: string }>(
      `/${comment.post_id}/comments`,
      account.access_token,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: replyText }),
      }
    );
    if (!result.success) {
      return { success: false, error: result.error };
    }
    return { success: true, remote_reply_id: result.data.id };
  },
};

async function linkedInApiRequest<T>(url: string, accessToken: string, options?: RequestInit): Promise<{ success: true; data: T } | { success: false; error: string }> {
  try {
    const res = await fetch(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'X-Restli-Protocol-Version': '2.0.0',
        'Content-Type': 'application/json',
        ...(options?.headers || {}),
      },
      timeout: 20000,
    } as any);
    const data = await res.json().catch(() => ({})) as any;
    if (!res.ok) {
      return { success: false, error: data?.message || data?.error || `HTTP ${res.status}` };
    }
    return { success: true, data };
  } catch (err: any) {
    return { success: false, error: err.message || String(err) };
  }
}

export const linkedInAdsAdapter: AdCommentsAdapter = {
  channel: 'linkedin_ads',
  async fetchComments(account) {
    if (!account.access_token) {
      return { comments: [], error: 'Falta access_token de LinkedIn Ads.' };
    }
    logger.info(`[AdComments][real] LinkedIn fetch para ad_account_id=${account.ad_account_id}`);

    // LinkedIn Community Management API requiere permisos especiales (w_member_social, r_organization_social, etc.)
    // y URNs de organización. Intentamos obtener posts patrocinados como best-effort.
    const url = `https://api.linkedin.com/v2/posts?q=author&author=urn:li:organization:${account.network_account_id || account.ad_account_id}&count=10`;
    const postsResult = await linkedInApiRequest<{ elements?: any[] }>(url, account.access_token);
    if (!postsResult.success) {
      return { comments: [], error: `No se pudieron listar posts patrocinados: ${postsResult.error}` };
    }

    const comments: FetchedAdComment[] = [];
    for (const post of postsResult.data.elements || []) {
      const postUrn = post.id;
      const commentsUrl = `https://api.linkedin.com/v2/socialActions/${encodeURIComponent(postUrn)}/comments`;
      const commentsResult = await linkedInApiRequest<{ elements?: any[] }>(commentsUrl, account.access_token);
      if (!commentsResult.success) {
        logger.warn(`[AdComments][real] No se pudieron obtener comentarios de ${postUrn}: ${commentsResult.error}`);
        continue;
      }
      for (const c of commentsResult.data.elements || []) {
        comments.push({
          external_comment_id: c.id,
          ad_id: null,
          post_id: postUrn,
          author_name: c.actor?.split(':').pop() || null,
          author_id: c.actor || null,
          message: c.message?.text || null,
          parent_id: c.parent || null,
          raw_json: { source: 'linkedin', post_urn: postUrn, ...c },
        });
      }
    }

    return { comments };
  },
  async replyToComment(account, comment, replyText) {
    if (!account.access_token) {
      return { success: false, error: 'Falta access_token de LinkedIn Ads.' };
    }
    if (!comment.post_id) {
      return { success: false, error: 'El comentario no tiene post_id (URN).' };
    }
    const url = `https://api.linkedin.com/v2/socialActions/${encodeURIComponent(comment.post_id)}/comments`;
    const result = await linkedInApiRequest<{ id?: string }>(url, account.access_token, {
      method: 'POST',
      body: JSON.stringify({
        actor: `urn:li:organization:${account.network_account_id || account.ad_account_id}`,
        message: { text: replyText },
        ...(comment.external_comment_id ? { parent: comment.external_comment_id } : {}),
      }),
    });
    if (!result.success) {
      return { success: false, error: result.error };
    }
    return { success: true, remote_reply_id: result.data.id };
  },
};

const DEFAULT_ADAPTERS: Record<string, AdCommentsAdapter> = {
  meta_ads: metaAdsAdapter,
  linkedin_ads: linkedInAdsAdapter,
};

const MOCK_ADAPTERS: Record<string, AdCommentsAdapter> = {
  meta_ads: metaAdsMockAdapter,
  linkedin_ads: linkedInAdsMockAdapter,
};

export function getAdCommentsAdapter(channel: string, useMock = false): AdCommentsAdapter | undefined {
  const registry = useMock ? MOCK_ADAPTERS : DEFAULT_ADAPTERS;
  return registry[channel];
}

export function listAdCommentChannels(): string[] {
  return Object.keys(DEFAULT_ADAPTERS);
}

export interface FetchAdCommentsOptions {
  useMock?: boolean;
  customAdapter?: AdCommentsAdapter;
}

export async function fetchAdComments(
  account: AdAccount,
  options: FetchAdCommentsOptions = {}
): Promise<FetchAdCommentsResult> {
  const adapter = options.customAdapter || getAdCommentsAdapter(account.channel, options.useMock);
  if (!adapter) {
    return { comments: [], error: `Canal no soportado: ${account.channel}` };
  }
  return adapter.fetchComments(account);
}

export interface SyncAdCommentsResult {
  accountId: number;
  channel: string;
  fetched: number;
  saved: number;
  error?: string;
}

export async function syncAdComments(options: FetchAdCommentsOptions = {}): Promise<SyncAdCommentsResult[]> {
  const accounts = getAdAccounts({ status: 'active' });
  const results: SyncAdCommentsResult[] = [];

  for (const account of accounts) {
    let result: SyncAdCommentsResult = {
      accountId: account.id,
      channel: account.channel,
      fetched: 0,
      saved: 0,
    };

    try {
      const fetched = await fetchAdComments(account, options);
      if (fetched.error) {
        setAdAccountError(account.id, fetched.error);
        result.error = fetched.error;
      } else {
        updateAdAccount(account.id, { status: 'active', lastError: null });
      }

      result.fetched = fetched.comments.length;

      for (const c of fetched.comments) {
        try {
          const saved = createAdComment({
            adAccountId: account.id,
            externalCommentId: c.external_comment_id,
            adId: c.ad_id,
            postId: c.post_id,
            authorName: c.author_name,
            authorId: c.author_id,
            message: c.message,
            parentId: c.parent_id,
            rawJson: c.raw_json,
          });
          result.saved++;
          // Unificar con social inbox existente para respuesta manual HITL
          syncAdCommentToSocialInbox(saved);
        } catch (err: any) {
          logger.warn(`[AdComments] Error guardando comentario ${c.external_comment_id}:`, err.message);
        }
      }
    } catch (err: any) {
      const errorMessage = err.message || String(err);
      setAdAccountError(account.id, errorMessage);
      result.error = errorMessage;
    }

    results.push(result);
  }

  return results;
}

export async function replyToAdComment(
  channel: string,
  adAccountId: number,
  commentId: number,
  replyText: string,
  options: FetchAdCommentsOptions = {}
): Promise<{ success: boolean; error?: string; remote_reply_id?: string }> {
  const account = getAdAccountById(adAccountId);
  if (!account) {
    return { success: false, error: 'Cuenta de ads no encontrada.' };
  }
  const comment = getAdCommentById(commentId);
  if (!comment || comment.ad_account_id !== account.id) {
    return { success: false, error: 'Comentario no encontrado.' };
  }

  const adapter = options.customAdapter || getAdCommentsAdapter(channel, options.useMock);
  if (!adapter) {
    return { success: false, error: `Canal no soportado: ${channel}` };
  }

  const result = await adapter.replyToComment(account, comment, replyText);
  if (result.success) {
    markAdCommentReplied(comment.id, replyText);
  }
  return result;
}

export function parseAdCommentsCsv(csvText: string): FetchedAdComment[] {
  const lines = csvText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n').filter(l => l.trim());
  if (lines.length === 0) return [];

  const first = lines[0].toLowerCase().split(',').map(h => h.trim());
  const hasHeader = first.includes('external_comment_id') || first.includes('message');

  const getIndex = (header: string[], name: string) => {
    const idx = header.indexOf(name);
    return idx >= 0 ? idx : -1;
  };

  if (hasHeader) {
    const header = first;
    const rows = lines.slice(1);
    const idxExternal = getIndex(header, 'external_comment_id');
    const idxAd = getIndex(header, 'ad_id');
    const idxPost = getIndex(header, 'post_id');
    const idxAuthorName = getIndex(header, 'author_name');
    const idxAuthorId = getIndex(header, 'author_id');
    const idxMessage = getIndex(header, 'message');
    const idxParent = getIndex(header, 'parent_id');

    return rows.map(line => {
      const cols = line.split(',').map(c => c.trim());
      const value = (idx: number) => (idx >= 0 ? cols[idx] || null : null);
      const externalCommentId = value(idxExternal) || `csv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      return {
        external_comment_id: externalCommentId,
        ad_id: value(idxAd),
        post_id: value(idxPost),
        author_name: value(idxAuthorName),
        author_id: value(idxAuthorId),
        message: value(idxMessage),
        parent_id: value(idxParent),
        raw_json: { source: 'csv_import' },
      };
    });
  }

  // Sin header: orden fijo de columnas
  return lines.map(line => {
    const cols = line.split(',').map(c => c.trim());
    return {
      external_comment_id: cols[0] || `csv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      ad_id: cols[1] || null,
      post_id: cols[2] || null,
      author_name: cols[3] || null,
      author_id: cols[4] || null,
      message: cols[5] || null,
      parent_id: cols[6] || null,
      raw_json: { source: 'csv_import' },
    };
  });
}

export interface ImportAdCommentsCsvResult {
  saved: number;
  errors: string[];
}

export function importAdCommentsCsv(csvText: string, adAccountId: number): ImportAdCommentsCsvResult {
  const account = getAdAccountById(adAccountId);
  if (!account) {
    return { saved: 0, errors: ['Cuenta de ads no encontrada.'] };
  }

  const rows = parseAdCommentsCsv(csvText);
  const result: ImportAdCommentsCsvResult = { saved: 0, errors: [] };

  for (const row of rows) {
    try {
      const saved = createAdComment({
        adAccountId: account.id,
        externalCommentId: row.external_comment_id,
        adId: row.ad_id,
        postId: row.post_id,
        authorName: row.author_name,
        authorId: row.author_id,
        message: row.message,
        parentId: row.parent_id,
        rawJson: row.raw_json,
      });
      result.saved++;
      syncAdCommentToSocialInbox(saved);
    } catch (err: any) {
      result.errors.push(`Fila ${result.saved + result.errors.length + 1}: ${err.message || String(err)}`);
    }
  }

  return result;
}
