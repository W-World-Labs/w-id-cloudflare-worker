import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const createDbMock = vi.fn();
const eqMock = vi.fn((left: unknown, right: unknown) => ({ left, right }));
const descMock = vi.fn((value: unknown) => ({ value }));
const generateIdMock = vi.fn();
const hashSecretMock = vi.fn(async (value: string) => `sha256:${value}`);
const auditLogMock = vi.fn();
const cachedGetWorkspacesForUserMock = vi.fn();
const getTenantMock = vi.fn(() => ({
  id: 'tenant_1',
  name: 'Tenant One',
  slug: 'tenant-one',
}));

vi.mock('../src/db/client', () => ({
  createDb: createDbMock,
}));

vi.mock('drizzle-orm', () => ({
  eq: eqMock,
  desc: descMock,
}));

vi.mock('../src/services/crypto', () => ({
  generateId: generateIdMock,
  hashSecret: hashSecretMock,
}));

vi.mock('../src/services/audit', () => ({
  AuditService: vi.fn(function MockAuditService() {
    return {
      log: auditLogMock,
    };
  }),
}));

vi.mock('../src/services/workspace', () => ({
  WorkspaceService: {
    cachedGetWorkspacesForUser: cachedGetWorkspacesForUserMock,
  },
}));

vi.mock('../src/middleware/domain', () => ({
  getTenant: getTenantMock,
}));

vi.mock('../src/routes/admin/shared', async () => {
  const actual = await vi.importActual<typeof import('../src/routes/admin/shared')>('../src/routes/admin/shared');

  return {
    ...actual,
    adminStyles: '',
    themeScript: '',
    sidebar: () => '<nav data-testid="sidebar"></nav>',
    footer: '<footer data-testid="footer"></footer>',
    scripts: '<script data-testid="scripts"></script>',
    sensitiveValue: actual.sensitiveValue,
    escapeHtml: actual.escapeHtml,
  };
});

type DbMock = {
  select: ReturnType<typeof vi.fn>;
  insert: ReturnType<typeof vi.fn>;
  update: ReturnType<typeof vi.fn>;
  delete: ReturnType<typeof vi.fn>;
};

function makeSelectChain(rows: unknown[]) {
  const chain: any = {};
  chain.from = vi.fn(() => chain);
  chain.where = vi.fn(() => chain);
  chain.orderBy = vi.fn(async () => rows);
  chain.limit = vi.fn(async () => rows);
  return chain;
}

function makeDb(selectResults: unknown[][] = []) {
  const selectChains = selectResults.map((rows) => makeSelectChain(rows));
  const insertValuesMock = vi.fn(async () => undefined);
  const updateSetMock = vi.fn(() => ({
    where: vi.fn(async () => undefined),
  }));
  const deleteWhereMock = vi.fn(async () => undefined);

  const db: DbMock = {
    select: vi.fn(() => selectChains.shift() ?? makeSelectChain([])),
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

  return {
    db,
    insertValuesMock,
    updateSetMock,
    deleteWhereMock,
  };
}

function makeFlashStore(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial));

  return {
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    put: vi.fn(async (key: string, value: string) => {
      store.set(key, value);
    }),
    delete: vi.fn(async (key: string) => {
      store.delete(key);
    }),
    snapshot: () => Object.fromEntries(store.entries()),
  };
}

function buildApp(options?: {
  currentUser?: { id: string; role: string } | null;
  currentWorkspace?: { id: string; name: string; type: string } | null;
  adminWorkspaces?: Array<{ id: string; name: string; type: string; role?: string }>;
  selectResults?: unknown[][];
  flashStore?: ReturnType<typeof makeFlashStore>;
}) {
  const app = new Hono<{ Bindings: any }>();
  const flashStore = options?.flashStore ?? makeFlashStore();
  const { db, insertValuesMock, updateSetMock, deleteWhereMock } = makeDb(options?.selectResults ?? [[]]);
  let mounted = false;

  app.use('/admin/clients/*', async (c, next) => {
    if (options?.currentUser !== undefined) {
      c.set('currentUser' as never, options.currentUser as never);
    }
    if (options?.currentWorkspace !== undefined) {
      c.set('currentWorkspace' as never, options.currentWorkspace as never);
    }
    if (options?.adminWorkspaces !== undefined) {
      c.set('adminWorkspaces' as never, options.adminWorkspaces as never);
    }
    await next();
  });

  return {
    async request(path: string, init?: RequestInit) {
      if (!mounted) {
        const { clientsRouter } = await import('../src/routes/admin/clients');
        app.route('/admin/clients', clientsRouter);
        mounted = true;
      }

      return app.request(path, init, {
        DB: {} as never,
        SESSIONS: flashStore as never,
        BASE_URL: 'https://example.test',
      } as never);
    },
    db,
    flashStore,
    insertValuesMock,
    updateSetMock,
    deleteWhereMock,
  };
}

