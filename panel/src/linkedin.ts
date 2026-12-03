import { assertAgentEnabled } from './agent-killswitch';
/*
 * panel/src/linkedin.ts
 *
 * LinkedIn social connector.
 *
 * Purpose:
 *   Link personal, page and Community API LinkedIn accounts via OAuth 2.0,
 *   refresh tokens, resolve organization URNs, upload images, publish posts,
 *   and fetch post/page analytics.
 *
 * Responsibilities:
 *   - Build LinkedIn OAuth authorization URLs for personal, page and community flows.
 *   - Exchange authorization codes and refresh tokens.
 *   - Fetch user info and managed organizations.
 *   - Build author URNs for personal, page and community accounts.
 *   - Test account connectivity and token validity.
 *   - Upload images via registerUpload + binary PUT.
 *   - Publish posts to personal profiles, company pages and Community API.
 *   - Retrieve post analytics with fallback to socialActions.
 *   - Fetch community/organizational follower analytics.
 *
 * Related files:
 *   - panel/src/config.ts         LinkedIn client credentials and redirect URIs.
 *   - panel/src/logger.ts         Structured logging.
 *   - panel/src/social-routes.ts  HTTP routes that call these functions.
 */

import { config } from './config';
import { logger } from './logger';
import { createSocialInboxItem, getFeatureOverride, getSocialInboxItemById, getAppSetting, updateSocialInboxItem } from './db';
import { decryptSecret } from './crypto';
import { readFileSync } from 'fs';

/**
 * @summary Version de la API de LinkedIn usada en los headers `LinkedIn-Version`.
 *
 * CW-110: LinkedIn sunsetea versiones viejas (la 202306 queda fuera de soporte
 * y la 202510 lo hace el 15/oct/2026), asi que el conector apunta siempre a
 * la version vigente declarada en los docs oficiales. Las llamadas REST
 * (/rest/posts) y de analytics la envian en cada request.
 */
export const LINKEDIN_VERSION = '202609';

/**
 * @summary Whether the LinkedIn video attribution module is enabled.
 * @returns True only when the `linkedin_video_attribution` override is explicitly true.
 *
 * El modulo viene apagado por defecto (Módulos, DEFAULT_OFF): sin un override
 * explicito los videos no se suben a LinkedIn y el post se publica como texto
 * o imagen, preservando el comportamiento historico.
 */
export function isLinkedInVideoAttributionEnabled(): boolean {
  return getFeatureOverride('linkedin_video_attribution') === true;
}

/**
 * @summary Whether the LinkedIn newsletters module is enabled.
 * @returns True only when the `linkedin_newsletters` override is explicitly true.
 *
 * CW-122: el modulo viene apagado por defecto (Módulos, DEFAULT_OFF). Publicar
 * una edición de newsletter publica un post tipo ARTICLE en el perfil/página;
 * la ejecución real pasa siempre por aprobación humana (HITL) en la bandeja.
 */
export function isLinkedInNewslettersEnabled(): boolean {
  return getFeatureOverride('linkedin_newsletters') === true;
}

/**
 * @summary Return the LinkedIn OAuth base URL (overridable via env).
 * @returns OAuth hostname.
 */
function linkedinOAuthBaseUrl(): string {
  return process.env.LINKEDIN_OAUTH_BASE_URL || 'https://www.linkedin.com';
}

/**
 * @summary Return the LinkedIn API base URL (overridable via env).
 * @returns API hostname.
 */
function linkedinApiBaseUrl(): string {
  return process.env.LINKEDIN_API_BASE_URL || 'https://api.linkedin.com';
}

/**
 * @summary LinkedIn account type handled by the connector.
 */
export type LinkedInAccountType = 'personal' | 'page' | 'community';

/**
 * Env vars that hold an explicitly configured redirect URI per account type.
 * An explicit env value always wins over the panelUrl-derived redirect.
 */
const LINKEDIN_REDIRECT_ENV_KEYS: Record<LinkedInAccountType, string> = {
  personal: 'LINKEDIN_REDIRECT_URI',
  page: 'LINKEDIN_PAGE_REDIRECT_URI',
  community: 'LINKEDIN_COMMUNITY_REDIRECT_URI',
};

/**
 * @summary Resolve the OAuth redirect URI for an account type.
 *
 * Priority: explicit LINKEDIN_*_REDIRECT_URI env var > panelUrl-derived route
 * (`<panelUrl>/admin/linkedin/{callback,page-callback,community-callback}`) >
 * the default from config.linkedin[type] (localhost fallback). Auth URL and
 * token exchange both go through this helper, so they always agree.
 *
 * @param type - Account type: personal, page or community.
 * @returns Redirect URI registered in the LinkedIn app.
 */
export function getLinkedInRedirectUri(type: LinkedInAccountType): string {
  const explicit = (process.env[LINKEDIN_REDIRECT_ENV_KEYS[type]] || '').trim();
  if (explicit) return explicit;
  const panelUrl = (config.panelUrl || '').replace(/\/+$/, '');
  if (panelUrl) {
    const route = type === 'personal' ? 'callback' : type === 'page' ? 'page-callback' : 'community-callback';
    return `${panelUrl}/admin/linkedin/${route}`;
  }
  return config.linkedin[type].redirectUri;
}

/**
 * @summary Resolve the LinkedIn app credentials for an account type.
 *
 * Reads the per-type Client ID / Client Secret saved from the wizard in
 * app_settings (`linkedin_app_<type>_client_id`, `linkedin_app_<type>_client_secret`
 * encrypted) and falls back to the env-based config.linkedin[type] values when
 * nothing is stored. Use this everywhere app credentials are needed so the
 * wizard saves actually take effect.
 *
 * @param type - Account type: personal, page or community.
 * @returns clientId, clientSecret and redirectUri to use.
 */
export function getLinkedInAppConfig(type: LinkedInAccountType): { clientId: string; clientSecret: string; redirectUri: string } {
  const envCfg = config.linkedin[type];
  const storedId = (getAppSetting(`linkedin_app_${type}_client_id`) || '').trim();
  const storedSecretRaw = getAppSetting(`linkedin_app_${type}_client_secret`);
  const storedSecret = (storedSecretRaw ? decryptSecret(storedSecretRaw) || '' : '').trim();
  return {
    clientId: storedId || envCfg.clientId,
    clientSecret: storedSecret || envCfg.clientSecret,
    redirectUri: getLinkedInRedirectUri(type),
  };
}

