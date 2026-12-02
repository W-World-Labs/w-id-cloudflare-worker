import { beforeEach, describe, expect, it, vi } from 'vitest';

const createDbMock = vi.fn();

vi.mock('../src/db/client', () => ({
  createDb: createDbMock,
}));

function makeAwaitableQuery(result: unknown) {
  const resolved = Promise.resolve(result);
  const chain: any = {
    from: vi.fn(() => chain),
    leftJoin: vi.fn(() => chain),
    where: vi.fn(() => chain),
    orderBy: vi.fn(() => chain),
    groupBy: vi.fn(() => chain),
    limit: vi.fn(() => resolved),
    then: resolved.then.bind(resolved),
    catch: resolved.catch.bind(resolved),
    finally: resolved.finally.bind(resolved),
  };

  return chain;
}

function makeDbWithSelectResults(results: unknown[]) {
  const select = vi.fn(() => makeAwaitableQuery(results.shift()));
  createDbMock.mockReturnValue({
    select,
  });

  return { select };
}

describe('admin runtime data paths', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('maps admin sessions into JSON-safe records', async () => {
    const rows = [{
      session: {
        id: 'sess_1',
        userId: 'user_1',
        ipAddress: '127.0.0.1',
        userAgent: 'Browser',
        createdAt: 1700000000,
        expiresAt: 1700600000,
      },
      user: {
        email: 'owner@example.com',
        role: 'admin',
        displayName: 'Owner',
      },
    }];

    const { select } = makeDbWithSelectResults([rows]);

    const { fetchAdminSessions } = await import('../src/routes/admin/runtime');
    const sessions = await fetchAdminSessions({
      env: { DB: {} },
    } as any);

    expect(sessions).toEqual([
      {
        id: 'sess_1',
        userId: 'user_1',
        email: 'owner@example.com',
        role: 'admin',
        displayName: 'Owner',
        ipAddress: '127.0.0.1',
        userAgent: 'Browser',
        createdAt: 1700000000,
        expiresAt: 1700600000,
      },
    ]);
    expect(select).toHaveBeenCalledTimes(1);
  });

  it('returns unscoped admin logs when no workspace filter is provided', async () => {
    const rows = [{
      log: {
        id: 'log_1',
        action: 'login',
        workspaceId: null,
        userId: 'user_1',
        ipAddress: '127.0.0.1',
        userAgent: 'Browser',
        metadata: '{"method":"password"}',
        createdAt: 1700000000,
      },
      user: {
        email: 'owner@example.com',
        displayName: 'Owner',
      },
    }];

    const query = makeAwaitableQuery(rows);
    const whereMock = vi.fn(() => query);
    query.where = whereMock;

    const select = vi.fn(() => query);
    createDbMock.mockReturnValue({ select });

    const { fetchAdminLogs } = await import('../src/routes/admin/runtime');
    const logs = await fetchAdminLogs({
      env: { DB: {} },
    } as any, null);

    expect(logs).toEqual([
      expect.objectContaining({
        id: 'log_1',
        workspaceId: null,
        userEmail: 'owner@example.com',
      }),
    ]);
    expect(whereMock).toHaveBeenCalledWith(undefined);
  });

  it('returns counts, distributions, and recent arrays for the system overview', async () => {
    const queries = [
      [{ count: 12 }],
      [{ count: 4 }],
      [{ count: 3 }],
      [{ count: 2 }],
      [{ count: 5 }],
      [{ count: 18 }],
      [{ count: 1 }],
      [{ count: 2 }],
      [{ id: 'user_2', email: 'b@example.com' }],
      [{ id: 'log_2', action: 'workspace_created' }],
      [{ role: 'admin', count: 8 }, { role: 'super_admin', count: 2 }],
      [{ type: 'team', count: 4 }, { type: 'system', count: 1 }],
    ];

    const select = vi.fn(() => makeAwaitableQuery(queries.shift()));
    createDbMock.mockReturnValue({ select });

    const { fetchAdminSystemOverview } = await import('../src/routes/admin/runtime');
    const overview = await fetchAdminSystemOverview({
      env: { DB: {} },
    } as any);

    expect(overview).toEqual({
      counts: {
        totalUsers: 12,
        totalSessions: 4,
        totalClients: 3,
        totalTenants: 2,
        totalWorkspaces: 5,
        totalAuditLogs: 18,
        totalWebhooks: 1,
        superAdmins: 2,
      },
      recentUsers: [{ id: 'user_2', email: 'b@example.com' }],
      recentActivity: [{ id: 'log_2', action: 'workspace_created' }],
      roleDistribution: [
        { role: 'admin', count: 8 },
        { role: 'super_admin', count: 2 },
      ],
      workspaceTypes: [
        { type: 'team', count: 4 },
        { type: 'system', count: 1 },
      ],
    });
    expect(select).toHaveBeenCalledTimes(12);
  });
});
