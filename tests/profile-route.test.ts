import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const createDbMock = vi.fn();
const sessionServiceValidateMock = vi.fn();

vi.mock('../src/db/client', () => ({
  createDb: createDbMock,
}));

vi.mock('../src/services/session', () => ({
  SessionService: vi.fn(function MockSessionService() {
    return {
      validateSession: sessionServiceValidateMock,
      createSession: vi.fn(),
    };
  }),
}));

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
  const db = {
    select: vi.fn(() => makeSelectChain(selectRows.shift() ?? [])),
  };

  createDbMock.mockReturnValue(db as never);

  return { db };
}

function makeEnv() {
  return {
    DB: {} as never,
    SESSIONS: {} as never,
    JWT_SECRET: 'jwt-secret',
    BASE_URL: 'https://id.example.com',
  };
}

async function requestProfile(
  path: string,
  init?: RequestInit,
  selectRows: unknown[][] = [[]],
) {
  const { profile } = await import('../src/routes/profile');
  const app = new Hono<{ Bindings: any }>();
  app.route('/profile', profile);
  makeDb(selectRows);
  return app.request(path, init, makeEnv() as any);
}

describe('profile route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionServiceValidateMock.mockReset();
    sessionServiceValidateMock.mockResolvedValue(null);
  });

  it('redirects unauthenticated requests to the profile login flow', async () => {
    const res = await requestProfile('/profile');

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/login?redirect=/profile');
    expect(createDbMock).not.toHaveBeenCalled();
  });

  it('renders linked providers, MFA state, and the publications loader shell', async () => {
    sessionServiceValidateMock.mockResolvedValue({ userId: 'user_1' });

    const res = await requestProfile(
      '/profile',
      { headers: { cookie: 'session_id=session-1' } },
      [
        [{
          id: 'user_1',
          tenantId: 'tenant_1',
          email: 'alice@example.com',
          displayName: 'Alice Example',
          avatarUrl: null,
          username: 'alice',
          mfaEnabled: true,
          passwordHash: 'hash',
          emailVerified: 1,
          createdAt: 1710000000,
          updatedAt: 1710000000,
        }],
        [
          {
            id: 'ident_1',
            userId: 'user_1',
            providerId: 'github',
            providerUserId: 'alice-gh',
            rawProfile: JSON.stringify({ login: 'alice-gh' }),
          },
          {
            id: 'ident_2',
            userId: 'user_1',
            providerId: 'orcid',
            providerUserId: '0000-0001-2345-6789',
            rawProfile: JSON.stringify({ email: 'alice.orcid@example.org' }),
          },
        ],
      ],
    );

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Alice Example');
    expect(html).toContain('alice@example.com');
    expect(html).toContain('GitHub');
    expect(html).toContain('ORCID');
    expect(html).toContain('Linked');
    expect(html).toContain('Authenticator App');
    expect(html).toContain('Two-factor authentication is enabled');
    expect(html).toContain('Passkeys');
    expect(html).toContain('pub-loading');
    expect(html).toContain('Loading publications from ORCID...');
    expect(html).toContain('id="passkey-list"');
    expect(createDbMock).toHaveBeenCalledTimes(1);
  });
});
