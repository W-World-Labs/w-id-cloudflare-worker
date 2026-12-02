import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const createDbMock = vi.fn();
const getMembersMock = vi.fn();

vi.mock('../src/db/client', () => ({
  createDb: createDbMock,
}));

vi.mock('../src/services/workspace', () => ({
  WorkspaceService: vi.fn(function MockWorkspaceService() {
    return {
      getMembers: getMembersMock,
    };
  }),
}));

type SelectQueueItem =
  | { kind: 'count-direct'; value: number }
  | { kind: 'count-where'; value: number }
  | { kind: 'rows'; value: any[] };

function buildDb(queue: SelectQueueItem[]) {
  const selectMock = vi.fn(() => {
    const next = queue.shift();
    if (!next) {
      throw new Error('Unexpected select call');
    }

    if (next.kind === 'count-direct') {
      return {
        from: () => Promise.resolve([{ count: next.value }]),
      };
    }

    if (next.kind === 'count-where') {
      return {
        from: () => ({
          where: async () => [{ count: next.value }],
        }),
      };
    }

    const chain: any = {
      where: () => chain,
      orderBy: () => chain,
      limit: async () => next.value,
    };

    return {
      from: () => chain,
    };
  });

  return {
    db: {
      select: selectMock,
    },
    selectMock,
  };
}

function buildApp(options: {
  currentWorkspace: { id: string; name: string; type: string; tier?: string } | null;
  adminWorkspaces?: Array<{ id: string; name: string; type: string }>;
  cacheValue?: string | null;
} & ({ queue: SelectQueueItem[]; members: any[] } | { queue?: never; members?: never })) {
  const app = new Hono<{ Bindings: any }>();
  const sessions = {
    get: vi.fn().mockResolvedValue(options.cacheValue ?? null),
    put: vi.fn().mockResolvedValue(undefined),
  };

  app.use('*', async (c, next) => {
    c.set('currentUser' as never, { id: 'admin_1', role: 'admin' } as never);
    c.set('currentWorkspace' as never, options.currentWorkspace as never);
    c.set('adminWorkspaces' as never, (options.adminWorkspaces ?? []) as never);
    await next();
  });

  return {
    app,
    sessions,
    async request(path: string) {
      const { dashboard } = await import('../src/routes/admin/dashboard');
      app.route('/admin', dashboard);
      return app.request(path, undefined, {
        DB: {} as never,
        SESSIONS: sessions as never,
      } as never);
    },
    queue: 'queue' in options ? options.queue : [],
    members: 'members' in options ? options.members : [],
  };
}

describe('admin dashboard page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getMembersMock.mockResolvedValue([]);
  });

  it('uses the cached stats snapshot without touching the DB', async () => {
    const { request } = buildApp({
      currentWorkspace: { id: 'ws_1', name: 'Alpha', type: 'team' },
      cacheValue: JSON.stringify({
        userCount: 9,
        sessionCount: 8,
        clientCount: 7,
        recentUsers: [],
      }),
    });

    const res = await request('/admin');

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Dashboard');
    expect(html).toContain('<div class="stat-value">9</div>');
    expect(html).toContain('<div class="stat-value">8</div>');
    expect(html).toContain('<div class="stat-value">7</div>');
    expect(createDbMock).not.toHaveBeenCalled();
    expect(getMembersMock).not.toHaveBeenCalled();
  });

  it('uses workspace membership counts and skips session lookups when a workspace has no members', async () => {
    const { app, sessions } = buildApp({
      currentWorkspace: { id: 'ws_1', name: 'Alpha', type: 'team' },
      adminWorkspaces: [{ id: 'ws_1', name: 'Alpha', type: 'team' }],
      queue: [{ kind: 'count-where', value: 0 }],
      members: [],
    });
    const { db, selectMock } = buildDb([{ kind: 'count-where', value: 0 }]);
    createDbMock.mockReturnValue(db as never);
    getMembersMock.mockResolvedValue([]);

    const { dashboard } = await import('../src/routes/admin/dashboard');
    app.route('/admin', dashboard);
    const res = await app.request('/admin', undefined, {
      DB: {} as never,
      SESSIONS: sessions as never,
    } as never);

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('No users yet');
    expect(html).toContain('<div class="stat-value">0</div>');
    expect(selectMock).toHaveBeenCalledTimes(1);
    expect(getMembersMock).toHaveBeenCalledWith('ws_1');
  });

  it('shows the setup panel when there are no OAuth clients', async () => {
    const { app, sessions } = buildApp({
      currentWorkspace: null,
      adminWorkspaces: [],
      queue: [
        { kind: 'count-direct', value: 3 },
        { kind: 'count-direct', value: 2 },
        { kind: 'count-direct', value: 0 },
        { kind: 'rows', value: [] },
      ],
      members: [],
    });
    const { db } = buildDb([
      { kind: 'count-direct', value: 3 },
      { kind: 'count-direct', value: 2 },
      { kind: 'count-direct', value: 0 },
      { kind: 'rows', value: [] },
    ]);
    createDbMock.mockReturnValue(db as never);
    getMembersMock.mockResolvedValue([]);

    const { dashboard } = await import('../src/routes/admin/dashboard');
    app.route('/admin', dashboard);
    const res = await app.request('/admin', undefined, {
      DB: {} as never,
      SESSIONS: sessions as never,
    } as never);

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Welcome! Complete your setup');
    expect(html).toContain('0/3');
    expect(html).toContain('Create OAuth Client');
  });

  it('renders masked recent users instead of raw email addresses', async () => {
    const { app, sessions } = buildApp({
      currentWorkspace: null,
      adminWorkspaces: [],
      queue: [
        { kind: 'count-direct', value: 1 },
        { kind: 'count-direct', value: 1 },
        { kind: 'count-direct', value: 1 },
        {
          kind: 'rows',
          value: [
            {
              id: 'user_1',
              email: 'alice@example.com',
              displayName: 'Alice Admin',
              role: 'admin',
              createdAt: 1710000000,
            },
          ],
        },
      ],
      members: [],
    });
    const { db } = buildDb([
      { kind: 'count-direct', value: 1 },
      { kind: 'count-direct', value: 1 },
      { kind: 'count-direct', value: 1 },
      {
        kind: 'rows',
        value: [
          {
            id: 'user_1',
            email: 'alice@example.com',
            displayName: 'Alice Admin',
            role: 'admin',
            createdAt: 1710000000,
          },
        ],
      },
    ]);
    createDbMock.mockReturnValue(db as never);
    getMembersMock.mockResolvedValue([]);

    const { dashboard } = await import('../src/routes/admin/dashboard');
    app.route('/admin', dashboard);
    const res = await app.request('/admin', undefined, {
      DB: {} as never,
      SESSIONS: sessions as never,
    } as never);

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Alice Admin');
    expect(html).toContain('data-sensitive');
    expect(html).toContain('Reveal user email');
    expect(html).toContain('data-masked="');
  });
});
