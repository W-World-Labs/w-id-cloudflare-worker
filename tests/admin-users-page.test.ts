import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const createDbMock = vi.fn();
const auditLogMock = vi.fn();
const webhookTriggerMock = vi.fn();
const eqMock = vi.fn((left: unknown, right: unknown) => ({ left, right }));
const descMock = vi.fn((value: unknown) => ({ value }));
const sqlMock = vi.fn((strings: TemplateStringsArray, ...values: unknown[]) => ({ strings, values }));

vi.mock('../src/db/client', () => ({
  createDb: createDbMock,
}));

vi.mock('drizzle-orm', () => ({
  eq: eqMock,
  desc: descMock,
  sql: sqlMock,
}));

vi.mock('../src/services/audit', () => ({
  AuditService: vi.fn(function MockAuditService() {
    return {
      log: auditLogMock,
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

vi.mock('../src/routes/admin/shared', () => ({
  adminStyles: '',
  themeScript: '',
  sidebar: () => '<nav data-testid="sidebar"></nav>',
  footer: '<footer data-testid="footer"></footer>',
  scripts: '<script data-testid="scripts"></script>',
  escapeHtml: (value: string | null | undefined) => String(value ?? ''),
  sensitiveValue: (value: string | null | undefined) => `<span data-sensitive>${String(value ?? '')}</span>`,
}));

type SelectChain = {
  from: ReturnType<typeof vi.fn>;
  where: ReturnType<typeof vi.fn>;
  orderBy: ReturnType<typeof vi.fn>;
  limit: ReturnType<typeof vi.fn>;
  then: Promise<unknown[]>['then'];
  catch: Promise<unknown[]>['catch'];
  finally: Promise<unknown[]>['finally'];
};

function makeSelectChain(rows: unknown[]): SelectChain {
  const resolved = Promise.resolve(rows);
  const chain: any = {
    from: vi.fn(() => chain),
    where: vi.fn(() => chain),
    orderBy: vi.fn(() => chain),
    limit: vi.fn(() => resolved),
    then: resolved.then.bind(resolved),
    catch: resolved.catch.bind(resolved),
    finally: resolved.finally.bind(resolved),
  };

  return chain;
}

function makeDb(selectRows: unknown[][] = [[]]) {
  const selectMock = vi.fn(() => makeSelectChain(selectRows.shift() ?? []));
  const updateSetMock = vi.fn(() => ({
    where: vi.fn(async () => undefined),
  }));
  const updateWhereMock = vi.fn(async () => undefined);
  const deleteWhereMock = vi.fn(async () => undefined);

  const db = {
    select: selectMock,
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
    updateSetMock,
    updateWhereMock,
    deleteWhereMock,
  };
}

function buildApp(options?: {
  currentUser?: { id: string; role: string };
  currentWorkspace?: { id?: string; name: string; type: string } | null;
  adminWorkspaces?: Array<{ id: string; name: string; type: string }>;
  selectRows?: unknown[][];
}) {
  const app = new Hono<{ Bindings: any }>();
  let mounted = false;

  app.use('/admin/users/*', async (c, next) => {
    c.set('currentUser' as never, options?.currentUser ?? { id: 'root', role: 'super_admin' });
    c.set('currentWorkspace' as never, options?.currentWorkspace ?? null);
    c.set('adminWorkspaces' as never, options?.adminWorkspaces ?? []);
    await next();
  });

  return {
    async request(path: string, init?: RequestInit) {
      if (!mounted) {
        const { usersRouter } = await import('../src/routes/admin/users');
        app.route('/admin/users', usersRouter);
        mounted = true;
      }
      return app.request(path, init, {
        DB: {},
        ENCRYPTION_KEY: 'enc-key',
      } as any);
    },
    ...makeDb(options?.selectRows ?? [[]]),
  };
}

describe('admin users route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('denies non-super-admin access to the user list', async () => {
    const { request } = buildApp({
      currentUser: { id: 'admin_1', role: 'admin' },
    });

    const res = await request('/admin/users');

    expect(res.status).toBe(403);
    expect(await res.text()).toContain('Access Denied');
    expect(createDbMock).toHaveBeenCalledTimes(1);
  });

  it('uses the default list path and renders the empty state when there are no users', async () => {
    const { request, db } = buildApp({
      selectRows: [[]],
    });

    const res = await request('/admin/users');

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('No users found');
    expect(db.select).toHaveBeenCalledTimes(1);
    expect(db.select.mock.results[0]?.value.from).toHaveBeenCalled();
    expect(db.select.mock.results[0]?.value.where).not.toHaveBeenCalled();
  });

  it('uses the search path when a query is provided', async () => {
    const { request, db } = buildApp({
      selectRows: [[{
        id: 'user_1',
        tenantId: 'tenant_1',
        email: 'alice@example.com',
        displayName: 'Alice Admin',
        avatarUrl: null,
        username: 'alice',
        role: 'admin',
        tier: 'enterprise',
        emailVerified: 1,
        createdAt: 1710000000,
      }]],
    });

    const res = await request('/admin/users?search=alice');

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Alice Admin');
    expect(html).toContain('alice@example.com');
    expect(db.select.mock.results[0]?.value.where).toHaveBeenCalledTimes(1);
    expect(sqlMock).toHaveBeenCalledTimes(1);
  });

  it('denies non-super-admin access to the user detail page', async () => {
    const { request } = buildApp({
      currentUser: { id: 'admin_1', role: 'admin' },
    });

    const res = await request('/admin/users/user_1');

    expect(res.status).toBe(403);
    expect(await res.text()).toContain('Access Denied');
  });

  it('redirects to the user list when the requested user is missing', async () => {
    const { request } = buildApp({
      selectRows: [[]],
    });

    const res = await request('/admin/users/missing-user');

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/users');
  });

  it('renders linked identities, OAuth logins, and active sessions on the detail page', async () => {
    const { request } = buildApp({
      selectRows: [
        [{
          id: 'user_1',
          tenantId: 'tenant_1',
          email: 'alice@example.com',
          displayName: 'Alice Admin',
          avatarUrl: null,
          username: 'alice',
          role: 'admin',
          tier: 'enterprise',
          emailVerified: 1,
          createdAt: 1710000000,
          updatedAt: 1710000000,
          mfaEnabled: 1,
        }],
        [{
          id: 'identity_1',
          userId: 'user_1',
          providerId: 'github',
          providerUserId: 'octo-123',
          createdAt: 1710000100,
        }],
        [{
          id: 'log_1',
          userId: 'user_1',
          action: 'oauth_login',
          metadata: JSON.stringify({ clientName: 'Web App' }),
          ipAddress: '192.0.2.10',
          createdAt: 1710000200,
        }],
        [{
          id: 'session_1',
          userId: 'user_1',
          ipAddress: '198.51.100.5',
          createdAt: 1710000300,
        }],
      ],
    });

    const res = await request('/admin/users/user_1');

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Linked Identities');
    expect(html).toContain('Github');
    expect(html).toContain('octo-123');
    expect(html).toContain('Recent OAuth Logins');
    expect(html).toContain('Web App');
    expect(html).toContain('Active Sessions');
    expect(html).toContain('session_1');
  });

  it('updates a user and logs the change', async () => {
    const { request, updateSetMock } = buildApp({
      selectRows: [[]],
    });

    const res = await request('/admin/users/user_1', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        displayName: 'Alice Updated',
        role: 'admin',
      }),
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/users/user_1?message=saved');
    expect(updateSetMock).toHaveBeenCalledWith(expect.objectContaining({
      displayName: 'Alice Updated',
      role: 'admin',
    }));
    expect(auditLogMock).toHaveBeenCalledWith(expect.objectContaining({
      action: 'user_update',
      metadata: { targetUserId: 'user_1', role: 'admin' },
    }));
  });

  it('blocks self-delete', async () => {
    const { request, db } = buildApp({
      currentUser: { id: 'user_1', role: 'super_admin' },
      selectRows: [[]],
    });

    const res = await request('/admin/users/user_1/delete', {
      method: 'POST',
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/users?message=cannot_delete_self');
    expect(db.delete).not.toHaveBeenCalled();
  });

  it('deletes a user, logs the audit entry, and ignores webhook failures', async () => {
    webhookTriggerMock.mockRejectedValueOnce(new Error('webhook down'));
    const { request, deleteWhereMock } = buildApp({
      selectRows: [[{
        id: 'user_2',
        tenantId: 'tenant_1',
        email: 'bob@example.com',
      }]],
    });

    const res = await request('/admin/users/user_2/delete', {
      method: 'POST',
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/users?message=deleted');
    expect(deleteWhereMock).toHaveBeenCalledTimes(1);
    expect(auditLogMock).toHaveBeenCalledWith(expect.objectContaining({
      action: 'user_delete',
      metadata: { targetUserId: 'user_2' },
    }));
    expect(webhookTriggerMock).toHaveBeenCalledWith(
      'tenant_1',
      'user.deleted',
      expect.objectContaining({
        userId: 'user_2',
        email: 'bob@example.com',
        deletedBy: 'root',
      }),
    );
  });

  it('rejects an invalid user tier and updates a valid one', async () => {
    const { request, updateSetMock } = buildApp({
      selectRows: [[]],
    });

    const invalid = await request('/admin/users/user_1/tier', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ tier: 'gold' }),
    });

    expect(invalid.status).toBe(302);
    expect(invalid.headers.get('location')).toBe('/admin/users');
    expect(updateSetMock).not.toHaveBeenCalled();

    const valid = await request('/admin/users/user_1/tier', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ tier: 'enterprise' }),
    });

    expect(valid.status).toBe(302);
    expect(valid.headers.get('location')).toBe('/admin/users');
    expect(updateSetMock).toHaveBeenCalledWith(expect.objectContaining({
      tier: 'enterprise',
    }));
  });
});
