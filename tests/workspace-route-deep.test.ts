import { beforeEach, describe, expect, it, vi } from 'vitest';

const drizzleMocks = vi.hoisted(() => ({
    eqMock: vi.fn((left: unknown, right: unknown) => ({ op: 'eq', left, right })),
    andMock: vi.fn((...parts: unknown[]) => ({ op: 'and', parts })),
    inArrayMock: vi.fn((left: unknown, right: unknown) => ({ op: 'inArray', left, right })),
    ltMock: vi.fn((left: unknown, right: unknown) => ({ op: 'lt', left, right })),
}));

const mocks = vi.hoisted(() => {
    const createDbMock = vi.fn();
    const generateIdMock = vi.fn();
    const sessionValidateSessionMock = vi.fn();
    const workspaceService = {
        hasRole: vi.fn(),
        getMembers: vi.fn(),
        addMember: vi.fn(),
        getMember: vi.fn(),
        updateMemberStatus: vi.fn(),
        getPersonalWorkspace: vi.fn(),
        getQuotas: vi.fn(),
        getWorkspacesForUser: vi.fn(),
        findById: vi.fn(),
        getSubscription: vi.fn(),
    };
    const auditLogMock = vi.fn();
    const userService = {
        isSuperAdmin: vi.fn(),
    };
    return {
        createDbMock,
        generateIdMock,
        sessionValidateSessionMock,
        workspaceService,
        auditLogMock,
        userService,
    };
});

vi.mock('../src/db/client', () => ({
    createDb: mocks.createDbMock,
}));

vi.mock('../src/services/crypto', () => ({
    generateId: mocks.generateIdMock,
}));

vi.mock('../src/services/session', () => ({
    SessionService: class {
        validateSession = mocks.sessionValidateSessionMock;
    },
}));

vi.mock('../src/services/workspace', () => ({
    WorkspaceService: class {
        hasRole = mocks.workspaceService.hasRole;
        getMembers = mocks.workspaceService.getMembers;
        addMember = mocks.workspaceService.addMember;
        getMember = mocks.workspaceService.getMember;
        updateMemberStatus = mocks.workspaceService.updateMemberStatus;
        getPersonalWorkspace = mocks.workspaceService.getPersonalWorkspace;
        getQuotas = mocks.workspaceService.getQuotas;
        getWorkspacesForUser = mocks.workspaceService.getWorkspacesForUser;
        findById = mocks.workspaceService.findById;
        getSubscription = mocks.workspaceService.getSubscription;
    },
}));

vi.mock('../src/services/audit', () => ({
    AuditService: class {
        log = mocks.auditLogMock;
    },
}));

vi.mock('../src/services/user', () => ({
    UserService: class {
        isSuperAdmin = mocks.userService.isSuperAdmin;
    },
}));

vi.mock('drizzle-orm', () => ({
    eq: drizzleMocks.eqMock,
    and: drizzleMocks.andMock,
    inArray: drizzleMocks.inArrayMock,
    lt: drizzleMocks.ltMock,
}));

function makeSelectChain(results: any[]) {
    const chain: any = {};
    chain.from = vi.fn(() => chain);
    chain.where = vi.fn(() => chain);
    chain.innerJoin = vi.fn(() => chain);
    chain.limit = vi.fn(async () => results.shift() ?? []);
    chain.all = vi.fn(async () => results.shift() ?? []);
    chain.then = (resolve: (value: any) => void, reject: (reason: any) => void) => {
        Promise.resolve(results.shift() ?? []).then(resolve, reject);
    };
    return chain;
}

function makeDeleteChain(results: any[]) {
    const chain: any = {};
    chain.where = vi.fn(() => chain);
    chain.returning = vi.fn(async () => results.shift() ?? []);
    chain.then = (resolve: (value: any) => void, reject: (reason: any) => void) => {
        Promise.resolve(undefined).then(resolve, reject);
    };
    return chain;
}

function makeDb(options: { selectResults?: any[]; deleteResults?: any[] } = {}) {
    const selectResults = [...(options.selectResults ?? [])];
    const deleteResults = [...(options.deleteResults ?? [])];
    return {
        select: vi.fn(() => makeSelectChain(selectResults)),
        insert: vi.fn(() => ({
            values: vi.fn().mockResolvedValue(undefined),
        })),
        update: vi.fn(() => ({
            set: vi.fn(() => ({
                where: vi.fn().mockResolvedValue(undefined),
            })),
        })),
        delete: vi.fn(() => makeDeleteChain(deleteResults)),
    } as any;
}

