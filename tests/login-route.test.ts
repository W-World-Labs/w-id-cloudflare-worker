import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const createDbMock = vi.fn();
const sessionCreateMock = vi.fn();
const sessionDestroyAllMock = vi.fn();
const workspaceCreateMock = vi.fn();
const auditLogMock = vi.fn();
const emailSendMagicLinkMock = vi.fn();
const emailSendVerificationCodeMock = vi.fn();
const emailSendPasswordResetMock = vi.fn();
const emailSendMock = vi.fn();
const emailVerificationIssueCodeMock = vi.fn();
const emailVerificationVerifyCodeMock = vi.fn();
const verifyPasswordMock = vi.fn();
const hashPasswordMock = vi.fn();
const checkPasswordStrengthMock = vi.fn();
const generateIdMock = vi.fn(() => 'generated-id');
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
      sendPasswordReset: emailSendPasswordResetMock,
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

describe('login route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createDbMock.mockReset();
    sessionCreateMock.mockReset();
    sessionDestroyAllMock.mockReset();
    workspaceCreateMock.mockReset();
    auditLogMock.mockReset();
    emailSendMagicLinkMock.mockReset();
    emailSendVerificationCodeMock.mockReset();
    emailSendPasswordResetMock.mockReset();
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

    sessionCreateMock.mockResolvedValue({
      sessionId: 'sess-1',
      token: 'jwt-1',
    });
    sessionDestroyAllMock.mockResolvedValue(undefined);
    workspaceCreateMock.mockResolvedValue(undefined);
    auditLogMock.mockResolvedValue(undefined);
    emailSendMagicLinkMock.mockResolvedValue(true);
    emailSendVerificationCodeMock.mockResolvedValue(true);
    emailSendPasswordResetMock.mockResolvedValue(true);
    emailSendMock.mockResolvedValue(true);
    emailVerificationIssueCodeMock.mockResolvedValue({
      code: '654321',
      expiresIn: 900,
      next: '/onboarding',
    });
    emailVerificationVerifyCodeMock.mockResolvedValue({
      status: 'success',
      next: '/onboarding',
    });
    verifyPasswordMock.mockResolvedValue(true);
    hashPasswordMock.mockResolvedValue('hashed-password');
    checkPasswordStrengthMock.mockReturnValue({ valid: true });
    hashSecretMock.mockImplementation(async (value: string) => `hash:${value}`);
    verifyTotpMock.mockReturnValue(true);
    getTenantMock.mockReturnValue({ id: 'tenant-1', name: 'Tenant One' });
  });

  it('redirects malformed register submissions back to the register form', async () => {
    const env = baseEnv();
    const { db } = createDbMockObject([]);

    const res = await requestLogin(
      '/login?mode=register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          name: 'New User',
          password: 'strong-password-123',
          confirmPassword: 'strong-password-123',
        }),
      },
      {},
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(
      '/login?mode=register&next=%2F&error=Valid%20email%20required',
    );
    expect(db.select).not.toHaveBeenCalled();
    expect(sessionCreateMock).not.toHaveBeenCalled();
  });

  it('rejects duplicate register emails without creating a session', async () => {
    const env = baseEnv();
    const { db } = createDbMockObject([[{
      id: 'existing-user',
      email: 'already@example.com',
    }]]);

    const res = await requestLogin(
      '/login?mode=register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          name: 'New User',
          email: 'already@example.com',
          password: 'strong-password-123',
          confirmPassword: 'strong-password-123',
        }),
      },
      {},
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('Email%20already%20registered');
    expect(db.insert).not.toHaveBeenCalled();
    expect(sessionCreateMock).not.toHaveBeenCalled();
  });

  it('creates an unverified account, sends a verification code, and redirects to verify-email', async () => {
    const env = baseEnv();
    const { db, insertValuesMock } = createDbMockObject([[]]);

    const res = await requestLogin(
      '/login?mode=register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          name: 'New User',
          email: 'new@example.com',
          password: 'strong-password-123',
          confirmPassword: 'strong-password-123',
        }),
      },
      {},
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(
      '/login/verify-email?email=new%40example.com&next=%2Fonboarding&sent=1',
    );
    expect(insertValuesMock).toHaveBeenCalledWith(expect.objectContaining({
      email: 'new@example.com',
      emailVerified: 0,
      passwordHash: 'hashed-password',
      displayName: 'New User',
    }));
    expect(workspaceCreateMock).toHaveBeenCalledWith('generated-id', 'new');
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
    expect(auditLogMock).toHaveBeenCalledWith(expect.objectContaining({
      action: 'register',
      userId: 'generated-id',
    }));
    expect(webhookTriggerMock).toHaveBeenCalledWith(
      'default',
      'user.created',
      expect.objectContaining({
        userId: 'generated-id',
        email: 'new@example.com',
      }),
    );
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(db.select).toHaveBeenCalledTimes(1);
  });

  it('increments the lockout counter after a bad password', async () => {
    const env = baseEnv();
    const { db } = createDbMockObject([[{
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
    verifyPasswordMock.mockResolvedValue(false);

    const res = await requestLogin(
      '/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          email: 'person@example.com',
          password: 'wrong-password',
        }),
      },
      {},
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('Invalid%20email%20or%20password');
    expect(env.SESSIONS.put).toHaveBeenCalledWith(
      'login_fail:person@example.com',
      JSON.stringify({ count: 1 }),
      { expirationTtl: 900 },
    );
    expect(sessionCreateMock).not.toHaveBeenCalled();
    expect(db.select).toHaveBeenCalledTimes(1);
  });

  it('sends successful password logins with MFA to the MFA challenge page', async () => {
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
    verifyPasswordMock.mockResolvedValue(true);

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
    expect(res.headers.get('location')).toBe('/login/mfa?token=generated-id');
    expect(env.SESSIONS.put).toHaveBeenCalledWith(
      'mfa:generated-id',
      JSON.stringify({
        userId: 'user-1',
        next: '/',
      }),
      { expirationTtl: 300 },
    );
    expect(sessionCreateMock).not.toHaveBeenCalled();
  });

  it('returns success for forgotten-password requests without leaking account existence', async () => {
    const env = baseEnv();
    const { db } = createDbMockObject([[]]);

    const res = await requestLogin(
      '/login/forgot',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          email: 'not-an-email',
        }),
      },
      {},
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/login/forgot?success=1');
    expect(db.select).not.toHaveBeenCalled();
    expect(emailSendMock).not.toHaveBeenCalled();
  });

  it('creates a password reset token and sends a reset email', async () => {
    const env = baseEnv();
    const { db } = createDbMockObject([[{
      id: 'user-1',
      tenantId: 'tenant-1',
      email: 'person@example.com',
    }]]);

    const res = await requestLogin(
      '/login/forgot',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          email: 'person@example.com',
        }),
      },
      {},
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/login/forgot?success=1');
    expect(db.insert).toHaveBeenCalledTimes(1);
    expect(emailSendPasswordResetMock).toHaveBeenCalledWith(
      'tenant-1',
      'person@example.com',
      expect.stringContaining('generated-id'),
      'Tenant One',
    );
    expect(hashSecretMock).toHaveBeenCalledWith('generated-id');
  });

  it('rejects expired password reset tokens', async () => {
    const env = baseEnv();
    const { db } = createDbMockObject([[{
      id: 'token-1',
      userId: 'user-1',
      tokenHash: 'hash:reset-token',
      expiresAt: Math.floor(Date.now() / 1000) - 10,
      used: 0,
    }]]);

    const res = await requestLogin(
      '/login/reset',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          token: 'reset-token',
          password: 'new-password-123',
          confirmPassword: 'new-password-123',
        }),
      },
      {},
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('/login/reset?token=reset-token&error=');
    expect(sessionDestroyAllMock).not.toHaveBeenCalled();
    expect(db.update).not.toHaveBeenCalled();
  });

  it('resets the password, destroys sessions, and confirms success', async () => {
    const env = baseEnv();
    const { db } = createDbMockObject([
      [{
        id: 'token-1',
        userId: 'user-1',
        tokenHash: 'hash:reset-token',
        expiresAt: Math.floor(Date.now() / 1000) + 600,
        used: 0,
      }],
      [{
        id: 'user-1',
        tenantId: 'tenant-1',
      }],
    ]);

    const res = await requestLogin(
      '/login/reset',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          token: 'reset-token',
          password: 'new-password-123',
          confirmPassword: 'new-password-123',
        }),
      },
      {},
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/login/reset?success=1');
    expect(hashPasswordMock).toHaveBeenCalledWith('new-password-123');
    expect(sessionDestroyAllMock).toHaveBeenCalledWith('user-1');
    expect(auditLogMock).toHaveBeenCalledWith(expect.objectContaining({
      action: 'password_change',
      userId: 'user-1',
    }));
    expect(webhookTriggerMock).toHaveBeenCalledWith(
      'tenant-1',
      'password.changed',
      expect.objectContaining({ userId: 'user-1', method: 'reset_email' }),
    );
    expect(db.update).toHaveBeenCalledTimes(2);
  });
});
