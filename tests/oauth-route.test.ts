import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const createDbMock = vi.fn();
const sessionValidateSessionMock = vi.fn();
const sessionValidateTokenMock = vi.fn();
const sessionCreateSessionMock = vi.fn();
const sessionDestroySessionMock = vi.fn();
const userFindByIdMock = vi.fn();
const userGetIdentitiesMock = vi.fn();
const workspaceGetPersonalWorkspaceMock = vi.fn();
const workspaceGetWorkspacesForUserMock = vi.fn();
const workspaceGetQuotasMock = vi.fn();
const workspaceGetAppQuotasMock = vi.fn();
const auditLogMock = vi.fn();
const webhookTriggerMock = vi.fn();
const generateIdMock = vi.fn();
const verifySecretMock = vi.fn();
const verifyCodeChallengeMock = vi.fn();
const signJWTMock = vi.fn();
let currentInsertValuesMock: ReturnType<typeof vi.fn> | null = null;
let currentDeleteWhereMock: ReturnType<typeof vi.fn> | null = null;

vi.mock('../src/db/client', () => ({
  createDb: createDbMock,
}));

vi.mock('../src/services/session', () => ({
  SessionService: vi.fn(function MockSessionService() {
    return {
      validateSession: sessionValidateSessionMock,
      validateToken: sessionValidateTokenMock,
      createSession: sessionCreateSessionMock,
      destroySession: sessionDestroySessionMock,
    };
  }),
}));

vi.mock('../src/services/user', () => ({
  UserService: vi.fn(function MockUserService() {
    return {
      findById: userFindByIdMock,
      getIdentities: userGetIdentitiesMock,
    };
  }),
}));

vi.mock('../src/services/workspace', () => ({
  WorkspaceService: vi.fn(function MockWorkspaceService() {
    return {
      getPersonalWorkspace: workspaceGetPersonalWorkspaceMock,
      getWorkspacesForUser: workspaceGetWorkspacesForUserMock,
      getQuotas: workspaceGetQuotasMock,
      getAppQuotas: workspaceGetAppQuotasMock,
    };
  }),
}));

vi.mock('../src/services/audit', () => ({
  AuditService: vi.fn(function MockAuditService() {
    return {
      log: auditLogMock,
    };
  }),
}));

vi.mock('../src/services/webhook', () => ({
  WebhookService: vi.fn(function MockWebhookService() {
    return {
      trigger: webhookTriggerMock,
    };
  }),
}));

vi.mock('../src/services/crypto', () => ({
  generateId: generateIdMock,
  verifySecret: verifySecretMock,
  verifyCodeChallenge: verifyCodeChallengeMock,
  signJWT: signJWTMock,
}));

function createKvMock() {
  const store = new Map<string, string>();

  return {
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    put: vi.fn(async (key: string, value: string) => {
      store.set(key, value);
    }),
    delete: vi.fn(async (key: string) => {
      store.delete(key);
    }),
    _store: store,
  } as any;
}

function makeDb(selectResults: unknown[] = []) {
  const insertValuesMock = vi.fn().mockResolvedValue(undefined);
  const deleteWhereMock = vi.fn().mockResolvedValue(undefined);
  const updateSetMock = vi.fn().mockReturnValue({
    where: vi.fn().mockResolvedValue(undefined),
  });

  const db = {
    select: vi.fn(() => {
      const result = selectResults.shift() ?? [];
      const chain: any = {
        from: vi.fn(() => chain),
        where: vi.fn(() => chain),
        innerJoin: vi.fn(() => chain),
        limit: vi.fn(async () => result),
      };
      return chain;
    }),
    insert: vi.fn(() => ({
      values: insertValuesMock,
    })),
    delete: vi.fn(() => ({
      where: deleteWhereMock,
    })),
    update: vi.fn(() => ({
      set: updateSetMock,
    })),
  };

  createDbMock.mockReturnValue(db as never);
  currentInsertValuesMock = insertValuesMock;
  currentDeleteWhereMock = deleteWhereMock;

  return { db, insertValuesMock, deleteWhereMock, updateSetMock };
}

function baseEnv(overrides: Record<string, string> = {}) {
  return {
    DB: {} as never,
    SESSIONS: createKvMock(),
    BASE_URL: 'https://id.example.com',
    JWT_SECRET: 'jwt-secret',
    ENCRYPTION_KEY: 'enc-secret',
    ...overrides,
  };
}

