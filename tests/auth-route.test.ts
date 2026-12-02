import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const createDbMock = vi.fn();
const getProviderMock = vi.fn();
const sessionServiceValidateMock = vi.fn();
const sessionServiceCreateMock = vi.fn();
const workspaceCreateMock = vi.fn();
const userServiceSetSuperAdminMock = vi.fn();

const generateStateMock = vi.fn(() => 'state-1');
const generateCodeVerifierMock = vi.fn(() => 'verifier-1');
const generateCodeChallengeMock = vi.fn(async () => 'challenge-1');
const generateIdMock = vi.fn(() => 'id-1');
const encryptMock = vi.fn(async (value: string) => `enc:${value}`);
const decryptMock = vi.fn(async (value: string) => value);

vi.mock('../src/db/client', () => ({
  createDb: createDbMock,
}));

vi.mock('../src/providers', () => ({
  getProvider: getProviderMock,
}));

vi.mock('../src/services/crypto', () => ({
  generateState: generateStateMock,
  generateCodeVerifier: generateCodeVerifierMock,
  generateCodeChallenge: generateCodeChallengeMock,
  generateId: generateIdMock,
  encrypt: encryptMock,
  decrypt: decryptMock,
}));

vi.mock('../src/services/session', () => ({
  SessionService: vi.fn(function MockSessionService() {
    return {
      validateSession: sessionServiceValidateMock,
      createSession: sessionServiceCreateMock,
      destroySession: vi.fn(),
    };
  }),
}));

vi.mock('../src/services/workspace', () => ({
  WorkspaceService: vi.fn(function MockWorkspaceService() {
    return {
      createPersonalWorkspace: workspaceCreateMock,
      getPersonalWorkspace: vi.fn(),
    };
  }),
}));

vi.mock('../src/services/user', () => ({
  UserService: vi.fn(function MockUserService() {
    return {
      setSuperAdmin: userServiceSetSuperAdminMock,
      findById: vi.fn(),
    };
  }),
}));

