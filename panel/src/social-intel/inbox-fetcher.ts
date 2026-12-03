import {
  db,
  createSocialInboxItem,
  updateSocialInboxItem,
  getLinkedInAccountById,
  getTwitterAccountById,
  getFacebookAccountById,
  getInstagramAccountById,
  getBlueskyAccountById,
  getTiktokAccountById,
  getPinterestAccountById,
  getGoogleBusinessAccountById,
  getAllLinkedInAccounts,
  getAllTwitterAccounts,
  getAllFacebookAccounts,
  getAllInstagramAccounts,
  getAllBlueskyAccounts,
  getAllTiktokAccounts,
  getAllPinterestAccounts,
  getAllGoogleBusinessAccounts,
  updateLinkedInAccount,
  type SocialInboxItem,
  type PublicationChannel,
} from '../db';
import { refreshLinkedInToken } from '../linkedin';
import { logger } from '../logger';
import { maybeNotifyInboundItem } from '../agents/inbound-notify';
import { getSocialInboxItemByExternalId } from '../db';
import { applySentimentToItem } from './sentiment';
import { analyzeSentiment } from '../sentiment';
import {
  INBOX_NOTES,
  InboxUnsupportedError,
  fetchBlueskyInboxEntries,
  fetchTwitterMentionEntries,
  fetchFacebookPageCommentEntries,
  fetchFacebookConversationEntries,
  fetchInstagramCommentEntries,
  fetchLinkedInPostCommentEntries,
  fetchGoogleBusinessReviewEntries,
  pinterestInboxUnsupported,
  tiktokInboxUnsupported,
  type RawInboxEntry,
} from './inbox-providers';

export interface InboxFetchResult {
  fetched: number;
  saved: number;
  channel: PublicationChannel;
  accountId: number;
  /** fetched: se llamó a la API real; unsupported: la API no lo permite; error: falló el fetch. */
  status: 'fetched' | 'unsupported' | 'error';
  /** Explicación amigable cuando la red no expone ciertos tipos de item por API. */
  note?: string;
  error?: string;
}

interface InboxFetchOutcome {
  items: SocialInboxItem[];
  note?: string;
}

function toInboxItem(channel: PublicationChannel, accountId: number, entry: RawInboxEntry, urlOverride?: string | null): SocialInboxItem {
  return {
    id: 0,
    channel,
    account_id: accountId,
    external_item_id: entry.externalItemId,
    item_type: entry.itemType,
    author_name: entry.authorName,
    author_handle: entry.authorHandle,
    content: entry.content,
    url: urlOverride !== undefined ? urlOverride : entry.url,
    status: 'unread',
    replied_with_publication_id: null,
    raw_json: entry.rawJson,
    sentiment: null,
    priority: null,
    suggested_reply: null,
    fetched_at: new Date().toISOString(),
  };
}

export async function fetchInboxForAccount(channel: PublicationChannel, accountId: number): Promise<SocialInboxItem[]> {
  logger.info(`[InboxFetcher] Fetching inbox for ${channel}:${accountId}`);

  const outcome = await fetchInboxForAccountDetailed(channel, accountId);
  return outcome.items;
}

async function fetchInboxForAccountDetailed(channel: PublicationChannel, accountId: number): Promise<InboxFetchOutcome> {
  switch (channel) {
    case 'linkedin_personal':
    case 'linkedin_page':
    case 'linkedin_community':
      return fetchLinkedInInbox(channel, accountId);
    case 'twitter':
      return fetchTwitterInbox(accountId);
    case 'facebook_page':
      return fetchFacebookInbox(accountId);
    case 'instagram':
      return fetchInstagramInbox(accountId);
    case 'bluesky':
      return fetchBlueskyInbox(accountId);
    case 'tiktok':
      return fetchTiktokInbox(accountId);
    case 'pinterest':
      return fetchPinterestInbox(accountId);
    case 'google_business':
      return fetchGoogleBusinessInbox(accountId);
    case 'blog':
      return { items: [] };
    default:
      logger.warn(`[InboxFetcher] Canal no soportado: ${channel}`);
      return { items: [] };
  }
}

