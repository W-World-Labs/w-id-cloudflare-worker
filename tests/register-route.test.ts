import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const getProviderMock = vi.fn();
const generateStateMock = vi.fn(() => 'state-1');

vi.mock('../src/providers', () => ({
  getProvider: getProviderMock,
}));

vi.mock('../src/services/crypto', () => ({
  generateState: generateStateMock,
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

async function requestRegister(
  path: string,
  init?: RequestInit,
  envOverrides: Partial<Record<string, string>> = {},
  env = baseEnv(envOverrides),
) {
  const { register } = await import('../src/routes/register');
  const app = new Hono<{ Bindings: any }>();
  app.route('/register', register);
  return app.request(path, init, env as any);
}

describe('register route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getProviderMock.mockReset();
    generateStateMock.mockReset();
    generateStateMock.mockReturnValue('state-1');
  });

  it('renders the registration landing page with provider options', async () => {
    const res = await requestRegister('/register');

    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain('Create Your Account');
    expect(body).toContain('/register/github');
    expect(body).toContain('/auth/orcid/login?redirect=/register/onboarding');
    expect(body).toContain('/login?mode=register');
  });

  it('renders the onboarding page with dashboard and setup links', async () => {
    const res = await requestRegister('/register/onboarding');

    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain('Go to Dashboard');
    expect(body).toContain('/admin/settings');
    expect(body).toContain('/admin/clients/new');
  });

  it('starts GitHub registration by storing state and redirecting to the provider', async () => {
    const env = baseEnv();
    const provider = {
      getAuthorizationUrl: vi.fn(() => 'https://github.com/login/oauth/authorize?state=state-1'),
    };
    getProviderMock.mockReturnValue(provider);

    const res = await requestRegister('/register/github', undefined, {}, env);

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('https://github.com/login/oauth/authorize?state=state-1');
    expect(provider.getAuthorizationUrl).toHaveBeenCalledWith(
      expect.objectContaining({
        clientId: 'github-client',
        clientSecret: 'github-secret',
        redirectUri: 'https://id.example.com/auth/github/callback',
        scopes: ['user:email'],
      }),
      'state-1',
    );
    expect(env.SESSIONS.put).toHaveBeenCalledWith(
      'oauth_state:state-1',
      expect.stringContaining('/onboarding'),
      { expirationTtl: 600 },
    );
  });

  it('shows a safe error page when the GitHub provider is unavailable', async () => {
    getProviderMock.mockReturnValue(null);

    const res = await requestRegister('/register/github');

    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain('GitHub provider not available');
    expect(body).toContain('Try again');
  });
});
