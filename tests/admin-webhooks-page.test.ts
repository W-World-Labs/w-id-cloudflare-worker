import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const createDbMock = vi.fn();
const eqMock = vi.fn((left: unknown, right: unknown) => ({ left, right }));
const andMock = vi.fn((...parts: unknown[]) => ({ parts }));
const descMock = vi.fn((value: unknown) => ({ value }));
const auditLogMock = vi.fn();
const generateIdMock = vi.fn();
const encryptMock = vi.fn(async (value: string) => `encrypted:${value}`);
const getTenantMock = vi.fn();

vi.mock('../src/db/client', () => ({
  createDb: createDbMock,
}));

vi.mock('drizzle-orm', () => ({
  eq: eqMock,
  and: andMock,
  desc: descMock,
}));

vi.mock('../src/middleware/domain', () => ({
  getTenant: getTenantMock,
}));

vi.mock('../src/services/audit', () => ({
  AuditService: vi.fn(function MockAuditService() {
    return {
      log: auditLogMock,
    };
  }),
}));

vi.mock('../src/services/crypto', () => ({
  generateId: generateIdMock,
  encrypt: encryptMock,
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
  };
});

type QueryChain = {
  from: ReturnType<typeof vi.fn>;
  where: ReturnType<typeof vi.fn>;
  orderBy: ReturnType<typeof vi.fn>;
  then: Promise<unknown[]>['then'];
  catch: Promise<unknown[]>['catch'];
  finally: Promise<unknown[]>['finally'];
};

function makeSelectChain(rows: unknown[]): QueryChain {
  const resolved = Promise.resolve(rows);
  const chain: any = {
    from: vi.fn(() => chain),
    where: vi.fn(() => chain),
    orderBy: vi.fn(() => resolved),
    then: resolved.then.bind(resolved),
    catch: resolved.catch.bind(resolved),
    finally: resolved.finally.bind(resolved),
  };

  return chain;
}

function makeDb(selectRows: unknown[][] = [[]]) {
  const selectChains = selectRows.map((rows) => makeSelectChain(rows));
  const insertValuesMock = vi.fn(async () => undefined);
  const deleteWhereMock = vi.fn(async () => undefined);

  const db = {
    select: vi.fn(() => selectChains.shift() ?? makeSelectChain([])),
    insert: vi.fn(() => ({
      values: insertValuesMock,
    })),
    delete: vi.fn(() => ({
      where: deleteWhereMock,
    })),
  };

  createDbMock.mockReturnValue(db as never);

  return {
    db,
    insertValuesMock,
    deleteWhereMock,
  };
}

async function requestWebhooks(
  path: string,
  init?: RequestInit,
  options?: {
    currentWorkspace?: { id?: string; name: string; type: string } | null;
    currentUser?: { id: string; role: string };
    adminWorkspaces?: Array<{ id: string; name: string; type: string }>;
    selectRows?: unknown[][];
    flashSecret?: string | null;
  },
) {
  const { webhooksRouter } = await import('../src/routes/admin/webhooks');
  const { db, insertValuesMock, deleteWhereMock } = makeDb(options?.selectRows ?? [[]]);
  const kvGetMock = vi.fn().mockResolvedValue(options?.flashSecret ?? null);
  const kvDeleteMock = vi.fn().mockResolvedValue(undefined);
  const kvPutMock = vi.fn().mockResolvedValue(undefined);
  const app = new Hono<{ Bindings: any }>();

  getTenantMock.mockReturnValue({
    id: 'tenant_1',
    name: 'Acme Corp',
    slug: 'acme',
  });
  generateIdMock.mockImplementation((length = 24) => {
    if (length === 32) return 'secret_123';
    if (length === 16) return 'flash_123';
    return 'webhook_123';
  });

  app.use('*', async (c, next) => {
    c.set('currentUser' as never, options?.currentUser ?? { id: 'root', role: 'super_admin' });
    c.set('currentWorkspace' as never, options?.currentWorkspace ?? null);
    c.set('adminWorkspaces' as never, options?.adminWorkspaces ?? []);
    await next();
  });

  app.route('/admin/webhooks', webhooksRouter);

  const res = await app.request(path, init, {
    DB: {},
    SESSIONS: {
      get: kvGetMock,
      put: kvPutMock,
      delete: kvDeleteMock,
    },
    ENCRYPTION_KEY: 'enc-key',
  } as any);

  return {
    res,
    db,
    insertValuesMock,
    deleteWhereMock,
    kvGetMock,
    kvDeleteMock,
    kvPutMock,
  };
}

