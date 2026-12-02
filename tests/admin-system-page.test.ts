import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const createDbMock = vi.fn();
const auditLogMock = vi.fn();
const updateSubscriptionMock = vi.fn();
const eqMock = vi.fn((left: unknown, right: unknown) => ({ left, right }));
const descMock = vi.fn((value: unknown) => ({ value }));
const inArrayMock = vi.fn((left: unknown, right: unknown) => ({ left, right }));
const sqlMock = vi.fn((strings: TemplateStringsArray, ...values: unknown[]) => ({ strings, values }));

vi.mock('../src/db/client', () => ({
  createDb: createDbMock,
}));

vi.mock('drizzle-orm', () => ({
  eq: eqMock,
  desc: descMock,
  inArray: inArrayMock,
  sql: sqlMock,
}));

vi.mock('../src/services/audit', () => ({
  AuditService: vi.fn(function MockAuditService() {
    return {
      log: auditLogMock,
    };
  }),
}));

vi.mock('../src/services/workspace', () => ({
  WorkspaceService: vi.fn(function MockWorkspaceService() {
    return {
      updateSubscription: updateSubscriptionMock,
    };
  }),
}));

vi.mock('../src/routes/admin/shared', async () => {
  const actual = await vi.importActual<typeof import('../src/routes/admin/shared')>('../src/routes/admin/shared');

  return {
    ...actual,
    adminStyles: '',
    themeScript: '',
    footer: '<footer data-testid="footer"></footer>',
    scripts: '<script data-testid="scripts"></script>',
    sidebarThemeToggle: '',
    logoBase64: '',
  };
});

type SelectChain = {
  from: ReturnType<typeof vi.fn>;
  where: ReturnType<typeof vi.fn>;
  orderBy: ReturnType<typeof vi.fn>;
  groupBy: ReturnType<typeof vi.fn>;
  limit: ReturnType<typeof vi.fn>;
  leftJoin: ReturnType<typeof vi.fn>;
};

function makeSelectChain(result: unknown) {
  const resolved = Promise.resolve(result);
  const chain: SelectChain & PromiseLike<unknown> = {
    from: vi.fn(() => chain),
    where: vi.fn(() => chain),
    orderBy: vi.fn(() => chain),
    groupBy: vi.fn(() => chain),
    limit: vi.fn(() => resolved),
    leftJoin: vi.fn(() => chain),
    then: resolved.then.bind(resolved),
  };

  return chain;
}

function makeDb(selectResults: unknown[] = []) {
  const selectMock = vi.fn(() => makeSelectChain(selectResults.shift() ?? []));
  const updateWhereMock = vi.fn(async () => undefined);
  const deleteWhereMock = vi.fn(async () => undefined);

  const db = {
    select: selectMock,
    update: vi.fn(() => ({
      set: vi.fn(() => ({
        where: updateWhereMock,
      })),
    })),
    delete: vi.fn(() => ({
      where: deleteWhereMock,
    })),
  };

  createDbMock.mockReturnValue(db as never);

  return {
    db,
    selectMock,
    updateWhereMock,
    deleteWhereMock,
  };
}

async function requestSystem(
  path: string,
  init?: RequestInit,
  options?: {
    role?: 'admin' | 'super_admin';
    currentUserId?: string;
    cacheValue?: string | null;
    selectResults?: unknown[];
    sessionsGetMock?: ReturnType<typeof vi.fn>;
    sessionsPutMock?: ReturnType<typeof vi.fn>;
    workspaceUpdateSubscriptionMock?: typeof updateSubscriptionMock;
  },
) {
  const { systemRouter } = await import('../src/routes/admin/system');
  const app = new Hono<{ Bindings: any }>();
  const role = options?.role ?? 'super_admin';
  const currentUserId = options?.currentUserId ?? (role === 'super_admin' ? 'root' : 'user_1');
  const { selectMock } = makeDb(options?.selectResults ?? []);
  const sessionsGet = options?.sessionsGetMock ?? vi.fn().mockResolvedValue(options?.cacheValue ?? null);
  const sessionsPut = options?.sessionsPutMock ?? vi.fn().mockResolvedValue(undefined);

  updateSubscriptionMock.mockClear();

  app.use('*', async (c, next) => {
    c.set('currentUser' as never, { id: currentUserId, role } as never);
    c.set('currentWorkspace' as never, null);
    c.set('adminWorkspaces' as never, [] as never);
    await next();
  });

  app.route('/admin/system', systemRouter);
  const fullPath = path === '/' ? '/admin/system' : `/admin/system${path}`;

  const res = await app.request(fullPath, init, {
    DB: {} as never,
    SESSIONS: {
      get: sessionsGet,
      put: sessionsPut,
    },
    ENCRYPTION_KEY: 'enc-key',
  } as never);

  return {
    res,
    selectMock,
    sessionsGet,
    sessionsPut,
  };
}