/**
 * @summary Build the LinkedIn OAuth authorization URL.
 * @param type - Account type: personal, page or community.
 * @param state - CSRF/state value to round-trip.
 * @returns Full authorization URL.
 * @example
 *   const url = getLinkedInAuthUrl('page', state);
 */
export function getLinkedInAuthUrl(type: 'personal' | 'page' | 'community', state: string): string {
  const cfg = getLinkedInAppConfig(type);
  const scope = type === 'personal'
    ? 'openid profile email w_member_social'
    : type === 'page'
    ? 'openid profile email w_member_social w_organization_social'
    : 'openid profile email w_member_social w_organization_social r_member_social r_organization_social';

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: cfg.clientId,
    redirect_uri: cfg.redirectUri,
    state,
    scope,
  });

  return `${linkedinOAuthBaseUrl()}/oauth/v2/authorization?${params.toString()}`;
}

/**
 * @summary Exchange an OAuth authorization code for LinkedIn tokens.
 * @param type - Account type being linked.
 * @param code - Authorization code returned by LinkedIn.
 * @returns Access token, refresh token and expiry, or null if credentials are missing.
 * @throws Throws if credentials are not configured or the exchange fails.
 * @example
 *   const tokens = await exchangeCodeForToken('page', code);
 */
export async function exchangeCodeForToken(type: 'personal' | 'page' | 'community', code: string): Promise<{ access_token: string; refresh_token?: string; expires_in?: number } | null> {
  const cfg = getLinkedInAppConfig(type);

  if (!cfg.clientId || !cfg.clientSecret) {
    throw new Error(`LinkedIn ${type} credentials not configured`);
  }

  const response = await fetch(`${linkedinOAuthBaseUrl()}/oauth/v2/accessToken`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: cfg.redirectUri,
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
    }),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`LinkedIn token exchange failed: ${error}`);
  }

  return response.json();
}

/**
 * @summary Refresh a LinkedIn access token.
 * @param type - Account type.
 * @param refreshToken - Refresh token.
 * @returns New access token, refresh token and expiry, or null if credentials are missing.
 * @throws Throws if credentials are missing or refresh fails.
 * @example
 *   const tokens = await refreshLinkedInToken('page', refreshToken);
 */
export async function refreshLinkedInToken(type: 'personal' | 'page' | 'community', refreshToken: string): Promise<{ access_token: string; refresh_token?: string; expires_in?: number } | null> {
  const cfg = getLinkedInAppConfig(type);

  if (!cfg.clientId || !cfg.clientSecret) {
    throw new Error(`LinkedIn ${type} credentials not configured`);
  }

  const response = await fetch(`${linkedinOAuthBaseUrl()}/oauth/v2/accessToken`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
    }),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`LinkedIn token refresh failed: ${error}`);
  }

  return response.json();
}

/**
 * @summary Fetch the authenticated LinkedIn user's profile.
 * @param accessToken - Valid access token.
 * @returns User id (sub), name and profile URL.
 * @throws Throws on HTTP or parsing errors.
 * @example
 *   const profile = await getLinkedInProfile(token);
 */
export async function getLinkedInProfile(accessToken: string): Promise<{ id: string; name: string; profileUrl?: string }> {
  const response = await fetch(`${linkedinApiBaseUrl()}/v2/userinfo`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`LinkedIn userinfo error ${response.status}: ${text || response.statusText}`);
  }

  const data = await response.json();
  return {
    id: data.sub,
    name: data.name,
    profileUrl: data.profile,
  };
}

/**
 * @summary LinkedIn organization descriptor.
 */
export interface LinkedInOrganization {
  id: string;
  urn: string;
  name: string;
  vanityName?: string;
}

/**
 * @summary List LinkedIn organizations administered by the authenticated user.
 * @param accessToken - Valid access token.
 * @returns Array of organizations.
 * @throws Throws on HTTP or parsing errors.
 * @example
 *   const orgs = await fetchLinkedInOrganizations(token);
 */
export async function fetchLinkedInOrganizations(accessToken: string): Promise<LinkedInOrganization[]> {
  const url = `${linkedinApiBaseUrl()}/v2/organizationalEntityAcls?q=roleAssignee&role=ADMINISTRATOR&state=APPROVED&projection=(elements*(organizationalTarget~(id,localizedName,vanityName)))`;
  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'X-Restli-Protocol-Version': '2.0.0',
    },
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`LinkedIn organizations error ${response.status}: ${text || response.statusText}`);
  }

  const data = await response.json();
  const elements = Array.isArray(data.elements) ? data.elements : [];
  return elements.map((el: any) => {
    const target = el.organizationalTarget || '';
    const match = target.match(/urn:li:organization:(\d+)/);
    const id = match ? match[1] : '';
    const org = el['organizationalTarget~'] || {};
    return {
      id: org.id || id || '',
      urn: target,
      name: org.localizedName || org.name || id || 'Página desconocida',
      vanityName: org.vanityName,
    };
  }).filter((o: LinkedInOrganization) => o.id && o.urn);
}

/**
 * @summary Build the author URN used in LinkedIn post payloads.
 * @param account - Stored account with account_type, linkedin_id and optional organization_urn.
 * @returns Author URN string.
 * @throws Throws for unsupported account types or missing identifiers.
 * @example
 *   const urn = buildLinkedInAuthorUrn(account);
 */
export function buildLinkedInAuthorUrn(account: { account_type: string; linkedin_id: string; organization_urn?: string | null }): string {
  if (account.account_type === 'page') {
    if (account.organization_urn) return account.organization_urn;
    throw new Error('Cuenta de página empresa sin URN de organización vinculada. Reconectala desde /admin/accounts.');
  }
  if (account.account_type === 'community') {
    // Una cuenta Community API puede publicar en la página empresa vinculada.
    if (account.organization_urn) return account.organization_urn;
    throw new Error('Cuenta Community API sin URN de organización vinculada. Agregala en /admin/accounts para publicar, o usala solo para métricas.');
  }
  if (account.account_type === 'personal') {
    if (!account.linkedin_id) throw new Error('Cuenta personal sin LinkedIn ID.');
    return `urn:li:person:${account.linkedin_id}`;
  }
  throw new Error(`Tipo de cuenta de LinkedIn no soportado: ${account.account_type}`);
}

