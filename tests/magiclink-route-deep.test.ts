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

describe('magiclink route deep', () => {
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
    sessionCreateMock.mockResolvedValue({ sessionId: 'sess-1', token: 'jwt-1' });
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

  it('stores hashed tokens and sanitized redirects when sending magic links', async () => {
    const env = baseEnv();
    const { db, insertValuesMock } = createDbMockObject([[{ id: 'provider-1' }]]);

    const res = await requestMagiclink(
      '/magic/send',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'person@example.com',
          redirectTo: 'https://id.example.com/dashboard?tab=profile',
        }),
      },
      {},
      env,
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, message: 'Magic link sent' });
    expect(db.insert).toHaveBeenCalledTimes(1);
    expect(insertValuesMock).toHaveBeenCalledWith(expect.objectContaining({
      email: 'person@example.com',
      token: 'hash:state-1state-1',
      redirectTo: '/dashboard?tab=profile',
    }));
    expect(emailSendMagicLinkMock).toHaveBeenCalledWith(
      'tenant-1',
      'person@example.com',
      expect.stringContaining('state-1state-1'),
      'Tenant One',
    );
  });

  it('creates a new user and workspace when verifying a first-time magic link', async () => {
    const env = baseEnv();
    const { db } = createDbMockObject([[{
      id: 'magic-1',
      tenantId: 'tenant-1',
      email: 'new@example.com',
      token: 'hash:state-1state-1',
      redirectTo: 'https://evil.example/phish',
      used: 0,
      expiresAt: Math.floor(Date.now() / 1000) + 60,
    }]]);
    userFindByEmailMock.mockResolvedValueOnce(null);
    userFindByIdMock.mockResolvedValueOnce({
      id: 'user-2',
      tenantId: 'tenant-1',
      email: 'new@example.com',
      emailVerified: 1,
      displayName: null,
      avatarUrl: null,
      username: 'new',
      uid: 'user-2',
      role: 'user',
      tier: 'free',
      createdAt: 1,
      updatedAt: 1,
    });

    const res = await requestMagiclink(
      '/magic/verify?token=state-1state-1',
      undefined,
      {},
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/');
    expect(db.update).toHaveBeenCalledTimes(1);
    expect(db.insert).toHaveBeenCalledTimes(1);
    expect(userFindByEmailMock).toHaveBeenCalledWith('tenant-1', 'new@example.com');
    expect(userFindByIdMock).toHaveBeenCalledWith('generated-id');
    expect(workspaceCreateMock).toHaveBeenCalledWith('generated-id', 'new@example.com');
    expect(sessionCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'user-2',
        email: 'new@example.com',
      }),
      undefined,
      undefined,
    );
    const setCookie = res.headers.get('set-cookie') || '';
    expect(setCookie).toContain('session_id=');
    expect(setCookie).toContain('token=');
  });

  it('reuses an existing user and keeps redirect targets safe on verification', async () => {
    const env = baseEnv();
    const { db } = createDbMockObject([[{
      id: 'magic-1',
      tenantId: 'tenant-1',
      email: 'person@example.com',
      token: 'hash:valid-token',
      redirectTo: 'https://id.example.com/account?tab=security',
      used: 0,
      expiresAt: Math.floor(Date.now() / 1000) + 60,
    }]]);

    const res = await requestMagiclink(
      '/magic/verify?token=valid-token',
      undefined,
      {},
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/account?tab=security');
    expect(userFindByEmailMock).toHaveBeenCalledWith('tenant-1', 'person@example.com');
    expect(userFindByIdMock).not.toHaveBeenCalled();
    expect(workspaceCreateMock).not.toHaveBeenCalled();
    expect(db.update).toHaveBeenCalledTimes(2);
    expect(sessionCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'user-1',
        email: 'person@example.com',
      }),
      undefined,
      undefined,
    );
  });
});
