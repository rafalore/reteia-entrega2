/**
 * reddit.test.ts - Tests for the Reddit social connector.
 *
 * Validates the installed-app OAuth flow, identity lookup, publishing to
 * subreddits, inbox fetching, connection health checks, and RedditAccount
 * persistence helpers against the real test database.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

// Configure Reddit environment variables before any module that reads config.ts
// is evaluated, so the connector loads with a known test configuration.
process.env.REDDIT_ENABLED = 'true';
process.env.REDDIT_CLIENT_ID = 'test-reddit-client-id';
process.env.REDDIT_REDIRECT_URI = 'http://localhost:4322/admin/reddit/callback';
process.env.REDDIT_SCOPE = 'identity submit read';
process.env.REDDIT_USER_AGENT = 'ReteiaTest/1.0 (by /u/reteia)';

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { config } from './config';
import {
  getAllRedditAccounts,
  getRedditAccountById,
  createRedditAccount,
  updateRedditAccount,
  deleteRedditAccount,
  setFeatureOverride,
  clearFeatureOverrides,
} from './db';
import {
  renderRedditAccountsPage,
  renderRedditConnectPage,
  renderRedditAccountDetailPage,
  renderRedditTestPage,
} from './reddit-views';

const {
  getRedditAuthUrl,
  exchangeRedditCode,
  refreshRedditToken,
  getRedditIdentity,
  publishRedditPost,
  fetchRedditInbox,
  testRedditConnection,
  formatRedditApiError,
  isRedditDevvitEnabled,
  registerDevvitTrigger,
  scheduleDevvitJob,
  verifyDevvitWebhookSignature,
  parseDevvitWebhook,
  buildDevvitInteractivePost,
} = await import('./reddit');
import { createHmac } from 'crypto';

/** Reference to the unmocked global fetch for restoration. */
const originalFetch = global.fetch;

/** Sample RedditAccount-shaped object used only by view render tests. */
const sampleAccount = {
  id: 1,
  name: 'Comway',
  username: 'comway',
  client_id: 'test-reddit-client-id',
  access_token: 'access-token-123',
  refresh_token: 'refresh-token-123',
  expires_at: null,
  scopes: 'identity submit read',
  status: 'active' as const,
  profile_url: 'https://www.reddit.com/u/comway',
  metadata: '{}',
  created_at: '2024-01-01T00:00:00.000Z',
  updated_at: '2024-01-01T00:00:00.000Z',
};

/**
 * Reddit connector tests.
 *
 * Mocks global.fetch for all external Reddit API calls and exercises the
 * SQLite-backed CRUD helpers against the isolated test database copied by
 * test-setup.ts.
 */