/**
 * @summary Result of testing a LinkedIn connection.
 */
export interface LinkedInConnectionTestResult {
  success: boolean;
  message: string;
  error?: string;
  details?: Record<string, any>;
}

/**
 * @summary Test a stored LinkedIn account's connectivity.
 * @param type - Account type.
 * @param account - Stored account with tokens and identifiers.
 * @returns Test result with details.
 * @example
 *   const result = await testLinkedInConnection('page', account);
 */
export async function testLinkedInConnection(
  type: 'personal' | 'page' | 'community',
  account: { access_token: string; refresh_token?: string | null; expires_at?: string | null; account_type: string; linkedin_id?: string; organization_urn?: string | null }
): Promise<LinkedInConnectionTestResult> {
  const details: Record<string, any> = { type };

  let accessToken = account.access_token;
  try {
    // 1. Refrescar token si está vencido o por vencer en los próximos 5 minutos
    const expiresAt = account.expires_at ? new Date(account.expires_at) : null;
    const needsRefresh = !expiresAt || (expiresAt.getTime() - Date.now()) < 5 * 60 * 1000;
    if (needsRefresh && account.refresh_token) {
      try {
        const tokens = await refreshLinkedInToken(type, account.refresh_token);
        if (tokens) {
          accessToken = tokens.access_token;
          details.refreshed = true;
          details.expires_in = tokens.expires_in;
        }
      } catch (err: any) {
        details.refreshError = err.message;
      }
    }

    // 2. Verificar token con userinfo
    const profile = await getLinkedInProfile(accessToken);
    details.profile = { id: profile.id, name: profile.name };

    // 3. Verificaciones específicas por tipo
    if (type === 'page') {
      const organizations = await fetchLinkedInOrganizations(accessToken);
      details.organizations = organizations.map(o => ({ id: o.id, name: o.name, vanityName: o.vanityName }));
      if (!organizations.length) {
        return {
          success: false,
          message: 'Token válido, pero la cuenta de LinkedIn no administra ninguna página empresa.',
          details,
        };
      }
      if (account.organization_urn) {
        const found = organizations.some(o => o.urn === account.organization_urn);
        if (!found) {
          return {
            success: false,
            message: `La página vinculada (${account.organization_urn}) no aparece entre las organizaciones administradas por este usuario.`,
            details,
          };
        }
      }
      return {
        success: true,
        message: `Página OK · administrador de ${organizations.length} organización(es)${profile.name ? ` · ${profile.name}` : ''}`,
        details,
      };
    }

    if (type === 'community') {
      const analytics = await fetchLinkedInCommunityAnalytics(accessToken);
      details.analyticsError = analytics.error;
      details.followers = analytics.followers;
      if (analytics.error) {
        return {
          success: false,
          message: 'Token válido, pero no se pudieron leer métricas de community.',
          error: analytics.error,
          details,
        };
      }
      return {
        success: true,
        message: `Community API OK${profile.name ? ` · ${profile.name}` : ''}`,
        details,
      };
    }

    return {
      success: true,
      message: `Perfil personal OK · ${profile.name}`,
      details,
    };
  } catch (err: any) {
    return {
      success: false,
      message: 'No se pudo conectar con LinkedIn.',
      error: err.message,
      details,
    };
  }
}

/**
 * @summary Upload a local image to LinkedIn for a personal/page post.
 * @param accessToken - Valid access token.
 * @param authorUrn - Author URN (person or organization).
 * @param imagePath - Local image path.
 * @returns Asset URN that can be referenced in a post.
 * @throws Throws on registration or upload failure.
 */
async function uploadLinkedInImage(accessToken: string, authorUrn: string, imagePath: string): Promise<string> {
  // Step 1: Register upload
  const registerResponse = await fetch(`${linkedinApiBaseUrl()}/v2/assets?action=registerUpload`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${accessToken}`,
      'X-Restli-Protocol-Version': '2.0.0',
    },
    body: JSON.stringify({
      registerUploadRequest: {
        recipes: ['urn:li:digitalmediaRecipe:feedshare-image'],
        owner: authorUrn,
        serviceRelationships: [
          {
            relationshipType: 'OWNER',
            identifier: 'urn:li:userGeneratedContent',
          },
        ],
      },
    }),
  });

  if (!registerResponse.ok) {
    const error = await registerResponse.text();
    throw new Error(`LinkedIn registerUpload failed: ${error}`);
  }

  const registerData = await registerResponse.json();
  const uploadUrl = registerData.value.uploadMechanism?.['com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest']?.uploadUrl;
  const assetUrn = registerData.value.asset;

  if (!uploadUrl || !assetUrn) {
    throw new Error('LinkedIn registerUpload did not return uploadUrl or asset');
  }

  // Step 2: Upload binary
  const imageBuffer = readFileSync(imagePath);
  const uploadResponse = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': 'image/webp',
    },
    body: imageBuffer,
  });

  if (!uploadResponse.ok) {
    const error = await uploadResponse.text();
    throw new Error(`LinkedIn image upload failed: ${error}`);
  }

  return assetUrn;
}

/**
 * @summary Attribution metadata attached to a LinkedIn video upload.
 */
export interface LinkedInVideoAttribution {
  /** Name of the template or generator that produced the video. */
  templateName?: string;
  /** URL back to the original post, template or project the video came from. */
  linkbackContext?: string;
}

/**
 * @summary Upload a local video to LinkedIn for a personal/page post.
 * @param accessToken - Valid access token.
 * @param authorUrn - Author URN (person or organization).
 * @param videoPath - Local video path.
 * @param attribution - Optional attribution metadata (templateName/linkbackContext).
 * @returns Asset URN that can be referenced in a post with shareMediaCategory VIDEO.
 * @throws Throws on registration or upload failure.
 */
export async function uploadLinkedInVideo(
  accessToken: string,
  authorUrn: string,
  videoPath: string,
  attribution?: LinkedInVideoAttribution
): Promise<string> {
  // Step 1: Register upload (mismo mecanismo que las imagenes, con la recipe de video).
  const registerResponse = await fetch(`${linkedinApiBaseUrl()}/v2/assets?action=registerUpload`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${accessToken}`,
      'X-Restli-Protocol-Version': '2.0.0',
    },
    body: JSON.stringify({
      registerUploadRequest: {
        recipes: ['urn:li:digitalmediaRecipe:feedshare-video'],
        owner: authorUrn,
        serviceRelationships: [
          {
            relationshipType: 'OWNER',
            identifier: 'urn:li:userGeneratedContent',
          },
        ],
      },
    }),
  });

  if (!registerResponse.ok) {
    const error = await registerResponse.text();
    throw new Error(`LinkedIn registerUpload de video falló: ${error}`);
  }

  const registerData = await registerResponse.json();
  const uploadUrl = registerData.value.uploadMechanism?.['com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest']?.uploadUrl;
  const assetUrn = registerData.value.asset;

  if (!uploadUrl || !assetUrn) {
    throw new Error('LinkedIn registerUpload de video no devolvió uploadUrl o asset');
  }

  // Step 2: Upload binary. La atribución viaja como metadata no estándar del
  // request de registro para trazabilidad (template/linkback del contenido IA).
  const videoBuffer = readFileSync(videoPath);
  const uploadResponse = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': 'video/mp4',
      ...(attribution?.templateName ? { 'X-Attribution-Template': attribution.templateName } : {}),
      ...(attribution?.linkbackContext ? { 'X-Attribution-Linkback': attribution.linkbackContext } : {}),
    },
    body: videoBuffer,
  });

  if (!uploadResponse.ok) {
    const error = await uploadResponse.text();
    throw new Error(`LinkedIn video upload failed: ${error}`);
  }

  return assetUrn;
}

