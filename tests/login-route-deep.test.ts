import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const createDbMock = vi.fn();
const sessionCreateMock = vi.fn();
const sessionDestroyAllMock = vi.fn();
const workspaceCreateMock = vi.fn();
const auditLogMock = vi.fn();
const emailSendMagicLinkMock = vi.fn();
const emailSendVerificationCodeMock = vi.fn();
const emailSendMock = vi.fn();
const emailVerificationIssueCodeMock = vi.fn();
const emailVerificationVerifyCodeMock = vi.fn();
const verifyPasswordMock = vi.fn();
const hashPasswordMock = vi.fn();
const checkPasswordStrengthMock = vi.fn();
const generateIdMock = vi.fn((length?: number) => {
  if (length === 64) return 'raw-magic-token';
  if (length === 32) return 'mfa-token';
  return 'generated-id';
});
const hashSecretMock = vi.fn(async (value: string) => `hash:${value}`);
const verifyTotpMock = vi.fn();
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
      sendVerificationCode: emailSendVerificationCodeMock,
      send: emailSendMock,
    };
  }),
}));

vi.mock('../src/services/email-verification', () => ({
  EmailVerificationService: vi.fn(function MockEmailVerificationService() {
    return {
      issueCode: emailVerificationIssueCodeMock,
      verifyCode: emailVerificationVerifyCodeMock,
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

describe('login route deep', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createDbMock.mockReset();
    sessionCreateMock.mockReset();
    sessionDestroyAllMock.mockReset();
    workspaceCreateMock.mockReset();
    auditLogMock.mockReset();
    emailSendMagicLinkMock.mockReset();
    emailSendVerificationCodeMock.mockReset();
    emailSendMock.mockReset();
    emailVerificationIssueCodeMock.mockReset();
    emailVerificationVerifyCodeMock.mockReset();
    verifyPasswordMock.mockReset();
    hashPasswordMock.mockReset();
    checkPasswordStrengthMock.mockReset();
    generateIdMock.mockClear();
    hashSecretMock.mockReset();
    verifyTotpMock.mockReset();
    decryptMock.mockReset();
    getTenantMock.mockReset();
    webhookTriggerMock.mockReset();

    sessionCreateMock.mockResolvedValue({ sessionId: 'sess-1', token: 'jwt-1' });
    sessionDestroyAllMock.mockResolvedValue(undefined);
    workspaceCreateMock.mockResolvedValue(undefined);
    auditLogMock.mockResolvedValue(undefined);
    emailSendMagicLinkMock.mockResolvedValue(true);
    emailSendVerificationCodeMock.mockResolvedValue(true);
    emailSendMock.mockResolvedValue(true);
    emailVerificationIssueCodeMock.mockResolvedValue({
      code: '654321',
      expiresIn: 900,
      next: '/dashboard',
    });
    emailVerificationVerifyCodeMock.mockResolvedValue({
      status: 'success',
      next: '/dashboard',
    });
    verifyPasswordMock.mockResolvedValue(true);
    hashPasswordMock.mockResolvedValue('hashed-password');
    checkPasswordStrengthMock.mockReturnValue({ valid: true });
    hashSecretMock.mockImplementation(async (value: string) => `hash:${value}`);
    verifyTotpMock.mockReturnValue(true);
    getTenantMock.mockReturnValue({ id: 'tenant-1', name: 'Tenant One' });
  });

  it('hashes login magic-link tokens before storing them for verification', async () => {
    const env = baseEnv();
    const { db, insertValuesMock } = createDbMockObject([[{ id: 'provider-1' }]]);

    const res = await requestLogin(
      '/login/magic',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          email: 'person@example.com',
          next: '/dashboard',
        }),
      },
      {},
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/login/magic?next=%2Fdashboard&sent=1');
    expect(db.insert).toHaveBeenCalledTimes(1);
    expect(insertValuesMock).toHaveBeenCalledWith(expect.objectContaining({
      email: 'person@example.com',
      token: 'hash:raw-magic-token',
      redirectTo: '/dashboard',
    }));
    expect(emailSendMagicLinkMock).toHaveBeenCalledWith(
      'tenant-1',
      'person@example.com',
      expect.stringContaining('raw-magic-token'),
      'Tenant One',
    );
  });

  it('lets registration continue when webhook delivery fails', async () => {
    const env = baseEnv();
    createDbMockObject([[]]);
    webhookTriggerMock.mockRejectedValueOnce(new Error('webhook down'));

    const res = await requestLogin(
      '/login?mode=register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          name: 'New User',
          email: 'new@example.com',
          password: 'StrongPassw0rd!',
          confirmPassword: 'StrongPassw0rd!',
        }),
      },
      {},
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(
      '/login/verify-email?email=new%40example.com&next=%2Fonboarding&sent=1',
    );
    expect(auditLogMock).toHaveBeenCalledWith(expect.objectContaining({
      action: 'register',
      userId: 'generated-id',
    }));
    expect(webhookTriggerMock).toHaveBeenCalledWith(
      'default',
      'user.created',
      expect.objectContaining({ userId: 'generated-id', email: 'new@example.com' }),
    );
    expect(emailVerificationIssueCodeMock).toHaveBeenCalledWith({
      userId: 'generated-id',
      email: 'new@example.com',
      next: '/onboarding',
    });
    expect(emailSendVerificationCodeMock).toHaveBeenCalledWith(
      'tenant-1',
      'new@example.com',
      '654321',
      'Tenant One',
    );
    expect(sessionCreateMock).not.toHaveBeenCalled();
  });

  it('increments lockout counters for unknown users and clears them after success', async () => {
    const env = baseEnv();
    const { db } = createDbMockObject([[]]);

    const unknownRes = await requestLogin(
      '/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          email: 'missing@example.com',
          password: 'wrong-password',
        }),
      },
      {},
      env,
    );

    expect(unknownRes.status).toBe(302);
    expect(unknownRes.headers.get('location')).toBe('/login?next=%2F&error=Invalid%20email%20or%20password');
    expect(env.SESSIONS.put).toHaveBeenCalledWith(
      'login_fail:missing@example.com',
      JSON.stringify({ count: 1 }),
      { expirationTtl: 900 },
    );

    createDbMockObject([[{
      id: 'user-1',
      tenantId: 'tenant-1',
      email: 'person@example.com',
      passwordHash: 'stored-password',
      emailVerified: 1,
      displayName: 'Existing User',
      avatarUrl: null,
      username: 'person',
      uid: 'user-1',
      role: 'user',
      tier: 'free',
      createdAt: 1,
      updatedAt: 1,
      mfaEnabled: 0,
    }]]);
    env.SESSIONS._store.set('login_fail:person@example.com', JSON.stringify({ count: 4 }));

    const successRes = await requestLogin(
      '/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          email: 'person@example.com',
          password: 'correct-password',
          next: 'https://evil.example/phish',
        }),
      },
      {},
      env,
    );

    expect(successRes.status).toBe(302);
    expect(successRes.headers.get('location')).toBe('/');
    expect(env.SESSIONS.delete).toHaveBeenCalledWith('login_fail:person@example.com');
    expect(sessionCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'user-1',
        email: 'person@example.com',
      }),
      undefined,
      undefined,
    );
  });

  it('stores MFA handoff state instead of issuing a session immediately', async () => {
    const env = baseEnv();
    createDbMockObject([[{
      id: 'user-1',
      tenantId: 'tenant-1',
      email: 'person@example.com',
      passwordHash: 'stored-password',
      emailVerified: 1,
      displayName: 'Existing User',
      avatarUrl: null,
      username: 'person',
      uid: 'user-1',
      role: 'user',
      tier: 'free',
      createdAt: 1,
      updatedAt: 1,
      mfaEnabled: 1,
    }]]);

    const res = await requestLogin(
      '/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          email: 'person@example.com',
          password: 'correct-password',
          next: 'https://evil.example/phish',
        }),
      },
      {},
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/login/mfa?token=mfa-token');
    expect(env.SESSIONS.put).toHaveBeenCalledWith(
      'mfa:mfa-token',
      JSON.stringify({
        userId: 'user-1',
        next: '/',
      }),
      { expirationTtl: 300 },
    );
    expect(sessionCreateMock).not.toHaveBeenCalled();
  });

  it('redirects successful password checks for unverified users into the email verification flow', async () => {
    const env = baseEnv();
    createDbMockObject([[{
      id: 'user-1',
      tenantId: 'tenant-1',
      email: 'person@example.com',
      passwordHash: 'stored-password',
      emailVerified: 0,
      displayName: 'Existing User',
      avatarUrl: null,
      username: 'person',
      uid: 'user-1',
      role: 'user',
      tier: 'free',
      createdAt: 1,
      updatedAt: 1,
      mfaEnabled: 0,
    }]]);
    env.SESSIONS._store.set('login_fail:person@example.com', JSON.stringify({ count: 2 }));

    const res = await requestLogin(
      '/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          email: 'person@example.com',
          password: 'correct-password',
          next: '/dashboard',
        }),
      },
      {},
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(
      '/login/verify-email?email=person%40example.com&next=%2Fdashboard&sent=1',
    );
    expect(env.SESSIONS.delete).toHaveBeenCalledWith('login_fail:person@example.com');
    expect(emailVerificationIssueCodeMock).toHaveBeenCalledWith({
      userId: 'user-1',
      email: 'person@example.com',
      next: '/dashboard',
    });
    expect(emailSendVerificationCodeMock).toHaveBeenCalledWith(
      'tenant-1',
      'person@example.com',
      '654321',
      'Tenant One',
    );
    expect(auditLogMock).not.toHaveBeenCalledWith(expect.objectContaining({ action: 'login' }));
    expect(sessionCreateMock).not.toHaveBeenCalled();
  });

  it('renders the email verification page with submit and resend actions', async () => {
    const env = baseEnv();
    createDbMockObject([[{
      id: 'user-1',
      tenantId: 'tenant-1',
      email: 'person@example.com',
      emailVerified: 0,
      displayName: 'Person',
      avatarUrl: null,
      username: 'person',
      uid: 'uid-1',
      role: 'user',
      tier: 'free',
      createdAt: 1,
      updatedAt: 1,
    }]]);

    const res = await requestLogin(
      '/login/verify-email?email=person%40example.com&next=%2Fdashboard&sent=1',
      { method: 'GET' },
      {},
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain('Verify Your Email');
    expect(body).toContain('name="code"');
    expect(body).toContain('action="/login/verify-email"');
    expect(body).toContain('action="/login/verify-email/resend"');
  });

  it('verifies the email code, marks the user verified, and creates a session', async () => {
    const env = baseEnv();
    const { updateSetMock } = createDbMockObject([[{
      id: 'user-1',
      tenantId: 'tenant-1',
      email: 'person@example.com',
      emailVerified: 0,
      displayName: 'Person',
      avatarUrl: null,
      username: 'person',
      uid: 'uid-1',
      role: 'user',
      tier: 'free',
      createdAt: 1,
      updatedAt: 1,
    }]]);
    emailVerificationVerifyCodeMock.mockResolvedValueOnce({
      status: 'success',
      next: '/dashboard',
    });

    const res = await requestLogin(
      '/login/verify-email',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          email: 'person@example.com',
          code: '123456',
          next: '/dashboard',
        }),
      },
      {},
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/dashboard');
    expect(emailVerificationVerifyCodeMock).toHaveBeenCalledWith('user-1', '123456');
    expect(updateSetMock).toHaveBeenCalledWith(expect.objectContaining({
      emailVerified: 1,
    }));
    expect(auditLogMock).toHaveBeenCalledWith(expect.objectContaining({
      action: 'verify_email',
      userId: 'user-1',
    }));
    expect(sessionCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'user-1',
        email: 'person@example.com',
        emailVerified: true,
      }),
      undefined,
      undefined,
    );
  });

  it('resends verification codes for unverified users', async () => {
    const env = baseEnv();
    createDbMockObject([[{
      id: 'user-1',
      tenantId: 'tenant-1',
      email: 'person@example.com',
      emailVerified: 0,
      displayName: 'Person',
      avatarUrl: null,
      username: 'person',
      uid: 'uid-1',
      role: 'user',
      tier: 'free',
      createdAt: 1,
      updatedAt: 1,
    }]]);

    const res = await requestLogin(
      '/login/verify-email/resend',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          email: 'person@example.com',
          next: '/dashboard',
        }),
      },
      {},
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(
      '/login/verify-email?email=person%40example.com&next=%2Fdashboard&resent=1',
    );
    expect(emailVerificationIssueCodeMock).toHaveBeenCalledWith({
      userId: 'user-1',
      email: 'person@example.com',
      next: '/dashboard',
    });
    expect(emailSendVerificationCodeMock).toHaveBeenCalledWith(
      'tenant-1',
      'person@example.com',
      '654321',
      'Tenant One',
    );
  });

  it('rejects weak reset passwords before touching the database', async () => {
    const env = baseEnv();
    const { db } = createDbMockObject();
    checkPasswordStrengthMock.mockReturnValueOnce({
      valid: false,
      message: 'Password must be at least 8 characters',
    });

    const res = await requestLogin(
      '/login/reset',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          token: 'reset-token',
          password: 'short',
          confirmPassword: 'short',
        }),
      },
      {},
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(
      '/login/reset?token=reset-token&error=Password%20must%20be%20at%20least%208%20characters',
    );
    expect(db.select).not.toHaveBeenCalled();
    expect(sessionDestroyAllMock).not.toHaveBeenCalled();
  });

  it('returns enumeration-safe errors for invalid reset tokens', async () => {
    const env = baseEnv();
    const { db } = createDbMockObject([[]]);

    const res = await requestLogin(
      '/login/reset',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          token: 'reset-token',
          password: 'StrongPassw0rd!',
          confirmPassword: 'StrongPassw0rd!',
        }),
      },
      {},
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/login/forgot?error=invalid');
    expect(db.update).not.toHaveBeenCalled();
    expect(sessionDestroyAllMock).not.toHaveBeenCalled();
  });
});