describe('Reddit connector', () => {
  let fetchCalls: { url: string; init?: RequestInit }[] = [];

  beforeEach(() => {
    fetchCalls = [];
    config.reddit.enabled = true;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('getRedditAuthUrl builds an installed-app OAuth URL', () => {
    const url = getRedditAuthUrl('state-123');
    expect(url).toStartWith('https://www.reddit.com/api/v1/authorize?');
    expect(url).toContain('client_id=test-reddit-client-id');
    expect(url).toContain('response_type=code');
    expect(url).toContain('state=state-123');
    expect(url).toContain('redirect_uri=http%3A%2F%2Flocalhost%3A4322%2Fadmin%2Freddit%2Fcallback');
    expect(url).toContain('duration=permanent');
    expect(url).toContain('scope=identity+submit+read');
  });

  it('exchangeRedditCode exchanges a code for tokens', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      return new Response(
        JSON.stringify({
          access_token: 'access-123',
          refresh_token: 'refresh-123',
          expires_in: 3600,
          scope: 'identity submit read',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const result = await exchangeRedditCode('code-123');
    expect(result.success).toBe(true);
    expect(result.accessToken).toBe('access-123');
    expect(result.refreshToken).toBe('refresh-123');
    expect(result.scopes).toBe('identity submit read');
    expect(result.expiresAt).toBeDefined();

    const call = fetchCalls[0];
    expect(call.url).toBe('https://www.reddit.com/api/v1/access_token');
    expect(call.init?.method).toBe('POST');
    expect(call.init?.headers).toMatchObject({
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': config.reddit.userAgent,
    });
    const authHeader = (call.init?.headers as Record<string, string>)?.Authorization || '';
    expect(authHeader).toStartWith('Basic ');
    expect(Buffer.from(authHeader.replace('Basic ', ''), 'base64').toString('utf8')).toBe(
      `${config.reddit.clientId}:`
    );
    const body = new URLSearchParams(call.init?.body as string);
    expect(body.get('grant_type')).toBe('authorization_code');
    expect(body.get('code')).toBe('code-123');
    expect(body.get('redirect_uri')).toBe('http://localhost:4322/admin/reddit/callback');
  });

  it('exchangeRedditCode handles OAuth errors', async () => {
    (global.fetch as any) = async () =>
      new Response(JSON.stringify({ error: 'invalid_grant' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });

    const result = await exchangeRedditCode('bad-code');
    expect(result.success).toBe(false);
    expect(result.error).toContain('invalid_grant');
  });

  it('refreshRedditToken refreshes an access token', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      return new Response(
        JSON.stringify({
          access_token: 'access-refreshed',
          refresh_token: 'refresh-refreshed',
          expires_in: 3600,
          scope: 'identity submit read',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const result = await refreshRedditToken('refresh-123');
    expect(result.success).toBe(true);
    expect(result.accessToken).toBe('access-refreshed');

    const body = new URLSearchParams(fetchCalls[0].init?.body as string);
    expect(body.get('grant_type')).toBe('refresh_token');
    expect(body.get('refresh_token')).toBe('refresh-123');
  });

  it('getRedditIdentity returns the authenticated user', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init: undefined });
      return new Response(
        JSON.stringify({
          id: 'user-123',
          name: 'comway',
          icon_img: 'https://example.com/avatar.jpg',
          subreddit: { url: '/user/comway/' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const result = await getRedditIdentity('token-123');
    expect(result.success).toBe(true);
    expect(result.user?.username).toBe('comway');
    expect(result.user?.url).toBe('https://www.reddit.com/user/comway/');
    expect(fetchCalls[0].url).toBe('https://oauth.reddit.com/api/v1/me');
  });

  it('getRedditIdentity handles API errors', async () => {
    (global.fetch as any) = async () =>
      new Response(JSON.stringify({ message: 'Unauthorized', error: 401 }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });

    const result = await getRedditIdentity('bad-token');
    expect(result.success).toBe(false);
    expect(result.error).toContain('Unauthorized');
  });

  it('publishRedditPost publishes a self text post', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init });
      return new Response(
        JSON.stringify({ json: { data: { id: 'post-123', url: '/r/test/comments/post-123/' } } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const result = await publishRedditPost('token-123', {
      sr: 'r/test',
      title: 'Hola Reddit',
      kind: 'self',
      text: 'Contenido de prueba',
      nsfw: true,
      spoiler: true,
    });
    expect(result.success).toBe(true);
    expect(result.id).toBe('t3_post-123');

    const call = fetchCalls[0];
    expect(call.url).toBe('https://oauth.reddit.com/api/submit');
    expect(call.init?.method).toBe('POST');
    const body = new URLSearchParams(call.init?.body as string);
    expect(body.get('sr')).toBe('r/test');
    expect(body.get('title')).toBe('Hola Reddit');
    expect(body.get('kind')).toBe('self');
    expect(body.get('text')).toBe('Contenido de prueba');
    expect(body.get('nsfw')).toBe('true');
    expect(body.get('spoiler')).toBe('true');
  });

  it('publishRedditPost handles API errors', async () => {
    (global.fetch as any) = async () =>
      new Response(JSON.stringify({ reason: 'SUBREDDIT_NOTALLOWEDTORATE', error: 403 }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      });

    const result = await publishRedditPost('token-123', {
      sr: 'r/private',
      title: 'No permitido',
      kind: 'self',
      text: 'x',
    });
    expect(result.success).toBe(false);
    expect(result.error).toContain('SUBREDDIT_NOTALLOWEDTORATE');
  });

  it('fetchRedditInbox returns normalized messages', async () => {
    (global.fetch as any) = async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchCalls.push({ url, init: undefined });
      return new Response(
        JSON.stringify({
          data: {
            children: [
              {
                kind: 't4',
                data: {
                  name: 't4_abc',
                  author: 'user1',
                  subject: 'Hola',
                  body: 'Cuerpo del mensaje',
                  created_utc: 1700000000,
                  context: '/r/test/',
                },
              },
            ],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const result = await fetchRedditInbox('token-123', { filter: 'unread', limit: 10 });
    expect(result.success).toBe(true);
    expect(result.items?.length).toBe(1);
    expect(result.items?.[0].id).toBe('t4_abc');
    expect(result.items?.[0].subject).toBe('Hola');
    expect(result.items?.[0].url).toBe('https://www.reddit.com/r/test/');
    expect(fetchCalls[0].url).toBe('https://oauth.reddit.com/message/unread.json?limit=10');
  });

  it('fetchRedditInbox handles API errors', async () => {
    (global.fetch as any) = async () =>
      new Response(JSON.stringify({ error: 403, message: 'Forbidden' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      });

    const result = await fetchRedditInbox('token-123');
    expect(result.success).toBe(false);
    expect(result.error).toContain('Forbidden');
  });

  it('testRedditConnection verifies the account', async () => {
    (global.fetch as any) = async () =>
      new Response(
        JSON.stringify({ id: 'user-123', name: 'comway', subreddit: { url: '/user/comway/' } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );

    const result = await testRedditConnection({ access_token: 'token-123' });
    expect(result.success).toBe(true);
    expect(result.message).toContain('Conexión OK');
    expect(result.message).toContain('/u/comway');
  });

  it('testRedditConnection detects invalid tokens', async () => {
    (global.fetch as any) = async () =>
      new Response(JSON.stringify({ error: 401, message: 'Unauthorized' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });

    const result = await testRedditConnection({ access_token: 'bad-token' });
    expect(result.success).toBe(false);
    expect(result.error).toContain('Unauthorized');
  });

  it('testRedditConnection respects REDDIT_ENABLED=false', async () => {
    config.reddit.enabled = false;
    const result = await testRedditConnection({ access_token: 'token-123' });
    expect(result.success).toBe(false);
    expect(result.error).toContain('REDDIT_ENABLED');
  });

  it('formatRedditApiError formats known error shapes', () => {
    expect(formatRedditApiError({ message: 'Bad request' }, 400)).toContain('Bad request');
    expect(formatRedditApiError({ error: 'invalid' }, 400)).toContain('invalid');
    expect(formatRedditApiError({ reason: 'rate limit' }, 429)).toContain('rate limit');
    expect(formatRedditApiError({}, 500)).toContain('500');
  });
});

/**
 * CW-119 - Runtime Devvit (modalidad opt-in del conector de Reddit).
 */
describe('Reddit CW-119: runtime Devvit', () => {
  beforeEach(() => {
    clearFeatureOverrides();
  });

  afterEach(() => {
    clearFeatureOverrides();
  });

  it('toggle reddit_devvit_runtime apagado por defecto y activable', () => {
    expect(isRedditDevvitEnabled()).toBe(false);
    setFeatureOverride('reddit_devvit_runtime', true);
    expect(isRedditDevvitEnabled()).toBe(true);
  });

  it('registerDevvitTrigger con toggle apagado devuelve error que menciona Módulos', () => {
    const result = registerDevvitTrigger({ event: 'PostSubmit', executor: 'onPostSubmit' });
    expect(result.success).toBe(false);
    expect(result.error).toContain('Módulos');
  });

  it('registerDevvitTrigger valida evento soportido y executor', () => {
    setFeatureOverride('reddit_devvit_runtime', true);
    const ok = registerDevvitTrigger({ name: 'Nuevo post', event: 'PostSubmit', executor: 'handlers.onPost' });
    expect(ok.success).toBe(true);
    expect(ok.trigger?.event).toBe('PostSubmit');
    expect(ok.trigger?.name).toBe('Nuevo post');

    const badEvent = registerDevvitTrigger({ event: 'VoteSubmit', executor: 'handlers.onVote' });
    expect(badEvent.success).toBe(false);
    expect(badEvent.error).toContain('no soportado');

    const noExecutor = registerDevvitTrigger({ event: 'CommentSubmit', executor: '  ' });
    expect(noExecutor.success).toBe(false);
    expect(noExecutor.error).toContain('executor');
  });

  it('scheduleDevvitJob valida cron de 5 campos', () => {
    setFeatureOverride('reddit_devvit_runtime', true);
    const ok = scheduleDevvitJob('resumen-diario', '30 9 * * *', 'jobs.dailySummary');
    expect(ok.success).toBe(true);
    expect(ok.job?.cron).toBe('30 9 * * *');

    const badCron = scheduleDevvitJob('resumen-diario', '30 9 * *', 'jobs.dailySummary');
    expect(badCron.success).toBe(false);
    expect(badCron.error).toContain('5 campos');

    const noName = scheduleDevvitJob('', '30 9 * * *', 'jobs.dailySummary');
    expect(noName.success).toBe(false);
  });

  it('verifyDevvitWebhookSignature verifica HMAC-SHA256 y rechaza firmas inválidas', () => {
    setFeatureOverride('reddit_devvit_runtime', true);
    const body = JSON.stringify({ type: 'menuAction', data: { id: 'btn1' } });
    const secret = 'secreto-compartido';
    const signature = createHmac('sha256', secret).update(body).digest('hex');

    const valid = verifyDevvitWebhookSignature(body, signature, secret);
    expect(valid.success).toBe(true);
    expect(valid.valid).toBe(true);

    const invalid = verifyDevvitWebhookSignature(body, 'a'.repeat(64), secret);
    expect(invalid.success).toBe(true);
    expect(invalid.valid).toBe(false);

    const noSecret = verifyDevvitWebhookSignature(body, signature, '');
    expect(noSecret.success).toBe(false);
  });

  it('parseDevvitWebhook rechaza tipos fuera de la allowlist y JSON inválido', () => {
    setFeatureOverride('reddit_devvit_runtime', true);
    const allowlist = ['menuAction', 'postSubmit'];

    const ok = parseDevvitWebhook(JSON.stringify({ type: 'menuAction', data: { id: 'btn1' } }), allowlist);
    expect(ok.success).toBe(true);
    expect(ok.payload?.type).toBe('menuAction');

    const refused = parseDevvitWebhook(JSON.stringify({ type: 'adminReset' }), allowlist);
    expect(refused.success).toBe(false);
    expect(refused.error).toContain('allowlist');

    const badJson = parseDevvitWebhook('no-json', allowlist);
    expect(badJson.success).toBe(false);
    expect(badJson.error).toContain('JSON');
  });

  it('buildDevvitInteractivePost exige título y devuelve descriptor Blocks', () => {
    setFeatureOverride('reddit_devvit_runtime', true);
    const ok = buildDevvitInteractivePost({ title: 'Encuesta semanal', description: 'Votá la próxima funcionalidad' });
    expect(ok.success).toBe(true);
    expect(ok.post?.kind).toBe('devvit_blocks');
    expect(ok.post?.title).toBe('Encuesta semanal');

    const empty = buildDevvitInteractivePost({ title: '  ' });
    expect(empty.success).toBe(false);
    expect(empty.error).toContain('título');
  });
});

/**
 * RedditAccount persistence tests.
 *
 * These run against the real SQLite test DB and verify create, read, update,
 * and delete behavior without mocking the database layer.
 */
describe('RedditAccount persistence', () => {
  let createdIds: number[] = [];

  afterEach(() => {
    for (const id of createdIds) {
      try {
        deleteRedditAccount(id);
      } catch {}
    }
    createdIds = [];
  });

  it('creates, reads, updates and deletes a Reddit account', () => {
    const account = createRedditAccount({
      name: 'Reddit CRUD Test',
      username: 'crud_user',
      clientId: 'test-client-id',
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
      scopes: 'identity submit read',
      profileUrl: 'https://www.reddit.com/u/crud_user',
      metadata: { icon_img: 'https://example.com/icon.png' },
    });
    createdIds.push(account.id);

    expect(account.name).toBe('Reddit CRUD Test');
    expect(account.username).toBe('crud_user');
    expect(account.access_token).toBe('access-token');
    expect(account.refresh_token).toBe('refresh-token');
    expect(account.status).toBe('active');

    const byId = getRedditAccountById(account.id);
    expect(byId).toBeDefined();
    expect(byId?.name).toBe('Reddit CRUD Test');

    const all = getAllRedditAccounts();
    expect(all.some((a) => a.id === account.id)).toBe(true);

    updateRedditAccount(account.id, { status: 'expired' });
    const updated = getRedditAccountById(account.id);
    expect(updated?.status).toBe('expired');

    deleteRedditAccount(account.id);
    createdIds = createdIds.filter((id) => id !== account.id);
    expect(getRedditAccountById(account.id)).toBeNull();
  });
});

/**
 * Reddit view render tests.
 *
 * Verifies that the Spanish server-rendered pages return non-empty HTML with
 * the expected headings and content.
 */
describe('Reddit views', () => {
  const user = { username: 'admin', role: 'admin' };

  it('renderRedditAccountsPage renders the account list', () => {
    const html = renderRedditAccountsPage(user, { accounts: [sampleAccount] });
    expect(html).toContain('Cuentas de Reddit');
    expect(html).toContain('Conectar Reddit');
    expect(html).toContain('comway');
  });

  it('renderRedditConnectPage renders the OAuth setup page', () => {
    const html = renderRedditConnectPage(user);
    expect(html).toContain('Conectar Reddit');
    expect(html).toContain('Redirect URI autorizada');
    expect(html).toContain('Iniciar OAuth');
  });

  it('renderRedditAccountDetailPage renders account details', () => {
    const html = renderRedditAccountDetailPage(user, { account: sampleAccount });
    expect(html).toContain('Detalle Reddit');
    expect(html).toContain('/u/comway');
    expect(html).toContain('Test conexión');
  });

  it('renderRedditTestPage renders a success test result', () => {
    const html = renderRedditTestPage(user, {
      account: sampleAccount,
      result: { success: true, message: 'Conexión OK · /u/comway' },
    });
    expect(html).toContain('Test de conexión');
    expect(html).toContain('Test exitoso');
  });
});
