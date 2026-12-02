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

describe('passkeys route deep coverage', () => {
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

  it('rejects register-options when the reauth token is missing', async () => {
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
    expect(env.SESSIONS.put).not.toHaveBeenCalled();
  });

  it('returns challenge_expired when register is submitted without a stored challenge', async () => {
    sessionServiceValidateMock.mockResolvedValue({ userId: 'user_1' });
    const env = baseEnv();
    env.SESSIONS._store.set('passkey_reauth:user_1', JSON.stringify({ verified: true }));

    const res = await requestPasskeys(
      '/passkeys/register',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          cookie: 'session_id=session-1',
        },
        body: JSON.stringify({
          response: { id: 'cred-1' },
          name: 'My Passkey',
        }),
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
    expect(await res.json()).toEqual({ error: 'challenge_expired' });
    expect(verifyRegistrationMock).not.toHaveBeenCalled();
  });

  it('returns verification_failed when registration verification throws', async () => {
    sessionServiceValidateMock.mockResolvedValue({ userId: 'user_1' });
    verifyRegistrationMock.mockRejectedValueOnce(new Error('bad attestation'));

    const env = baseEnv();
    env.SESSIONS._store.set('passkey_reauth:user_1', JSON.stringify({ verified: true }));
    env.SESSIONS._store.set('webauthn_reg:user_1', JSON.stringify({ challenge: 'reg-challenge' }));

    const res = await requestPasskeys(
      '/passkeys/register',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          cookie: 'session_id=session-1',
        },
        body: JSON.stringify({
          response: { id: 'cred-1' },
          name: 'My Passkey',
        }),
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
    expect(await res.json()).toEqual({ error: 'verification_failed' });
    expect(env.SESSIONS._store.has('webauthn_reg:user_1')).toBe(true);
    expect(env.SESSIONS._store.has('passkey_reauth:user_1')).toBe(true);
  });

  it('uses the default profile redirect when login has no stored redirect', async () => {
    const env = baseEnv();
    env.SESSIONS._store.set('webauthn_auth:auth-challenge', JSON.stringify({
      challenge: 'auth-challenge',
      email: 'alice@example.com',
      redirect: null,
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
    expect(await res.json()).toEqual(expect.objectContaining({
      verified: true,
      redirect: '/profile',
    }));
  });

  it('blocks deleting the last passkey when the account has no password', async () => {
    sessionServiceValidateMock.mockResolvedValue({ userId: 'user_1' });

    const env = baseEnv();
    const { db, deleteWhereMock } = makeDb([[
      {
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
      },
    ], [
      { id: 'pk-1' },
    ]]);
    createDbMock.mockReturnValue(db);

    const { passkeys } = await import('../src/routes/passkeys');
    const app = new Hono<{ Bindings: any }>();
    app.route('/passkeys', passkeys);
    const res = await app.request('/passkeys/pk-1/delete', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        cookie: 'session_id=session-1',
      },
      body: JSON.stringify({}),
    }, env as any);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'last_credential',
      message: 'Cannot delete your only passkey — you have no password set. Add a password first.',
    });
    expect(deleteWhereMock).not.toHaveBeenCalled();
  });

  it('returns rate_limited once password attempts reach the cap', async () => {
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
});