function createMockKv() {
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

function createDbMockObject(selectResults: unknown[] = []) {
  const insertValuesMock = vi.fn().mockResolvedValue(undefined);
  const updateSetMock = vi.fn(() => ({
    where: vi.fn().mockResolvedValue(undefined),
  }));
  const deleteWhereMock = vi.fn().mockResolvedValue(undefined);

  const makeSelectChain = (result: unknown) => {
    const chain: any = {
      from: vi.fn(() => chain),
      where: vi.fn(() => chain),
      innerJoin: vi.fn(() => chain),
      limit: vi.fn(async () => result),
      all: vi.fn(async () => result),
    };

    return chain;
  };

  const db = {
    select: vi.fn(() => makeSelectChain(selectResults.shift() ?? [])),
    insert: vi.fn(() => ({
      values: insertValuesMock,
    })),
    update: vi.fn(() => ({
      set: updateSetMock,
    })),
    delete: vi.fn(() => ({
      where: deleteWhereMock,
    })),
  };

  createDbMock.mockReturnValue(db as never);

  return { db, insertValuesMock, updateSetMock, deleteWhereMock };
}

function baseEnv(overrides: Partial<Record<string, string>> = {}) {
  return {
    DB: {} as never,
    SESSIONS: createMockKv(),
    STORAGE: {} as never,
    GITHUB_CLIENT_ID: 'github-client',
    GITHUB_CLIENT_SECRET: 'github-secret',
    GOOGLE_CLIENT_ID: 'google-client',
    GOOGLE_CLIENT_SECRET: 'google-secret',
    MICROSOFT_CLIENT_ID: 'microsoft-client',
    MICROSOFT_CLIENT_SECRET: 'microsoft-secret',
    ORCID_CLIENT_ID: 'orcid-client',
    ORCID_CLIENT_SECRET: 'orcid-secret',
    JWT_SECRET: 'jwt-secret',
    ENCRYPTION_KEY: 'enc-key',
    SUPER_ADMIN_GITHUB: 'root-user',
    BASE_URL: 'https://id.example.com',
    ...overrides,
  };
}

async function requestAuth(
  path: string,
  init?: RequestInit,
  envOverrides: Partial<Record<string, string>> = {},
  env = baseEnv(envOverrides),
) {
  const { auth } = await import('../src/routes/auth');
  const app = new Hono<{ Bindings: any }>();
  app.route('/auth', auth);
  return app.request(path, init, env as any);
}

function makeProvider() {
  return {
    type: 'github',
    getAuthorizationUrl: vi.fn(() => 'https://github.com/login/oauth/authorize?state=state-1'),
    exchangeCode: vi.fn(),
    getUserProfile: vi.fn(),
  };
}

describe('auth routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createDbMock.mockReset();
    getProviderMock.mockReset();
    sessionServiceValidateMock.mockReset();
    sessionServiceCreateMock.mockReset();
    workspaceCreateMock.mockReset();
    userServiceSetSuperAdminMock.mockReset();

    sessionServiceValidateMock.mockResolvedValue(null);
    sessionServiceCreateMock.mockResolvedValue({
      sessionId: 'sess-default',
      token: 'jwt-default',
    });
    workspaceCreateMock.mockResolvedValue(undefined);
    userServiceSetSuperAdminMock.mockResolvedValue(undefined);
  });

  it('rejects linking login requests without an active session', async () => {
    getProviderMock.mockReturnValue(makeProvider());

    const res = await requestAuth('/auth/github/login?link=true');

    expect(res.status).toBe(403);
    expect(await res.text()).toContain('Session Required');
    expect(createDbMock).not.toHaveBeenCalled();
    expect(generateStateMock).not.toHaveBeenCalled();
  });

  it('returns a 400 for unsupported login providers', async () => {
    getProviderMock.mockReturnValue(null);

    const res = await requestAuth('/auth/facebook/login');

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Provider facebook not supported' });
    expect(createDbMock).not.toHaveBeenCalled();
  });

  it('returns a 500 when provider secrets are missing', async () => {
    getProviderMock.mockReturnValue(makeProvider());

    const res = await requestAuth('/auth/github/login', undefined, {
      GITHUB_CLIENT_ID: '',
      GITHUB_CLIENT_SECRET: '',
    });

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({
      error: 'Provider github not configured in secrets',
    });
  });

  it('persists linking state with the active session user id', async () => {
    const env = baseEnv();
    const { db } = createDbMockObject();
    const provider = makeProvider();
    getProviderMock.mockReturnValue(provider);
    sessionServiceValidateMock.mockResolvedValue({ userId: 'user-123' });

    const res = await requestAuth(
      '/auth/github/login?link=true&redirect=/profile',
      { headers: { cookie: 'session_id=session-1' } },
      {},
      env,
    );

    expect(res.status).toBe(302);
    expect(provider.getAuthorizationUrl).toHaveBeenCalledWith(
      expect.objectContaining({
        clientId: 'github-client',
        clientSecret: 'github-secret',
        redirectUri: 'https://id.example.com/auth/github/callback',
      }),
      'state-1',
      'challenge-1',
    );
    expect(env.SESSIONS.put).toHaveBeenCalledWith(
      'oauth_state:state-1',
      expect.any(String),
      { expirationTtl: 600 },
    );
    const stored = JSON.parse(env.SESSIONS._store.get('oauth_state:state-1') as string);
    expect(stored).toEqual(expect.objectContaining({
      linkUserId: 'user-123',
      redirectAfter: '/profile',
      provider: 'github',
    }));
    expect(createDbMock).toHaveBeenCalledTimes(1);
    expect(sessionServiceValidateMock).toHaveBeenCalledWith('session-1');
  });

  it('returns invalid_state when the platform callback state is missing', async () => {
    const res = await requestAuth('/auth/github/callback?code=code-1');

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual(expect.objectContaining({
      error: 'Missing code or state',
      debug: expect.objectContaining({
        state: 'missing',
      }),
    }));
  });

  it('returns invalid_state when the platform callback state is expired', async () => {
    const env = baseEnv();
    const res = await requestAuth(
      '/auth/github/callback?code=code-1&state=state-404',
      undefined,
      {},
      env,
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'invalid_state',
      details: 'OAuth state expired or already used. Please try again.',
    });
  });

  it('returns a 400 for unsupported callback providers', async () => {
    const env = baseEnv();
    const { db } = createDbMockObject([
      [{
        id: 'provider_1',
        clientSecretEncrypted: 'secret',
        clientId: 'client',
      }],
    ]);
    env.SESSIONS._store.set('oauth_state:state-1', JSON.stringify({
      providerId: 'provider_1',
      tenantId: 'tenant-1',
      codeVerifier: 'verifier-1',
      redirectAfter: '/dashboard',
    }));

    const res = await requestAuth(
      '/auth/facebook/callback?code=code-1&state=state-1',
      undefined,
      {},
      env,
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Provider facebook not supported' });
    expect(db.select).toHaveBeenCalledTimes(1);
  });

  it('redirects to the sanitized target after a successful platform callback', async () => {
    const env = baseEnv();
    const provider = {
      type: 'github',
      getAuthorizationUrl: vi.fn(),
      exchangeCode: vi.fn(async () => ({
        accessToken: 'access-token',
        refreshToken: 'refresh-token',
        expiresIn: 3600,
        tokenType: 'bearer',
      })),
      getUserProfile: vi.fn(async () => ({
        id: 'github-user',
        email: 'owner@example.com',
        name: 'Octo Owner',
        avatar: 'https://avatars.example/avatar.png',
        raw: { login: 'octocat' },
      })),
    };
    getProviderMock.mockReturnValue(provider);
    createDbMockObject([
      [{
        id: 'identity-1',
        userId: 'user-1',
        providerId: 'github',
      }],
      [{
        id: 'user-1',
        tenantId: 'tenant-1',
        email: 'owner@example.com',
        displayName: 'Octo Owner',
        avatarUrl: null,
        username: 'octo',
        uid: 'user-1',
        role: 'user',
        tier: 'free',
      }],
      [{
        id: 'identity-1',
        userId: 'user-1',
        providerId: 'github',
      }],
    ]);
    env.SESSIONS._store.set('oauth_state:state-1', JSON.stringify({
      provider: 'github',
      codeVerifier: 'verifier-1',
      redirectAfter: 'https://evil.example/phish',
      linkUserId: null,
    }));
    sessionServiceCreateMock.mockResolvedValue({
      sessionId: 'sess-1',
      token: 'jwt-1',
    });

    const res = await requestAuth(
      '/auth/github/callback?code=code-1&state=state-1',
      undefined,
      {},
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/');
    expect(provider.exchangeCode).toHaveBeenCalledWith(
      expect.objectContaining({
        clientId: 'github-client',
        clientSecret: 'github-secret',
        redirectUri: 'https://id.example.com/auth/github/callback',
      }),
      'code-1',
    );
    expect(sessionServiceCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'user-1',
        email: 'owner@example.com',
      }),
      undefined,
      undefined,
    );
  });

  it('returns oauth errors directly from the callback endpoint', async () => {
    const res = await requestAuth('/auth/github/callback?error=access_denied&error_description=Denied');

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'OAuth error: access_denied',
      description: 'Denied',
    });
  });

  it('redirects missing ORCID pending ids back to login', async () => {
    const res = await requestAuth('/auth/orcid/complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(),
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/login?error=invalid_request');
  });

  it('redirects expired ORCID pending states back to login', async () => {
    const env = baseEnv();
    const res = await requestAuth('/auth/orcid/complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ pending_id: 'pending-1' }),
    }, {}, env);

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/login?error=expired');
  });

  it('requires the current session when completing a linked ORCID flow', async () => {
    const env = baseEnv();
    env.SESSIONS._store.set('pending_orcid:pending-1', JSON.stringify({
      profile: {
        id: 'orcid-1',
        email: 'orcid@example.com',
        name: 'Researcher',
        raw: {},
      },
      tokens: {
        accessToken: 'access-token',
        tokenType: 'bearer',
      },
      redirectAfter: '/profile',
      linkUserId: 'user-1',
    }));

    const res = await requestAuth('/auth/orcid/complete', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ pending_id: 'pending-1' }),
    }, {}, env);

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/login?error=session_required');
  });

  it('rejects linked ORCID completions when the session user does not match', async () => {
    const env = baseEnv();
    env.SESSIONS._store.set('pending_orcid:pending-1', JSON.stringify({
      profile: {
        id: 'orcid-1',
        email: 'orcid@example.com',
        name: 'Researcher',
        raw: {},
      },
      tokens: {
        accessToken: 'access-token',
        tokenType: 'bearer',
      },
      redirectAfter: '/profile',
      linkUserId: 'user-1',
    }));
    sessionServiceValidateMock.mockResolvedValue({
      userId: 'user-2',
    });

    const res = await requestAuth('/auth/orcid/complete', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        cookie: 'session_id=session-1',
      },
      body: new URLSearchParams({ pending_id: 'pending-1' }),
    }, {}, env);

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/login?error=session_mismatch');
  });

  it('protects existing email accounts from ORCID auto-linking', async () => {
    const env = baseEnv();
    createDbMockObject([
      [{
        id: 'user-1',
        tenantId: 'tenant-1',
        email: 'orcid@example.com',
        displayName: 'Existing User',
        avatarUrl: null,
        username: 'existing',
        uid: 'user-1',
        role: 'user',
        tier: 'free',
      }],
    ]);
    env.SESSIONS._store.set('pending_orcid:pending-1', JSON.stringify({
      profile: {
        id: 'orcid-1',
        email: 'orcid@example.com',
        name: 'Researcher',
        raw: {},
      },
      tokens: {
        accessToken: 'access-token',
        tokenType: 'bearer',
      },
      redirectAfter: '/profile',
    }));

    const res = await requestAuth('/auth/orcid/complete', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        pending_id: 'pending-1',
        email: 'orcid@example.com',
      }),
    }, {}, env);

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/login?error=email_exists&hint=orcid');
  });

  it('completes ORCID registration and redirects to the stored target', async () => {
    const env = baseEnv();
    const { db } = createDbMockObject([
      [],
      [],
    ]);
    env.SESSIONS._store.set('pending_orcid:pending-1', JSON.stringify({
      profile: {
        id: 'orcid-1',
        email: 'orcid@example.com',
        name: 'Researcher',
        avatar: 'https://avatars.example/orcid.png',
        raw: { orcid: '0000-0002-1234-5678' },
      },
      tokens: {
        accessToken: 'access-token',
        refreshToken: 'refresh-token',
        expiresIn: 1800,
        tokenType: 'bearer',
      },
      redirectAfter: 'https://evil.example/profile',
    }));
    sessionServiceCreateMock.mockResolvedValue({
      sessionId: 'sess-orcid',
      token: 'jwt-orcid',
    });

    const res = await requestAuth('/auth/orcid/complete', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        pending_id: 'pending-1',
        email: 'orcid@example.com',
      }),
    }, {}, env);

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/');
    expect(workspaceCreateMock).toHaveBeenCalledWith('id-1', 'orcid-1');
    expect(sessionServiceCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'id-1',
        email: 'orcid@example.com',
      }),
      undefined,
      undefined,
    );
    expect(db.insert).toHaveBeenCalled();
  });
});
