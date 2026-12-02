import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const createDbMock = vi.fn();
const eqMock = vi.fn((left: unknown, right: unknown) => ({ left, right }));
const descMock = vi.fn((value: unknown) => ({ value }));

vi.mock('../src/db/client', () => ({
  createDb: createDbMock,
}));

vi.mock('drizzle-orm', () => ({
  eq: eqMock,
  desc: descMock,
}));

function makeQuery(rows: unknown[]) {
  const query: any = {
    from: vi.fn(() => query),
    leftJoin: vi.fn(() => query),
    where: vi.fn(() => query),
    orderBy: vi.fn(() => query),
    limit: vi.fn(async () => rows),
  };

  const select = vi.fn(() => query);
  createDbMock.mockReturnValue({ select });

  return { select, query };
}

async function renderLogsPage(options: {
  currentWorkspace?: { id?: string; name: string; type: string } | null;
  currentUser?: { id: string; role: string };
  adminWorkspaces?: Array<{ id: string; name: string; type: string }>;
  rows: Array<{
    log: {
      id: string;
      action: string;
      workspaceId: string | null;
      userId: string;
      ipAddress: string | null;
      userAgent: string | null;
      metadata: string | null;
      createdAt: number;
    };
    user: { email: string | null; displayName: string | null } | null;
  }>;
}) {
  const { logsRouter } = await import('../src/routes/admin/logs');
  const { query } = makeQuery(options.rows);
  const app = new Hono<{ Bindings: any }>();

  app.use('*', async (c, next) => {
    c.set('currentUser' as never, options.currentUser ?? { id: 'root', role: 'super_admin' });
    c.set('currentWorkspace' as never, options.currentWorkspace ?? null);
    c.set('adminWorkspaces' as never, options.adminWorkspaces ?? []);
    await next();
  });
  app.route('/admin/logs', logsRouter);

  const res = await app.request('/admin/logs', {}, { DB: {} } as any);
  return { res, query };
}

describe('admin logs page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('scopes the query to the current workspace when one is present', async () => {
    const { query } = await renderLogsPage({
      currentWorkspace: { id: 'ws_1', name: 'Alpha', type: 'team' },
      rows: [],
    });

    expect(eqMock).toHaveBeenCalledWith(expect.anything(), 'ws_1');
    expect(query.where).toHaveBeenCalledWith(expect.objectContaining({ left: expect.anything(), right: 'ws_1' }));
  });

  it('leaves the query unscoped when there is no current workspace', async () => {
    const { query } = await renderLogsPage({
      currentWorkspace: null,
      rows: [],
    });

    expect(eqMock.mock.calls.some(([, right]) => right === 'ws_1')).toBe(false);
    expect(query.where).toHaveBeenCalledWith(undefined);
  });

  it('renders the empty state when there are no audit logs', async () => {
    const { res } = await renderLogsPage({
      currentWorkspace: null,
      rows: [],
    });

    const html = await res.text();
    expect(html).toContain('No audit logs yet.');
    expect(html).not.toContain('<table>');
  });

  it('formats oauth login metadata, method metadata, generic metadata, and malformed metadata', async () => {
    const { res } = await renderLogsPage({
      currentWorkspace: { id: 'ws_1', name: 'Alpha', type: 'team' },
      rows: [
        {
          log: {
            id: 'log_1',
            action: 'oauth_login',
            workspaceId: 'ws_1',
            userId: 'user_1',
            ipAddress: '127.0.0.1',
            userAgent: 'Browser',
            metadata: '{"clientName":"Acme App","method":"password"}',
            createdAt: 1700000000,
          },
          user: { email: 'owner@example.com', displayName: 'Owner' },
        },
        {
          log: {
            id: 'log_2',
            action: 'login',
            workspaceId: 'ws_1',
            userId: 'user_2',
            ipAddress: '127.0.0.1',
            userAgent: 'Browser',
            metadata: '{"method":"totp"}',
            createdAt: 1700000001,
          },
          user: { email: 'owner@example.com', displayName: 'Owner' },
        },
        {
          log: {
            id: 'log_3',
            action: 'login',
            workspaceId: 'ws_1',
            userId: 'user_3',
            ipAddress: '127.0.0.1',
            userAgent: 'Browser',
            metadata: '{"alpha":"1","beta":"2","gamma":"3"}',
            createdAt: 1700000002,
          },
          user: { email: 'owner@example.com', displayName: 'Owner' },
        },
        {
          log: {
            id: 'log_4',
            action: 'login',
            workspaceId: 'ws_1',
            userId: 'user_4',
            ipAddress: '127.0.0.1',
            userAgent: 'Browser',
            metadata: 'not-json <tag>',
            createdAt: 1700000003,
          },
          user: { email: 'owner@example.com', displayName: 'Owner' },
        },
      ],
    });

    const html = await res.text();
    expect(html).toContain('App: <strong>Acme App</strong>');
    expect(html).toContain('Method: totp');
    expect(html).toContain('alpha: 1, beta: 2');
    expect(html).not.toContain('gamma: 3');
    expect(html).toContain('not-json &lt;tag&gt;');
  });

  it('falls back to the user id when the user email is missing', async () => {
    const { res } = await renderLogsPage({
      currentWorkspace: { id: 'ws_1', name: 'Alpha', type: 'team' },
      rows: [
        {
          log: {
            id: 'log_1',
            action: 'login',
            workspaceId: 'ws_1',
            userId: 'user_abc123',
            ipAddress: '127.0.0.1',
            userAgent: 'Browser',
            metadata: null,
            createdAt: 1700000000,
          },
          user: { email: null, displayName: 'Anonymous' },
        },
      ],
    });

    const html = await res.text();
    expect(html).toContain('data-raw="user_abc123"');
    expect(html).not.toContain('data-raw="-"');
  });
});