/**
 * @summary Fetch analytics for a LinkedIn post (personal or community).
 * @param accessToken - Valid access token.
 * @param postUrn - URN of the post.
 * @returns Likes, comments, shares, impressions, clicks, raw payload, or error.
 * @example
 *   const analytics = await fetchLinkedInPostAnalytics(token, postUrn);
 */
export async function fetchLinkedInPostAnalytics(
  accessToken: string,
  postUrn: string
): Promise<{ likes?: number; comments?: number; shares?: number; impressions?: number; clicks?: number; raw?: any; error?: string; needsReadScope?: boolean }> {
  try {
    // 1) Intentar con la API REST moderna de posts (Community API: view=STATS)
    const response = await fetch(`${linkedinApiBaseUrl()}/rest/posts/${encodeURIComponent(postUrn)}?view=STATS`, {
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'X-Restli-Protocol-Version': '2.0.0',
        'LinkedIn-Version': LINKEDIN_VERSION,
      },
    });

    if (response.ok) {
      const data = await response.json();
      return {
        likes: data.likesSummary?.totalLikes ?? (data.likesSummary?.likedByCurrentUser ? 1 : 0),
        comments: data.commentsSummary?.totalComments ?? 0,
        shares: data.sharesSummary?.totalShares ?? 0,
        impressions: data.impressionsSummary?.totalImpressions ?? undefined,
        clicks: data.clicksSummary?.totalClicks ?? undefined,
        raw: data,
      };
    }

    const errorText = await response.text();
    const needsReadScope = response.status === 403 || errorText.includes('NOT_AUTHORIZED') || errorText.includes('scope');

    // 2) Fallback a /v2/socialActions si no tenemos permisos de lectura de posts
    if (needsReadScope) {
      try {
        const socialResponse = await fetch(`${linkedinApiBaseUrl()}/v2/socialActions/${encodeURIComponent(postUrn)}`, {
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'X-Restli-Protocol-Version': '2.0.0',
          },
        });
        if (socialResponse.ok) {
          const socialData = await socialResponse.json();
          return {
            likes: socialData.likesSummary?.totalLikes ?? 0,
            comments: socialData.commentsSummary?.totalComments ?? 0,
            shares: socialData.sharesSummary?.totalShares ?? 0,
            impressions: undefined,
            clicks: undefined,
            raw: socialData,
            needsReadScope: false,
          };
        }
      } catch (socialErr: any) {
        logger.warn('[LinkedIn analytics] Fallback socialActions falló:', socialErr.message);
      }
    }

    return {
      error: `LinkedIn analytics error ${response.status}: ${errorText}`,
      needsReadScope,
    };
  } catch (err: any) {
    return { error: err.message };
  }
}

/**
 * @summary Fetch community/organizational follower analytics.
 * @param accessToken - Valid access token.
 * @param organizationUrn - Optional organization URN; if omitted returns managed orgs.
 * @returns Follower count, raw payload, or error.
 * @example
 *   const analytics = await fetchLinkedInCommunityAnalytics(token, organizationUrn);
 */
export async function fetchLinkedInCommunityAnalytics(
  accessToken: string,
  organizationUrn?: string
): Promise<{ followers?: number; raw?: any; error?: string }> {
  try {
    const headers = {
      'Authorization': `Bearer ${accessToken}`,
      'X-Restli-Protocol-Version': '2.0.0',
      'LinkedIn-Version': LINKEDIN_VERSION,
    };

    if (organizationUrn) {
      const response = await fetch(
        `${linkedinApiBaseUrl()}/v2/organizationalEntityFollowerStatistics?q=organizationalEntity&organizationalEntity=${encodeURIComponent(organizationUrn)}`,
        { headers }
      );
      if (!response.ok) {
        const errorText = await response.text();
        return { error: `LinkedIn community analytics error ${response.status}: ${errorText}` };
      }
      const data = await response.json();
      const elements = data.elements || [];
      const totalFollowers = elements.reduce((sum: number, el: any) => sum + (el.followerGains?.organicFollowerGain || 0) + (el.followerGains?.paidFollowerGain || 0), 0);
      return { followers: totalFollowers || undefined, raw: data };
    }

    // Sin URN, devolver las organizaciones administradas por el usuario
    const response = await fetch(`${linkedinApiBaseUrl()}/v2/organizationalEntityAcls?q=roleAssignee&role=ADMINISTRATOR&state=APPROVED&projection=(elements*(organizationalTarget~))`, { headers });
    if (!response.ok) {
      const errorText = await response.text();
      return { error: `LinkedIn community analytics error ${response.status}: ${errorText}` };
    }
    const data = await response.json();
    return { raw: data };
  } catch (err: any) {
    return { error: err.message };
  }
}

