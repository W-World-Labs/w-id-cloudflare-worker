import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const createDbMock = vi.fn();
const getClientsForWorkspaceMock = vi.fn();
const getAppQuotasMock = vi.fn();
const getSubscriptionMock = vi.fn();
const setAppQuotaMock = vi.fn();
const initAppQuotasMock = vi.fn();

vi.mock('../src/db/client', () => ({
  createDb: createDbMock,
}));

vi.mock('../src/services/workspace', () => ({
  WorkspaceService: vi.fn(function MockWorkspaceService() {
    return {
      getClientsForWorkspace: getClientsForWorkspaceMock,
      getAppQuotas: getAppQuotasMock,
      getSubscription: getSubscriptionMock,
      setAppQuota: setAppQuotaMock,
      initAppQuotas: initAppQuotasMock,
    };
  }),
}));

function buildApp(options: {
  role?: 'admin' | 'super_admin';
  currentWorkspace: { id: string; name: string; type: string; tier?: string } | null;
  adminWorkspaces?: Array<{ id: string; name: string; type: string; role?: string }>;
}) {
  const app = new Hono<{ Bindings: any }>();
  const role = options.role ?? 'super_admin';

  app.use('*', async (c, next) => {
    c.set('currentUser' as never, { id: role === 'super_admin' ? 'root' : 'admin_1', role } as never);
    c.set('currentWorkspace' as never, options.currentWorkspace as never);
    c.set('adminWorkspaces' as never, (options.adminWorkspaces ?? []) as never);
    await next();
  });

  return app;
}

async function requestAppQuotas(
  path: string,
  init?: RequestInit,
  options?: Parameters<typeof buildApp>[0],
) {
  const { appQuotasRouter } = await import('../src/routes/admin/app-quotas');
  const app = buildApp(
    options ?? {
      role: 'super_admin',
      currentWorkspace: null,
      adminWorkspaces: [],
    },
  );
  app.route('/admin/app-quotas', appQuotasRouter);

  return app.request(path, init, {
    DB: {} as never,
  } as never);
}