export async function fetchAllInboxes(): Promise<InboxFetchResult[]> {
  const results: InboxFetchResult[] = [];

  const addResult = async (channel: PublicationChannel, accountId: number, fetcher: () => Promise<InboxFetchOutcome>) => {
    try {
      const { items, note } = await fetcher();
      // Persistencia real: dedupe por UNIQUE + notificación first-seen + sentimiento.
      const { saved } = saveInboxItems(items);
      results.push({ fetched: items.length, saved, channel, accountId, status: 'fetched', note });
    } catch (err: any) {
      if (err instanceof InboxUnsupportedError) {
        results.push({ fetched: 0, saved: 0, channel, accountId, status: 'unsupported', note: err.message });
      } else {
        logger.warn(`[InboxFetcher] Error fetcheando ${channel}:${accountId}:`, err.message);
        results.push({ fetched: 0, saved: 0, channel, accountId, status: 'error', error: err.message || String(err) });
      }
    }
  };

  for (const account of getAllLinkedInAccounts()) {
    const channel: PublicationChannel = account.account_type === 'page' ? 'linkedin_page' : account.account_type === 'community' ? 'linkedin_community' : 'linkedin_personal';
    await addResult(channel, account.id, () => fetchLinkedInInbox(channel, account.id));
  }

  for (const account of getAllTwitterAccounts()) {
    await addResult('twitter', account.id, () => fetchTwitterInbox(account.id));
  }

  for (const account of getAllFacebookAccounts()) {
    await addResult('facebook_page', account.id, () => fetchFacebookInbox(account.id));
  }

  for (const account of getAllInstagramAccounts()) {
    await addResult('instagram', account.id, () => fetchInstagramInbox(account.id));
  }

  for (const account of getAllBlueskyAccounts()) {
    await addResult('bluesky', account.id, () => fetchBlueskyInbox(account.id));
  }

  for (const account of getAllTiktokAccounts()) {
    await addResult('tiktok', account.id, () => fetchTiktokInbox(account.id));
  }

  for (const account of getAllPinterestAccounts()) {
    await addResult('pinterest', account.id, () => fetchPinterestInbox(account.id));
  }

  for (const account of getAllGoogleBusinessAccounts()) {
    await addResult('google_business', account.id, () => fetchGoogleBusinessInbox(account.id));
  }

  return results;
}

/**
 * ensureLinkedInAccessToken - Devuelve un access token vigente, refrescándolo
 * vía OAuth si vence en los próximos 5 minutos y hay refresh token.
 */
async function ensureLinkedInAccessToken(account: NonNullable<ReturnType<typeof getLinkedInAccountById>>): Promise<string> {
  const expiresAt = account.expires_at ? new Date(account.expires_at).getTime() : NaN;
  const needsRefresh = !Number.isNaN(expiresAt)
    ? expiresAt - Date.now() < 5 * 60 * 1000
    : !account.access_token;

  if (needsRefresh && account.refresh_token) {
    const tokens = await refreshLinkedInToken(account.account_type, account.refresh_token);
    if (!tokens) throw new Error('No se pudo refrescar el token de LinkedIn.');
    updateLinkedInAccount(account.id, {
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      expiresAt: tokens.expires_in ? new Date(Date.now() + tokens.expires_in * 1000).toISOString() : null,
    });
    return tokens.access_token;
  }

  if (!account.access_token) throw new Error('La cuenta de LinkedIn no tiene token de acceso.');
  return account.access_token;
}

async function fetchLinkedInInbox(channel: PublicationChannel, accountId: number): Promise<InboxFetchOutcome> {
  const account = getLinkedInAccountById(accountId);
  if (!account) return { items: [] };
  if (account.status !== 'active') return { items: [] };

  const accessToken = await ensureLinkedInAccessToken(account);

  // Comentarios de las publicaciones recientes hechas desde el panel.
  const posts = db.prepare(`
    SELECT external_id, url
    FROM publications
    WHERE account_id = ? AND status = 'success' AND external_id IS NOT NULL AND external_id LIKE 'urn:li:%'
    ORDER BY COALESCE(published_at, scheduled_at, created_at) DESC
    LIMIT 10
  `).all(accountId) as { external_id: string; url: string | null }[];

  const items: SocialInboxItem[] = [];
  for (const post of posts) {
    try {
      const entries = await fetchLinkedInPostCommentEntries(accessToken, post.external_id);
      for (const entry of entries) {
        items.push(toInboxItem(channel, accountId, entry, post.url ?? null));
      }
    } catch (err: any) {
      logger.warn(`[InboxFetcher] LinkedIn comments error para ${post.external_id}:`, err.message);
    }
  }

  return { items, note: INBOX_NOTES.linkedin };
}

async function fetchTwitterInbox(accountId: number): Promise<InboxFetchOutcome> {
  const account = getTwitterAccountById(accountId);
  if (!account) return { items: [] };
  if (account.status !== 'active' || !account.access_token) {
    return { items: [], note: 'La cuenta de X no tiene token de acceso o está inactiva. Reconectala.' };
  }

  const entries = await fetchTwitterMentionEntries(account.access_token);
  return {
    items: entries.map(entry => toInboxItem('twitter', accountId, entry)),
    note: INBOX_NOTES.twitter,
  };
}

async function fetchFacebookInbox(accountId: number): Promise<InboxFetchOutcome> {
  const account = getFacebookAccountById(accountId);
  if (!account) return { items: [] };
  if (!account.page_access_token || !account.page_id) {
    return { items: [], note: 'La cuenta de Facebook no tiene página vinculada o token de página. Revisá la conexión.' };
  }

  const items: SocialInboxItem[] = [];
  const commentEntries = await fetchFacebookPageCommentEntries(account.page_access_token, account.page_id);
  for (const entry of commentEntries) items.push(toInboxItem('facebook_page', accountId, entry));

  // DMs: requieren pages_messaging; si falta el permiso se sigue con comentarios.
  let note: string | undefined = INBOX_NOTES.facebook;
  try {
    const dmEntries = await fetchFacebookConversationEntries(account.page_access_token, account.page_id);
    for (const entry of dmEntries) items.push(toInboxItem('facebook_page', accountId, entry));
    if (!dmEntries.length) note = INBOX_NOTES.facebook;
  } catch (err: any) {
    logger.info(`[InboxFetcher] Facebook DMs no disponibles (account ${accountId}):`, err.message);
    note = `Se trajeron solo comentarios. Los mensajes privados no se pudieron traer: ${err.message}`;
  }

  return { items, note };
}