/**
 * @summary Fetch metrics for a personal LinkedIn post.
 * @param urn - Post URN.
 * @param account - Account with access token.
 * @returns Likes, comments, shares, impressions, clicks, raw payload, or error.
 * @example
 *   const metrics = await fetchLinkedInPersonalPostMetrics(urn, account);
 */
export async function fetchLinkedInPersonalPostMetrics(
  urn: string,
  account: { access_token: string }
): Promise<{ likes: number; comments: number; shares: number; impressions?: number; clicks?: number; raw?: any; error?: string }> {
  const url = `${linkedinApiBaseUrl()}/v2/posts/${encodeURIComponent(urn)}?viewContext=AUTHOR&projection=(id,likesSummary,commentsSummary,sharesSummary,impressionsSummary,clicksSummary)`;
  try {
    const response = await fetch(url, {
      headers: {
        'Authorization': `Bearer ${account.access_token}`,
        'X-Restli-Protocol-Version': '2.0.0',
      },
    });

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      return { likes: 0, comments: 0, shares: 0, error: `LinkedIn personal metrics error ${response.status}: ${text || response.statusText}` };
    }

    const data = await response.json();
    return {
      likes: data.likesSummary?.totalLikes ?? (data.likesSummary?.likedByCurrentUser ? 1 : 0),
      comments: data.commentsSummary?.totalComments ?? 0,
      shares: data.sharesSummary?.totalShares ?? 0,
      impressions: data.impressionsSummary?.totalImpressions ?? undefined,
      clicks: data.clicksSummary?.totalClicks ?? undefined,
      raw: data,
    };
  } catch (err: any) {
    return { likes: 0, comments: 0, shares: 0, error: err.message };
  }
}

/**
 * @summary Translate a LinkedIn post failure into a user-friendly message.
 * @param status - HTTP status code.
 * @param body - Response body text.
 * @param authorUrn - Author URN for context.
 * @returns Localized error message.
 */
function interpretLinkedInPostError(status: number, body: string, authorUrn: string): string {
  const lower = body.toLowerCase();
  const isOrganization = authorUrn.startsWith('urn:li:organization');

  if (status === 401 || lower.includes('invalid access token') || lower.includes('token expired')) {
    return 'Token de LinkedIn inválido o vencido. Probá reconectar la cuenta o renovar el token.';
  }
  if (status === 403 || lower.includes('not_authorized') || lower.includes('insufficient permissions')) {
    if (isOrganization && lower.includes('organization') && lower.includes('social')) {
      return 'Falta el permiso w_organization_social en la app de LinkedIn para publicar en página empresa. Revisá los productos y scopes de la app en LinkedIn Developers.';
    }
    if (isOrganization) {
      return 'LinkedIn no autorizó publicar en la página empresa. Verificá que el usuario siga siendo administrador y que la app tenga el producto "Share on LinkedIn" con scope w_organization_social.';
    }
    if (lower.includes('w_member_social')) {
      return 'Falta el permiso w_member_social en la app de LinkedIn para publicar en el perfil personal.';
    }
    return 'LinkedIn rechazó la publicación por permisos insuficientes. Revisá los scopes de la app en LinkedIn Developers.';
  }
  if (lower.includes('post_content') || lower.includes('content')) {
    return 'LinkedIn rechazó el contenido del post. Verificá que el texto no esté vacío ni exceda los límites.';
  }
  return `LinkedIn post failed (${status}): ${body || 'sin detalle'}`;
}

/**
 * @summary Publish a post to a LinkedIn personal profile or company page.
 * @param accessToken - Valid access token.
 * @param authorUrn - Author URN (person or organization).
 * @param text - Post text.
 * @param visibility - PUBLIC or CONNECTIONS visibility.
 * @param imagePath - Optional local image path.
 * @param videoPath - Optional local video path. Solo se sube cuando el módulo
 *   `linkedin_video_attribution` está activo (Módulos, OFF por defecto); si
 *   está apagado el post se publica como texto/imagen, como siempre.
 * @param videoAttribution - Optional attribution metadata for the video
 *   (templateName/linkbackContext), passed through to the media payload.
 * @returns Object with post id.
 * @throws Throws if author or text are missing, or on publish failure.
 * @example
 *   const post = await postToLinkedIn(token, authorUrn, '¡Hola!', 'PUBLIC');
 */
