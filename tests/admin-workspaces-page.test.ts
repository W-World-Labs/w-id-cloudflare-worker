import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const createDbMock = vi.fn();
const createTeamWorkspaceMock = vi.fn();

vi.mock('../src/db/client', () => ({
  createDb: createDbMock,
}));

vi.mock('../src/services/workspace', () => ({
  WorkspaceService: vi.fn(function MockWorkspaceService() {
    return {
      createTeamWorkspace: createTeamWorkspaceMock,
    };
  }),
}));

async function importRouter() {
  return import('../src/routes/admin/workspaces');
}

function createApp() {
  const app = new Hono<{ Bindings: any }>();

  app.use('*', async (c, next) => {
    c.set('currentUser' as never, { id: 'user_1', role: 'admin' } as never);
    c.set('currentWorkspace' as never, null as never);
    c.set('adminWorkspaces' as never, [] as never);
    await next();
  });

  return app;
}

describe('admin workspaces page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createDbMock.mockReturnValue({} as never);
    createTeamWorkspaceMock.mockResolvedValue({
      id: 'ws_1',
      name: 'Workspace',
      slug: 'workspace',
      type: 'team',
    });
  });

  it('renders validation and slug collision alerts from query params', async () => {
    const { workspacesRouter } = await importRouter();
    const app = createApp();
    app.route('/admin/workspaces', workspacesRouter);

    const invalidRes = await app.request('/admin/workspaces/new?error=invalid');
    const collisionRes = await app.request('/admin/workspaces/new?error=slug_exists');

    expect(await invalidRes.text()).toContain('Please fill in all required fields.');
    expect(await collisionRes.text()).toContain('A workspace with this slug already exists.');
  });

  it('includes theme/layout bits and a selected personal type by default', async () => {
    const { workspacesRouter } = await importRouter();
    const app = createApp();
    app.route('/admin/workspaces', workspacesRouter);

    const res = await app.request('/admin/workspaces/new');
    const html = await res.text();

    expect(html).toContain('document.documentElement.setAttribute(\'data-theme\', theme);');
    expect(html).toContain('<div class="layout">');
    expect(html).toContain('input type="radio" name="type" value="personal" checked');
    expect(html).toContain('document.querySelector(\'input[name="type"]:checked\').closest(\'.type-card\').classList.add(\'selected\');');
  });

  it('redirects an invalid name to error=invalid', async () => {
    const { workspacesRouter } = await importRouter();
    const app = createApp();
    app.route('/admin/workspaces', workspacesRouter);

    const res = await app.request('/admin/workspaces/new', {
      method: 'POST',
      body: new URLSearchParams({ name: '   ' }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    }, {
      DB: {} as never,
    } as never);

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/workspaces/new?error=invalid');
    expect(createTeamWorkspaceMock).not.toHaveBeenCalled();
  });

  it('auto-generates a normalized slug when none is provided', async () => {
    const { workspacesRouter } = await importRouter();
    const app = createApp();
    app.route('/admin/workspaces', workspacesRouter);

    const res = await app.request('/admin/workspaces/new', {
      method: 'POST',
      body: new URLSearchParams({ name: '  My Workspace!!  ', type: 'personal' }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    }, {
      DB: {} as never,
    } as never);

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin?created=1');
    expect(createTeamWorkspaceMock).toHaveBeenCalledWith('user_1', 'My Workspace!!', 'my-workspace');
  });

  it('sanitizes a provided slug before creating the workspace', async () => {
    const { workspacesRouter } = await importRouter();
    const app = createApp();
    app.route('/admin/workspaces', workspacesRouter);

    await app.request('/admin/workspaces/new', {
      method: 'POST',
      body: new URLSearchParams({ name: 'Team Space', slug: '  Team / Space!!  ', type: 'team' }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    }, {
      DB: {} as never,
    } as never);

    expect(createTeamWorkspaceMock).toHaveBeenCalledWith('user_1', 'Team Space', 'team-space');
  });

  it('redirects to /admin?created=1 on success', async () => {
    const { workspacesRouter } = await importRouter();
    const app = createApp();
    app.route('/admin/workspaces', workspacesRouter);

    const res = await app.request('/admin/workspaces/new', {
      method: 'POST',
      body: new URLSearchParams({ name: 'Alpha', slug: 'alpha', type: 'team' }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    }, {
      DB: {} as never,
    } as never);

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin?created=1');
  });

  it('redirects to slug_exists when the service throws', async () => {
    createTeamWorkspaceMock.mockRejectedValueOnce(new Error('slug collision'));

    const { workspacesRouter } = await importRouter();
    const app = createApp();
    app.route('/admin/workspaces', workspacesRouter);

    const res = await app.request('/admin/workspaces/new', {
      method: 'POST',
      body: new URLSearchParams({ name: 'Alpha', slug: 'alpha', type: 'team' }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    }, {
      DB: {} as never,
    } as never);

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/workspaces/new?error=slug_exists');
  });
});