async function fetchInstagramInbox(accountId: number): Promise<InboxFetchOutcome> {
  const account = getInstagramAccountById(accountId);
  if (!account) return { items: [] };
  if (!account.access_token || !account.instagram_id) {
    return { items: [], note: 'La cuenta de Instagram no tiene usuario de negocio vinculado. Revisá la conexión.' };
  }

  const entries = await fetchInstagramCommentEntries(account.access_token, account.instagram_id);
  return {
    items: entries.map(entry => toInboxItem('instagram', accountId, entry)),
    note: INBOX_NOTES.instagram,
  };
}

async function fetchBlueskyInbox(accountId: number): Promise<InboxFetchOutcome> {
  const account = getBlueskyAccountById(accountId);
  if (!account) return { items: [] };

  if (!account.access_token || !account.did) {
    logger.info(`[InboxFetcher] Bluesky account ${accountId} no tiene token/DID.`);
    return { items: [], note: 'La cuenta de Bluesky no tiene token o DID. Reconectala.' };
  }

  try {
    const entries = await fetchBlueskyInboxEntries({
      accessToken: account.access_token,
      did: account.did,
      service: account.service,
    });
    return { items: entries.map(entry => toInboxItem('bluesky', accountId, entry)) };
  } catch (err: any) {
    logger.warn(`[InboxFetcher] Bluesky inbox error (account ${accountId}):`, err.message);
    throw new Error(`No se pudieron traer las notificaciones de Bluesky. Si el token venció, reconectá la cuenta. (${err.message})`);
  }
}

async function fetchTiktokInbox(accountId: number): Promise<InboxFetchOutcome> {
  const account = getTiktokAccountById(accountId);
  if (!account) return { items: [] };
  // TikTok no expone comentarios ni DMs en su API pública: se marca como no
  // soportado en lugar de devolver datos de mentira.
  tiktokInboxUnsupported();
}

async function fetchPinterestInbox(accountId: number): Promise<InboxFetchOutcome> {
  const account = getPinterestAccountById(accountId);
  if (!account) return { items: [] };
  // Pinterest API v5 no expone inbox ni mensajes: se marca como no soportado.
  pinterestInboxUnsupported();
}

async function fetchGoogleBusinessInbox(accountId: number): Promise<InboxFetchOutcome> {
  const account = getGoogleBusinessAccountById(accountId);
  if (!account) return { items: [] };
  if (!account.access_token || !account.location_id) {
    return { items: [], note: 'La cuenta de Google Business no tiene ubicación vinculada o token de acceso.' };
  }

  const entries = await fetchGoogleBusinessReviewEntries(account.access_token, account.location_id);
  return {
    items: entries.map(entry => toInboxItem('google_business', accountId, entry)),
    note: INBOX_NOTES.google_business,
  };
}

export function saveInboxItems(items: SocialInboxItem[]): { saved: number } {
  let saved = 0;
  for (const item of items) {
    try {
      // CW-140: detectar first-seen ANTES del upsert (la UNIQUE no distingue
      // insert de update); solo el primer aviso del item dispara notificación.
      const alreadySeen = !!getSocialInboxItemByExternalId(item.channel, item.account_id, item.external_item_id);
      const created = createSocialInboxItem(item);
      saved++;
      if (!alreadySeen) {
        // Aviso de inbound (SgChat si está integrado, sino email).
        // Fire-and-forget, fail-open, idempotente. Cableado en el punto común
        // de la familia fetch. No bloquea el guardado.
        try {
          maybeNotifyInboundItem({
            channel: item.channel,
            accountId: item.account_id,
            externalItemId: item.external_item_id,
            itemType: item.item_type,
            authorName: item.author_name,
            authorHandle: item.author_handle,
            content: item.content,
            url: item.url,
            itemDbId: created.id,
          });
        } catch {}
      }
      // Análisis de sentimiento asíncrono, no bloquea el guardado
      applySentimentToItem(created).catch(err => {
        logger.warn('[InboxFetcher] Error analizando sentimiento:', err.message);
      });
      if (created.content) {
        analyzeSentiment(created.content).then(sentiment => {
          updateSocialInboxItem(created.id, { sentiment: sentiment.label, sentiment_score: sentiment.score });
        }).catch(err => {
          logger.warn('[InboxFetcher] Error en análisis de sentimiento genérico:', err.message);
        });
      }
    } catch (err: any) {
      logger.warn('[InboxFetcher] Error guardando inbox item:', err.message);
    }
  }
  return { saved };
}
