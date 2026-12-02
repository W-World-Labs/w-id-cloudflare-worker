import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const createDbMock = vi.fn();
const sessionCreateMock = vi.fn();
const sessionDestroyAllMock = vi.fn();
const workspaceCreateMock = vi.fn();
const auditLogMock = vi.fn();
const emailSendMagicLinkMock = vi.fn();
const emailSendMock = vi.fn();
const verifyPasswordMock = vi.fn();
const hashPasswordMock = vi.fn();
const checkPasswordStrengthMock = vi.fn();
const generateIdMock = vi.fn((length?: number) => {
  if (length === 32) return 'mfa-token';
  return 'generated-id';
});
const hashSecretMock = vi.fn(async (value: string) => `hash:${value}`);
const verifyTotpMock = vi.fn();
const verifyBackupCodeMock = vi.fn();
const decryptMock = vi.fn(async (value: string) => value);
const getTenantMock = vi.fn(() => ({ id: 'tenant-1', name: 'Tenant One' }));
const webhookTriggerMock = vi.fn();

vi.mock('../src/db/client', () => ({
  createDb: createDbMock,
}));

vi.mock('../src/services/session', () => ({
  SessionService: vi.fn(function MockSessionService() {
    return {
      createSession: sessionCreateMock,
      destroyAllUserSessions: sessionDestroyAllMock,
      validateSession: vi.fn(),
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

vi.mock('../src/services/audit', () => ({
  AuditService: vi.fn(function MockAuditService() {
    return {
      log: auditLogMock,
    };
  }),
}));

vi.mock('../src/services/email', () => ({
  EmailService: vi.fn(function MockEmailService() {
    return {
      sendMagicLink: emailSendMagicLinkMock,
      send: emailSendMock,
    };
  }),
}));

vi.mock('../src/services/password', () => ({
  hashPassword: hashPasswordMock,
  verifyPassword: verifyPasswordMock,
  checkPasswordStrength: checkPasswordStrengthMock,
}));

vi.mock('../src/services/crypto', () => ({
  generateId: generateIdMock,
  decrypt: decryptMock,
  hashSecret: hashSecretMock,
}));

vi.mock('../src/services/totp', () => ({
  verifyTotp: verifyTotpMock,
  verifyBackupCode: verifyBackupCodeMock,
}));

vi.mock('../src/services/webhook', () => ({
  WebhookService: vi.fn(function MockWebhookService() {
    return {
      trigger: webhookTriggerMock,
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

function createDbMockObject(selectResults: unknown[][] = [[]]) {
  const insertValuesMock = vi.fn().mockResolvedValue(undefined);
  const updateSetMock = vi.fn(() => ({
    where: vi.fn().mockResolvedValue(undefined),
  }));

  const makeSelectChain = (result: unknown[]) => {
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
      where: vi.fn().mockResolvedValue(undefined),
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

async function requestLogin(
  path: string,
  init?: RequestInit,
  envOverrides: Partial<Record<string, string>> = {},
  env = baseEnv(envOverrides),
) {
  const { login } = await import('../src/routes/login');
  const app = new Hono<{ Bindings: any }>();
  app.route('/login', login);
  return app.request(path, init, env as any);
}

describe('login MFA flow extras', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createDbMock.mockReset();
    sessionCreateMock.mockReset();
    sessionDestroyAllMock.mockReset();
    workspaceCreateMock.mockReset();
    auditLogMock.mockReset();
    emailSendMagicLinkMock.mockReset();
    emailSendMock.mockReset();
    verifyPasswordMock.mockReset();
    hashPasswordMock.mockReset();
    checkPasswordStrengthMock.mockReset();
    generateIdMock.mockClear();
    hashSecretMock.mockReset();
    verifyTotpMock.mockReset();
    verifyBackupCodeMock.mockReset();
    decryptMock.mockReset();
    getTenantMock.mockReset();
    webhookTriggerMock.mockReset();

    sessionCreateMock.mockResolvedValue({ sessionId: 'sess-1', token: 'jwt-1' });
    sessionDestroyAllMock.mockResolvedValue(undefined);
    workspaceCreateMock.mockResolvedValue(undefined);
    auditLogMock.mockResolvedValue(undefined);
    emailSendMagicLinkMock.mockResolvedValue(true);
    emailSendMock.mockResolvedValue(true);
    verifyPasswordMock.mockResolvedValue(true);
    hashPasswordMock.mockResolvedValue('hashed-password');
    checkPasswordStrengthMock.mockReturnValue({ valid: true });
    hashSecretMock.mockImplementation(async (value: string) => `hash:${value}`);
    verifyTotpMock.mockReturnValue(true);
    verifyBackupCodeMock.mockResolvedValue(-1);
    getTenantMock.mockReturnValue({ id: 'tenant-1', name: 'Tenant One' });
  });

  it('redirects to login when the pending MFA token is missing', async () => {
    const env = baseEnv();
    createDbMockObject([[]]);

    const res = await requestLogin(
      '/login/mfa',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: 'missing-token', code: '123456' }),
      },
      {},
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/login?error=Session%20expired');
    expect(createDbMock).not.toHaveBeenCalled();
    expect(sessionCreateMock).not.toHaveBeenCalled();
  });

  it('returns to the MFA form when a TOTP code is invalid', async () => {
    const env = baseEnv();
    env.SESSIONS._store.set('mfa:pending-token', JSON.stringify({
      userId: 'user-1',
      next: '/dashboard',
    }));
    createDbMockObject([[{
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
      passwordHash: 'stored-password',
      totpSecret: 'enc-secret',
      mfaEnabled: 1,
      mfaBackupCodes: JSON.stringify(['hash-a']),
    }]]);
    verifyTotpMock.mockReturnValueOnce(false);

    const res = await requestLogin(
      '/login/mfa',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: 'pending-token', code: '123456' }),
      },
      {},
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/login/mfa?token=pending-token&error=Invalid%20or%20expired%20code');
    expect(env.SESSIONS.delete).not.toHaveBeenCalled();
    expect(sessionCreateMock).not.toHaveBeenCalled();
  });

  it('consumes a valid backup code and hands off the session', async () => {
    const env = baseEnv();
    env.SESSIONS._store.set('mfa:pending-token', JSON.stringify({
      userId: 'user-1',
      next: '/dashboard',
    }));
    const { db, updateSetMock } = createDbMockObject([[{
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
      passwordHash: 'stored-password',
      totpSecret: 'enc-secret',
      mfaEnabled: 1,
      mfaBackupCodes: JSON.stringify(['hash-a', 'hash-b']),
    }]]);
    verifyTotpMock.mockReturnValueOnce(false);
    verifyBackupCodeMock.mockImplementationOnce(async (_code, codes) => {
      expect(codes).toEqual(['hash-a', 'hash-b']);
      return 0;
    });

    const res = await requestLogin(
      '/login/mfa',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: 'pending-token', code: 'ABCD1234' }),
      },
      {},
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/dashboard');
    expect(updateSetMock).toHaveBeenCalledWith(expect.objectContaining({
      mfaBackupCodes: JSON.stringify(['hash-b']),
    }));
    expect(env.SESSIONS.delete).toHaveBeenCalledWith('mfa:pending-token');
    expect(sessionCreateMock).toHaveBeenCalledTimes(1);
    expect(res.headers.get('set-cookie') ?? '').toContain('session_id=sess-1');
    expect(res.headers.get('set-cookie') ?? '').toContain('token=jwt-1');
    expect(db.update).toHaveBeenCalledTimes(1);
  });

  it('rejects a consumed backup code without creating a session', async () => {
    const env = baseEnv();
    env.SESSIONS._store.set('mfa:pending-token', JSON.stringify({
      userId: 'user-1',
      next: '/dashboard',
    }));
    createDbMockObject([[{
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
      passwordHash: 'stored-password',
      totpSecret: 'enc-secret',
      mfaEnabled: 1,
      mfaBackupCodes: JSON.stringify(['hash-a']),
    }]]);
    verifyTotpMock.mockReturnValueOnce(false);
    verifyBackupCodeMock.mockResolvedValueOnce(-1);

    const res = await requestLogin(
      '/login/mfa',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: 'pending-token', code: 'ABCD1234' }),
      },
      {},
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/login/mfa?token=pending-token&error=Invalid%20or%20expired%20code');
    expect(env.SESSIONS.delete).not.toHaveBeenCalled();
    expect(sessionCreateMock).not.toHaveBeenCalled();
  });
});