describe('admin clients route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    generateIdMock.mockReset();
    generateIdMock.mockImplementation(() => 'generated_id');
    cachedGetWorkspacesForUserMock.mockResolvedValue([{ id: 'ws_1', role: 'owner' }]);
    hashSecretMock.mockImplementation(async (value: string) => `sha256:${value}`);
  });

  it('renders an empty state for a workspace with no clients and scopes the query to the current workspace', async () => {
    const { request, db } = buildApp({
      currentUser: { id: 'admin_1', role: 'admin' },
      currentWorkspace: { id: 'ws_1', name: 'Alpha', type: 'team' },
      adminWorkspaces: [{ id: 'ws_1', name: 'Alpha', type: 'team', role: 'owner' }],
      selectResults: [[]],
    });

    const res = await request('/admin/clients');

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Create Your First OAuth Client');
    expect(eqMock).toHaveBeenCalledWith(expect.anything(), 'ws_1');
    expect(db.select).toHaveBeenCalled();
  });

  it('renders the global list for a super admin without adding a workspace filter', async () => {
    const { request } = buildApp({
      currentUser: { id: 'root', role: 'super_admin' },
      currentWorkspace: { id: 'ws_1', name: 'Alpha', type: 'team' },
      adminWorkspaces: [{ id: 'ws_1', name: 'Alpha', type: 'team', role: 'owner' }],
      selectResults: [[{
        id: 'client_1',
        name: 'Demo Client',
        redirectUris: JSON.stringify(['https://app.example.test/callback']),
        createdAt: 1710000000,
      }]],
    });

    const res = await request('/admin/clients');

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Demo Client');
    expect(html).toContain('/admin/clients/client_1');
    expect(eqMock).not.toHaveBeenCalled();
  });

  it('renders the new client form from the dedicated route', async () => {
    const { request } = buildApp({
      currentUser: { id: 'root', role: 'super_admin' },
      currentWorkspace: null,
      adminWorkspaces: [],
    });

    const res = await request('/admin/clients/new');

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('New OAuth Client');
    expect(html).toContain('Application Name *');
  });

  it('denies access to a client that is not manageable by the current user', async () => {
    const { request } = buildApp({
      currentUser: { id: 'admin_1', role: 'admin' },
      currentWorkspace: { id: 'ws_1', name: 'Alpha', type: 'team' },
      adminWorkspaces: [{ id: 'ws_1', name: 'Alpha', type: 'team', role: 'owner' }],
      selectResults: [[{
        id: 'client_1',
        name: 'External Client',
        workspaceId: 'ws_2',
        redirectUris: JSON.stringify(['https://external.example.test/callback']),
        allowedScopes: JSON.stringify(['openid']),
        tokenEndpointAuthMethod: 'none',
        createdAt: 1710000000,
      }]],
    });

    const res = await request('/admin/clients/client_1');

    expect(res.status).toBe(403);
    expect(await res.text()).toContain('Access Denied');
  });

  it('denies access to client details when no current user is present', async () => {
    const { request } = buildApp({
      currentUser: null,
      currentWorkspace: { id: 'ws_1', name: 'Alpha', type: 'team' },
      adminWorkspaces: [{ id: 'ws_1', name: 'Alpha', type: 'team', role: 'owner' }],
      selectResults: [[{
        id: 'client_1',
        name: 'External Client',
        workspaceId: 'ws_2',
        redirectUris: JSON.stringify(['https://external.example.test/callback']),
        allowedScopes: JSON.stringify(['openid']),
        tokenEndpointAuthMethod: 'none',
        createdAt: 1710000000,
      }]],
    });

    const res = await request('/admin/clients/client_1');

    expect(res.status).toBe(403);
    expect(await res.text()).toContain('Access Denied');
  });

  it('consumes a flashed client secret once', async () => {
    const flashStore = makeFlashStore({
      'flash:secret:flash_1': 'super-secret',
    });
    const { request, flashStore: store } = buildApp({
      currentUser: { id: 'root', role: 'super_admin' },
      currentWorkspace: null,
      adminWorkspaces: [],
      selectResults: [[{
        id: 'client_1',
        name: 'Confidential Client',
        workspaceId: 'ws_1',
        redirectUris: JSON.stringify(['https://app.example.test/callback']),
        allowedScopes: JSON.stringify(['openid', 'profile']),
        tokenEndpointAuthMethod: 'client_secret_post',
        clientSecretHash: 'sha256:existing',
        createdAt: 1710000000,
      }], [{
        id: 'client_1',
        name: 'Confidential Client',
        workspaceId: 'ws_1',
        redirectUris: JSON.stringify(['https://app.example.test/callback']),
        allowedScopes: JSON.stringify(['openid', 'profile']),
        tokenEndpointAuthMethod: 'client_secret_post',
        clientSecretHash: 'sha256:existing',
        createdAt: 1710000000,
      }]],
      flashStore,
    });

    const first = await request('/admin/clients/client_1?flash=flash_1');
    const firstHtml = await first.text();
    expect(firstHtml).toContain('super-secret');
    expect(store.get).toHaveBeenCalledWith('flash:secret:flash_1');
    expect(store.delete).toHaveBeenCalledWith('flash:secret:flash_1');

    const second = await request('/admin/clients/client_1?flash=flash_1');
    const secondHtml = await second.text();
    expect(secondHtml).not.toContain('super-secret');
  });

  it('creates a public client without flashing a secret', async () => {
    generateIdMock.mockReturnValueOnce('client_public');
    const { request, insertValuesMock } = buildApp({
      currentUser: { id: 'admin_1', role: 'admin' },
      currentWorkspace: { id: 'ws_1', name: 'Alpha', type: 'team' },
      adminWorkspaces: [{ id: 'ws_1', name: 'Alpha', type: 'team', role: 'owner' }],
    });

    const res = await request('/admin/clients', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        name: 'Public App',
        redirectUris: 'https://app.example.test/callback',
        scopes: 'openid profile email',
        clientType: 'public',
      }),
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/clients/client_public');
    expect(insertValuesMock).toHaveBeenCalledWith(expect.objectContaining({
      id: 'client_public',
      name: 'Public App',
      tokenEndpointAuthMethod: 'none',
      clientSecretHash: '',
      redirectUris: JSON.stringify(['https://app.example.test/callback']),
      allowedScopes: JSON.stringify(['openid', 'profile', 'email']),
    }));
  });

  it('creates a confidential client and redirects with a flash nonce', async () => {
    generateIdMock
      .mockReturnValueOnce('client_confidential')
      .mockReturnValueOnce('secret_value')
      .mockReturnValueOnce('flash_1');
    const { request, insertValuesMock, flashStore } = buildApp({
      currentUser: { id: 'admin_1', role: 'admin' },
      currentWorkspace: { id: 'ws_1', name: 'Alpha', type: 'team' },
      adminWorkspaces: [{ id: 'ws_1', name: 'Alpha', type: 'team', role: 'owner' }],
    });

    const res = await request('/admin/clients', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        name: 'Confidential App',
        redirectUris: 'https://app.example.test/callback',
        scopes: 'openid profile',
        clientType: 'confidential',
      }),
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/clients/client_confidential?flash=flash_1');
    expect(insertValuesMock).toHaveBeenCalledWith(expect.objectContaining({
      id: 'client_confidential',
      tokenEndpointAuthMethod: 'client_secret_post',
      clientSecretHash: 'sha256:secret_value',
    }));
    expect(flashStore.put).toHaveBeenCalledWith('flash:secret:flash_1', 'secret_value', { expirationTtl: 60 });
  });

  it('serializes scopes and enforces access on client updates', async () => {
    const { request, updateSetMock } = buildApp({
      currentUser: { id: 'admin_1', role: 'admin' },
      currentWorkspace: { id: 'ws_1', name: 'Alpha', type: 'team' },
      adminWorkspaces: [{ id: 'ws_1', name: 'Alpha', type: 'team', role: 'owner' }],
      selectResults: [[{
        id: 'client_1',
        name: 'Editable Client',
        workspaceId: 'ws_1',
        redirectUris: JSON.stringify(['https://app.example.test/callback']),
        allowedScopes: JSON.stringify(['openid']),
        tokenEndpointAuthMethod: 'client_secret_post',
        createdAt: 1710000000,
      }]],
    });

    const res = await request('/admin/clients/client_1/update', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        redirectUris: 'https://app.example.test/callback\nhttps://app.example.test/alt',
        scopes: 'profile email profile',
      }),
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/clients/client_1');
    expect(updateSetMock).toHaveBeenCalledWith(expect.objectContaining({
      redirectUris: JSON.stringify(['https://app.example.test/callback', 'https://app.example.test/alt']),
      allowedScopes: JSON.stringify(['profile', 'email']),
    }));
  });

  it('rejects regeneration for public clients and redirects confidential clients with a flash nonce', async () => {
    generateIdMock
      .mockReturnValueOnce('flash_2')
      .mockReturnValueOnce('new_secret');
    const { request: publicRequest } = buildApp({
      currentUser: { id: 'admin_1', role: 'admin' },
      currentWorkspace: { id: 'ws_1', name: 'Alpha', type: 'team' },
      adminWorkspaces: [{ id: 'ws_1', name: 'Alpha', type: 'team', role: 'owner' }],
      selectResults: [[{
        id: 'client_public',
        name: 'Public Client',
        workspaceId: 'ws_1',
        redirectUris: JSON.stringify(['https://app.example.test/callback']),
        allowedScopes: JSON.stringify(['openid']),
        tokenEndpointAuthMethod: 'none',
        createdAt: 1710000000,
      }]],
    });

    const publicRes = await publicRequest('/admin/clients/client_public/regenerate', {
      method: 'POST',
    });

    expect(publicRes.status).toBe(400);
    expect(await publicRes.text()).toContain('Public clients do not use client secrets');

    const confidentialFlashStore = makeFlashStore();
    generateIdMock
      .mockReturnValueOnce('new_secret')
      .mockReturnValueOnce('flash_2');
    const confidential = buildApp({
      currentUser: { id: 'admin_1', role: 'admin' },
      currentWorkspace: { id: 'ws_1', name: 'Alpha', type: 'team' },
      adminWorkspaces: [{ id: 'ws_1', name: 'Alpha', type: 'team', role: 'owner' }],
      selectResults: [[{
        id: 'client_secret',
        name: 'Secret Client',
        workspaceId: 'ws_1',
        redirectUris: JSON.stringify(['https://app.example.test/callback']),
        allowedScopes: JSON.stringify(['openid']),
        tokenEndpointAuthMethod: 'client_secret_post',
        createdAt: 1710000000,
      }]],
      flashStore: confidentialFlashStore,
    });

    const confidentialRes = await confidential.request('/admin/clients/client_secret/regenerate', {
      method: 'POST',
    });

    expect(confidentialRes.status).toBe(302);
    expect(confidentialRes.headers.get('location')).toContain('/admin/clients/client_secret?flash=');
    expect(confidentialFlashStore.put).toHaveBeenCalledWith(
      expect.stringMatching(/^flash:secret:/),
      expect.any(String),
      { expirationTtl: 60 },
    );
  });

  it('logs an audit event when deleting a manageable client', async () => {
    const { request } = buildApp({
      currentUser: { id: 'admin_1', role: 'admin' },
      currentWorkspace: { id: 'ws_1', name: 'Alpha', type: 'team' },
      adminWorkspaces: [{ id: 'ws_1', name: 'Alpha', type: 'team', role: 'owner' }],
      selectResults: [[{
        id: 'client_1',
        name: 'Deletable Client',
        workspaceId: 'ws_1',
        redirectUris: JSON.stringify(['https://app.example.test/callback']),
        allowedScopes: JSON.stringify(['openid']),
        tokenEndpointAuthMethod: 'client_secret_post',
        createdAt: 1710000000,
      }]],
    });

    const res = await request('/admin/clients/client_1/delete', {
      method: 'POST',
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/clients');
    expect(auditLogMock).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'admin_1',
      action: 'oauth_client_deleted',
      metadata: { clientId: 'client_1' },
    }));
  });
});