describe('admin system page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('denies non-super-admin access with the access denied page', async () => {
    const { res } = await requestSystem('/', undefined, { role: 'admin' });

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Super Admin Required');
    expect(html).toContain('Only platform super administrators can access this area.');
  });

  it('serves the cached overview snapshot without querying the database', async () => {
    const cached = {
      totalUsers: 9,
      totalSessions: 8,
      totalClients: 7,
      totalTenants: 6,
      totalWorkspaces: 5,
      totalAuditLogs: 4,
      totalWebhooks: 3,
      superAdmins: 2,
      recentUsers: [],
      recentActivity: [],
      roleDistribution: [],
      workspaceTypes: [],
    };
    const { res, selectMock, sessionsPut } = await requestSystem('/', undefined, {
      cacheValue: JSON.stringify(cached),
    });

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('<div class="stat-value">9</div>');
    expect(html).toContain('<div class="stat-value success">8</div>');
    expect(selectMock).not.toHaveBeenCalled();
    expect(sessionsPut).not.toHaveBeenCalled();
  });

  it('builds a fresh overview snapshot and stores it in cache when the snapshot is missing', async () => {
    const selectResults = [
      [{ count: 9 }],
      [{ count: 8 }],
      [{ count: 7 }],
      [{ count: 6 }],
      [{ count: 5 }],
      [{ count: 4 }],
      [{ count: 3 }],
      [{ count: 2 }],
      [{ id: 'user_1', email: 'alice@example.com', displayName: 'Alice', role: 'admin', avatarUrl: null, createdAt: 1700000000 }],
      [{ id: 'log_1', action: 'login', createdAt: 1700000100 }],
      [{ role: 'admin', count: 2 }],
      [{ type: 'team', count: 5 }],
    ];
    const { res, sessionsPut } = await requestSystem('/', undefined, {
      selectResults,
    });

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Alice');
    expect(html).toContain('login');
    expect(sessionsPut).toHaveBeenCalledWith(
      'admin:system:snapshot',
      expect.stringContaining('"totalUsers":9'),
      { expirationTtl: 60 },
    );
  });

  it('renders platform activity rows and the empty state', async () => {
    const rows = [
      { id: 'log_1', action: 'login', ipAddress: '203.0.113.7', userAgent: 'Browser/1.0', createdAt: 1700000000 },
    ];
    const withRows = await requestSystem('/activity', undefined, {
      selectResults: [rows],
    });
    expect(withRows.res.status).toBe(200);
    const html = await withRows.res.text();
    expect(html).toContain('Platform Activity');
    expect(html).toContain('login');
    expect(html).toContain('203.0.113.7');

    const empty = await requestSystem('/activity', undefined, {
      selectResults: [[]],
    });
    expect(await empty.res.text()).toContain('No activity logs yet');
  });

  it('renders subscription rows and updates the workspace tier', async () => {
    const { res } = await requestSystem('/subscriptions', undefined, {
      selectResults: [
        [{ id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', avatarUrl: null, createdAt: 1700000000 }],
        [{ workspaceId: 'ws_1', tier: 'enterprise', expiresAt: 1999999999 }],
      ],
    });

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Alpha');
    expect(html).toContain('Enterprise');
  });

  it('rejects a missing workspace when changing a subscription', async () => {
    const { res } = await requestSystem('/subscriptions/ws_missing/change', {
      method: 'POST',
      body: new URLSearchParams({ tier: 'enterprise' }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    }, {
      selectResults: [[]],
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/system/subscriptions?message=error');
    expect(updateSubscriptionMock).not.toHaveBeenCalled();
  });

  it('rejects an invalid subscription tier and accepts a valid tier', async () => {
    const invalid = await requestSystem('/subscriptions/ws_1/change', {
      method: 'POST',
      body: new URLSearchParams({ tier: 'invalid' }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    });
    expect(invalid.res.status).toBe(302);
    expect(invalid.res.headers.get('location')).toBe('/admin/system/subscriptions');

    const valid = await requestSystem('/subscriptions/ws_1/change', {
      method: 'POST',
      body: new URLSearchParams({ tier: 'enterprise' }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    }, {
      selectResults: [[{ id: 'ws_1', name: 'Alpha' }]],
    });
    expect(valid.res.status).toBe(302);
    expect(valid.res.headers.get('location')).toBe('/admin/system/subscriptions?message=changed');
    expect(updateSubscriptionMock).toHaveBeenCalledWith('ws_1', 'enterprise');
  });

  it('searches users by query and renders the result row', async () => {
    const { res, selectMock } = await requestSystem('/users?search=ali', undefined, {
      selectResults: [[{
        id: 'user_1',
        email: 'alice@example.com',
        displayName: 'Alice',
        role: 'admin',
        emailVerified: 1,
        mfaEnabled: 0,
        avatarUrl: null,
        createdAt: 1700000000,
      }]],
    });

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Alice');
    expect(html).toContain('alice@example.com');
    expect(selectMock).toHaveBeenCalledTimes(1);
    expect(sqlMock).toHaveBeenCalled();
  });

  it('promotes users, blocks self-demotion, and redirects missing users from detail view', async () => {
    const promote = await requestSystem('/users/user_2/promote', {
      method: 'POST',
    });
    expect(promote.res.status).toBe(302);
    expect(promote.res.headers.get('location')).toBe('/admin/system/users?promoted=1');

    const demote = await requestSystem('/users/root/demote', {
      method: 'POST',
    }, {
      currentUserId: 'root',
    });
    expect(demote.res.status).toBe(302);
    expect(demote.res.headers.get('location')).toBe('/admin/system/users?error=cannot_demote_self');

    const missing = await requestSystem('/users/missing', undefined, {
      selectResults: [[]],
    });
    expect(missing.res.status).toBe(302);
    expect(missing.res.headers.get('location')).toBe('/admin/system/users');
  });

  it('blocks self-edit and self-delete requests', async () => {
    const edit = await requestSystem('/users/root', {
      method: 'POST',
      body: new URLSearchParams({ displayName: 'Root', role: 'admin' }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    }, {
      currentUserId: 'root',
    });
    expect(edit.res.status).toBe(302);
    expect(edit.res.headers.get('location')).toBe('/admin/system/users/root?message=cannot_edit_self');

    const del = await requestSystem('/users/root/delete', {
      method: 'POST',
    }, {
      currentUserId: 'root',
    });
    expect(del.res.status).toBe(302);
    expect(del.res.headers.get('location')).toBe('/admin/system/users?error=cannot_delete_self');
  });
});
