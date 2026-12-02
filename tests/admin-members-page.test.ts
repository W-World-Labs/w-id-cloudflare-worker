import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const createDbMock = vi.fn();
const getMembersMock = vi.fn();
const updateMemberStatusMock = vi.fn();
const updateMemberTierMock = vi.fn();

vi.mock('../src/db/client', () => ({
  createDb: createDbMock,
}));

vi.mock('../src/services/workspace', () => ({
  WorkspaceService: vi.fn(function MockWorkspaceService() {
    return {
      getMembers: getMembersMock,
      updateMemberStatus: updateMemberStatusMock,
      updateMemberTier: updateMemberTierMock,
    };
  }),
}));

function buildApp(currentWorkspace: any, userWorkspaces: any[] = []) {
  const app = new Hono<{ Bindings: any }>();

  app.use('/admin/members/*', async (c, next) => {
    c.set('currentUser' as never, { id: 'admin_1', role: 'admin' } as never);
    c.set('currentWorkspace' as never, currentWorkspace as never);
    c.set('adminWorkspaces' as never, userWorkspaces as never);
    await next();
  });

  return {
    async request(path: string, init?: RequestInit) {
      const { membersRouter } = await import('../src/routes/admin/members');
      app.route('/admin/members', membersRouter);
      return app.request(path, init, {
        DB: {} as never,
      } as never);
    },
  };
}

describe('admin members route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createDbMock.mockReturnValue({
      select: () => ({
        from: () => ({
          where: async () => [],
        }),
      }),
    });
  });

  it('renders an empty state when no workspace is selected', async () => {
    const { request } = buildApp(null, []);

    const res = await request('/admin/members');

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Select a workspace');
    expect(html).toContain('No workspaces found');
    expect(createDbMock).not.toHaveBeenCalled();
  });

  it('renders the personal workspace informational card', async () => {
    const { request } = buildApp(
      { id: 'ws_personal', name: 'My Workspace', type: 'personal' },
      [{ id: 'ws_personal', name: 'My Workspace', type: 'personal' }],
    );

    const res = await request('/admin/members');

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Personal Workspace');
    expect(html).toContain("Personal workspaces don't have team members.");
    expect(createDbMock).not.toHaveBeenCalled();
  });

  it('renders enriched members and sensitive email markup for a team workspace', async () => {
    getMembersMock.mockResolvedValue([
      {
        userId: 'user_1',
        role: 'member',
        status: 'active',
        joinedAt: 1710000000,
        tier: 'enterprise',
      },
    ]);
    createDbMock.mockReturnValue({
      select: () => ({
        from: () => ({
          where: async () => [
            {
              id: 'user_1',
              email: 'alice@example.com',
              displayName: 'Alice Admin',
              avatarUrl: 'https://example.test/avatar.png',
            },
          ],
        }),
      }),
    });

    const { request } = buildApp(
      { id: 'ws_team', name: 'Team Workspace', type: 'team' },
      [{ id: 'ws_team', name: 'Team Workspace', type: 'team' }],
    );

    const res = await request('/admin/members');

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Alice Admin');
    expect(html).toContain('https://example.test/avatar.png');
    expect(html).toContain('data-sensitive');
    expect(html).toContain('Reveal member email');
    expect(html).toContain('/admin/members/user_1/tier');
  });

  it('renders the no members state for an empty team workspace', async () => {
    getMembersMock.mockResolvedValue([]);

    const { request } = buildApp(
      { id: 'ws_team', name: 'Team Workspace', type: 'team' },
      [{ id: 'ws_team', name: 'Team Workspace', type: 'team' }],
    );

    const res = await request('/admin/members');

    expect(res.status).toBe(200);
    expect(await res.text()).toContain('No members in this workspace');
  });

  it('updates member status on ban only when a current workspace exists', async () => {
    const { request } = buildApp(
      { id: 'ws_team', name: 'Team Workspace', type: 'team' },
      [{ id: 'ws_team', name: 'Team Workspace', type: 'team' }],
    );

    const res = await request('/admin/members/user_1/ban', { method: 'POST' });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/members');
    expect(updateMemberStatusMock).toHaveBeenCalledWith('ws_team', 'user_1', 'banned');
  });

  it('skips member status updates on unban when no current workspace exists', async () => {
    const { request } = buildApp(null, []);

    const res = await request('/admin/members/user_1/unban', { method: 'POST' });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/members');
    expect(createDbMock).not.toHaveBeenCalled();
    expect(updateMemberStatusMock).not.toHaveBeenCalled();
  });

  it('rejects an invalid member tier without updating the workspace', async () => {
    const { request } = buildApp(
      { id: 'ws_team', name: 'Team Workspace', type: 'team' },
      [{ id: 'ws_team', name: 'Team Workspace', type: 'team' }],
    );

    const res = await request('/admin/members/user_1/tier', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ tier: 'gold' }),
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/members');
    expect(createDbMock).not.toHaveBeenCalled();
    expect(updateMemberTierMock).not.toHaveBeenCalled();
  });

  it('updates member tier and redirects when the tier is valid', async () => {
    const { request } = buildApp(
      { id: 'ws_team', name: 'Team Workspace', type: 'team' },
      [{ id: 'ws_team', name: 'Team Workspace', type: 'team' }],
    );

    const res = await request('/admin/members/user_1/tier', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ tier: 'enterprise' }),
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/members');
    expect(updateMemberTierMock).toHaveBeenCalledWith('ws_team', 'user_1', 'enterprise');
  });
});
