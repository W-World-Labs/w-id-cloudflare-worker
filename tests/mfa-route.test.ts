import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const createDbMock = vi.fn();
const sessionServiceValidateMock = vi.fn();
const sessionServiceCreateMock = vi.fn();
const generateTotpSecretMock = vi.fn();
const generateTotpUriMock = vi.fn();
const verifyTotpMock = vi.fn();
const generateBackupCodesMock = vi.fn();
const hashBackupCodesMock = vi.fn();
const verifyBackupCodeMock = vi.fn();
const encryptMock = vi.fn();
const decryptMock = vi.fn();
const generateIdMock = vi.fn();
const verifyPasswordMock = vi.fn();

vi.mock('../src/db/client', () => ({
  createDb: createDbMock,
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

vi.mock('../src/services/totp', () => ({
  generateTotpSecret: generateTotpSecretMock,
  generateTotpUri: generateTotpUriMock,
  verifyTotp: verifyTotpMock,
  generateBackupCodes: generateBackupCodesMock,
  hashBackupCodes: hashBackupCodesMock,
  verifyBackupCode: verifyBackupCodeMock,
}));

vi.mock('../src/services/crypto', () => ({
  encrypt: encryptMock,
  decrypt: decryptMock,
  generateId: generateIdMock,
}));

vi.mock('../src/services/password', () => ({
  verifyPassword: verifyPasswordMock,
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

function createDbMockObject(selectRows: unknown[][] = [[]]) {
  const updateSetMock = vi.fn(() => ({
    where: vi.fn().mockResolvedValue(undefined),
  }));

  const makeSelectChain = (result: unknown[]) => {
    const chain: any = {
      from: vi.fn(() => chain),
      where: vi.fn(() => chain),
      limit: vi.fn(async () => result),
    };

    return chain;
  };

  const db = {
    select: vi.fn(() => makeSelectChain(selectRows.shift() ?? [])),
    update: vi.fn(() => ({
      set: updateSetMock,
    })),
  };

  createDbMock.mockReturnValue(db as never);

  return { db, updateSetMock };
}

function baseEnv() {
  return {
    DB: {} as never,
    SESSIONS: createMockKv(),
    JWT_SECRET: 'jwt-secret',
    ENCRYPTION_KEY: 'enc-key',
    BASE_URL: 'https://id.example.com',
  };
}

async function requestMfa(
  path: string,
  init?: RequestInit,
  selectRows: unknown[][] = [[]],
  env = baseEnv(),
) {
  const { mfa } = await import('../src/routes/mfa');
  const app = new Hono<{ Bindings: any }>();
  app.route('/mfa', mfa);
  createDbMockObject(selectRows);
  return app.request(path, init, env as any);
}

function makeUserRow(overrides: Record<string, unknown> = {}) {
  return {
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
    createdAt: 1710000000,
    updatedAt: 1710000000,
    passwordHash: null,
    mfaEnabled: 0,
    totpSecret: null,
    mfaBackupCodes: null,
    ...overrides,
  };
}

describe('mfa route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createDbMock.mockReset();
    sessionServiceValidateMock.mockReset();
    sessionServiceCreateMock.mockReset();
    generateTotpSecretMock.mockReset();
    generateTotpUriMock.mockReset();
    verifyTotpMock.mockReset();
    generateBackupCodesMock.mockReset();
    hashBackupCodesMock.mockReset();
    verifyBackupCodeMock.mockReset();
    encryptMock.mockReset();
    decryptMock.mockReset();
    generateIdMock.mockReset();
    verifyPasswordMock.mockReset();

    sessionServiceValidateMock.mockResolvedValue(null);
    sessionServiceCreateMock.mockResolvedValue({ sessionId: 'sess-1' });
    generateTotpSecretMock.mockReturnValue('totp-secret');
    generateTotpUriMock.mockReturnValue('otpauth://totp/test');
    verifyTotpMock.mockResolvedValue(true);
    generateBackupCodesMock.mockReturnValue([
      'ABCD1234',
      'EFGH5678',
      'IJKL9012',
      'MNOP3456',
      'QRST7890',
      'UVWX2468',
      'YZAB1357',
      'CDEF4680',
      'GHIJ0246',
      'KLMN5791',
    ]);
    hashBackupCodesMock.mockResolvedValue([
      'hash-1',
      'hash-2',
      'hash-3',
      'hash-4',
      'hash-5',
      'hash-6',
      'hash-7',
      'hash-8',
      'hash-9',
      'hash-10',
    ]);
    verifyBackupCodeMock.mockResolvedValue(-1);
    encryptMock.mockImplementation(async (value: string) => `enc:${value}`);
    decryptMock.mockImplementation(async (value: string) => value);
    generateIdMock.mockReturnValue('setup-token-1');
    verifyPasswordMock.mockResolvedValue(true);
  });

  it('redirects to login when /setup has no session cookie', async () => {
    const res = await requestMfa('/mfa/setup');

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/login?next=/mfa/setup');
    expect(createDbMock).not.toHaveBeenCalled();
    expect(sessionServiceValidateMock).not.toHaveBeenCalled();
  });

  it('redirects to login when /setup session validation fails', async () => {
    const env = baseEnv();
    const res = await requestMfa(
      '/mfa/setup',
      { headers: { cookie: 'session_id=session-1' } },
      [[]],
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/login?next=/mfa/setup');
    expect(sessionServiceValidateMock).toHaveBeenCalledWith('session-1');
    expect(createDbMock().select).not.toHaveBeenCalled();
  });

  it('renders setup and stores a secret when the user can enroll MFA', async () => {
    const env = baseEnv();
    sessionServiceValidateMock.mockResolvedValue({ userId: 'user-1' });

    const res = await requestMfa(
      '/mfa/setup',
      { headers: { cookie: 'session_id=session-1' } },
      [[makeUserRow({ mfaEnabled: 0 })]],
      env,
    );

    expect(res.status).toBe(200);
    expect(await res.text()).toContain('Setup 2FA');
    expect(generateTotpSecretMock).toHaveBeenCalledTimes(1);
    expect(generateTotpUriMock).toHaveBeenCalledWith('totp-secret', 'person@example.com');
    expect(env.SESSIONS.put).toHaveBeenCalledWith(
      'mfa_setup:setup-token-1',
      'totp-secret',
      { expirationTtl: 600 },
    );
    expect(res.headers.get('set-cookie') ?? '').toContain('mfa_setup_token=setup-token-1');
  });

  it('redirects setup submissions with no setup token back to /mfa/setup', async () => {
    const env = baseEnv();
    sessionServiceValidateMock.mockResolvedValue({ userId: 'user-1' });

    const res = await requestMfa(
      '/mfa/verify-setup',
      {
        method: 'POST',
        headers: {
          cookie: 'session_id=session-1',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ code: '123456' }),
      },
      [[makeUserRow()]],
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/mfa/setup?error=expired');
    expect(verifyTotpMock).not.toHaveBeenCalled();
  });

  it('shows an invalid code message when setup verification fails', async () => {
    const env = baseEnv();
    env.SESSIONS._store.set('mfa_setup:setup-token-1', 'totp-secret');
    sessionServiceValidateMock.mockResolvedValue({ userId: 'user-1' });
    verifyTotpMock.mockResolvedValue(false);

    const res = await requestMfa(
      '/mfa/verify-setup',
      {
        method: 'POST',
        headers: {
          cookie: 'session_id=session-1; mfa_setup_token=setup-token-1',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ code: '123456' }),
      },
      [[makeUserRow()]],
      env,
    );

    expect(res.status).toBe(200);
    expect(await res.text()).toContain('Invalid code. Please try again.');
    expect(env.SESSIONS.delete).not.toHaveBeenCalled();
    expect(createDbMock().update).not.toHaveBeenCalled();
  });

  it('treats a missing setup code like an invalid code', async () => {
    const env = baseEnv();
    env.SESSIONS._store.set('mfa_setup:setup-token-1', 'totp-secret');
    sessionServiceValidateMock.mockResolvedValue({ userId: 'user-1' });
    verifyTotpMock.mockResolvedValue(false);

    const res = await requestMfa(
      '/mfa/verify-setup',
      {
        method: 'POST',
        headers: {
          cookie: 'session_id=session-1; mfa_setup_token=setup-token-1',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams(),
      },
      [[makeUserRow()]],
      env,
    );

    expect(res.status).toBe(200);
    expect(await res.text()).toContain('Invalid code. Please try again.');
  });

  it('enables MFA and returns backup codes after a valid setup code', async () => {
    const env = baseEnv();
    env.SESSIONS._store.set('mfa_setup:setup-token-1', 'totp-secret');
    sessionServiceValidateMock.mockResolvedValue({ userId: 'user-1' });

    const res = await requestMfa(
      '/mfa/verify-setup',
      {
        method: 'POST',
        headers: {
          cookie: 'session_id=session-1; mfa_setup_token=setup-token-1',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ code: '123456' }),
      },
      [[makeUserRow()]],
      env,
    );

    expect(res.status).toBe(200);
    expect(await res.text()).toContain('2FA Enabled!');
    expect(encryptMock).toHaveBeenCalledWith('totp-secret', 'enc-key');
    expect(hashBackupCodesMock).toHaveBeenCalledWith(generateBackupCodesMock.mock.results[0].value);
    expect(env.SESSIONS.delete).toHaveBeenCalledWith('mfa_setup:setup-token-1');
    expect(res.headers.get('set-cookie') ?? '').toContain('mfa_setup_token=;');
  });

  it('redirects to login when /challenge has no pending session cookie', async () => {
    const res = await requestMfa('/mfa/challenge');

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/login');
  });

  it('renders the challenge page when a pending session cookie exists', async () => {
    const env = baseEnv();

    const res = await requestMfa(
      '/mfa/challenge?error=invalid',
      { headers: { cookie: 'mfa_pending_session=pending-token-1' } },
      [[]],
      env,
    );

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Two-Factor Authentication');
    expect(html).toContain('Invalid code. Please try again.');
    expect(html).toContain('action="/mfa/verify"');
  });

  it('redirects /mfa/verify to login when the pending token is missing from KV', async () => {
    const env = baseEnv();

    const res = await requestMfa(
      '/mfa/verify',
      {
        method: 'POST',
        headers: {
          cookie: 'mfa_pending_session=pending-token-1',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ code: '123456' }),
      },
      [[]],
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/login');
    expect(env.SESSIONS.get).toHaveBeenCalledWith('mfa_pending:pending-token-1');
  });

  it('keeps the pending session when /mfa/verify receives an invalid TOTP code', async () => {
    const env = baseEnv();
    env.SESSIONS._store.set('mfa_pending:pending-token-1', JSON.stringify({
      userId: 'user-1',
      next: '/profile?tab=security',
    }));
    sessionServiceValidateMock.mockResolvedValue({ userId: 'user-1' });
    verifyTotpMock.mockResolvedValue(false);

    const res = await requestMfa(
      '/mfa/verify',
      {
        method: 'POST',
        headers: {
          cookie: 'mfa_pending_session=pending-token-1',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ code: '123456' }),
      },
      [[makeUserRow({ totpSecret: 'enc-secret' })]],
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/mfa/challenge?error=invalid');
    expect(env.SESSIONS.delete).not.toHaveBeenCalled();
    expect(sessionServiceCreateMock).not.toHaveBeenCalled();
  });

  it('treats a missing login code like an invalid login attempt', async () => {
    const env = baseEnv();
    env.SESSIONS._store.set('mfa_pending:pending-token-1', JSON.stringify({
      userId: 'user-1',
      next: '/profile?tab=security',
    }));
    sessionServiceValidateMock.mockResolvedValue({ userId: 'user-1' });
    verifyTotpMock.mockResolvedValue(false);

    const res = await requestMfa(
      '/mfa/verify',
      {
        method: 'POST',
        headers: {
          cookie: 'mfa_pending_session=pending-token-1',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams(),
      },
      [[makeUserRow({ totpSecret: 'enc-secret' })]],
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/mfa/challenge?error=invalid');
  });

  it('creates a session and clears pending state after a valid /mfa/verify submission', async () => {
    const env = baseEnv();
    env.SESSIONS._store.set('mfa_pending:pending-token-1', JSON.stringify({
      userId: 'user-1',
      next: '/profile?tab=security',
    }));
    sessionServiceValidateMock.mockResolvedValue({ userId: 'user-1' });
    sessionServiceCreateMock.mockResolvedValue({ sessionId: 'sess-123' });

    const res = await requestMfa(
      '/mfa/verify',
      {
        method: 'POST',
        headers: {
          cookie: 'mfa_pending_session=pending-token-1',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ code: '123456' }),
      },
      [[makeUserRow({ totpSecret: 'enc-secret' })]],
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/profile?tab=security');
    expect(env.SESSIONS.delete).toHaveBeenCalledWith('mfa_pending:pending-token-1');
    expect(sessionServiceCreateMock).toHaveBeenCalledTimes(1);
    expect(res.headers.get('set-cookie') ?? '').toContain('mfa_pending_session=;');
    expect(res.headers.get('set-cookie') ?? '').toContain('session_id=sess-123');
  });

  it('redirects backup-code verification to login when the token is missing', async () => {
    const env = baseEnv();

    const res = await requestMfa(
      '/mfa/verify-backup',
      {
        method: 'POST',
        headers: {
          cookie: 'mfa_pending_session=pending-token-1',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ code: 'ABCD1234' }),
      },
      [[]],
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/login');
  });

  it('keeps the backup session on an invalid backup code', async () => {
    const env = baseEnv();
    env.SESSIONS._store.set('mfa_pending:pending-token-1', JSON.stringify({
      userId: 'user-1',
      next: '/workspace',
    }));
    sessionServiceValidateMock.mockResolvedValue({ userId: 'user-1' });
    verifyBackupCodeMock.mockResolvedValue(-1);

    const res = await requestMfa(
      '/mfa/verify-backup',
      {
        method: 'POST',
        headers: {
          cookie: 'mfa_pending_session=pending-token-1',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ code: 'ABCD1234' }),
      },
      [[makeUserRow({ mfaBackupCodes: JSON.stringify(['hash-1']) })]],
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/mfa/backup?error=invalid');
    expect(env.SESSIONS.delete).not.toHaveBeenCalled();
    expect(createDbMock().update).not.toHaveBeenCalled();
  });

  it('treats a missing backup code like an invalid backup attempt', async () => {
    const env = baseEnv();
    env.SESSIONS._store.set('mfa_pending:pending-token-1', JSON.stringify({
      userId: 'user-1',
      next: '/workspace',
    }));
    sessionServiceValidateMock.mockResolvedValue({ userId: 'user-1' });

    const res = await requestMfa(
      '/mfa/verify-backup',
      {
        method: 'POST',
        headers: {
          cookie: 'mfa_pending_session=pending-token-1',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams(),
      },
      [[makeUserRow({ mfaBackupCodes: JSON.stringify(['hash-1']) })]],
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/mfa/backup?error=invalid');
  });

  it('consumes a backup code, clears pending state, and creates a session', async () => {
    const env = baseEnv();
    env.SESSIONS._store.set('mfa_pending:pending-token-1', JSON.stringify({
      userId: 'user-1',
      next: '/workspace',
    }));
    sessionServiceValidateMock.mockResolvedValue({ userId: 'user-1' });
    verifyBackupCodeMock.mockResolvedValue(0);
    sessionServiceCreateMock.mockResolvedValue({ sessionId: 'sess-456' });

    const res = await requestMfa(
      '/mfa/verify-backup',
      {
        method: 'POST',
        headers: {
          cookie: 'mfa_pending_session=pending-token-1',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ code: 'ABCD1234' }),
      },
      [[makeUserRow({ mfaBackupCodes: JSON.stringify(['hash-1', 'hash-2']) })]],
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/workspace');
    expect(createDbMock().update).toHaveBeenCalledTimes(1);
    expect(env.SESSIONS.delete).toHaveBeenCalledWith('mfa_pending:pending-token-1');
    expect(sessionServiceCreateMock).toHaveBeenCalledTimes(1);
    expect(res.headers.get('set-cookie') ?? '').toContain('session_id=sess-456');
  });

  it('requires the current password before disabling MFA when a password hash exists', async () => {
    const env = baseEnv();
    sessionServiceValidateMock.mockResolvedValue({ userId: 'user-1' });

    const res = await requestMfa(
      '/mfa/disable',
      {
        method: 'POST',
        headers: {
          cookie: 'session_id=session-1',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ code: '123456' }),
      },
      [[makeUserRow({ passwordHash: 'hash-1', totpSecret: 'enc-secret', mfaEnabled: 1 })]],
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/profile?error=password_required');
    expect(verifyPasswordMock).not.toHaveBeenCalled();
  });

  it('rejects MFA disable attempts with an invalid password', async () => {
    const env = baseEnv();
    sessionServiceValidateMock.mockResolvedValue({ userId: 'user-1' });
    verifyPasswordMock.mockResolvedValue(false);

    const res = await requestMfa(
      '/mfa/disable',
      {
        method: 'POST',
        headers: {
          cookie: 'session_id=session-1',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ code: '123456', password: 'wrong-password' }),
      },
      [[makeUserRow({ passwordHash: 'hash-1', totpSecret: 'enc-secret', mfaEnabled: 1 })]],
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/profile?error=invalid_password');
  });

  it('treats a missing disable code like an invalid code', async () => {
    const env = baseEnv();
    sessionServiceValidateMock.mockResolvedValue({ userId: 'user-1' });
    verifyPasswordMock.mockResolvedValue(true);
    verifyTotpMock.mockResolvedValue(false);

    const res = await requestMfa(
      '/mfa/disable',
      {
        method: 'POST',
        headers: {
          cookie: 'session_id=session-1',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ password: 'correct-password' }),
      },
      [[makeUserRow({ passwordHash: 'hash-1', totpSecret: 'enc-secret', mfaEnabled: 1 })]],
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/profile?error=invalid_code');
  });

  it('disables MFA after the password and TOTP checks pass', async () => {
    const env = baseEnv();
    sessionServiceValidateMock.mockResolvedValue({ userId: 'user-1' });
    verifyPasswordMock.mockResolvedValue(true);
    verifyTotpMock.mockResolvedValue(true);

    const res = await requestMfa(
      '/mfa/disable',
      {
        method: 'POST',
        headers: {
          cookie: 'session_id=session-1',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ code: '123456', password: 'correct-password' }),
      },
      [[makeUserRow({ passwordHash: 'hash-1', totpSecret: 'enc-secret', mfaEnabled: 1, mfaBackupCodes: '["hash-1"]' })]],
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/profile?message=mfa_disabled');
    expect(createDbMock().update).toHaveBeenCalledWith(expect.anything());
    expect(verifyTotpMock).toHaveBeenCalledWith('enc-secret', '123456');
  });
});
