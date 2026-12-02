import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const createDbMock = vi.fn();
const getQuotasMock = vi.fn();
const updateSubscriptionMock = vi.fn();
const updateQuotaMock = vi.fn();

vi.mock('../src/db/client', () => ({
  createDb: createDbMock,
}));

vi.mock('../src/services/workspace', () => ({
  WorkspaceService: vi.fn(function MockWorkspaceService() {
    return {
      getQuotas: getQuotasMock,
      updateSubscription: updateSubscriptionMock,
      updateQuota: updateQuotaMock,
    };
  }),
}));

vi.mock('../src/routes/admin/shared', async () => {
  const actual = await vi.importActual<typeof import('../src/routes/admin/shared')>(
    '../src/routes/admin/shared',
  );

  return {
    ...actual,
    adminStyles: '',
    themeScript: '',
    sidebar: (_path: string, currentWorkspace: { id: string } | null, userRole: string) =>
      `<nav data-testid="sidebar" data-workspace="${currentWorkspace?.id ?? ''}" data-role="${userRole}"></nav>`,
    footer: '<footer data-testid="footer"></footer>',
    scripts: '<script data-testid="scripts"></script>',
    htmlPage: (_title: string, content: string) => `<!doctype html><html><body>${content}</body></html>`,
  };
});

async function importRouter() {
  return import('../src/routes/admin/subscription');
}

function createApp(options?: {
  role?: 'admin' | 'super_admin';
  currentWorkspace?: { id: string; name: string; type: string; tier?: string } | null;
  adminWorkspaces?: Array<{ id: string; name: string; type: string; role?: string }>;
}) {
  const app = new Hono<{ Bindings: any }>();
  const role = options?.role ?? 'super_admin';

  app.use('*', async (c, next) => {
    c.set('currentUser' as never, { id: role === 'super_admin' ? 'root' : 'user_1', role } as never);
    c.set('currentWorkspace' as never, (options?.currentWorkspace ?? null) as never);
    c.set('adminWorkspaces' as never, (options?.adminWorkspaces ?? []) as never);
    await next();
  });

  return app;
}

async function requestSubscription(
  path: string,
  init?: RequestInit,
  options?: Parameters<typeof createApp>[0] & { quotas?: Record<string, { used: number; limit: number }> },
) {
  const { subscriptionRouter } = await importRouter();
  const app = createApp(options);
  app.route('/admin/subscription', subscriptionRouter);

  createDbMock.mockReturnValue({} as never);
  getQuotasMock.mockResolvedValue(options?.quotas ?? {});

  return app.request(
    path,
    init,
    {
      DB: {} as never,
    } as never,
  );
}