export async function postToLinkedIn(
  accessToken: string,
  authorUrn: string,
  text: string,
  visibility: 'PUBLIC' | 'CONNECTIONS' = 'PUBLIC',
  imagePath?: string,
  videoPath?: string,
  videoAttribution?: LinkedInVideoAttribution
): Promise<{ id: string; url?: string }> {
  assertAgentEnabled(); // GNORM CW1: no external send/publish while the agent is off (jobs included)
  if (!authorUrn) {
    throw new Error('No se especificó el autor (URN) del post de LinkedIn.');
  }
  if (!text || !text.trim()) {
    throw new Error('El contenido del post de LinkedIn está vacío.');
  }

  let media: any[] | undefined;
  let shareMediaCategory: 'NONE' | 'IMAGE' | 'VIDEO' = 'NONE';

  if (imagePath) {
    const assetUrn = await uploadLinkedInImage(accessToken, authorUrn, imagePath);
    const firstSentence = text.split(/[.!?]\s/)[0].trim().slice(0, 100) || 'Imagen del post';
    shareMediaCategory = 'IMAGE';
    media = [
      {
        status: 'READY',
        description: { text: text.slice(0, 200) },
        media: assetUrn,
        title: { text: firstSentence },
      },
    ];
  } else if (videoPath) {
    if (isLinkedInVideoAttributionEnabled()) {
      const assetUrn = await uploadLinkedInVideo(accessToken, authorUrn, videoPath, videoAttribution);
      const firstSentence = text.split(/[.!?]\s/)[0].trim().slice(0, 100) || 'Video del post';
      shareMediaCategory = 'VIDEO';
      const mediaEntry: any = {
        status: 'READY',
        description: { text: text.slice(0, 200) },
        media: assetUrn,
        title: { text: firstSentence },
      };
      // Atribución del contenido IA: template/linkback viajan en el media payload.
      if (videoAttribution?.templateName) mediaEntry.templateName = videoAttribution.templateName;
      if (videoAttribution?.linkbackContext) mediaEntry.linkbackContext = videoAttribution.linkbackContext;
      media = [mediaEntry];
    } else {
      logger.info('[LinkedIn post] Módulo linkedin_video_attribution apagado: se omite el video y se publica texto/imagen.');
    }
  }

  const response = await fetch(`${linkedinApiBaseUrl()}/v2/ugcPosts`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${accessToken}`,
      'X-Restli-Protocol-Version': '2.0.0',
    },
    body: JSON.stringify({
      author: authorUrn,
      lifecycleState: 'PUBLISHED',
      specificContent: {
        'com.linkedin.ugc.ShareContent': {
          shareCommentary: { text },
          shareMediaCategory,
          media,
        },
      },
      visibility: {
        'com.linkedin.ugc.MemberNetworkVisibility': visibility,
      },
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text().catch(() => '');
    logger.warn(`[LinkedIn post] Error ${response.status} publicando como ${authorUrn}: ${errorBody}`);
    throw new Error(interpretLinkedInPostError(response.status, errorBody, authorUrn));
  }

  const postId = response.headers.get('x-restli-id') || '';
  return { id: postId };
}

/**
 * @summary Upload an image to LinkedIn on behalf of an organization.
 * @param accessToken - Valid access token.
 * @param organizationUrn - Organization URN.
 * @param imagePath - Local image path.
 * @returns Asset URN.
 * @throws Throws on registration or upload failure.
 */
async function uploadLinkedInOrganizationImage(accessToken: string, organizationUrn: string, imagePath: string): Promise<string> {
  const registerResponse = await fetch(`${linkedinApiBaseUrl()}/v2/assets?action=registerUpload`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${accessToken}`,
      'X-Restli-Protocol-Version': '2.0.0',
    },
    body: JSON.stringify({
      registerUploadRequest: {
        recipes: ['urn:li:digitalmediaRecipe:feedshare-image'],
        owner: organizationUrn,
        serviceRelationships: [
          {
            relationshipType: 'OWNER',
            identifier: 'urn:li:userGeneratedContent',
          },
        ],
      },
    }),
  });

  if (!registerResponse.ok) {
    const error = await registerResponse.text();
    throw new Error(`LinkedIn registerUpload for organization failed: ${error}`);
  }

  const registerData = await registerResponse.json();
  const uploadUrl = registerData.value.uploadMechanism?.['com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest']?.uploadUrl;
  const assetUrn = registerData.value.asset;

  if (!uploadUrl || !assetUrn) {
    throw new Error('LinkedIn registerUpload for organization did not return uploadUrl or asset');
  }

  const imageBuffer = readFileSync(imagePath);
  const uploadResponse = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': 'image/webp',
    },
    body: imageBuffer,
  });

  if (!uploadResponse.ok) {
    const error = await uploadResponse.text();
    throw new Error(`LinkedIn organization image upload failed: ${error}`);
  }

  return assetUrn;
}

/**
 * @summary Translate a LinkedIn Community API post failure into a user-friendly message.
 * @param status - HTTP status code.
 * @param body - Response body text.
 * @param organizationUrn - Organization URN for context.
 * @returns Localized error message.
 */
function interpretLinkedInCommunityPostError(status: number, body: string, organizationUrn: string): string {
  const lower = body.toLowerCase();
  const orgId = organizationUrn.replace('urn:li:organization:', '');

  if (status === 401 || lower.includes('invalid access token') || lower.includes('token expired')) {
    return 'Token de LinkedIn inválido o vencido. Probá reconectar la cuenta o renovar el token.';
  }
  if (status === 403 || lower.includes('not_authorized') || lower.includes('insufficient permissions')) {
    return `LinkedIn no autorizó publicar en la página empresa (${orgId}). Verificá que el usuario sea administrador de la organización y que la app tenga el producto Community Management API con scopes w_organization_social y r_organization_social.`;
  }
  if (lower.includes('post_content') || lower.includes('content')) {
    return 'LinkedIn rechazó el contenido del post. Verificá que el texto no esté vacío ni exceda los límites.';
  }
  return `LinkedIn Community API post failed (${status}): ${body || 'sin detalle'}`;
}

/**
 * @summary Publish a post to a LinkedIn organization via the Community API.
 * @param accessToken - Valid access token.
 * @param organizationUrn - Organization URN.
 * @param text - Post text.
 * @param imagePath - Optional local image path.
 * @returns Object with post id and optional URL.
 * @throws Throws if organization URN or text are missing, or on publish failure.
 * @example
 *   const post = await postToLinkedInCommunity(token, organizationUrn, '¡Hola!');
 */
