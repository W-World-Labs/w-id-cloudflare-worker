import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const createDbMock = vi.fn();
const auditLogMock = vi.fn();

function makeAwaitableQuery(result: unknown) {
    const resolved = Promise.resolve(result);
    const chain: any = {
        from: vi.fn(() => chain),
        leftJoin: vi.fn(() => chain),
        orderBy: vi.fn(() => chain),
        limit: vi.fn(() => resolved),
        then: resolved.then.bind(resolved),
        catch: resolved.catch.bind(resolved),
        finally: resolved.finally.bind(resolved),
    };

    return chain;
}

function makeDb(selectResult: unknown, deleteResolvedValue: unknown = undefined) {
    const deleteWhere = vi.fn().mockResolvedValue(deleteResolvedValue);
    const db = {
        select: vi.fn(() => makeAwaitableQuery(selectResult)),
        delete: vi.fn(() => ({
            where: deleteWhere,
        })),
    };

    createDbMock.mockReturnValue(db as never);

    return {
        db,
        deleteWhere,
    };
}

vi.mock('../src/db/client', () => ({
    createDb: createDbMock,
}));

vi.mock('../src/services/audit', () => ({
    AuditService: vi.fn(function MockAuditService() {
        return {
            log: auditLogMock,
        };
    }),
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

async function requestSessions(
    path: string,
    init?: RequestInit,
    options?: {
        role?: 'admin' | 'super_admin';
        dbSelectResult?: unknown;
    },
) {
    const { sessionsRouter } = await import('../src/routes/admin/sessions');
    const app = new Hono<{ Bindings: any }>();

    const role = options?.role ?? 'super_admin';
    const selectResult = options?.dbSelectResult ?? [];
    makeDb(selectResult);

    app.use('*', async (c, next) => {
        c.set('currentUser' as never, { id: role === 'super_admin' ? 'root' : 'user_1', role });
        c.set('currentWorkspace' as never, null);
        c.set('adminWorkspaces' as never, []);
        await next();
    });

    app.route('/admin/sessions', sessionsRouter);

    return app.request(path, init, {
        DB: {},
        SESSIONS: {
            delete: vi.fn(),
        },
    } as any);
}

describe('admin sessions page', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('denies non-super-admin GET requests with a 403 page', async () => {
        const res = await requestSessions('/admin/sessions', undefined, {
            role: 'admin',
            dbSelectResult: [],
        });

        expect(res.status).toBe(403);
        const html = await res.text();
        expect(html).toContain('Access Denied');
        expect(html).toContain('Super Admin privileges required for session management.');
    });

    it('renders an empty state when no sessions exist', async () => {
        const res = await requestSessions('/admin/sessions');

        expect(res.status).toBe(200);
        const html = await res.text();
        expect(html).toContain('Active Sessions');
        expect(html).toContain('No active sessions');
        expect(html).not.toContain('<table>');
    });

    it('renders masked session rows when sessions exist', async () => {
        const res = await requestSessions('/admin/sessions', undefined, {
            dbSelectResult: [{
                session: {
                    id: 'sess_1',
                    userId: 'user_1',
                    ipAddress: '127.0.0.1',
                    userAgent: 'Browser/1.0',
                    createdAt: 1700000000,
                },
                user: {
                    email: 'owner@example.com',
                },
            }],
        });

        expect(res.status).toBe(200);
        const html = await res.text();
        expect(html).toContain('data-sensitive');
        expect(html).toContain('data-masked');
        expect(html).toContain('127.0.*.*');
        expect(html).toContain('***********');
        expect(html).toContain('/admin/sessions/sess_1/revoke');
        expect(html).toContain('Reveal session user email');
        expect(html).toContain('Reveal IP address');
        expect(html).toContain('Reveal user agent');
    });

    it('denies non-super-admin POST revoke requests', async () => {
        const { sessionsRouter } = await import('../src/routes/admin/sessions');
        const app = new Hono<{ Bindings: any }>();
        const selectResult = [];
        makeDb(selectResult);

        app.use('*', async (c, next) => {
            c.set('currentUser' as never, { id: 'user_1', role: 'admin' });
            c.set('currentWorkspace' as never, null);
            c.set('adminWorkspaces' as never, []);
            await next();
        });

        app.route('/admin/sessions', sessionsRouter);

        const res = await app.request('/admin/sessions/sess_1/revoke', {
            method: 'POST',
        }, {
            DB: {},
            SESSIONS: {
                delete: vi.fn(),
            },
        } as any);

        expect(res.status).toBe(403);
        expect(await res.text()).toContain('Access Denied');
    });

    it('revokes a session for super admins and records the audit event', async () => {
        const sessionDeleteMock = vi.fn().mockResolvedValue(undefined);
        const { sessionsRouter } = await import('../src/routes/admin/sessions');
        const app = new Hono<{ Bindings: any }>();

        createDbMock.mockReturnValue({
            select: vi.fn(() => makeAwaitableQuery([])),
            delete: vi.fn(() => ({
                where: sessionDeleteMock,
            })),
        } as never);

        app.use('*', async (c, next) => {
            c.set('currentUser' as never, { id: 'root', role: 'super_admin' });
            c.set('currentWorkspace' as never, null);
            c.set('adminWorkspaces' as never, []);
            await next();
        });

        app.route('/admin/sessions', sessionsRouter);

        const kvDeleteMock = vi.fn().mockResolvedValue(undefined);
        const res = await app.request('/admin/sessions/sess_1/revoke', {
            method: 'POST',
            headers: {
                'CF-Connecting-IP': '203.0.113.7',
                'User-Agent': 'TestBrowser/99',
            },
        }, {
            DB: {},
            SESSIONS: {
                delete: kvDeleteMock,
            },
        } as any);

        expect(res.status).toBe(302);
        expect(res.headers.get('location')).toBe('/admin/sessions');
        expect(sessionDeleteMock).toHaveBeenCalledTimes(1);
        expect(kvDeleteMock).toHaveBeenCalledWith('session:sess_1');
        expect(auditLogMock).toHaveBeenCalledWith(expect.objectContaining({
            userId: 'root',
            action: 'session_revoke',
            ipAddress: '203.0.113.7',
            userAgent: 'TestBrowser/99',
            metadata: { revokedSessionId: 'sess_1' },
        }));
    });
});
