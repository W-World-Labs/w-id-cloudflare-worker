import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const createDbMock = vi.fn();
const sessionServiceValidateMock = vi.fn();
const sessionServiceCreateMock = vi.fn();
const getWebAuthnConfigMock = vi.fn();
const getRegistrationOptionsMock = vi.fn();
const verifyRegistrationMock = vi.fn();
const getAuthenticationOptionsMock = vi.fn();
const verifyAuthenticationMock = vi.fn();
const uint8ArrayToBase64UrlMock = vi.fn();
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

vi.mock('../src/services/crypto', () => ({
  generateId: generateIdMock,
}));

vi.mock('../src/services/password', () => ({
  verifyPassword: verifyPasswordMock,
}));

vi.mock('../src/services/webauthn', async () => {
  const actual = await vi.importActual<typeof import('../src/services/webauthn')>(
    '../src/services/webauthn',
  );

  return {
    ...actual,
    getWebAuthnConfig: getWebAuthnConfigMock,
    getRegistrationOptions: getRegistrationOptionsMock,
    verifyRegistration: verifyRegistrationMock,
    getAuthenticationOptions: getAuthenticationOptionsMock,
    verifyAuthentication: verifyAuthenticationMock,
    uint8ArrayToBase64Url: uint8ArrayToBase64UrlMock,
  };
});

type SelectChain = {
  from: ReturnType<typeof vi.fn>;
  where: ReturnType<typeof vi.fn>;
  limit: ReturnType<typeof vi.fn>;
  then: Promise<unknown[]>['then'];
  catch: Promise<unknown[]>['catch'];
  finally: Promise<unknown[]>['finally'];
};

function makeSelectChain(rows: unknown[]) {
  const resolved = Promise.resolve(rows);
  const chain: SelectChain & Record<string, unknown> = {
    from: vi.fn(() => chain),
    where: vi.fn(() => chain),
    limit: vi.fn(async () => rows),
    then: resolved.then.bind(resolved),
    catch: resolved.catch.bind(resolved),
    finally: resolved.finally.bind(resolved),
  };

  return chain;
}