describe('admin subscription page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createDbMock.mockReturnValue({} as never);
    getQuotasMock.mockResolvedValue({
      events: { used: 123, limit: 10000 },
      storage_mb: { used: 42, limit: 100 },
      api_calls: { used: 7, limit: 1000 },
      oauth_clients: { used: 1, limit: 1 },
    });
    updateSubscriptionMock.mockResolvedValue(undefined);
    updateQuotaMock.mockResolvedValue(undefined);
  });

  it('renders an empty state when no current workspace exists', async () => {
    const { subscriptionRouter } = await importRouter();
    const app = createApp({ currentWorkspace: null, adminWorkspaces: [] });
    app.route('/admin/subscription', subscriptionRouter);

    const res = await app.request('/admin/subscription', undefined, { DB: {} as never } as never);

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Subscription & Quotas');
    expect(html).toContain('No workspaces found');
    expect(html).not.toContain('Current Usage');
  });

  it('renders the current plan, contact support, and usage cards for a workspace', async () => {
    const res = await requestSubscription('/admin/subscription', undefined, {
      role: 'admin',
      currentWorkspace: { id: 'ws_1', name: 'Alpha', type: 'team', tier: 'free' },
      adminWorkspaces: [{ id: 'ws_1', name: 'Alpha', type: 'team', role: 'admin' }],
    });

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Free Plan');
    expect(html).toContain('Contact Support');
    expect(html).toContain('Current Usage');
    expect(html).toContain('Events');
    expect(html).toContain('Storage (MB)');
  });

  it('rejects an invalid change tier', async () => {
    const res = await requestSubscription('/admin/subscription/change', {
      method: 'POST',
      body: new URLSearchParams({
        workspaceId: 'ws_1',
        tier: 'invalid',
      }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/subscription?message=error');
    expect(updateSubscriptionMock).not.toHaveBeenCalled();
  });

  it('rejects a blank change workspace id even for super admins', async () => {
    const res = await requestSubscription('/admin/subscription/change', {
      method: 'POST',
      body: new URLSearchParams({
        workspaceId: '',
        tier: 'enterprise',
      }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/subscription?message=error');
    expect(updateSubscriptionMock).not.toHaveBeenCalled();
  });

  it('rejects a non-manageable workspace for non-super-admin change requests', async () => {
    const res = await requestSubscription('/admin/subscription/change', {
      method: 'POST',
      body: new URLSearchParams({
        workspaceId: 'ws_1',
        tier: 'enterprise',
      }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    }, {
      role: 'admin',
      adminWorkspaces: [{ id: 'ws_other', name: 'Other', type: 'team', role: 'member' }],
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/subscription?message=error');
    expect(updateSubscriptionMock).not.toHaveBeenCalled();
  });

  it('updates subscription and redirects changed on success', async () => {
    const res = await requestSubscription('/admin/subscription/change', {
      method: 'POST',
      body: new URLSearchParams({
        workspaceId: 'ws_1',
        tier: 'enterprise',
      }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/subscription?message=changed');
    expect(updateSubscriptionMock).toHaveBeenCalledWith('ws_1', 'enterprise');
  });

  it('redirects with error when update subscription fails', async () => {
    updateSubscriptionMock.mockRejectedValueOnce(new Error('boom'));

    const res = await requestSubscription('/admin/subscription/change', {
      method: 'POST',
      body: new URLSearchParams({
        workspaceId: 'ws_1',
        tier: 'enterprise',
      }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/subscription?message=error');
    expect(updateSubscriptionMock).toHaveBeenCalledWith('ws_1', 'enterprise');
  });

  it('rejects invalid quota input', async () => {
    const res = await requestSubscription('/admin/subscription/quota', {
      method: 'POST',
      body: new URLSearchParams({
        workspaceId: 'ws_1',
        resource: 'events',
        used: 'not-a-number',
      }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/subscription?message=error');
    expect(updateQuotaMock).not.toHaveBeenCalled();
  });

  it('rejects a non-manageable workspace for non-super-admin quota requests', async () => {
    const res = await requestSubscription('/admin/subscription/quota', {
      method: 'POST',
      body: new URLSearchParams({
        workspaceId: 'ws_1',
        resource: 'events',
        used: '10',
      }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    }, {
      role: 'admin',
      adminWorkspaces: [{ id: 'ws_other', name: 'Other', type: 'team', role: 'member' }],
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/subscription?message=error');
    expect(updateQuotaMock).not.toHaveBeenCalled();
  });

  it('updates quota and redirects changed on success', async () => {
    const res = await requestSubscription('/admin/subscription/quota', {
      method: 'POST',
      body: new URLSearchParams({
        workspaceId: 'ws_1',
        resource: 'events',
        used: '10',
      }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/subscription?message=changed');
    expect(updateQuotaMock).toHaveBeenCalledWith('ws_1', 'events', 10);
  });

  it('redirects with error when update quota fails', async () => {
    updateQuotaMock.mockRejectedValueOnce(new Error('boom'));

    const res = await requestSubscription('/admin/subscription/quota', {
      method: 'POST',
      body: new URLSearchParams({
        workspaceId: 'ws_1',
        resource: 'events',
        used: '10',
      }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/subscription?message=error');
    expect(updateQuotaMock).toHaveBeenCalledWith('ws_1', 'events', 10);
  });
});