async function requestOauth(
  path: string,
  init?: RequestInit,
  selectResults: unknown[] = [],
  envOverrides: Record<string, string> = {},
  seedKv: Record<string, string> = {},
) {
  const { oauth } = await import('../src/routes/oauth');
  const app = new Hono<{ Bindings: any }>();
  app.route('/oauth', oauth);

  const env = baseEnv(envOverrides);
  for (const [key, value] of Object.entries(seedKv)) {
    env.SESSIONS._store.set(key, value);
  }

  const url = path.startsWith('http://') || path.startsWith('https://')
    ? path
    : new URL(path, env.BASE_URL).toString();

  makeDb(selectResults);

  return app.request(url, init, env as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  generateIdMock.mockReturnValue('code-1');
  verifySecretMock.mockResolvedValue(true);
  verifyCodeChallengeMock.mockResolvedValue(true);
  signJWTMock.mockResolvedValue('jwt-token');
  sessionValidateSessionMock.mockResolvedValue({ userId: 'user-1' });
  sessionValidateTokenMock.mockResolvedValue(null);
  sessionCreateSessionMock.mockResolvedValue({ sessionId: 'oauth-session-1', token: 'jwt-token' });
  sessionDestroySessionMock.mockResolvedValue(undefined);
  userFindByIdMock.mockResolvedValue({
    id: 'user-1',
    tenantId: 'tenant-1',
    email: 'user@example.com',
    displayName: 'Example User',
    avatarUrl: 'https://img.example/avatar.png',
    username: 'example',
    uid: 'user-1',
    role: 'user',
    tier: 'free',
    createdAt: 1700000000,
    updatedAt: 1700000000,
    emailVerified: 1,
    workspaceId: 'ws-personal',
  });
  userGetIdentitiesMock.mockResolvedValue([]);
  workspaceGetPersonalWorkspaceMock.mockResolvedValue({
    id: 'ws-personal',
    name: 'Personal',
    type: 'personal',
    role: 'owner',
    tier: 'free',
  });
  workspaceGetWorkspacesForUserMock.mockResolvedValue([
    {
      id: 'ws-personal',
      name: 'Personal',
      type: 'personal',
      role: 'owner',
      tier: 'free',
    },
  ]);
  workspaceGetQuotasMock.mockResolvedValue({ events: { used: 3, limit: 100 } });
  workspaceGetAppQuotasMock.mockResolvedValue([]);
  auditLogMock.mockResolvedValue(undefined);
  webhookTriggerMock.mockResolvedValue(undefined);
});

