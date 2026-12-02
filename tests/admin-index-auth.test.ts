import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const validateSessionMock = vi.fn();
const resolveAdminWorkspaceContextMock = vi.fn();
const createDbMock = vi.fn();
const generateCsrfTokenMock = vi.fn();

const dashboardRouter = new Hono<{ Bindings: any }>();
dashboardRouter.get('/', (c) => c.html('<html><body><main>Admin dashboard</main></body></html>'));

const emptyRouter = new Hono<{ Bindings: any }>();

vi.mock('../src/db/client', () => ({
    createDb: createDbMock,
}));

vi.mock('../src/services/session', () => ({
    SessionService: vi.fn(function MockSessionService() {
        return {
            validateSession: validateSessionMock,
        };
    }),
}));

vi.mock('../src/routes/admin/context', () => ({
    resolveAdminWorkspaceContext: resolveAdminWorkspaceContextMock,
}));

vi.mock('../src/middleware/csrf', () => ({
    generateCsrfToken: generateCsrfTokenMock,
    verifyCsrfToken: vi.fn(),
}));

vi.mock('../src/routes/admin/shared', () => ({
    themeScript: '<script>theme</script>',
}));

vi.mock('../src/routes/admin/dashboard', () => ({
    dashboard: dashboardRouter,
}));

vi.mock('../src/routes/admin/users', () => ({
    usersRouter: emptyRouter,
}));

vi.mock('../src/routes/admin/clients', () => ({
    clientsRouter: emptyRouter,
}));

vi.mock('../src/routes/admin/sessions', () => ({
    sessionsRouter: emptyRouter,
}));

vi.mock('../src/routes/admin/webhooks', () => ({
    webhooksRouter: emptyRouter,
}));

vi.mock('../src/routes/admin/logs', () => ({
    logsRouter: emptyRouter,
}));

vi.mock('../src/routes/admin/settings', () => ({
    settingsRouter: emptyRouter,
}));

vi.mock('../src/routes/admin/members', () => ({
    membersRouter: emptyRouter,
}));

vi.mock('../src/routes/admin/subscription', () => ({
    subscriptionRouter: emptyRouter,
}));

vi.mock('../src/routes/admin/app-quotas', () => ({
    appQuotasRouter: emptyRouter,
}));

vi.mock('../src/routes/admin/system', () => ({
    systemRouter: emptyRouter,
}));

vi.mock('../src/routes/admin/workspaces', () => ({
    workspacesRouter: emptyRouter,
}));

function buildApp() {
    const app = new Hono<{ Bindings: any }>();
    return {
        app,
        async request(path: string, init?: RequestInit) {
            const { admin } = await import('../src/routes/admin/index');
            app.route('/admin', admin);
            return app.request(path, init, {
                DB: {},
                SESSIONS: {},
                JWT_SECRET: 'secret',
                BASE_URL: 'https://auth.test',
            } as any);
        },
    };
}

