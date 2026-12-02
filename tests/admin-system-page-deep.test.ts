import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const createDbMock = vi.fn();
const auditLogMock = vi.fn();
const updateSubscriptionMock = vi.fn();
const webhookTriggerMock = vi.fn();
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

vi.mock('../src/services/webhook', () => ({
  WebhookService: vi.fn(function MockWebhookService() {
    return {
      trigger: webhookTriggerMock,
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
  const selectQueue = [...selectResults];
  const selectMock = vi.fn(() => makeSelectChain(selectQueue.shift() ?? []));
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
    selectResults?: unknown[];
  },
) {
  const { systemRouter } = await import('../src/routes/admin/system');
  const role = options?.role ?? 'super_admin';
  const currentUserId = options?.currentUserId ?? (role === 'super_admin' ? 'root' : 'user_1');
  const { selectMock } = makeDb(options?.selectResults ?? []);

  auditLogMock.mockReset();
  updateSubscriptionMock.mockReset();
  webhookTriggerMock.mockReset();

  const app = new Hono<{ Bindings: any }>();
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
      get: vi.fn().mockResolvedValue(null),
      put: vi.fn().mockResolvedValue(undefined),
    },
    ENCRYPTION_KEY: 'enc-key',
  } as never);

  return {
    res,
    selectMock,
  };
}

describe('admin system page deep coverage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders tenant list branches for empty and populated states', async () => {
    const empty = await requestSystem('/tenants', undefined, {
      selectResults: [[]],
    });
    expect(empty.res.status).toBe(200);
    expect(await empty.res.text()).toContain('No tenants found');

    const populated = await requestSystem('/tenants', undefined, {
      selectResults: [[{
        id: 'tenant_1',
        name: 'Acme Corp',
        slug: 'acme',
        customDomain: 'acme.example.com',
        createdAt: 1700000000,
      }]],
    });
    const html = await populated.res.text();
    expect(html).toContain('Acme Corp');
    expect(html).toContain('acme.example.com');
    expect(html).toContain('acme');
  });

  it('renders workspace list branches for empty and populated states', async () => {
    const empty = await requestSystem('/workspaces', undefined, {
      selectResults: [[], []],
    });
    expect(empty.res.status).toBe(200);
    expect(await empty.res.text()).toContain('No workspaces found');

    const populated = await requestSystem('/workspaces', undefined, {
      selectResults: [[{
        id: 'ws_1',
        name: 'Alpha',
        slug: 'alpha',
        type: 'team',
        avatarUrl: null,
        createdAt: 1700000000,
      }], [
        { workspaceId: 'ws_1', count: 3 },
      ]],
    });
    const html = await populated.res.text();
    expect(html).toContain('Alpha');
    expect(html).toContain('team');
    expect(html).toContain('3 members');
  });

  it('renders the users page empty state and a populated row', async () => {
    const empty = await requestSystem('/users', undefined, {
      selectResults: [[]],
    });
    expect(empty.res.status).toBe(200);
    expect(await empty.res.text()).toContain('No users found');

    const populated = await requestSystem('/users', undefined, {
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
    const html = await populated.res.text();
    expect(html).toContain('Alice');
    expect(html).toContain('admin');
    expect(html).toContain('View');
  });

  it('falls back to the free tier for expired subscriptions', async () => {
    const now = Math.floor(Date.now() / 1000);
    const { res } = await requestSystem('/subscriptions', undefined, {
      selectResults: [
        [{
          id: 'ws_1',
          name: 'Alpha',
          slug: 'alpha',
          type: 'team',
          avatarUrl: null,
          createdAt: 1700000000,
        }, {
          id: 'ws_2',
          name: 'Beta',
          slug: 'beta',
          type: 'personal',
          avatarUrl: null,
          createdAt: 1700000100,
        }],
        [
          { workspaceId: 'ws_1', tier: 'enterprise', expiresAt: now + 3600 },
          { workspaceId: 'ws_2', tier: 'enterprise', expiresAt: now - 10 },
        ],
      ],
    });

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Alpha');
    expect(html).toContain('Beta');
    expect(html).toContain('💎 Enterprise');
    expect(html).toContain('⚡ Free');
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

  it('keeps deleting a user when webhook delivery fails', async () => {
    webhookTriggerMock.mockRejectedValueOnce(new Error('webhook down'));

    const { res, selectMock } = await requestSystem('/users/user_2/delete', {
      method: 'POST',
    }, {
      selectResults: [[{
        id: 'user_2',
        tenantId: 'tenant_1',
        email: 'member@example.com',
      }]],
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/system/users?deleted=1');
    expect(selectMock).toHaveBeenCalledTimes(1);
    expect(webhookTriggerMock).toHaveBeenCalledWith('tenant_1', 'user.deleted', {
      userId: 'user_2',
      email: 'member@example.com',
      deletedBy: 'root',
    });
    expect(auditLogMock).toHaveBeenCalledWith(expect.objectContaining({
      action: 'user_delete',
      metadata: { targetUserId: 'user_2' },
    }));
  });
});