describe('oauth routes', () => {
  it('redirects authorize requests without a session to login', async () => {
    sessionValidateSessionMock.mockResolvedValue(null);

    const res = await requestOauth('/oauth/authorize?client_id=client_1&response_type=code&redirect_uri=https://app.example/callback', {
      headers: { cookie: 'session_id=session-1' },
    }, [[{
      id: 'client_1',
      tenantId: 'tenant-1',
      workspaceId: 'ws-personal',
      name: 'Example App',
      clientSecretHash: 'secret-hash',
      redirectUris: JSON.stringify(['https://app.example/callback']),
      allowedScopes: JSON.stringify(['openid']),
      isFirstParty: 0,
      tokenEndpointAuthMethod: 'client_secret_post',
    }]]);

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('https://id.example.com/login?next=https%3A%2F%2Fid.example.com%2Foauth%2Fauthorize%3Fclient_id%3Dclient_1%26response_type%3Dcode%26redirect_uri%3Dhttps%3A%2F%2Fapp.example%2Fcallback');
  });

  it('forces a new login for authorize requests with prompt login', async () => {
    const res = await requestOauth(
      '/oauth/authorize?client_id=client_1&response_type=code&redirect_uri=https://app.example/callback&scope=openid&prompt=login&state=abc',
      { headers: { cookie: 'session_id=session-1' } },
      [[{
        id: 'client_1',
        tenantId: 'tenant-1',
        workspaceId: 'ws-system',
        name: 'Example App',
        clientSecretHash: 'secret-hash',
        redirectUris: JSON.stringify(['https://app.example/callback']),
        allowedScopes: JSON.stringify(['openid']),
        isFirstParty: 1,
        tokenEndpointAuthMethod: 'client_secret_post',
      }]],
    );

    expect(res.status).toBe(302);
    const location = res.headers.get('location');
    expect(location).toBeTruthy();
    const loginUrl = new URL(location!);
    const nextUrl = loginUrl.searchParams.get('next');
    expect(loginUrl.origin + loginUrl.pathname).toBe('https://id.example.com/login');
    expect(loginUrl.searchParams.get('reauth')).toBe('1');
    expect(nextUrl).toBeTruthy();
    expect(new URL(nextUrl!).searchParams.get('prompt')).toBeNull();
    expect(new URL(nextUrl!).searchParams.get('state')).toBe('abc');
    expect(currentInsertValuesMock).not.toHaveBeenCalled();
  });

  it('renders a consent page and stores a CSRF token for third-party clients', async () => {
    const res = await requestOauth(
      '/oauth/authorize?client_id=client_1&response_type=code&redirect_uri=https://app.example/callback&scope=openid%20profile',
      { headers: { cookie: 'session_id=session-1' } },
      [[{
        id: 'client_1',
        tenantId: 'tenant-1',
        workspaceId: 'ws-team',
        name: 'Third Party App',
        clientSecretHash: 'secret-hash',
        redirectUris: JSON.stringify(['https://app.example/callback']),
        allowedScopes: JSON.stringify(['openid', 'profile']),
        isFirstParty: 0,
        tokenEndpointAuthMethod: 'client_secret_post',
      }]],
    );

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('name="csrf_token" value="code-1"');
    expect(html).toContain('action="/oauth/consent"');
    expect(html).toContain('Third Party App');
  });

  it('auto-issues an authorization code for first-party clients', async () => {
    const res = await requestOauth(
      '/oauth/authorize?client_id=client_1&response_type=code&redirect_uri=https://app.example/callback&state=abc',
      { headers: { cookie: 'session_id=session-1' } },
      [[{
        id: 'client_1',
        tenantId: 'tenant-1',
        workspaceId: 'ws-system',
        name: 'Example App',
        clientSecretHash: 'secret-hash',
        redirectUris: JSON.stringify(['https://app.example/callback']),
        allowedScopes: JSON.stringify(['openid', 'profile']),
        isFirstParty: 1,
        tokenEndpointAuthMethod: 'client_secret_post',
      }]],
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('https://app.example/callback?code=code-1&state=abc');
    expect(currentInsertValuesMock).toHaveBeenCalledWith(expect.objectContaining({
      code: 'code-1',
      clientId: 'client_1',
      userId: 'user-1',
      redirectUri: 'https://app.example/callback',
      scopes: 'openid',
    }));
  });

  it('rejects consent submissions when the CSRF token was issued to another session', async () => {
    sessionValidateSessionMock.mockResolvedValue({ userId: 'user-2' });

    const res = await requestOauth(
      '/oauth/consent',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          cookie: 'session_id=session-2',
        },
        body: new URLSearchParams({
          csrf_token: 'csrf-1',
          client_id: 'client_1',
          redirect_uri: 'https://app.example/callback',
          scope: 'openid',
        }),
      },
      [[{
        id: 'client_1',
        tenantId: 'tenant-1',
        workspaceId: 'ws-personal',
        name: 'Example App',
        clientSecretHash: 'secret-hash',
        redirectUris: JSON.stringify(['https://app.example/callback']),
        allowedScopes: JSON.stringify(['openid']),
        isFirstParty: 0,
        tokenEndpointAuthMethod: 'client_secret_post',
      }]],
      {},
      { 'csrf:consent:csrf-1': 'user-1' },
    );

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual(expect.objectContaining({
      error: 'csrf_invalid',
    }));
  });

  it('issues a code after consent when the session, csrf token, and client all match', async () => {
    const res = await requestOauth(
      '/oauth/consent',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          cookie: 'session_id=session-1',
        },
        body: new URLSearchParams({
          csrf_token: 'csrf-1',
          client_id: 'client_1',
          redirect_uri: 'https://app.example/callback',
          scope: 'openid profile',
          state: 'state-1',
        }),
      },
      [[{
        id: 'client_1',
        tenantId: 'tenant-1',
        workspaceId: 'ws-team',
        name: 'Example App',
        clientSecretHash: 'secret-hash',
        redirectUris: JSON.stringify(['https://app.example/callback']),
        allowedScopes: JSON.stringify(['openid', 'profile']),
        isFirstParty: 0,
        tokenEndpointAuthMethod: 'client_secret_post',
      }]],
      {},
      { 'csrf:consent:csrf-1': 'user-1' },
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('https://app.example/callback?code=code-1&state=state-1');
  });

  it('rejects confidential token requests without a client secret', async () => {
    const res = await requestOauth(
      '/oauth/token',
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: 'client_1',
          code: 'code-1',
          redirect_uri: 'https://app.example/callback',
        }),
      },
      [[{
        id: 'client_1',
        tenantId: 'tenant-1',
        workspaceId: 'ws-team',
        name: 'Confidential App',
        clientSecretHash: 'hashed-secret',
        redirectUris: JSON.stringify(['https://app.example/callback']),
        allowedScopes: JSON.stringify(['openid']),
        isFirstParty: 0,
        tokenEndpointAuthMethod: 'client_secret_post',
      }]],
    );

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual(expect.objectContaining({
      error: 'invalid_client',
      error_description: 'client_secret required for confidential clients',
    }));
  });

  it('exchanges authorization codes for public clients without a secret', async () => {
    const res = await requestOauth(
      '/oauth/token',
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: 'client_1',
          code: 'code-1',
          redirect_uri: 'https://app.example/callback',
        }),
      },
      [
        [{
          id: 'client_1',
          tenantId: 'tenant-1',
          workspaceId: 'ws-team',
          name: 'Public App',
          clientSecretHash: 'hashed-secret',
          redirectUris: JSON.stringify(['https://app.example/callback']),
          allowedScopes: JSON.stringify(['openid']),
          isFirstParty: 0,
          tokenEndpointAuthMethod: 'none',
        }],
        [{
          code: 'code-1',
          clientId: 'client_1',
          userId: 'user-1',
          redirectUri: 'https://app.example/callback',
          scopes: 'openid',
          codeChallenge: null,
          codeChallengeMethod: null,
          expiresAt: Math.floor(Date.now() / 1000) + 60,
        }],
      ],
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(expect.objectContaining({
      access_token: 'jwt-token',
      refresh_token: 'code-1',
      scope: 'openid',
    }));
    expect(signJWTMock).toHaveBeenCalled();
  });

  it('rejects authorization code exchanges with an unknown code', async () => {
    const res = await requestOauth(
      '/oauth/token',
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: 'client_1',
          client_secret: 'super-secret',
          code: 'missing-code',
          redirect_uri: 'https://app.example/callback',
        }),
      },
      [[{
        id: 'client_1',
        tenantId: 'tenant-1',
        workspaceId: 'ws-team',
        name: 'Confidential App',
        clientSecretHash: 'secret-hash',
        redirectUris: JSON.stringify(['https://app.example/callback']),
        allowedScopes: JSON.stringify(['openid']),
        isFirstParty: 0,
        tokenEndpointAuthMethod: 'client_secret_post',
      }], []],
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual(expect.objectContaining({ error: 'invalid_grant' }));
  });

  it('rejects authorization code exchanges when PKCE verification fails', async () => {
    verifyCodeChallengeMock.mockResolvedValue(false);

    const res = await requestOauth(
      '/oauth/token',
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: 'client_1',
          client_secret: 'super-secret',
          code: 'code-1',
          redirect_uri: 'https://app.example/callback',
          code_verifier: 'bad-verifier',
        }),
      },
      [
        [{
          id: 'client_1',
          tenantId: 'tenant-1',
          workspaceId: 'ws-team',
          name: 'Confidential App',
          clientSecretHash: 'secret-hash',
          redirectUris: JSON.stringify(['https://app.example/callback']),
          allowedScopes: JSON.stringify(['openid']),
          isFirstParty: 0,
          tokenEndpointAuthMethod: 'client_secret_post',
        }],
        [{
          code: 'code-1',
          clientId: 'client_1',
          userId: 'user-1',
          redirectUri: 'https://app.example/callback',
          scopes: 'openid',
          codeChallenge: 'challenge-1',
          codeChallengeMethod: 'S256',
          expiresAt: Math.floor(Date.now() / 1000) + 60,
        }],
      ],
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual(expect.objectContaining({
      error: 'invalid_grant',
      error_description: 'PKCE verification failed',
    }));
  });

  it('rejects refresh token exchanges for unknown refresh tokens', async () => {
    const res = await requestOauth(
      '/oauth/token',
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          client_id: 'client_1',
          client_secret: 'super-secret',
          refresh_token: 'missing-refresh',
        }),
      },
      [[{
        id: 'client_1',
        tenantId: 'tenant-1',
        workspaceId: 'ws-team',
        name: 'Confidential App',
        clientSecretHash: 'secret-hash',
        redirectUris: JSON.stringify(['https://app.example/callback']),
        allowedScopes: JSON.stringify(['openid']),
        isFirstParty: 0,
        tokenEndpointAuthMethod: 'client_secret_post',
      }], []],
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual(expect.objectContaining({ error: 'invalid_grant' }));
  });

  it('returns scope-gated profile and email claims for userinfo without internal claims', async () => {
    sessionValidateTokenMock.mockResolvedValue({
      sub: 'user-1',
      aud: 'client_1',
      scope: 'openid email profile workspace quotas platform_admin',
    });

    const res = await requestOauth(
      '/oauth/userinfo',
      {
        headers: { authorization: 'Bearer token-1' },
      },
      [[{
        id: 'client_1',
        workspaceId: 'ws-team',
        isFirstParty: 0,
      }]],
    );

    expect(res.status).toBe(200);
    const body = await res.json() as Record<string, unknown>;
    expect(body).toEqual(expect.objectContaining({
      sub: 'user-1',
      email: 'user@example.com',
      email_verified: true,
      name: 'Example User',
      login: 'example',
      orcid_id: null,
    }));
    expect(body).not.toHaveProperty('workspace');
    expect(body).not.toHaveProperty('quotas');
    expect(body).not.toHaveProperty('role');
  });

  it('returns internal workspace and quota claims only for platform first-party clients', async () => {
    sessionValidateTokenMock.mockResolvedValue({
      sub: 'user-1',
      aud: 'client_internal',
      scope: 'openid profile email workspace quotas platform_admin',
    });
    userGetIdentitiesMock.mockResolvedValue([
      {
        providerId: 'github',
        providerUserId: 'gh-1',
        rawProfile: JSON.stringify({ login: 'octo' }),
        createdAt: 1700000000,
      },
    ]);
    workspaceGetWorkspacesForUserMock.mockResolvedValue([
      {
        id: 'ws-personal',
        name: 'Personal',
        type: 'personal',
        role: 'owner',
        tier: 'pro',
      },
      {
        id: 'ws-team',
        name: 'Team',
        type: 'team',
        role: 'member',
        tier: 'free',
      },
    ]);
    workspaceGetQuotasMock.mockResolvedValue({ events: { used: 7, limit: 99 } });

    const res = await requestOauth(
      '/oauth/userinfo',
      {
        headers: { authorization: 'Bearer token-1' },
      },
      [[{
        id: 'client_internal',
        workspaceId: 'ws_system_platform',
        isFirstParty: 1,
      }]],
    );

    expect(res.status).toBe(200);
    const body = await res.json() as Record<string, unknown>;
    expect(body).toEqual(expect.objectContaining({
      workspace: expect.objectContaining({
        id: 'ws-personal',
        tier: 'pro',
      }),
      quotas: { events: { used: 7, limit: 99 } },
      role: 'user',
      is_platform_admin: false,
      uid: 'user-1',
      login: 'octo',
    }));
  });

  it('forbids subscription requests from non-platform clients', async () => {
    sessionValidateTokenMock.mockResolvedValue({
      sub: 'user-1',
      aud: 'client_external',
      scope: 'openid profile',
    });

    const res = await requestOauth(
      '/oauth/subscription',
      {
        headers: { authorization: 'Bearer token-1' },
      },
      [[{
        id: 'client_external',
        workspaceId: 'ws-team',
        isFirstParty: 0,
      }]],
    );

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual(expect.objectContaining({
      error: 'forbidden',
      error_description: 'Platform first-party client required',
    }));
  });

  it('forbids app quota requests from non-platform clients', async () => {
    sessionValidateTokenMock.mockResolvedValue({
      sub: 'user-1',
      aud: 'client_external',
      scope: 'openid profile',
    });

    const res = await requestOauth(
      '/oauth/app-quotas',
      {
        headers: { authorization: 'Bearer token-1' },
      },
      [[{
        id: 'client_external',
        workspaceId: 'ws-team',
        isFirstParty: 0,
      }]],
    );

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual(expect.objectContaining({
      error: 'forbidden',
      error_description: 'Platform first-party client required',
    }));
  });

  it('clears the session and redirects to a registered logout URI', async () => {
    const res = await requestOauth(
      '/oauth/logout?post_logout_redirect_uri=https://app.example/bye&client_id=client_1',
      {
        headers: { cookie: 'session_id=session-1; token=jwt-1' },
      },
      [
        [{
          id: 'session-1',
          userId: 'user-1',
        }],
        [{
          id: 'user-1',
          tenantId: 'tenant-1',
        }],
        [{
          redirectUris: JSON.stringify(['https://app.example/bye']),
        }],
      ],
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('https://app.example/bye');
    expect(webhookTriggerMock).toHaveBeenCalledWith('tenant-1', 'user.logout', { userId: 'user-1' });
    expect(currentDeleteWhereMock).toHaveBeenCalled();
    expect(res.headers.get('set-cookie') ?? '').toContain('session_id=');
    expect(res.headers.get('set-cookie') ?? '').toContain('token=');
  });
});