describe('admin webhooks page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('lists workspace-scoped webhooks and renders the empty state when there are none', async () => {
    const { res, db } = await requestWebhooks('/admin/webhooks', undefined, {
      currentWorkspace: { id: 'ws_1', name: 'Alpha', type: 'team' },
      selectRows: [[]],
    });

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('No webhooks configured. Create one to receive event notifications.');
    expect(db.select).toHaveBeenCalledTimes(1);
    expect(eqMock).toHaveBeenCalledWith(expect.anything(), 'ws_1');
    expect(db.select.mock.results[0]?.value.where).toHaveBeenCalledWith(expect.objectContaining({
      left: expect.anything(),
      right: 'ws_1',
    }));
  });

  it('consumes a flash nonce secret once and deletes it', async () => {
    const { res, kvGetMock, kvDeleteMock } = await requestWebhooks('/admin/webhooks?flash=flash_123', undefined, {
      flashSecret: 'secret-value',
    });

    const html = await res.text();
    expect(html).toContain('Webhook Secret (一次性展示)');
    expect(html).toContain('secret-value');
    expect(kvGetMock).toHaveBeenCalledWith('flash:webhook_secret:flash_123');
    expect(kvDeleteMock).toHaveBeenCalledWith('flash:webhook_secret:flash_123');
  });

  it('renders the new webhook creation form', async () => {
    const { res } = await requestWebhooks('/admin/webhooks/new');

    const html = await res.text();
    expect(html).toContain('New Webhook');
    expect(html).toContain('Endpoint URL *');
    expect(html).toContain('user.created');
    expect(html).toContain('Create Webhook');
  });

  it('stores an encrypted secret, normalizes events, saves a flash nonce, and redirects', async () => {
    const { res, insertValuesMock, kvPutMock } = await requestWebhooks('/admin/webhooks', {
      method: 'POST',
      body: new URLSearchParams({
        description: 'My webhook',
        url: 'https://example.com/webhooks',
        events: 'user.created',
      }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    }, {
      currentWorkspace: { id: 'ws_1', name: 'Alpha', type: 'team' },
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/webhooks?flash=flash_123');
    expect(encryptMock).toHaveBeenCalledWith('secret_123', 'enc-key');
    expect(insertValuesMock).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: 'tenant_1',
      workspaceId: 'ws_1',
      url: 'https://example.com/webhooks',
      events: JSON.stringify(['user.created']),
      secretHash: 'encrypted:secret_123',
    }));
    expect(kvPutMock).toHaveBeenCalledWith('flash:webhook_secret:flash_123', 'secret_123', { expirationTtl: 60 });
  });

  it('scopes deletes to the current workspace and logs the workspace context', async () => {
    const { res, deleteWhereMock } = await requestWebhooks('/admin/webhooks/wh_1/delete', {
      method: 'POST',
    }, {
      currentWorkspace: { id: 'ws_1', name: 'Alpha', type: 'team' },
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/webhooks');
    expect(andMock).toHaveBeenCalledWith(
      expect.objectContaining({ left: expect.anything(), right: 'wh_1' }),
      expect.objectContaining({ left: expect.anything(), right: 'ws_1' }),
    );
    expect(deleteWhereMock).toHaveBeenCalledWith(expect.objectContaining({
      parts: expect.any(Array),
    }));
    expect(auditLogMock).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'root',
      action: 'webhook_deleted',
      metadata: { webhookId: 'wh_1' },
      workspaceId: 'ws_1',
    }));
  });
});
