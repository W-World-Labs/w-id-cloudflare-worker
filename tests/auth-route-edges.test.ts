import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const createDbMock = vi.fn();
const getProviderMock = vi.fn();
const sessionServiceValidateMock = vi.fn();
const sessionServiceCreateMock = vi.fn();
const workspaceCreateMock = vi.fn();
const userServiceSetSuperAdminMock = vi.fn();
const userServiceFindByIdMock = vi.fn();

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
      findById: userServiceFindByIdMock,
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

describe('auth route edges', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createDbMock.mockReset();
    getProviderMock.mockReset();
    sessionServiceValidateMock.mockReset();
    sessionServiceCreateMock.mockReset();
    workspaceCreateMock.mockReset();
    userServiceSetSuperAdminMock.mockReset();
    userServiceFindByIdMock.mockReset();

    sessionServiceValidateMock.mockResolvedValue(null);
    sessionServiceCreateMock.mockResolvedValue({
      sessionId: 'sess-default',
      token: 'jwt-default',
    });
    workspaceCreateMock.mockResolvedValue(undefined);
    userServiceSetSuperAdminMock.mockResolvedValue(undefined);
    userServiceFindByIdMock.mockResolvedValue(null);
  });

  it('renders HTML when linking callback has no active session', async () => {
    const env = baseEnv();
    const provider = makeProvider();
    provider.exchangeCode.mockResolvedValue({
      accessToken: 'access-token',
      tokenType: 'bearer',
    });
    provider.getUserProfile.mockResolvedValue({
      id: 'github-user',
      email: 'owner@example.com',
      name: 'Octo Owner',
      raw: { login: 'octocat' },
    });
    getProviderMock.mockReturnValue(provider);
    env.SESSIONS._store.set('oauth_state:state-1', JSON.stringify({
      provider: 'github',
      codeVerifier: 'verifier-1',
      redirectAfter: '/profile',
      linkUserId: 'user-1',
    }));
    createDbMockObject([]);

    const res = await requestAuth('/auth/github/callback?code=code-1&state=state-1', undefined, {}, env);

    expect(res.status).toBe(403);
    expect(await res.text()).toContain('Session Required');
    expect(sessionServiceValidateMock).not.toHaveBeenCalled();
    expect(sessionServiceCreateMock).not.toHaveBeenCalled();
  });

  it('renders HTML when the linking session belongs to a different user', async () => {
    const env = baseEnv();
    const provider = makeProvider();
    provider.exchangeCode.mockResolvedValue({
      accessToken: 'access-token',
      tokenType: 'bearer',
    });
    provider.getUserProfile.mockResolvedValue({
      id: 'github-user',
      email: 'owner@example.com',
      name: 'Octo Owner',
      raw: { login: 'octocat' },
    });
    getProviderMock.mockReturnValue(provider);
    sessionServiceValidateMock.mockResolvedValue({ userId: 'user-2' });
    env.SESSIONS._store.set('oauth_state:state-1', JSON.stringify({
      provider: 'github',
      codeVerifier: 'verifier-1',
      redirectAfter: '/profile',
      linkUserId: 'user-1',
    }));
    createDbMockObject([]);

    const res = await requestAuth('/auth/github/callback?code=code-1&state=state-1', {
      headers: { cookie: 'session_id=session-1' },
    }, {}, env);

    expect(res.status).toBe(403);
    expect(await res.text()).toContain('Session Mismatch');
    expect(sessionServiceValidateMock).toHaveBeenCalledWith('session-1');
    expect(sessionServiceCreateMock).not.toHaveBeenCalled();
  });

  it('renders HTML when the provider identity is already linked to another user', async () => {
    const env = baseEnv();
    const provider = makeProvider();
    provider.exchangeCode.mockResolvedValue({
      accessToken: 'access-token',
      tokenType: 'bearer',
    });
    provider.getUserProfile.mockResolvedValue({
      id: 'github-user',
      email: 'owner@example.com',
      name: 'Octo Owner',
      raw: { login: 'octocat' },
    });
    getProviderMock.mockReturnValue(provider);
    sessionServiceValidateMock.mockResolvedValue({ userId: 'user-1' });
    env.SESSIONS._store.set('oauth_state:state-1', JSON.stringify({
      provider: 'github',
      codeVerifier: 'verifier-1',
      redirectAfter: '/profile',
      linkUserId: 'user-1',
    }));
    createDbMockObject([
      [{
        id: 'identity-1',
        userId: 'user-2',
        providerId: 'github',
      }],
    ]);

    const res = await requestAuth('/auth/github/callback?code=code-1&state=state-1', {
      headers: { cookie: 'session_id=session-1' },
    }, {}, env);

    expect(res.status).toBe(200);
    expect(await res.text()).toContain('Account Already Linked');
    expect(sessionServiceCreateMock).not.toHaveBeenCalled();
  });

  it('boots a new GitHub user as super admin and sends them to onboarding', async () => {
    const env = baseEnv();
    const provider = makeProvider();
    provider.exchangeCode.mockResolvedValue({
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
      expiresIn: 1800,
      tokenType: 'bearer',
    });
    provider.getUserProfile.mockResolvedValue({
      id: 'octocat',
      email: 'owner@example.com',
      name: 'Octo Owner',
      avatar: 'https://avatars.example/avatar.png',
      raw: { login: 'root-user' },
    });
    getProviderMock.mockReturnValue(provider);
    env.SESSIONS._store.set('oauth_state:state-1', JSON.stringify({
      provider: 'github',
      codeVerifier: 'verifier-1',
      redirectAfter: '/profile',
      linkUserId: null,
    }));
    createDbMockObject([[], []]);

    const res = await requestAuth('/auth/github/callback?code=code-1&state=state-1', undefined, {}, env);

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/register/onboarding');
    expect(workspaceCreateMock).toHaveBeenCalledWith('id-1', 'octocat');
    expect(userServiceSetSuperAdminMock).toHaveBeenCalledWith('id-1');
    expect(sessionServiceCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'id-1',
        email: 'owner@example.com',
      }),
      undefined,
      undefined,
    );
  });

  it('returns tenant callback state errors before looking up provider config', async () => {
    const env = baseEnv();
    const res = await requestAuth('/auth/google/callback?code=code-1&state=missing', undefined, {}, env);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Invalid or expired state' });
    expect(getProviderMock).not.toHaveBeenCalled();
  });

  it('returns 404 when the tenant provider config is missing', async () => {
    const env = baseEnv();
    createDbMockObject([[]]);
    env.SESSIONS._store.set('oauth_state:state-1', JSON.stringify({
      providerId: 'provider-1',
      tenantId: 'tenant-1',
      codeVerifier: 'verifier-1',
      redirectAfter: '/dashboard',
    }));

    const res = await requestAuth('/auth/google/callback?code=code-1&state=state-1', undefined, {}, env);

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Provider not found' });
    expect(getProviderMock).not.toHaveBeenCalled();
  });

  it('returns 400 when the tenant provider implementation is unavailable', async () => {
    const env = baseEnv();
    getProviderMock.mockReturnValue(null);
    createDbMockObject([
      [{
        id: 'provider-1',
        clientSecretEncrypted: 'secret',
        clientId: 'client-1',
      }],
    ]);
    env.SESSIONS._store.set('oauth_state:state-1', JSON.stringify({
      providerId: 'provider-1',
      tenantId: 'tenant-1',
      codeVerifier: 'verifier-1',
      redirectAfter: '/dashboard',
    }));

    const res = await requestAuth('/auth/google/callback?code=code-1&state=state-1', undefined, {}, env);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Provider google not supported' });
  });

  it('returns a sanitized default logout redirect when no redirect is provided', async () => {
    const env = baseEnv();
    const res = await requestAuth('/auth/logout', {
      method: 'POST',
      headers: { cookie: 'session_id=session-1; token=jwt-1' },
    }, {}, env);

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/');
    expect(res.headers.get('set-cookie') ?? '').toContain('session_id=');
    expect(res.headers.get('set-cookie') ?? '').toContain('token=');
  });

  it('sanitizes logout redirects that point off-site', async () => {
    const env = baseEnv();
    const res = await requestAuth('/auth/logout?redirect=https://evil.example/phish', {
      method: 'POST',
      headers: { cookie: 'session_id=session-1; token=jwt-1' },
    }, {}, env);

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/');
  });

  it('clears stale auth cookies when /auth/me can no longer find the user', async () => {
    const env = baseEnv();
    sessionServiceValidateMock.mockResolvedValue({ userId: 'user-1' });
    userServiceFindByIdMock.mockResolvedValue(null);
    createDbMockObject([]);

    const res = await requestAuth('/auth/me', {
      headers: { cookie: 'session_id=session-1; token=jwt-1' },
    }, {}, env);

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ authenticated: false });
    expect(res.headers.get('set-cookie') ?? '').toContain('session_id=');
    expect(res.headers.get('set-cookie') ?? '').toContain('token=');
  });
});
