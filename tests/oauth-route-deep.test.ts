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
const workspaceGetAppQuotaMock = vi.fn();
const auditLogMock = vi.fn();
const webhookTriggerMock = vi.fn();
const generateIdMock = vi.fn();
const verifySecretMock = vi.fn();
const verifyCodeChallengeMock = vi.fn();
const verifyJWTMock = vi.fn();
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
      getAppQuota: workspaceGetAppQuotaMock,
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
  verifyJWT: verifyJWTMock,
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

function clientRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'client_1',
    tenantId: 'tenant-1',
    workspaceId: 'ws-team',
    name: 'Example App',
    clientSecretHash: 'hashed-secret',
    redirectUris: JSON.stringify(['https://app.example/callback']),
    allowedScopes: JSON.stringify(['openid', 'profile', 'email', 'workspace', 'quotas', 'platform_admin']),
    isFirstParty: 0,
    tokenEndpointAuthMethod: 'client_secret_post',
    ...overrides,
  };
}

function authCodeRow(overrides: Record<string, unknown> = {}) {
  return {
    code: 'code-1',
    clientId: 'client_1',
    userId: 'user-1',
    redirectUri: 'https://app.example/callback',
    scopes: 'openid profile',
    codeChallenge: null,
    codeChallengeMethod: null,
    expiresAt: Math.floor(Date.now() / 1000) + 60,
    ...overrides,
  };
}

function refreshTokenRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'refresh-1',
    clientId: 'client_1',
    userId: 'user-1',
    scopes: 'openid profile',
    expiresAt: Math.floor(Date.now() / 1000) + 60,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  generateIdMock.mockReturnValue('code-1');
  verifySecretMock.mockResolvedValue(true);
  verifyCodeChallengeMock.mockResolvedValue(true);
  verifyJWTMock.mockResolvedValue(null);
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
  workspaceGetAppQuotaMock.mockResolvedValue({ used: 0, limit: 0 });
  auditLogMock.mockResolvedValue(undefined);
  webhookTriggerMock.mockResolvedValue(undefined);
});