export async function postToLinkedInCommunity(
  accessToken: string,
  organizationUrn: string,
  text: string,
  imagePath?: string
): Promise<{ id: string; url?: string }> {
  assertAgentEnabled(); // GNORM CW1: no external send/publish while the agent is off (jobs included)
  if (!organizationUrn || !organizationUrn.startsWith('urn:li:organization')) {
    throw new Error('Se requiere un URN de organización válido (urn:li:organization:{id}) para publicar con Community API.');
  }
  if (!text || !text.trim()) {
    throw new Error('El contenido del post de LinkedIn está vacío.');
  }

  let mediaUrn: string | undefined;
  if (imagePath) {
    mediaUrn = await uploadLinkedInOrganizationImage(accessToken, organizationUrn, imagePath);
  }

  const body: any = {
    author: organizationUrn,
    lifecycleState: 'PUBLISHED',
    visibility: 'PUBLIC',
    commentary: text,
    distribution: {
      feedDistribution: 'MAIN_FEED',
      targetEntities: [],
      thirdPartyDistributionChannels: [],
    },
  };

  if (mediaUrn) {
    body.content = {
      media: {
        id: mediaUrn,
        title: text.split(/[.!?]\s/)[0].trim().slice(0, 100) || 'Imagen del post',
      },
    };
  }

  const response = await fetch(`${linkedinApiBaseUrl()}/rest/posts`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${accessToken}`,
      'X-Restli-Protocol-Version': '2.0.0',
      'LinkedIn-Version': LINKEDIN_VERSION,
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorBody = await response.text().catch(() => '');
    logger.warn(`[LinkedIn Community API post] Error ${response.status} publicando como ${organizationUrn}: ${errorBody}`);
    throw new Error(interpretLinkedInCommunityPostError(response.status, errorBody, organizationUrn));
  }

  const postId = response.headers.get('x-restli-id') || '';
  return { id: postId, url: postId ? `https://www.linkedin.com/feed/update/${postId}` : undefined };
}

/**
 * @summary A single LinkedIn comment as returned by the Comments API.
 */
export interface LinkedInComment {
  urn: string;
  actor?: string;
  text: string;
  created?: string;
}

/**
 * @summary Translate a Comments API failure into a user-friendly message.
 * @param status - HTTP status code.
 * @param body - Response body text.
 * @returns Localized error message.
 */
function interpretLinkedInCommentsError(status: number, body: string): string {
  const lower = body.toLowerCase();

  if (status === 401 || lower.includes('invalid access token') || lower.includes('token expired')) {
    return 'Token de LinkedIn inválido o vencido. Probá reconectar la cuenta o renovar el token.';
  }
  if (status === 403 || lower.includes('not_authorized') || lower.includes('insufficient permissions')) {
    return 'LinkedIn no autorizó leer o moderar comentarios. Verificá que la app tenga el producto Community Management API con los scopes r_organization_social y w_organization_social.';
  }
  if (status === 404 || lower.includes('not found')) {
    return 'No encontramos ese post o comentario en LinkedIn. Verificá que el URN sea correcto y que el post exista.';
  }
  if (status === 429) {
    return 'LinkedIn limitó las solicitudes (rate limit). Esperá unos minutos y probá de nuevo.';
  }
  return `LinkedIn Comments API error (${status}): ${body || 'sin detalle'}`;
}

/**
 * @summary List comments of a LinkedIn post (inbox de moderación).
 * @param accessToken - Valid access token.
 * @param postUrn - URN of the post (urn:li:share:... or urn:li:ugcPost:...).
 * @param count - Max comments to fetch (default 50).
 * @returns Array of comments with URN, actor, text and creation date.
 * @throws Throws on HTTP errors with a user-friendly message.
 * @example
 *   const comments = await listLinkedInComments(token, postUrn);
 */
export async function listLinkedInComments(accessToken: string, postUrn: string, count = 50): Promise<LinkedInComment[]> {
  if (!postUrn || !postUrn.startsWith('urn:li:')) {
    throw new Error('El URN del post de LinkedIn no es válido. Tiene que arrancar con urn:li: (por ejemplo urn:li:share:123).');
  }

  const response = await fetch(
    `${linkedinApiBaseUrl()}/v2/socialActions/${encodeURIComponent(postUrn)}/comments?count=${count}`,
    {
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'X-Restli-Protocol-Version': '2.0.0',
        'LinkedIn-Version': LINKEDIN_VERSION,
      },
    }
  );

  if (!response.ok) {
    const errorBody = await response.text().catch(() => '');
    logger.warn(`[LinkedIn comments] Error ${response.status} listando comentarios de ${postUrn}: ${errorBody}`);
    throw new Error(interpretLinkedInCommentsError(response.status, errorBody));
  }

  const data = await response.json();
  const elements = Array.isArray(data.elements) ? data.elements : [];
  return elements.map((el: any) => ({
    urn: el.$URN || el.id || '',
    actor: typeof el.actor === 'string' ? el.actor : el.actor ? String(el.actor) : undefined,
    text: el.message?.text || '',
    created: el.created?.time ? new Date(el.created.time).toISOString() : undefined,
  })).filter((c: LinkedInComment) => c.urn);
}

/**
 * @summary Reply to a LinkedIn comment (acción manual desde la bandeja).
 * @param accessToken - Valid access token.
 * @param parentCommentUrn - URN of the comment to reply to.
 * @param text - Reply text.
 * @returns Object with the new comment URN.
 * @throws Throws if text is empty or on HTTP errors.
 * @example
 *   await replyToLinkedInComment(token, commentUrn, '¡Gracias por el comentario!');
 */