describe('admin app quotas page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createDbMock.mockReturnValue({} as never);
    getClientsForWorkspaceMock.mockResolvedValue([]);
    getAppQuotasMock.mockResolvedValue({});
    getSubscriptionMock.mockResolvedValue({ tier: 'free' });
    setAppQuotaMock.mockResolvedValue(undefined);
    initAppQuotasMock.mockResolvedValue(undefined);
  });

  it('renders an empty state when no workspace is selected without hitting the DB', async () => {
    const res = await requestAppQuotas('/admin/app-quotas', undefined, {
      role: 'admin',
      currentWorkspace: null,
      adminWorkspaces: [],
    });

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('No workspaces found');
    expect(createDbMock).not.toHaveBeenCalled();
    expect(getClientsForWorkspaceMock).not.toHaveBeenCalled();
  });

  it('renders tier defaults and the empty clients state for a workspace', async () => {
    getClientsForWorkspaceMock.mockResolvedValue([]);

    const res = await requestAppQuotas('/admin/app-quotas', undefined, {
      role: 'admin',
      currentWorkspace: { id: 'ws_1', name: 'Alpha', type: 'team', tier: 'free' },
      adminWorkspaces: [{ id: 'ws_1', name: 'Alpha', type: 'team', role: 'admin' }],
    });

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('App Quotas');
    expect(html).toContain('No OAuth clients registered yet');
    expect(html).toContain('Create one');
    expect(html).not.toContain('Save All');
  });

  it('renders tier default values for apps when clients exist', async () => {
    getClientsForWorkspaceMock.mockResolvedValue([
      { id: 'client_1', name: 'Alpha App', isFirstParty: true },
    ]);
    getAppQuotasMock.mockResolvedValue({
      client_1: {
        events: { allocated: 0, used: 12 },
        storage_mb: { allocated: 0, used: 3 },
        api_calls: { allocated: 0, used: 4 },
        oauth_clients: { allocated: 0, used: 1 },
      },
    });

    const res = await requestAppQuotas('/admin/app-quotas', undefined, {
      role: 'admin',
      currentWorkspace: { id: 'ws_1', name: 'Alpha', type: 'team', tier: 'free' },
      adminWorkspaces: [{ id: 'ws_1', name: 'Alpha', type: 'team', role: 'admin' }],
    });

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Tier Default (free)');
    expect(html).toContain('Alpha App');
    expect(html).toContain('1st Party');
    expect(html).toContain('value="10000"');
    expect(html).toContain('value="100"');
    expect(html).toContain('value="1000"');
    expect(html).toContain('value="1"');
  });

  it('rejects save requests with a missing workspace id', async () => {
    const res = await requestAppQuotas('/admin/app-quotas/save', {
      method: 'POST',
      body: new URLSearchParams({ workspaceId: '' }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/app-quotas?message=error');
    expect(setAppQuotaMock).not.toHaveBeenCalled();
  });

  it('rejects save requests for unmanaged workspaces', async () => {
    const res = await requestAppQuotas('/admin/app-quotas/save', {
      method: 'POST',
      body: new URLSearchParams({
        workspaceId: 'ws_1',
        'q::client_1::events': '5',
      }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    }, {
      role: 'admin',
      currentWorkspace: { id: 'ws_1', name: 'Alpha', type: 'team' },
      adminWorkspaces: [{ id: 'ws_other', name: 'Other', type: 'team', role: 'member' }],
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/app-quotas?message=error');
    expect(getClientsForWorkspaceMock).not.toHaveBeenCalled();
  });

  it('rejects save requests that reference a foreign client', async () => {
    getClientsForWorkspaceMock.mockResolvedValue([{ id: 'client_allowed', name: 'Allowed App', isFirstParty: false }]);

    const res = await requestAppQuotas('/admin/app-quotas/save', {
      method: 'POST',
      body: new URLSearchParams({
        workspaceId: 'ws_1',
        'q::client_foreign::events': '5',
      }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    }, {
      role: 'super_admin',
      currentWorkspace: { id: 'ws_1', name: 'Alpha', type: 'team' },
      adminWorkspaces: [{ id: 'ws_1', name: 'Alpha', type: 'team', role: 'owner' }],
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/app-quotas?message=error');
    expect(setAppQuotaMock).not.toHaveBeenCalled();
  });

  it('saves quotas and redirects on success', async () => {
    getClientsForWorkspaceMock.mockResolvedValue([{ id: 'client_1', name: 'Alpha App', isFirstParty: true }]);

    const res = await requestAppQuotas('/admin/app-quotas/save', {
      method: 'POST',
      body: new URLSearchParams({
        workspaceId: 'ws_1',
        'q::client_1::events': '42',
      }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    }, {
      role: 'admin',
      currentWorkspace: { id: 'ws_1', name: 'Alpha', type: 'team' },
      adminWorkspaces: [{ id: 'ws_1', name: 'Alpha', type: 'team', role: 'owner' }],
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/app-quotas?message=saved');
    expect(setAppQuotaMock).toHaveBeenCalledWith('ws_1', 'client_1', 'events', 42);
  });

  it('rejects reset requests with missing inputs', async () => {
    const res = await requestAppQuotas('/admin/app-quotas/reset', {
      method: 'POST',
      body: new URLSearchParams({ workspaceId: 'ws_1' }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/app-quotas?message=error');
    expect(initAppQuotasMock).not.toHaveBeenCalled();
  });

  it('rejects reset requests for unmanaged workspaces', async () => {
    const res = await requestAppQuotas('/admin/app-quotas/reset', {
      method: 'POST',
      body: new URLSearchParams({
        workspaceId: 'ws_1',
        clientId: 'client_1',
      }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    }, {
      role: 'admin',
      currentWorkspace: { id: 'ws_1', name: 'Alpha', type: 'team' },
      adminWorkspaces: [{ id: 'ws_other', name: 'Other', type: 'team', role: 'member' }],
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/app-quotas?message=error');
    expect(getClientsForWorkspaceMock).not.toHaveBeenCalled();
  });

  it('rejects reset requests for foreign client ids', async () => {
    getClientsForWorkspaceMock.mockResolvedValue([{ id: 'client_allowed', name: 'Allowed App', isFirstParty: false }]);

    const res = await requestAppQuotas('/admin/app-quotas/reset', {
      method: 'POST',
      body: new URLSearchParams({
        workspaceId: 'ws_1',
        clientId: 'client_foreign',
      }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    }, {
      role: 'super_admin',
      currentWorkspace: { id: 'ws_1', name: 'Alpha', type: 'team' },
      adminWorkspaces: [{ id: 'ws_1', name: 'Alpha', type: 'team', role: 'owner' }],
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/app-quotas?message=error');
    expect(initAppQuotasMock).not.toHaveBeenCalled();
  });

  it('resets quotas to tier defaults and redirects on success', async () => {
    getClientsForWorkspaceMock.mockResolvedValue([{ id: 'client_1', name: 'Alpha App', isFirstParty: true }]);
    getSubscriptionMock.mockResolvedValue({ tier: 'enterprise' });

    const res = await requestAppQuotas('/admin/app-quotas/reset', {
      method: 'POST',
      body: new URLSearchParams({
        workspaceId: 'ws_1',
        clientId: 'client_1',
      }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    }, {
      role: 'admin',
      currentWorkspace: { id: 'ws_1', name: 'Alpha', type: 'team' },
      adminWorkspaces: [{ id: 'ws_1', name: 'Alpha', type: 'team', role: 'owner' }],
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/app-quotas?message=reset');
    expect(initAppQuotasMock).toHaveBeenCalledWith(
      'ws_1',
      'client_1',
      expect.objectContaining({
        events: -1,
        storage_mb: -1,
        api_calls: -1,
        oauth_clients: -1,
      }),
    );
  });
});
