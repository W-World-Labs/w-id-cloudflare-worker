import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const generateCsrfTokenMock = vi.fn();
const verifyCsrfTokenMock = vi.fn();
const resolveAdminWorkspaceContextMock = vi.fn();
const validateSessionMock = vi.fn();
const createDbMock = vi.fn();
const getCookieMock = vi.fn();
const deleteMock = vi.fn();

function makeChildRouter(withProbe = false) {
  const router = new Hono();

  if (withProbe) {
    router.post('/probe', (c) => c.text('downstream-ok'));
  }

  return router;
}

vi.mock('../src/middleware/csrf', () => ({
  generateCsrfToken: generateCsrfTokenMock,
  verifyCsrfToken: verifyCsrfTokenMock,
}));

vi.mock('../src/routes/admin/context', () => ({
  resolveAdminWorkspaceContext: resolveAdminWorkspaceContextMock,
}));

vi.mock('../src/db/client', () => ({
  createDb: createDbMock,
}));

vi.mock('../src/services/session', () => ({
  SessionService: class {
    constructor() {}

    validateSession(...args: unknown[]) {
      return validateSessionMock(...args);
    }
  },
}));

vi.mock('hono/cookie', () => ({
  getCookie: getCookieMock,
}));

vi.mock('../src/routes/admin/dashboard', () => ({
  dashboard: makeChildRouter(),
}));
vi.mock('../src/routes/admin/users', () => ({
  usersRouter: makeChildRouter(),
}));
vi.mock('../src/routes/admin/clients', () => ({
  clientsRouter: makeChildRouter(),
}));
vi.mock('../src/routes/admin/sessions', () => ({
  sessionsRouter: makeChildRouter(),
}));
vi.mock('../src/routes/admin/webhooks', () => ({
  webhooksRouter: makeChildRouter(),
}));
vi.mock('../src/routes/admin/logs', () => ({
  logsRouter: makeChildRouter(),
}));
vi.mock('../src/routes/admin/settings', () => ({
  settingsRouter: makeChildRouter(true),
}));
vi.mock('../src/routes/admin/members', () => ({
  membersRouter: makeChildRouter(),
}));
vi.mock('../src/routes/admin/subscription', () => ({
  subscriptionRouter: makeChildRouter(),
}));
vi.mock('../src/routes/admin/app-quotas', () => ({
  appQuotasRouter: makeChildRouter(),
}));
vi.mock('../src/routes/admin/system', () => ({
  systemRouter: makeChildRouter(),
}));
vi.mock('../src/routes/admin/workspaces', () => ({
  workspacesRouter: makeChildRouter(),
}));

async function requestAdmin(path: string, init?: RequestInit, options?: { omitCurrentUserForCacheFlush?: boolean }) {
  const { admin } = await import('../src/routes/admin/index');
  const app = new Hono();

  if (options?.omitCurrentUserForCacheFlush) {
    app.use('/admin/cache/flush', async (c, next) => {
      const originalSet = c.set.bind(c);
      c.set = ((key: never, value: never) => {
        if (key === 'currentUser') {
          return c;
        }
        return originalSet(key, value);
      }) as never;
      await next();
    });
  }

  app.route('/admin', admin);

  return app.request(path, init, {
    DB: {} as never,
    SESSIONS: { delete: deleteMock } as never,
    JWT_SECRET: 'jwt-secret',
    BASE_URL: 'https://example.test',
  } as never);
}

describe('admin index POST flow', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    getCookieMock.mockReturnValue('session_1');
    createDbMock.mockReturnValue({} as never);
    validateSessionMock.mockResolvedValue({
      userId: 'user_1',
      tenantId: 'tenant_1',
      email: 'owner@example.com',
      role: 'admin',
      displayName: 'Owner',
    });
    resolveAdminWorkspaceContextMock.mockResolvedValue({
      currentWorkspace: {
        id: 'ws_1',
        name: 'Alpha',
        slug: 'alpha',
        type: 'team',
        role: 'owner',
        tier: 'free',
      },
      sidebarWorkspaces: [
        {
          id: 'ws_1',
          name: 'Alpha',
          slug: 'alpha',
          type: 'team',
          role: 'owner',
          tier: 'free',
        },
      ],
      allWorkspaces: [],
      manageableWorkspaces: [
        {
          id: 'ws_1',
          name: 'Alpha',
          slug: 'alpha',
          type: 'team',
          role: 'owner',
          tier: 'free',
        },
      ],
      systemWorkspace: null,
    });
    generateCsrfTokenMock.mockResolvedValue('csrf-token');
    verifyCsrfTokenMock.mockResolvedValue(true);
    deleteMock.mockResolvedValue(undefined);
  });

  it('rejects missing _csrf with a 403 page', async () => {
    const res = await requestAdmin(
      '/admin/settings/probe',
      {
        method: 'POST',
        body: new URLSearchParams({ other: 'value' }),
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
      },
    );

    const body = await res.text();

    expect(res.status).toBe(403);
    expect(body).toContain('403 Forbidden');
    expect(verifyCsrfTokenMock).not.toHaveBeenCalled();
    expect(body).not.toContain('downstream-ok');
  });

  it('rejects an invalid _csrf token with a 403 page', async () => {
    verifyCsrfTokenMock.mockResolvedValue(false);

    const res = await requestAdmin(
      '/admin/settings/probe',
      {
        method: 'POST',
        body: new URLSearchParams({ _csrf: 'bad-token' }),
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
      },
    );

    const body = await res.text();

    expect(res.status).toBe(403);
    expect(body).toContain('403 Forbidden');
    expect(verifyCsrfTokenMock).toHaveBeenCalledWith('session_1', 'jwt-secret', 'bad-token');
    expect(body).not.toContain('downstream-ok');
  });

  it('lets a valid POST reach the downstream route', async () => {
    const res = await requestAdmin(
      '/admin/settings/probe',
      {
        method: 'POST',
        body: new URLSearchParams({ _csrf: 'csrf-token' }),
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
      },
    );

    expect(res.status).toBe(200);
    expect(await res.text()).toBe('downstream-ok');
    expect(verifyCsrfTokenMock).toHaveBeenCalledWith('session_1', 'jwt-secret', 'csrf-token');
  });

  it('flushes the expected cache keys and redirects', async () => {
    const res = await requestAdmin(
      '/admin/cache/flush',
      {
        method: 'POST',
        body: new URLSearchParams({ _csrf: 'csrf-token' }),
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
      },
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin?cache_flushed=1');
    expect(deleteMock).toHaveBeenCalledTimes(3);
    expect(deleteMock).toHaveBeenCalledWith('admin:system:snapshot');
    expect(deleteMock).toHaveBeenCalledWith('admin:dashboard:snapshot:global');
    expect(deleteMock).toHaveBeenCalledWith('user:workspaces:user_1');
  });

  it('redirects to /admin when currentUser is missing on cache flush', async () => {
    const res = await requestAdmin(
      '/admin/cache/flush',
      {
        method: 'POST',
        body: new URLSearchParams({ _csrf: 'csrf-token' }),
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
      },
      { omitCurrentUserForCacheFlush: true },
    );

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin');
    expect(deleteMock).not.toHaveBeenCalled();
  });
});