export async function replyToLinkedInComment(accessToken: string, parentCommentUrn: string, text: string): Promise<{ urn: string }> {
  if (!text || !text.trim()) {
    throw new Error('La respuesta no puede estar vacía.');
  }

  const response = await fetch(`${linkedinApiBaseUrl()}/v2/comments`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${accessToken}`,
      'X-Restli-Protocol-Version': '2.0.0',
      'LinkedIn-Version': LINKEDIN_VERSION,
    },
    body: JSON.stringify({
      message: { text },
      parentComment: parentCommentUrn,
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text().catch(() => '');
    logger.warn(`[LinkedIn comments] Error ${response.status} respondiendo ${parentCommentUrn}: ${errorBody}`);
    throw new Error(interpretLinkedInCommentsError(response.status, errorBody));
  }

  const commentUrn = response.headers.get('x-restli-id') || '';
  return { urn: commentUrn };
}

/**
 * @summary Hide (delete) a LinkedIn comment (acción manual desde la bandeja).
 * @param accessToken - Valid access token.
 * @param commentUrn - URN of the comment to hide.
 * @returns Object with the hidden comment URN.
 * @throws Throws on HTTP errors.
 * @example
 *   await hideLinkedInComment(token, commentUrn);
 */
export async function hideLinkedInComment(accessToken: string, commentUrn: string): Promise<{ urn: string }> {
  const response = await fetch(`${linkedinApiBaseUrl()}/v2/comments/${encodeURIComponent(commentUrn)}`, {
    method: 'DELETE',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'X-Restli-Protocol-Version': '2.0.0',
      'LinkedIn-Version': LINKEDIN_VERSION,
    },
  });

  if (!response.ok && response.status !== 204) {
    const errorBody = await response.text().catch(() => '');
    logger.warn(`[LinkedIn comments] Error ${response.status} ocultando ${commentUrn}: ${errorBody}`);
    throw new Error(interpretLinkedInCommentsError(response.status, errorBody));
  }

  return { urn: commentUrn };
}

/**
 * @summary HITL step 1: queue a newsletter edition for publication approval.
 *
 * CW-122: la publicación de una edición de newsletter nunca se ejecuta directo.
 * Esta función solo encola un ítem `review` en social_inbox_items; una persona lo
 * aprueba con `publishApprovedLinkedInNewsletter`, que es quien llama a la API.
 *
 * @param account - Linked LinkedIn account (needs id).
 * @param newsletter - Edition content: title, body HTML and optional canonical article URL.
 * @returns The created review item id, or error.
 */
export async function requestLinkedInNewsletterApproval(
  account: { id: number | string },
  newsletter: { title: string; bodyHtml: string; articleUrl?: string }
): Promise<{ success: boolean; reviewItemId?: number; error?: string }> {
  if (!isLinkedInNewslettersEnabled()) {
    return { success: false, error: 'Activalo desde Módulos → Redes: "Newsletters (artículos) de LinkedIn".' };
  }
  if (!newsletter?.title?.trim() || !newsletter?.bodyHtml?.trim()) {
    return { success: false, error: 'Se requiere title y bodyHtml de la edición' };
  }
  try {
    const item = createSocialInboxItem({
      channel: 'linkedin',
      account_id: Number(account.id),
      external_item_id: `linkedin:newsletter:${Date.now()}`,
      item_type: 'review',
      status: 'pending',
      content: `Edición de newsletter: ${newsletter.title}`,
      url: newsletter.articleUrl ?? null,
      author_name: null,
      author_handle: null,
      replied_with_publication_id: null,
      raw_json: JSON.stringify({
        title: newsletter.title,
        body_html: newsletter.bodyHtml,
        article_url: newsletter.articleUrl ?? null,
      }),
      sentiment: null,
      sentiment_score: null,
      priority: null,
      suggested_reply: null,
    });
    logger.info(`[LinkedIn] Edición de newsletter "${newsletter.title}" encolada para aprobación HITL (item #${item.id})`);
    return { success: true, reviewItemId: item.id };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * @summary HITL step 2: a human approved the newsletter edition — publish it.
 *
 * CW-122: publica la edición aprobada como post tipo ARTICLE (shareMediaCategory
 * 'ARTICLE') vía UGC Posts API. Si la edición trae article_url, la API lo usa
 * como originalUrl del media (el newsletter completo vive en esa URL).
 *
 * @param accessToken - Valid access token.
 * @param authorUrn - Person or organization URN (from buildLinkedInAuthorUrn).
 * @param reviewItemId - Pending review item created by `requestLinkedInNewsletterApproval`.
 * @returns The published post id, or error.
 */
export async function publishApprovedLinkedInNewsletter(
  accessToken: string,
  authorUrn: string,
  reviewItemId: number
): Promise<{ success: boolean; id?: string; error?: string }> {
  if (!isLinkedInNewslettersEnabled()) {
    return { success: false, error: 'Activalo desde Módulos → Redes: "Newsletters (artículos) de LinkedIn".' };
  }
  if (!authorUrn) {
    return { success: false, error: 'No se especificó el autor (URN) del post de LinkedIn.' };
  }
  const item = getSocialInboxItemById(reviewItemId);
  if (!item || item.channel !== 'linkedin' || item.item_type !== 'review') {
    return { success: false, error: 'Solicitud de newsletter no encontrada' };
  }
  if (item.status !== 'pending') {
    return { success: false, error: 'La solicitud ya fue procesada' };
  }
  let payload: { title?: string; body_html?: string; article_url?: string | null };
  try {
    payload = JSON.parse(item.raw_json || '{}');
  } catch {
    return { success: false, error: 'Solicitud de newsletter corrupta' };
  }
  if (!payload.title || !payload.body_html) {
    return { success: false, error: 'Solicitud de newsletter corrupta' };
  }
  const descriptionText = payload.body_html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
  const mediaEntry: any = {
    status: 'READY',
    title: { text: payload.title.slice(0, 200) },
    description: { text: descriptionText || payload.title },
  };
  if (payload.article_url) {
    mediaEntry.originalUrl = payload.article_url;
  }
  try {
    const response = await fetch(`${linkedinApiBaseUrl()}/v2/ugcPosts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${accessToken}`,
        'X-Restli-Protocol-Version': '2.0.0',
        'LinkedIn-Version': LINKEDIN_VERSION,
      },
      body: JSON.stringify({
        author: authorUrn,
        lifecycleState: 'PUBLISHED',
        specificContent: {
          'com.linkedin.ugc.ShareContent': {
            shareCommentary: { text: payload.title },
            shareMediaCategory: 'ARTICLE',
            media: [mediaEntry],
          },
        },
        visibility: {
          'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC',
        },
      }),
    });
    if (!response.ok) {
      const errorBody = await response.text().catch(() => '');
      logger.warn(`[LinkedIn newsletter] Error ${response.status} publicando como ${authorUrn}: ${errorBody}`);
      return { success: false, error: `LinkedIn HTTP ${response.status}: ${errorBody || 'error publicando la edición'}` };
    }
    const postId = response.headers.get('x-restli-id') || '';
    updateSocialInboxItem(reviewItemId, { status: 'replied' });
    logger.info(`[LinkedIn] Edición de newsletter publicada como ${authorUrn} (item #${reviewItemId})`);
    return { success: true, id: postId };
  } catch (err: any) {
    logger.warn('[LinkedIn newsletter] publish error:', err.message);
    return { success: false, error: err.message };
  }
}