async function makeApp() {
    const { Hono } = await import('hono');
    const { workspace } = await import('../src/routes/workspace');
    const app = new Hono();
    app.route('/api/workspaces', workspace);
    return app;
}

const env = {
    DB: {},
    SESSIONS: {},
    JWT_SECRET: 'test-jwt-secret',
    ENCRYPTION_KEY: 'test-encryption-key',
    BASE_URL: 'https://example.com',
    STORAGE: {},
    GITHUB_CLIENT_ID: '',
    GITHUB_CLIENT_SECRET: '',
    GOOGLE_CLIENT_ID: '',
    GOOGLE_CLIENT_SECRET: '',
    MICROSOFT_CLIENT_ID: '',
    MICROSOFT_CLIENT_SECRET: '',
    ORCID_CLIENT_ID: '',
    ORCID_CLIENT_SECRET: '',
    SUPER_ADMIN_GITHUB: '',
} as any;

describe('workspace route deep coverage', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.generateIdMock.mockImplementation(() => 'generated-id');
        mocks.sessionValidateSessionMock.mockReset();
        mocks.workspaceService.hasRole.mockReset();
        mocks.workspaceService.getMembers.mockReset();
        mocks.workspaceService.addMember.mockReset();
        mocks.workspaceService.getMember.mockReset();
        mocks.workspaceService.updateMemberStatus.mockReset();
        mocks.workspaceService.getPersonalWorkspace.mockReset();
        mocks.workspaceService.getQuotas.mockReset();
        mocks.workspaceService.getWorkspacesForUser.mockReset();
        mocks.workspaceService.findById.mockReset();
        mocks.workspaceService.getSubscription.mockReset();
        mocks.auditLogMock.mockReset();
        mocks.userService.isSuperAdmin.mockReset();
        drizzleMocks.eqMock.mockClear();
        drizzleMocks.andMock.mockClear();
        drizzleMocks.inArrayMock.mockClear();
        drizzleMocks.ltMock.mockClear();
    });

    it('returns the enriched user list for workspace admins', async () => {
        const db = makeDb({
            selectResults: [[
                {
                    id: 'user_2',
                    email: 'member@example.com',
                    displayName: 'Member One',
                    avatarUrl: null,
                    role: 'member',
                },
            ]],
        });
        mocks.createDbMock.mockReturnValue(db);
        mocks.sessionValidateSessionMock.mockResolvedValue({ userId: 'admin_1' });
        mocks.workspaceService.hasRole.mockResolvedValue(true);
        mocks.workspaceService.getMembers.mockResolvedValue([
            { id: 'mem_1', workspaceId: 'ws_1', userId: 'user_2', role: 'member', status: 'active' },
        ]);

        const app = await makeApp();
        const res = await app.request('/api/workspaces/ws_1/users', {
            headers: { cookie: 'session_id=valid-session' },
        }, env);

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            users: [
                {
                    id: 'mem_1',
                    workspaceId: 'ws_1',
                    userId: 'user_2',
                    role: 'member',
                    status: 'active',
                    user: {
                        id: 'user_2',
                        email: 'member@example.com',
                        displayName: 'Member One',
                        avatarUrl: null,
                        role: 'member',
                    },
                },
            ],
        });
    });

    it('forbids user management when the caller is not an owner or admin', async () => {
        const db = makeDb();
        mocks.createDbMock.mockReturnValue(db);
        mocks.sessionValidateSessionMock.mockResolvedValue({ userId: 'member_1' });
        mocks.workspaceService.hasRole.mockResolvedValue(false);

        const app = await makeApp();
        const res = await app.request('/api/workspaces/ws_1/users', {
            headers: { cookie: 'session_id=valid-session' },
        }, env);

        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: 'Forbidden' });
        expect(mocks.workspaceService.getMembers).not.toHaveBeenCalled();
    });

    it('lists invitations with pending, accepted, and expired states', async () => {
        const now = Math.floor(Date.now() / 1000);
        const db = makeDb({
            selectResults: [[
                {
                    id: 'invite_pending',
                    email: 'pending@example.com',
                    role: 'member',
                    acceptedAt: null,
                    createdAt: now - 30,
                    expiresAt: now + 3600,
                },
                {
                    id: 'invite_accepted',
                    email: 'accepted@example.com',
                    role: 'admin',
                    acceptedAt: now - 5,
                    createdAt: now - 50,
                    expiresAt: now + 3600,
                },
                {
                    id: 'invite_expired',
                    email: 'expired@example.com',
                    role: 'member',
                    acceptedAt: null,
                    createdAt: now - 100,
                    expiresAt: now - 10,
                },
            ]],
        });
        mocks.createDbMock.mockReturnValue(db);
        mocks.sessionValidateSessionMock.mockResolvedValue({ userId: 'admin_1' });
        mocks.workspaceService.hasRole.mockResolvedValue(true);

        const app = await makeApp();
        const res = await app.request('/api/workspaces/ws_1/invitations', {
            headers: { cookie: 'session_id=valid-session' },
        }, env);

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            invitations: [
                {
                    id: 'invite_pending',
                    email: 'pending@example.com',
                    role: 'member',
                    status: 'pending',
                    invitedAt: new Date((now - 30) * 1000).toISOString(),
                    expiresAt: new Date((now + 3600) * 1000).toISOString(),
                },
                {
                    id: 'invite_accepted',
                    email: 'accepted@example.com',
                    role: 'admin',
                    status: 'accepted',
                    invitedAt: new Date((now - 50) * 1000).toISOString(),
                    expiresAt: new Date((now + 3600) * 1000).toISOString(),
                },
                {
                    id: 'invite_expired',
                    email: 'expired@example.com',
                    role: 'member',
                    status: 'expired',
                    invitedAt: new Date((now - 100) * 1000).toISOString(),
                    expiresAt: new Date((now - 10) * 1000).toISOString(),
                },
            ],
        });
    });

    it('scopes invitation cancellation to the workspace id as well as the invite id', async () => {
        const db = makeDb();
        mocks.createDbMock.mockReturnValue(db);
        mocks.sessionValidateSessionMock.mockResolvedValue({ userId: 'admin_1' });
        mocks.workspaceService.hasRole.mockResolvedValue(true);

        const { workspaceInvitations } = await import('../src/db/schema');

        const app = await makeApp();
        const res = await app.request('/api/workspaces/ws_1/invitations/invite_1', {
            method: 'DELETE',
            headers: { cookie: 'session_id=valid-session' },
        }, env);

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ success: true });
        expect(drizzleMocks.eqMock).toHaveBeenCalledWith(workspaceInvitations.id, 'invite_1');
        expect(drizzleMocks.eqMock).toHaveBeenCalledWith(workspaceInvitations.workspaceId, 'ws_1');
    });

    it('rejects accepting an invitation that is already accepted', async () => {
        const now = Math.floor(Date.now() / 1000);
        const db = makeDb({
            selectResults: [[
                {
                    id: 'invite_1',
                    workspaceId: 'ws_2',
                    email: 'member@example.com',
                    role: 'member',
                    invitedBy: 'admin_1',
                    acceptedAt: now - 10,
                    expiresAt: now + 1000,
                    createdAt: now - 100,
                },
            ]],
        });
        mocks.createDbMock.mockReturnValue(db);

        const app = await makeApp();
        const res = await app.request('/api/workspaces/invitations/accept', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ token: 'token_1' }),
        }, env);

        expect(res.status).toBe(409);
        expect(await res.json()).toEqual({ error: 'Invitation already accepted' });
    });

    it('rejects accepting an expired invitation', async () => {
        const now = Math.floor(Date.now() / 1000);
        const db = makeDb({
            selectResults: [[
                {
                    id: 'invite_2',
                    workspaceId: 'ws_3',
                    email: 'member@example.com',
                    role: 'member',
                    invitedBy: 'admin_2',
                    acceptedAt: null,
                    expiresAt: now - 10,
                    createdAt: now - 100,
                },
            ]],
        });
        mocks.createDbMock.mockReturnValue(db);

        const app = await makeApp();
        const res = await app.request('/api/workspaces/invitations/accept', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ token: 'token_2' }),
        }, env);

        expect(res.status).toBe(410);
        expect(await res.json()).toEqual({ error: 'Invitation expired' });
    });

    it('returns the cleanup counts payload for a super admin', async () => {
        const db = makeDb({
            deleteResults: [
                [{ id: 'code_1' }, { id: 'code_2' }],
                [{ id: 'refresh_1' }],
                [{ id: 'magic_1' }, { id: 'magic_2' }],
                [{ id: 'reset_1' }, { id: 'reset_2' }, { id: 'reset_3' }],
            ],
        });
        mocks.createDbMock.mockReturnValue(db);
        mocks.sessionValidateSessionMock.mockResolvedValue({ userId: 'root' });
        mocks.userService.isSuperAdmin.mockResolvedValue(true);

        const app = await makeApp();
        const res = await app.request('/api/workspaces/cleanup', {
            method: 'POST',
            headers: { cookie: 'session_id=valid-session' },
        }, env);

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            cleaned: {
                authorization_codes: 2,
                refresh_tokens: 1,
                magic_links: 2,
                password_reset_tokens: 3,
            },
            timestamp: expect.any(String),
        });
    });
});
