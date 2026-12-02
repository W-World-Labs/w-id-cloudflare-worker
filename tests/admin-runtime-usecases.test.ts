import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const validateSessionMock = vi.fn();
const resolveWorkspaceContextMock = vi.fn();
const auditLogMock = vi.fn();
const createDbMock = vi.fn();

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
    resolveAdminWorkspaceContext: resolveWorkspaceContextMock,
}));

vi.mock('../src/services/audit', () => ({
    AuditService: vi.fn(function MockAuditService() {
        return {
            log: auditLogMock,
        };
    }),
}));

function createJsonContextApp(handler: (c: any) => Promise<Response>) {
    const app = new Hono<{ Bindings: any }>();
    app.get('/', handler);
    return app;
}

describe('admin runtime use cases', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('returns unauthorized when no session cookie is present', async () => {
        const { resolveAdminRuntimeContext } = await import('../src/routes/admin/runtime');
        const app = createJsonContextApp(async (c) => {
            const result = await resolveAdminRuntimeContext(c);
            return result instanceof Response ? result : c.json(result);
        });

        const res = await app.request('/', {}, {
            DB: {},
            SESSIONS: {},
            JWT_SECRET: 'secret',
            BASE_URL: 'https://auth.test',
        } as any);

        expect(res.status).toBe(401);
        expect(await res.json()).toEqual({ error: 'unauthorized' });
    });

    it('builds runtime context from enriched session data and resolved workspace context', async () => {
        validateSessionMock.mockResolvedValue({
            userId: 'user_1',
            role: 'admin',
            email: 'owner@example.com',
            displayName: 'Owner',
        });
        resolveWorkspaceContextMock.mockResolvedValue({
            currentWorkspace: { id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' },
            sidebarWorkspaces: [{ id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' }],
            manageableWorkspaces: [{ id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' }],
            systemWorkspace: null,
        });
        createDbMock.mockReturnValue({});

        const { resolveAdminRuntimeContext } = await import('../src/routes/admin/runtime');
        const app = createJsonContextApp(async (c) => {
            const result = await resolveAdminRuntimeContext(c);
            return result instanceof Response ? result : c.json(result);
        });

        const res = await app.request('/?ws=ws_1', {
            headers: { Cookie: 'session_id=session_1' },
        }, {
            DB: {},
            SESSIONS: {},
            JWT_SECRET: 'secret',
            BASE_URL: 'https://auth.test',
        } as any);

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual(expect.objectContaining({
            actor: expect.objectContaining({
                id: 'user_1',
                email: 'owner@example.com',
            }),
            currentWorkspace: expect.objectContaining({
                id: 'ws_1',
                name: 'Alpha',
            }),
        }));
        expect(resolveWorkspaceContextMock).toHaveBeenCalledWith(expect.objectContaining({
            requestedWorkspaceId: 'ws_1',
        }));
    });

    it('falls back to the D1 users table when a legacy session lacks role and email', async () => {
        validateSessionMock.mockResolvedValue({
            userId: 'user_legacy',
        });
        resolveWorkspaceContextMock.mockResolvedValue({
            currentWorkspace: null,
            sidebarWorkspaces: [],
            manageableWorkspaces: [],
            systemWorkspace: null,
        });
        createDbMock.mockReturnValue({
            select: () => ({
                from: () => ({
                    where: () => ({
                        limit: async () => ([{
                            id: 'user_legacy',
                            email: 'legacy@example.com',
                            role: 'admin',
                            displayName: 'Legacy Admin',
                        }]),
                    }),
                }),
            }),
        });

        const { resolveAdminRuntimeContext } = await import('../src/routes/admin/runtime');
        const app = createJsonContextApp(async (c) => {
            const result = await resolveAdminRuntimeContext(c);
            return result instanceof Response ? result : c.json(result);
        });

        const res = await app.request('/', {
            headers: { Cookie: 'session_id=session_legacy' },
        }, {
            DB: {},
            SESSIONS: {},
            JWT_SECRET: 'secret',
            BASE_URL: 'https://auth.test',
        } as any);

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual(expect.objectContaining({
            actor: expect.objectContaining({
                id: 'user_legacy',
                email: 'legacy@example.com',
                role: 'admin',
                displayName: 'Legacy Admin',
            }),
        }));
    });

    it('returns unauthorized when the legacy D1 user row is missing', async () => {
        validateSessionMock.mockResolvedValue({
            userId: 'user_missing',
        });
        createDbMock.mockReturnValue({
            select: () => ({
                from: () => ({
                    where: () => ({
                        limit: async () => ([]),
                    }),
                }),
            }),
        });

        const { resolveAdminRuntimeContext } = await import('../src/routes/admin/runtime');
        const app = createJsonContextApp(async (c) => {
            const result = await resolveAdminRuntimeContext(c);
            return result instanceof Response ? result : c.json(result);
        });

        const res = await app.request('/', {
            headers: { Cookie: 'session_id=session_legacy' },
        }, {
            DB: {},
            SESSIONS: {},
            JWT_SECRET: 'secret',
            BASE_URL: 'https://auth.test',
        } as any);

        expect(res.status).toBe(401);
        expect(await res.json()).toEqual({ error: 'unauthorized' });
    });

    it('maps workspace-scoped audit log rows into JSON-safe records', async () => {
        const rows = [{
            log: {
                id: 'log_1',
                action: 'login',
                workspaceId: 'ws_1',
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

        createDbMock.mockReturnValue({
            select: () => ({
                from: () => ({
                    leftJoin: () => ({
                        where: () => ({
                            orderBy: () => ({
                                limit: async () => rows,
                            }),
                        }),
                    }),
                }),
            }),
        });

        const { fetchAdminLogs } = await import('../src/routes/admin/runtime');
        const logs = await fetchAdminLogs({
            env: { DB: {} },
        } as any, 'ws_1');

        expect(logs).toEqual([
            expect.objectContaining({
                id: 'log_1',
                workspaceId: 'ws_1',
                userEmail: 'owner@example.com',
            }),
        ]);
    });

    it('revokes the session from D1 and KV and writes an audit log', async () => {
        const deleteWhereMock = vi.fn().mockResolvedValue(undefined);
        const kvDeleteMock = vi.fn().mockResolvedValue(undefined);

        createDbMock.mockReturnValue({
            delete: () => ({
                where: deleteWhereMock,
            }),
        });

        const { revokeAdminSession } = await import('../src/routes/admin/runtime');
        await revokeAdminSession({
            env: {
                DB: {},
                SESSIONS: { delete: kvDeleteMock },
            },
            req: {
                header: vi.fn((name: string) => {
                    if (name === 'CF-Connecting-IP') return '127.0.0.1';
                    if (name === 'User-Agent') return 'Browser';
                    return null;
                }),
            },
        } as any, 'sess_1', 'admin_1');

        expect(deleteWhereMock).toHaveBeenCalled();
        expect(kvDeleteMock).toHaveBeenCalledWith('session:sess_1');
        expect(auditLogMock).toHaveBeenCalledWith(expect.objectContaining({
            userId: 'admin_1',
            action: 'session_revoke',
            metadata: { revokedSessionId: 'sess_1' },
        }));
    });
});