describe('oauth route deep coverage', () => {
  it('rejects authorize requests with an invalid redirect URI', async () => {
    const res = await requestOauth(
      '/oauth/authorize?client_id=client_1&response_type=code&redirect_uri=https://evil.example/callback',
      { headers: { cookie: 'session_id=session-1' } },
      [[clientRow()]],
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual(expect.objectContaining({ error: 'invalid_redirect_uri' }));
  });

  it('rejects authorize requests with disallowed scopes', async () => {
    const res = await requestOauth(
      '/oauth/authorize?client_id=client_1&response_type=code&redirect_uri=https://app.example/callback&scope=openid%20admin',
      { headers: { cookie: 'session_id=session-1' } },
      [[clientRow()]],
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual(expect.objectContaining({ error: 'invalid_scope' }));
  });

  it('renders consent details and preserves state plus PKCE fields', async () => {
    const res = await requestOauth(
      '/oauth/authorize?client_id=client_1&response_type=code&redirect_uri=https://app.example/callback&scope=openid%20profile%20email&state=state-1&code_challenge=challenge-1&code_challenge_method=S256',
      { headers: { cookie: 'session_id=session-1' } },
      [[clientRow()]],
    );

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Verify your identity');
    expect(html).toContain('Read your name and avatar');
    expect(html).toContain('Read your email address');
    expect(html).toContain('name="state" value="state-1"');
    expect(html).toContain('name="code_challenge" value="challenge-1"');
    expect(html).toContain('name="code_challenge_method" value="S256"');
    expect(html).toContain('action="/oauth/consent"');
  });

  it('renders mail scope descriptions for first-party product integrations', async () => {
    const res = await requestOauth(
      '/oauth/authorize?client_id=client_1&response_type=code&redirect_uri=https://app.example/callback&scope=openid%20mail.send%20mail.read%20mail.settings.read',
      { headers: { cookie: 'session_id=session-1' } },
      [[clientRow({
        allowedScopes: JSON.stringify(['openid', 'mail.send', 'mail.read', 'mail.settings.read']),
      })]],
    );

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Send email for your workspace');
    expect(html).toContain('Read workspace mail threads and messages');
    expect(html).toContain('Read workspace mail domains and addresses');
  });

  it('auto-issues a code for first-party clients and stores PKCE metadata', async () => {
    const res = await requestOauth(
      '/oauth/authorize?client_id=client_1&response_type=code&redirect_uri=https://app.example/callback&scope=openid%20profile%20email&state=abc&code_challenge=challenge-1&code_challenge_method=S256',
      { headers: { cookie: 'session_id=session-1' } },
      [[clientRow({ isFirstParty: 1, workspaceId: 'ws_system_platform' })]],
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('https://app.example/callback?code=code-1&state=abc');
    expect(currentInsertValuesMock).toHaveBeenCalledWith(expect.objectContaining({
      code: 'code-1',
      clientId: 'client_1',
      userId: 'user-1',
      redirectUri: 'https://app.example/callback',
      scopes: 'openid profile email',
      codeChallenge: 'challenge-1',
      codeChallengeMethod: 'S256',
    }));
  });

  it('accepts authorization code token requests via basic auth', async () => {
    generateIdMock.mockReturnValue('refresh-1');

    const res = await requestOauth(
      '/oauth/token',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          authorization: `Basic ${Buffer.from('client_1:super-secret').toString('base64')}`,
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code: 'code-1',
          redirect_uri: 'https://app.example/callback',
        }),
      },
      [
        [clientRow({ clientSecretHash: 'secret-hash' })],
        [authCodeRow()],
      ],
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(expect.objectContaining({
      access_token: 'jwt-token',
      refresh_token: 'refresh-1',
      scope: 'openid profile',
    }));
    expect(verifySecretMock).toHaveBeenCalledWith('super-secret', 'secret-hash');
  });

  it('rejects expired authorization codes', async () => {
    const res = await requestOauth(
      '/oauth/token',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: 'client_1',
          client_secret: 'super-secret',
          code: 'code-1',
          redirect_uri: 'https://app.example/callback',
        }),
      },
      [
        [clientRow({ clientSecretHash: 'secret-hash' })],
        [authCodeRow({ expiresAt: Math.floor(Date.now() / 1000) - 1 })],
      ],
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual(expect.objectContaining({
      error: 'invalid_grant',
      error_description: 'Code expired',
    }));
  });

  it('rejects authorization code exchanges with a redirect URI mismatch', async () => {
    const res = await requestOauth(
      '/oauth/token',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: 'client_1',
          client_secret: 'super-secret',
          code: 'code-1',
          redirect_uri: 'https://app.example/other',
        }),
      },
      [
        [clientRow({ clientSecretHash: 'secret-hash' })],
        [authCodeRow()],
      ],
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual(expect.objectContaining({
      error: 'invalid_grant',
      error_description: 'Redirect URI mismatch',
    }));
  });

  it('rejects authorization code exchanges when a PKCE verifier is missing', async () => {
    const res = await requestOauth(
      '/oauth/token',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: 'client_1',
          client_secret: 'super-secret',
          code: 'code-1',
          redirect_uri: 'https://app.example/callback',
        }),
      },
      [
        [clientRow({ clientSecretHash: 'secret-hash' })],
        [authCodeRow({ codeChallenge: 'challenge-1', codeChallengeMethod: 'S256' })],
      ],
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual(expect.objectContaining({
      error: 'invalid_grant',
      error_description: 'Code verifier required',
    }));
  });

  it('rejects refresh token exchanges when the user no longer exists', async () => {
    userFindByIdMock.mockResolvedValue(null);

    const res = await requestOauth(
      '/oauth/token',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          client_id: 'client_1',
          client_secret: 'super-secret',
          refresh_token: 'refresh-1',
        }),
      },
      [
        [clientRow({ clientSecretHash: 'secret-hash' })],
        [refreshTokenRow()],
      ],
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual(expect.objectContaining({ error: 'invalid_grant' }));
  });

  it('returns first-party userinfo claims and formats linked identities', async () => {
    sessionValidateTokenMock.mockResolvedValue({
      sub: 'user-1',
      aud: 'client_system',
      scope: 'openid profile email workspace quotas platform_admin',
    });
    userFindByIdMock.mockResolvedValue({
      id: 'user-1',
      tenantId: 'tenant-1',
      email: 'user@example.com',
      displayName: 'Example User',
      avatarUrl: 'https://img.example/avatar.png',
      username: 'example',
      uid: 'user-1',
      role: 'admin',
      tier: 'pro',
      createdAt: 1700000000,
      updatedAt: 1700003600,
      emailVerified: 1,
      workspaceId: 'ws-personal',
    });
    userGetIdentitiesMock.mockResolvedValue([
      {
        providerId: 'github',
        providerUserId: 'gh-1',
        rawProfile: JSON.stringify({ login: 'octo', avatar_url: 'https://avatars.example/octo.png' }),
        createdAt: 1700000100,
      },
      {
        providerId: 'google',
        providerUserId: 'google-1',
        rawProfile: JSON.stringify({ email: 'octo@example.com', picture: 'https://avatars.example/google.png' }),
        createdAt: 1700000200,
      },
      {
        providerId: 'orcid',
        providerUserId: '0000-0000-0000-0001',
        rawProfile: JSON.stringify({}),
        createdAt: 1700000300,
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
        id: 'client_system',
        workspaceId: 'ws_system_platform',
        isFirstParty: 1,
      }]],
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(expect.objectContaining({
      sub: 'user-1',
      email: 'user@example.com',
      email_verified: true,
      name: 'Example User',
      picture: 'https://img.example/avatar.png',
      login: 'octo',
      id: 'user-1',
      uid: 'user-1',
      orcid_id: '0000-0000-0000-0001',
      role: 'admin',
      is_platform_admin: true,
      tier: 'pro',
      quotas: { events: { used: 7, limit: 99 } },
    }));
  });

  it('formats linked OAuth identities with provider-specific usernames', async () => {
    sessionValidateTokenMock.mockResolvedValue({
      sub: 'user-1',
      aud: 'client_system',
      scope: 'openid',
    });
    userGetIdentitiesMock.mockResolvedValue([
      {
        providerId: 'github',
        providerUserId: 'gh-1',
        rawProfile: JSON.stringify({ login: 'octo', avatar_url: 'https://avatars.example/octo.png' }),
        createdAt: 1700000100,
      },
      {
        providerId: 'google',
        providerUserId: 'google-1',
        rawProfile: JSON.stringify({ email: 'octo@example.com', picture: 'https://avatars.example/google.png' }),
        createdAt: 1700000200,
      },
      {
        providerId: 'orcid',
        providerUserId: '0000-0000-0000-0001',
        rawProfile: JSON.stringify({}),
        createdAt: 1700000300,
      },
    ]);

    const res = await requestOauth(
      '/oauth/identities',
      {
        headers: { authorization: 'Bearer token-1' },
      },
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(expect.objectContaining({
      user_id: 'user-1',
      email: 'user@example.com',
      primary_username: 'example',
      github_login: 'octo',
      orcid_id: '0000-0000-0000-0001',
      identities: [
        expect.objectContaining({
          provider: 'github',
          provider_user_id: 'gh-1',
          username: 'octo',
          avatar_url: 'https://avatars.example/octo.png',
          connected_at: '2023-11-14T22:15:00.000Z',
        }),
        expect.objectContaining({
          provider: 'google',
          provider_user_id: 'google-1',
          username: 'octo@example.com',
          avatar_url: 'https://avatars.example/google.png',
          connected_at: '2023-11-14T22:16:40.000Z',
        }),
        expect.objectContaining({
          provider: 'orcid',
          provider_user_id: '0000-0000-0000-0001',
          username: '0000-0000-0000-0001',
          avatar_url: null,
          connected_at: '2023-11-14T22:18:20.000Z',
        }),
      ],
    }));
  });

  it('returns no_workspace for app quota requests without a personal workspace', async () => {
    sessionValidateTokenMock.mockResolvedValue({
      sub: 'user-1',
      aud: 'client_system',
      scope: 'openid profile',
    });
    workspaceGetPersonalWorkspaceMock.mockResolvedValue(null);

    const res = await requestOauth(
      '/oauth/app-quotas',
      {
        headers: { authorization: 'Bearer token-1' },
      },
      [[{
        id: 'client_system',
        workspaceId: 'ws_system_platform',
        isFirstParty: 1,
      }]],
    );

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual(expect.objectContaining({
      error: 'no_workspace',
    }));
  });

  it('rejects subscription requests when the user cannot be found', async () => {
    sessionValidateTokenMock.mockResolvedValue({
      sub: 'missing-user',
      aud: 'client_system',
      scope: 'openid profile',
    });
    userFindByIdMock.mockResolvedValue(null);

    const res = await requestOauth(
      '/oauth/subscription',
      {
        headers: { authorization: 'Bearer token-1' },
      },
      [[{
        id: 'client_system',
        workspaceId: 'ws_system_platform',
        isFirstParty: 1,
      }]],
    );

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual(expect.objectContaining({ error: 'invalid_token' }));
  });

  it('destroys the session for a revoked access token with a sid claim', async () => {
    verifyJWTMock.mockResolvedValue({ sid: 'oauth-session-1' });

    const res = await requestOauth(
      '/oauth/revoke',
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          token: 'jwt-token',
          token_type_hint: 'access_token',
        }),
      },
    );

    expect(res.status).toBe(200);
    expect(sessionDestroySessionMock).toHaveBeenCalledWith('oauth-session-1');
  });

  it('deletes refresh tokens during refresh token revocation', async () => {
    const res = await requestOauth(
      '/oauth/revoke',
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          token: 'refresh-1',
          token_type_hint: 'refresh_token',
        }),
      },
    );

    expect(res.status).toBe(200);
    expect(currentDeleteWhereMock).toHaveBeenCalled();
  });

  it('rejects unregistered post-logout redirect URIs', async () => {
    const res = await requestOauth(
      '/oauth/logout?post_logout_redirect_uri=https://app.example/other&client_id=client_1',
      undefined,
      [[{
        redirectUris: JSON.stringify(['https://app.example/bye']),
      }]],
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual(expect.objectContaining({
      error: 'invalid_request',
      error_description: 'post_logout_redirect_uri is not registered for client_id',
    }));
  });
});
