import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const createDbMock = vi.fn();
const sessionCreateMock = vi.fn();
const workspaceCreateMock = vi.fn();
const userFindByEmailMock = vi.fn();
const userFindByIdMock = vi.fn();
const emailSendMagicLinkMock = vi.fn();
const hashSecretMock = vi.fn(async (value: string) => `hash:${value}`);
const generateStateMock = vi.fn(() => 'state-1');
const generateIdMock = vi.fn(() => 'generated-id');
const getTenantMock = vi.fn(() => ({ id: 'tenant-1', name: 'Tenant One' }));

vi.mock('../src/db/client', () => ({
  createDb: createDbMock,
}));

vi.mock('../src/services/crypto', () => ({
  hashSecret: hashSecretMock,
  generateState: generateStateMock,
  generateId: generateIdMock,
}));

vi.mock('../src/services/email', () => ({
  EmailService: vi.fn(function MockEmailService() {
    return {
      sendMagicLink: emailSendMagicLinkMock,
      send: vi.fn(),
    };
  }),
}));

vi.mock('../src/services/session', () => ({
  SessionService: vi.fn(function MockSessionService() {
    return {
      createSession: sessionCreateMock,
      destroyAllUserSessions: vi.fn(),
      validateSession: vi.fn(),
      destroySession: vi.fn(),
    };
  }),
}));

vi.mock('../src/services/user', () => ({
  UserService: vi.fn(function MockUserService() {
    return {
      findByEmail: userFindByEmailMock,
      findById: userFindByIdMock,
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

vi.mock('../src/middleware/domain', async () => {
  const actual = await vi.importActual<typeof import('../src/middleware/domain')>('../src/middleware/domain');
  return {
    ...actual,
    getTenant: getTenantMock,
  };
});

function createDbMockObject(selectResults: unknown[] = []) {
  const insertValuesMock = vi.fn().mockResolvedValue(undefined);
  const updateSetMock = vi.fn(() => ({
    where: vi.fn().mockResolvedValue(undefined),
  }));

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
  };

  createDbMock.mockReturnValue(db as never);

  return { db, insertValuesMock, updateSetMock };
}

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

async function requestMagiclink(
  path: string,
  init?: RequestInit,
  envOverrides: Partial<Record<string, string>> = {},
  env = baseEnv(envOverrides),
) {
  const { magiclink } = await import('../src/routes/magiclink');
  const app = new Hono<{ Bindings: any }>();
  app.route('/magic', magiclink);
  return app.request(path, init, env as any);
}

describe('magiclink route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createDbMock.mockReset();
    sessionCreateMock.mockReset();
    workspaceCreateMock.mockReset();
    userFindByEmailMock.mockReset();
    userFindByIdMock.mockReset();
    emailSendMagicLinkMock.mockReset();
    hashSecretMock.mockReset();
    generateStateMock.mockReset();
    generateIdMock.mockReset();
    getTenantMock.mockReset();

    hashSecretMock.mockImplementation(async (value: string) => `hash:${value}`);
    generateStateMock.mockReturnValue('state-1');
    generateIdMock.mockReturnValue('generated-id');
    getTenantMock.mockReturnValue({ id: 'tenant-1', name: 'Tenant One' });
    sessionCreateMock.mockResolvedValue({
      sessionId: 'sess-1',
      token: 'jwt-1',
    });
    workspaceCreateMock.mockResolvedValue(undefined);
    emailSendMagicLinkMock.mockResolvedValue(true);
    userFindByEmailMock.mockResolvedValue({
      id: 'user-1',
      tenantId: 'tenant-1',
      email: 'person@example.com',
      emailVerified: 0,
      displayName: 'Example User',
      avatarUrl: null,
      username: 'person',
      uid: 'user-1',
      role: 'user',
      tier: 'free',
      createdAt: 1,
      updatedAt: 1,
    });
    userFindByIdMock.mockResolvedValue({
      id: 'user-1',
      tenantId: 'tenant-1',
      email: 'person@example.com',
      emailVerified: 1,
      displayName: 'Example User',
      avatarUrl: null,
      username: 'person',
      uid: 'user-1',
      role: 'user',
      tier: 'free',
      createdAt: 1,
      updatedAt: 1,
    });
  });

  it('rejects invalid magic link emails before writing anything', async () => {
    const env = baseEnv();
    const { db } = createDbMockObject();

    const res = await requestMagiclink(
      '/magic/send',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'not-an-email' }),
      },
      {},
      env,
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Valid email required' });
    expect(db.insert).not.toHaveBeenCalled();
    expect(emailSendMagicLinkMock).not.toHaveBeenCalled();
  });

  it('returns a clear error when no email provider is configured', async () => {
    const env = baseEnv();
    const { db } = createDbMockObject([[]]);
    emailSendMagicLinkMock.mockResolvedValue(false);

    const res = await requestMagiclink(
      '/magic/send',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'person@example.com', redirectTo: 'https://evil.example/phish' }),
      },
      {},
      env,
    );

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({
      error: 'Failed to send email. Check email provider configuration.',
    });
    expect(db.insert).toHaveBeenCalledTimes(1);
  });

  it('returns HTML for invalid and expired verification tokens', async () => {
    const invalidEnv = baseEnv();
    createDbMockObject([[]]);

    const invalidRes = await requestMagiclink(
      '/magic/verify?token=missing-token',
      undefined,
      {},
      invalidEnv,
    );

    expect(invalidRes.status).toBe(200);
    expect(await invalidRes.text()).toContain('Invalid or expired link');

    const expiredEnv = baseEnv();
    createDbMockObject([[{
      id: 'magic-1',
      tenantId: 'tenant-1',
      email: 'person@example.com',
      token: 'hash:expired-token',
      redirectTo: '/dashboard',
      used: 0,
      expiresAt: Math.floor(Date.now() / 1000) - 10,
    }]]);

    const expiredRes = await requestMagiclink(
      '/magic/verify?token=expired-token',
      undefined,
      {},
      expiredEnv,
    );

    expect(expiredRes.status).toBe(200);
    expect(await expiredRes.text()).toContain('This link has expired or already been used');
  });

  it('creates a session and redirects safely after verifying a valid link', async () => {
    const env = baseEnv();
    const { db } = createDbMockObject([[{
      id: 'magic-1',
      tenantId: 'tenant-1',
      email: 'person@example.com',
      token: 'hash:valid-token',
      redirectTo: 'https://evil.example/phish',
      used: 0,
      expiresAt: Math.floor(Date.now() / 1000) + 60,
    }]]);
    emailSendMagicLinkMock.mockResolvedValue(true);

    const res = await requestMagiclink(
      '/magic/verify?token=valid-token',
      undefined,
      {},
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/');
    expect(sessionCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'user-1',
        email: 'person@example.com',
      }),
      undefined,
      undefined,
    );
    expect(db.update).toHaveBeenCalledTimes(2);
    const setCookie = res.headers.get('set-cookie') || '';
    expect(setCookie).toContain('session_id=');
    expect(setCookie).toContain('token=');
  });
});