function makeDb(selectRows: unknown[][] = [[]]) {
  const insertValuesMock = vi.fn().mockResolvedValue(undefined);
  const updateSetMock = vi.fn(() => ({
    where: vi.fn().mockResolvedValue(undefined),
  }));
  const deleteWhereMock = vi.fn().mockResolvedValue(undefined);

  const db = {
    select: vi.fn(() => makeSelectChain(selectRows.shift() ?? [])),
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

function baseEnv() {
  return {
    DB: {} as never,
    SESSIONS: createMockKv(),
    JWT_SECRET: 'jwt-secret',
    BASE_URL: 'https://id.example.com',
  };
}

async function requestPasskeys(
  path: string,
  init?: RequestInit,
  selectRows: unknown[][] = [[]],
  env = baseEnv(),
) {
  const { passkeys } = await import('../src/routes/passkeys');
  const app = new Hono<{ Bindings: any }>();
  app.route('/passkeys', passkeys);
  makeDb(selectRows);
  return app.request(path, init, env as any);
}

describe('passkeys route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionServiceValidateMock.mockReset();
    sessionServiceCreateMock.mockReset();
    getWebAuthnConfigMock.mockReset();
    getRegistrationOptionsMock.mockReset();
    verifyRegistrationMock.mockReset();
    getAuthenticationOptionsMock.mockReset();
    verifyAuthenticationMock.mockReset();
    uint8ArrayToBase64UrlMock.mockReset();
    generateIdMock.mockReset();
    verifyPasswordMock.mockReset();

    sessionServiceValidateMock.mockResolvedValue(null);
    sessionServiceCreateMock.mockResolvedValue({ sessionId: 'sess-1' });
    getWebAuthnConfigMock.mockReturnValue({
      rpName: 'W-ID',
      rpID: 'id.example.com',
      origin: 'https://id.example.com',
    });
    getRegistrationOptionsMock.mockResolvedValue({ challenge: 'reg-challenge', user: { id: 'u-1' } });
    verifyRegistrationMock.mockResolvedValue({ verified: true, registrationInfo: null });
    getAuthenticationOptionsMock.mockResolvedValue({
      challenge: 'auth-challenge',
      user: { id: 'u-1' },
    });
    verifyAuthenticationMock.mockResolvedValue({
      verified: true,
      authenticationInfo: { newCounter: 1 },
    });
    uint8ArrayToBase64UrlMock.mockReturnValue('pubkey');
    generateIdMock.mockReturnValue('id-1');
    verifyPasswordMock.mockResolvedValue(true);
  });

  it('returns unauthorized when the session cookie is missing', async () => {
    const res = await requestPasskeys('/passkeys/register-options');

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'unauthorized' });
    expect(createDbMock).not.toHaveBeenCalled();
  });

  it('returns unauthorized when the session resolves but the user row is missing', async () => {
    sessionServiceValidateMock.mockResolvedValue({ userId: 'missing-user' });

    const env = baseEnv();
    const res = await requestPasskeys(
      '/passkeys/register-options',
      { headers: { cookie: 'session_id=session-1' } },
      [[]],
      env,
    );

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'unauthorized' });
    expect(env.SESSIONS.get).not.toHaveBeenCalledWith('passkey_reauth:missing-user');
  });

  it('requires reauthentication before generating registration options', async () => {
    sessionServiceValidateMock.mockResolvedValue({ userId: 'user_1' });

    const env = baseEnv();
    const res = await requestPasskeys(
      '/passkeys/register-options',
      { headers: { cookie: 'session_id=session-1' } },
      [[{
        id: 'user_1',
        tenantId: 'tenant_1',
        email: 'alice@example.com',
        displayName: 'Alice Example',
        avatarUrl: null,
        username: 'alice',
        mfaEnabled: false,
        passwordHash: 'hash',
        emailVerified: 1,
        createdAt: 1710000000,
        updatedAt: 1710000000,
      }]],
      env,
    );

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: 'reauth_required',
      message: 'Please verify your password before adding a passkey',
    });
    expect(getRegistrationOptionsMock).not.toHaveBeenCalled();
  });

  it('rejects registration when the user already has the maximum passkey count', async () => {
    sessionServiceValidateMock.mockResolvedValue({ userId: 'user_1' });
    const env = baseEnv();
    env.SESSIONS._store.set('passkey_reauth:user_1', JSON.stringify({ verified: true }));

    const existing = Array.from({ length: 10 }, (_, index) => ({
      id: `pk-${index}`,
      credentialId: `cred-${index}`,
      publicKey: `pub-${index}`,
      counter: index,
      transports: null,
    }));

    const res = await requestPasskeys(
      '/passkeys/register-options',
      { headers: { cookie: 'session_id=session-1' } },
      [[{
        id: 'user_1',
        tenantId: 'tenant_1',
        email: 'alice@example.com',
        displayName: 'Alice Example',
        avatarUrl: null,
        username: 'alice',
        mfaEnabled: false,
        passwordHash: 'hash',
        emailVerified: 1,
        createdAt: 1710000000,
        updatedAt: 1710000000,
      }], existing],
      env,
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'limit_reached',
      message: 'Maximum 10 passkeys allowed',
    });
    expect(getRegistrationOptionsMock).not.toHaveBeenCalled();
  });

  it('filters login options by email and sanitizes the stored redirect', async () => {
    const env = baseEnv();

    const res = await requestPasskeys(
      '/passkeys/login-options?email=alice@example.com&redirect=https%3A%2F%2Fevil.test%2Fpwn',
      undefined,
      [[
        {
          id: 'user_1',
          email: 'alice@example.com',
        },
      ], [
        {
          credentialId: 'cred-1',
          publicKey: 'pub-1',
          counter: 0,
          transports: JSON.stringify(['internal']),
        },
      ]],
      env,
    );

    expect(res.status).toBe(200);
    expect(getAuthenticationOptionsMock).toHaveBeenCalledWith(
      [
        {
          credentialId: 'cred-1',
          publicKey: 'pub-1',
          counter: 0,
          transports: ['internal'],
        },
      ],
      expect.objectContaining({
        rpName: 'W-ID',
        rpID: 'id.example.com',
        origin: 'https://id.example.com',
      }),
    );
    const stored = JSON.parse(env.SESSIONS._store.get('webauthn_auth:auth-challenge') as string);
    expect(stored).toEqual({
      challenge: 'auth-challenge',
      email: 'alice@example.com',
      redirect: '/',
    });
  });

  it('returns challenge_expired when the login challenge is missing', async () => {
    const res = await requestPasskeys(
      '/passkeys/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ response: { id: 'cred-1' }, challenge: 'missing-challenge' }),
      },
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'challenge_expired' });
    expect(verifyAuthenticationMock).not.toHaveBeenCalled();
  });

  it('returns credential_not_found and consumes the auth challenge when no credential matches', async () => {
    const env = baseEnv();
    env.SESSIONS._store.set('webauthn_auth:auth-challenge', JSON.stringify({
      challenge: 'auth-challenge',
      email: 'alice@example.com',
      redirect: '/profile',
    }));

    const res = await requestPasskeys(
      '/passkeys/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ response: { id: 'cred-unknown' }, challenge: 'auth-challenge' }),
      },
      [[]],
      env,
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'credential_not_found' });
    expect(env.SESSIONS._store.has('webauthn_auth:auth-challenge')).toBe(false);
  });

  it('creates a session and returns the sanitized redirect after a successful login', async () => {
    const env = baseEnv();
    env.SESSIONS._store.set('webauthn_auth:auth-challenge', JSON.stringify({
      challenge: 'auth-challenge',
      email: 'alice@example.com',
      redirect: '/dashboard',
    }));

    const res = await requestPasskeys(
      '/passkeys/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ response: { id: 'cred-1' }, challenge: 'auth-challenge' }),
      },
      [
        [{
          id: 'pk-1',
          userId: 'user_1',
          credentialId: 'cred-1',
          publicKey: 'pub-1',
          counter: 0,
          transports: JSON.stringify(['internal']),
        }],
        [{
          id: 'user_1',
          tenantId: 'tenant_1',
          email: 'alice@example.com',
          displayName: 'Alice Example',
          avatarUrl: null,
          username: 'alice',
          uid: 'uid-1',
          role: 'user',
          tier: 'free',
          emailVerified: 1,
          passwordHash: 'hash',
          createdAt: 1710000000,
          updatedAt: 1710000000,
        }],
      ],
      env,
    );

    expect(res.status).toBe(200);
    expect(sessionServiceCreateMock).toHaveBeenCalledWith(expect.objectContaining({
      id: 'user_1',
      email: 'alice@example.com',
      emailVerified: true,
    }));
    expect(await res.json()).toEqual({
      verified: true,
      redirect: '/dashboard',
      user: {
        id: 'user_1',
        email: 'alice@example.com',
        displayName: 'Alice Example',
      },
    });
    expect(env.SESSIONS._store.has('webauthn_auth:auth-challenge')).toBe(false);
  });

  it('requires a password when deleting a passkey from an account that has one', async () => {
    sessionServiceValidateMock.mockResolvedValue({ userId: 'user_1' });
    const env = baseEnv();

    const res = await requestPasskeys(
      '/passkeys/pk-1/delete',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          cookie: 'session_id=session-1',
        },
        body: JSON.stringify({}),
      },
      [[{
        id: 'user_1',
        tenantId: 'tenant_1',
        email: 'alice@example.com',
        displayName: 'Alice Example',
        avatarUrl: null,
        username: 'alice',
        mfaEnabled: false,
        passwordHash: 'hash',
        emailVerified: 1,
        createdAt: 1710000000,
        updatedAt: 1710000000,
      }]],
      env,
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'password_required',
      message: 'Please enter your password to delete this passkey',
    });
    expect(verifyPasswordMock).not.toHaveBeenCalled();
  });

  it('blocks deleting the last passkey when the account has no password', async () => {
    sessionServiceValidateMock.mockResolvedValue({ userId: 'user_1' });
    const env = baseEnv();

    const res = await requestPasskeys(
      '/passkeys/pk-1/delete',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          cookie: 'session_id=session-1',
        },
        body: JSON.stringify({ password: '' }),
      },
      [[{
        id: 'user_1',
        tenantId: 'tenant_1',
        email: 'alice@example.com',
        displayName: 'Alice Example',
        avatarUrl: null,
        username: 'alice',
        mfaEnabled: false,
        passwordHash: null,
        emailVerified: 1,
        createdAt: 1710000000,
        updatedAt: 1710000000,
      }], [
        {
          id: 'pk-1',
        },
      ]],
      env,
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'last_credential',
      message: 'Cannot delete your only passkey — you have no password set. Add a password first.',
    });
  });

  it('returns rate_limited after five failed password verification attempts', async () => {
    sessionServiceValidateMock.mockResolvedValue({ userId: 'user_1' });
    const env = baseEnv();
    env.SESSIONS._store.set('passkey_verify_attempts:user_1', '5');

    const res = await requestPasskeys(
      '/passkeys/verify-auth',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          cookie: 'session_id=session-1',
        },
        body: JSON.stringify({ password: 'wrong-password' }),
      },
      [[{
        id: 'user_1',
        tenantId: 'tenant_1',
        email: 'alice@example.com',
        displayName: 'Alice Example',
        avatarUrl: null,
        username: 'alice',
        mfaEnabled: false,
        passwordHash: 'hash',
        emailVerified: 1,
        createdAt: 1710000000,
        updatedAt: 1710000000,
      }]],
      env,
    );

    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({
      error: 'rate_limited',
      message: 'Too many attempts. Please try again later.',
    });
    expect(verifyPasswordMock).not.toHaveBeenCalled();
  });

  it('stores a reauth token when password verification succeeds', async () => {
    sessionServiceValidateMock.mockResolvedValue({ userId: 'user_1' });
    const env = baseEnv();

    const res = await requestPasskeys(
      '/passkeys/verify-auth',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          cookie: 'session_id=session-1',
        },
        body: JSON.stringify({ password: 'correct-password' }),
      },
      [[{
        id: 'user_1',
        tenantId: 'tenant_1',
        email: 'alice@example.com',
        displayName: 'Alice Example',
        avatarUrl: null,
        username: 'alice',
        mfaEnabled: false,
        passwordHash: 'hash',
        emailVerified: 1,
        createdAt: 1710000000,
        updatedAt: 1710000000,
      }]],
      env,
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ verified: true, expiresIn: 300 });
    expect(env.SESSIONS.put).toHaveBeenCalledWith(
      'passkey_reauth:user_1',
      expect.stringContaining('"verified":true'),
      { expirationTtl: 300 },
    );
    expect(env.SESSIONS._store.has('passkey_verify_attempts:user_1')).toBe(false);
  });
});
