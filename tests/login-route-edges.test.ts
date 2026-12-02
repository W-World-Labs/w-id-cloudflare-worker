import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const createDbMock = vi.fn();
const sessionCreateMock = vi.fn();
const sessionDestroyAllMock = vi.fn();
const workspaceCreateMock = vi.fn();
const auditLogMock = vi.fn();
const emailSendMagicLinkMock = vi.fn();
const emailSendPasswordResetMock = vi.fn();
const emailSendMock = vi.fn();
const verifyPasswordMock = vi.fn();
const hashPasswordMock = vi.fn();
const checkPasswordStrengthMock = vi.fn();
const generateIdMock = vi.fn((length?: number) => {
  if (length === 64) return 'raw-reset-token';
  if (length === 32) return 'mfa-token';
  return 'generated-id';
});
const hashSecretMock = vi.fn(async (value: string) => `hash:${value}`);
const verifyTotpMock = vi.fn();
const decryptMock = vi.fn(async (value: string) => value);
const getTenantMock = vi.fn(() => ({ id: 'tenant-1', name: 'Tenant One' }));
const webhookTriggerMock = vi.fn();
let lastDb: any;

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
      sendPasswordReset: emailSendPasswordResetMock,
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
  lastDb = db;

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

function baseEnv() {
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
  };
}

async function requestLogin(
  path: string,
  init?: RequestInit,
  selectRows: unknown[][] = [[]],
  env = baseEnv(),
) {
  const { login } = await import('../src/routes/login');
  const app = new Hono<{ Bindings: any }>();
  app.route('/login', login);
  createDbMockObject(selectRows);
  return app.request(path, init, env as any);
}

describe('login route edge coverage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionCreateMock.mockReset();
    sessionDestroyAllMock.mockReset();
    workspaceCreateMock.mockReset();
    auditLogMock.mockReset();
    emailSendMagicLinkMock.mockReset();
    emailSendPasswordResetMock.mockReset();
    emailSendMock.mockReset();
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
    emailSendMock.mockResolvedValue(true);
    verifyPasswordMock.mockResolvedValue(true);
    hashPasswordMock.mockResolvedValue('hashed-password');
    checkPasswordStrengthMock.mockReturnValue({ valid: true });
    hashSecretMock.mockImplementation(async (value: string) => `hash:${value}`);
    verifyTotpMock.mockReturnValue(true);
    getTenantMock.mockReturnValue({ id: 'tenant-1', name: 'Tenant One' });
  });

  it('redirects malformed forgot-password submissions without touching the database', async () => {
    const env = baseEnv();

    const res = await requestLogin(
      '/login/forgot',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          email: 'not-an-email',
        }),
      },
      [[]],
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/login/forgot?success=1');
    expect(lastDb.select).not.toHaveBeenCalled();
    expect(emailSendMock).not.toHaveBeenCalled();
  });

  it('creates a password reset token and sends the reset email for a valid forgot-password request', async () => {
    const env = baseEnv();

    const res = await requestLogin(
      '/login/forgot',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          email: 'person@example.com',
        }),
      },
      [[{
        id: 'user-1',
        tenantId: 'tenant-1',
        email: 'person@example.com',
      }]],
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/login/forgot?success=1');
    expect(emailSendPasswordResetMock).toHaveBeenCalledWith(
      'tenant-1',
      'person@example.com',
      expect.stringContaining('/login/reset?token=raw-reset-token'),
      'Tenant One',
    );
    expect(hashSecretMock).toHaveBeenCalledWith('raw-reset-token');
  });

  it('redirects mismatched reset-password submissions back to the reset form', async () => {
    const env = baseEnv();

    const res = await requestLogin(
      '/login/reset',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          token: 'reset-token',
          password: 'new-password-123',
          confirmPassword: 'different-password',
        }),
      },
      [[]],
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(
      '/login/reset?token=reset-token&error=Passwords%20do%20not%20match',
    );
  });

  it('redirects reset-password visits without a token back to the forgot form', async () => {
    const res = await requestLogin(
      '/login/reset',
      { method: 'GET' },
      [[]],
      baseEnv(),
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/login/forgot');
  });

  it('redirects unauthenticated MFA visits back to the login page', async () => {
    const res = await requestLogin(
      '/login/mfa',
      { method: 'GET' },
      [[]],
      baseEnv(),
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/login');
  });

  it('returns session-expired for MFA submissions without a pending challenge', async () => {
    const env = baseEnv();

    const res = await requestLogin(
      '/login/mfa',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          token: 'missing-token',
          code: '123456',
        }),
      },
      [[]],
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/login?error=Session%20expired');
  });

  it('rejects MFA codes with the wrong format before decrypting the secret', async () => {
    const env = baseEnv();
    env.SESSIONS._store.set('mfa:mfa-token', JSON.stringify({
      userId: 'user-1',
      next: '/dashboard',
    }));

    const res = await requestLogin(
      '/login/mfa',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          token: 'mfa-token',
          code: '12ab',
        }),
      },
      [[{
        id: 'user-1',
        tenantId: 'tenant-1',
        email: 'person@example.com',
        emailVerified: 1,
        displayName: 'Person',
        avatarUrl: null,
        username: 'person',
        uid: 'uid-1',
        role: 'user',
        tier: 'free',
        createdAt: 1,
        updatedAt: 1,
        totpSecret: 'encrypted-totp',
      }]],
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(
      '/login/mfa?token=mfa-token&error=Invalid%20code%20format',
    );
    expect(decryptMock).not.toHaveBeenCalled();
    expect(verifyTotpMock).not.toHaveBeenCalled();
  });

  it('creates a session and redirects to the stored MFA next URL on success', async () => {
    const env = baseEnv();
    env.SESSIONS._store.set('mfa:mfa-token', JSON.stringify({
      userId: 'user-1',
      next: '/dashboard',
    }));

    const res = await requestLogin(
      '/login/mfa',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          token: 'mfa-token',
          code: '123456',
        }),
      },
      [[{
        id: 'user-1',
        tenantId: 'tenant-1',
        email: 'person@example.com',
        emailVerified: 1,
        displayName: 'Person',
        avatarUrl: null,
        username: 'person',
        uid: 'uid-1',
        role: 'user',
        tier: 'free',
        createdAt: 1,
        updatedAt: 1,
        totpSecret: 'encrypted-totp',
      }]],
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/dashboard');
    expect(sessionCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'user-1',
        email: 'person@example.com',
      }),
      undefined,
      undefined,
    );
    expect(env.SESSIONS.delete).toHaveBeenCalledWith('mfa:mfa-token');
  });

  it('locks password login after the fifth recorded failure', async () => {
    const env = baseEnv();
    env.SESSIONS._store.set('login_fail:person@example.com', JSON.stringify({ count: 5 }));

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
      [[]],
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(
      '/login?next=%2F&error=Account%20temporarily%20locked.%20Please%20try%20again%20in%2015%20minutes.',
    );
    expect(verifyPasswordMock).not.toHaveBeenCalled();
  });
});