describe('admin index auth middleware', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        generateCsrfTokenMock.mockResolvedValue('csrf_test_token');
    });

    it('redirects to /login when the session cookie is missing', async () => {
        const { request } = buildApp();

        const res = await request('/admin');

        expect(res.status).toBe(302);
        expect(res.headers.get('location')).toBe('/login?next=/admin');
        expect(createDbMock).not.toHaveBeenCalled();
        expect(validateSessionMock).not.toHaveBeenCalled();
    });

    it('redirects to /login when the session is invalid', async () => {
        validateSessionMock.mockResolvedValue(null);
        createDbMock.mockReturnValue({});

        const { request } = buildApp();

        const res = await request('/admin', {
            headers: { Cookie: 'session_id=session_invalid' },
        });

        expect(res.status).toBe(302);
        expect(res.headers.get('location')).toBe('/login?next=/admin');
        expect(validateSessionMock).toHaveBeenCalledWith('session_invalid');
    });

    it('falls back to the D1 users table for legacy sessions without enriched data', async () => {
        validateSessionMock.mockResolvedValue({
            userId: 'user_legacy',
        });
        resolveAdminWorkspaceContextMock.mockResolvedValue({
            currentWorkspace: { id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' },
            sidebarWorkspaces: [{ id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' }],
            manageableWorkspaces: [{ id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' }],
            systemWorkspace: null,
        });
        createDbMock.mockReturnValue({
            select: () => ({
                from: () => ({
                    where: () => ({
                        limit: async () => ([{
                            id: 'user_legacy',
                            tenantId: 'tenant_1',
                            email: 'legacy@example.com',
                            role: 'admin',
                            displayName: 'Legacy Admin',
                        }]),
                    }),
                }),
            }),
        });

        const { request } = buildApp();

        const res = await request('/admin', {
            headers: { Cookie: 'session_id=session_legacy' },
        });

        expect(res.status).toBe(200);
        const html = await res.text();
        expect(html).toContain('Admin dashboard');
        expect(resolveAdminWorkspaceContextMock).toHaveBeenCalledWith(expect.objectContaining({
            currentUser: expect.objectContaining({
                id: 'user_legacy',
                email: 'legacy@example.com',
                role: 'admin',
            }),
        }));
    });

    it('denies non-super-admin access to /admin/system', async () => {
        validateSessionMock.mockResolvedValue({
            userId: 'user_1',
            role: 'admin',
            email: 'owner@example.com',
        });
        resolveAdminWorkspaceContextMock.mockResolvedValue({
            currentWorkspace: { id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' },
            sidebarWorkspaces: [{ id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' }],
            manageableWorkspaces: [{ id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' }],
            systemWorkspace: { id: 'ws_system', name: 'Platform', slug: 'platform', type: 'system', role: 'owner', tier: 'enterprise' },
        });
        createDbMock.mockReturnValue({});

        const { request } = buildApp();

        const res = await request('/admin/system', {
            headers: { Cookie: 'session_id=session_1' },
        });

        expect(res.status).toBe(200);
        const html = await res.text();
        expect(html).toContain('Access Denied');
        expect(html).toContain('system settings');
    });

    it('returns a 500 page when a super admin has no system workspace', async () => {
        validateSessionMock.mockResolvedValue({
            userId: 'root',
            role: 'super_admin',
            email: 'root@example.com',
        });
        resolveAdminWorkspaceContextMock.mockResolvedValue({
            currentWorkspace: null,
            sidebarWorkspaces: [],
            manageableWorkspaces: [],
            systemWorkspace: null,
        });
        createDbMock.mockReturnValue({});

        const { request } = buildApp();

        const res = await request('/admin/system', {
            headers: { Cookie: 'session_id=session_root' },
        });

        expect(res.status).toBe(500);
        expect(await res.text()).toContain('System Workspace Missing');
    });

    it('shows access denied when a non-super-admin has no manageable workspace or current workspace', async () => {
        validateSessionMock.mockResolvedValue({
            userId: 'user_2',
            role: 'admin',
            email: 'owner@example.com',
        });
        resolveAdminWorkspaceContextMock.mockResolvedValue({
            currentWorkspace: null,
            sidebarWorkspaces: [],
            manageableWorkspaces: [],
            systemWorkspace: null,
        });
        createDbMock.mockReturnValue({});

        const { request } = buildApp();

        const res = await request('/admin', {
            headers: { Cookie: 'session_id=session_2' },
        });

        expect(res.status).toBe(200);
        const html = await res.text();
        expect(html).toContain('You need to be a workspace owner or admin.');
        expect(html).not.toContain('Admin dashboard');
    });

    it('injects data-csrf into downstream HTML responses', async () => {
        validateSessionMock.mockResolvedValue({
            userId: 'user_3',
            role: 'admin',
            email: 'owner@example.com',
        });
        resolveAdminWorkspaceContextMock.mockResolvedValue({
            currentWorkspace: { id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' },
            sidebarWorkspaces: [{ id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' }],
            manageableWorkspaces: [{ id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' }],
            systemWorkspace: null,
        });
        createDbMock.mockReturnValue({});

        const { request } = buildApp();

        const res = await request('/admin', {
            headers: { Cookie: 'session_id=session_3' },
        });

        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toContain('text/html');
        const html = await res.text();
        expect(html).toContain('data-csrf="csrf_test_token"');
        expect(html).toContain('<main>Admin dashboard</main>');
    });
});
