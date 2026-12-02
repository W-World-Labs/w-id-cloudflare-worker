import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
    const createDbMock = vi.fn();
    const generateIdMock = vi.fn();
    const sessionValidateSessionMock = vi.fn();
    const workspaceService = {
        getWorkspacesForUser: vi.fn(),
        getPersonalWorkspace: vi.fn(),
        getQuotas: vi.fn(),
        hasRole: vi.fn(),
        findById: vi.fn(),
        getSubscription: vi.fn(),
        getMembers: vi.fn(),
        createTeamWorkspace: vi.fn(),
        addMember: vi.fn(),
        removeMember: vi.fn(),
        getMember: vi.fn(),
        updateMemberStatus: vi.fn(),
    };
    const auditLogMock = vi.fn();
    return {
        createDbMock,
        generateIdMock,
        sessionValidateSessionMock,
        workspaceService,
        auditLogMock,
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
        getWorkspacesForUser = mocks.workspaceService.getWorkspacesForUser;
        getPersonalWorkspace = mocks.workspaceService.getPersonalWorkspace;
        getQuotas = mocks.workspaceService.getQuotas;
        hasRole = mocks.workspaceService.hasRole;
        findById = mocks.workspaceService.findById;
        getSubscription = mocks.workspaceService.getSubscription;
        getMembers = mocks.workspaceService.getMembers;
        createTeamWorkspace = mocks.workspaceService.createTeamWorkspace;
        addMember = mocks.workspaceService.addMember;
        removeMember = mocks.workspaceService.removeMember;
        getMember = mocks.workspaceService.getMember;
        updateMemberStatus = mocks.workspaceService.updateMemberStatus;
    },
}));

vi.mock('../src/services/audit', () => ({
    AuditService: class {
        log = mocks.auditLogMock;
    },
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

describe('workspace route page coverage', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.generateIdMock.mockImplementation(() => 'generated-id');
        mocks.sessionValidateSessionMock.mockReset();
        mocks.workspaceService.getWorkspacesForUser.mockReset();
        mocks.workspaceService.getPersonalWorkspace.mockReset();
        mocks.workspaceService.getQuotas.mockReset();
        mocks.workspaceService.hasRole.mockReset();
        mocks.workspaceService.findById.mockReset();
        mocks.workspaceService.getSubscription.mockReset();
        mocks.workspaceService.getMembers.mockReset();
        mocks.workspaceService.createTeamWorkspace.mockReset();
        mocks.workspaceService.addMember.mockReset();
        mocks.workspaceService.removeMember.mockReset();
        mocks.workspaceService.getMember.mockReset();
        mocks.workspaceService.updateMemberStatus.mockReset();
        mocks.auditLogMock.mockReset();
    });

    it('returns 401 for a missing session cookie', async () => {
        const db = makeDb();
        mocks.createDbMock.mockReturnValue(db);

        const app = await makeApp();
        const res = await app.request('/api/workspaces');

        expect(res.status).toBe(401);
        expect(await res.json()).toEqual({ error: 'Unauthorized' });
        expect(mocks.sessionValidateSessionMock).not.toHaveBeenCalled();
    });

    it('returns 401 for an expired session', async () => {
        const db = makeDb();
        mocks.createDbMock.mockReturnValue(db);
        mocks.sessionValidateSessionMock.mockResolvedValue(null);

        const app = await makeApp();
        const res = await app.request('/api/workspaces', {
            headers: { cookie: 'session_id=expired-session' },
        }, env);

        expect(res.status).toBe(401);
        expect(await res.json()).toEqual({ error: 'Session expired' });
        expect(mocks.sessionValidateSessionMock).toHaveBeenCalledWith('expired-session');
    });

    it('returns the workspace list for the authenticated user', async () => {
        const db = makeDb();
        mocks.createDbMock.mockReturnValue(db);
        mocks.sessionValidateSessionMock.mockResolvedValue({ userId: 'user_1' });
        mocks.workspaceService.getWorkspacesForUser.mockResolvedValue([
            { id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team' },
        ]);

        const app = await makeApp();
        const res = await app.request('/api/workspaces', {
            headers: { cookie: 'session_id=valid-session' },
        }, env);

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            workspaces: [
                { id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team' },
            ],
        });
        expect(mocks.workspaceService.getWorkspacesForUser).toHaveBeenCalledWith('user_1');
    });

    it('returns the personal workspace envelope', async () => {
        const db = makeDb();
        mocks.createDbMock.mockReturnValue(db);
        mocks.sessionValidateSessionMock.mockResolvedValue({ userId: 'user_2' });
        mocks.workspaceService.getPersonalWorkspace.mockResolvedValue({
            id: 'ws_personal_user_2',
            name: 'User 2',
            slug: 'user-2',
            type: 'personal',
        });
        mocks.workspaceService.getQuotas.mockResolvedValue({
            events: { used: 10, limit: 10000 },
        });

        const app = await makeApp();
        const res = await app.request('/api/workspaces/personal', {
            headers: { cookie: 'session_id=valid-session' },
        }, env);

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            workspace: {
                id: 'ws_personal_user_2',
                name: 'User 2',
                slug: 'user-2',
                type: 'personal',
            },
            quotas: {
                events: { used: 10, limit: 10000 },
            },
        });
        expect(mocks.workspaceService.getPersonalWorkspace).toHaveBeenCalledWith('user_2');
        expect(mocks.workspaceService.getQuotas).toHaveBeenCalledWith('ws_personal_user_2');
    });

    it('forbids workspace access when the caller is not a member', async () => {
        const db = makeDb();
        mocks.createDbMock.mockReturnValue(db);
        mocks.sessionValidateSessionMock.mockResolvedValue({ userId: 'user_3' });
        mocks.workspaceService.hasRole.mockResolvedValue(false);

        const app = await makeApp();
        const res = await app.request('/api/workspaces/ws_1', {
            headers: { cookie: 'session_id=valid-session' },
        }, env);

        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: 'Forbidden' });
        expect(mocks.workspaceService.findById).not.toHaveBeenCalled();
    });

    it('returns the workspace detail envelope for an authorized member', async () => {
        const db = makeDb();
        mocks.createDbMock.mockReturnValue(db);
        mocks.sessionValidateSessionMock.mockResolvedValue({ userId: 'user_4' });
        mocks.workspaceService.hasRole.mockResolvedValue(true);
        mocks.workspaceService.findById.mockResolvedValue({
            id: 'ws_4',
            name: 'Team Four',
            slug: 'team-four',
            type: 'team',
        });
        mocks.workspaceService.getSubscription.mockResolvedValue({ tier: 'plus' });
        mocks.workspaceService.getQuotas.mockResolvedValue({
            api_calls: { used: 2, limit: 10000 },
        });
        mocks.workspaceService.getMembers.mockResolvedValue([
            { id: 'mem_1', workspaceId: 'ws_4', userId: 'user_4', role: 'owner', status: 'active' },
        ]);

        const app = await makeApp();
        const res = await app.request('/api/workspaces/ws_4', {
            headers: { cookie: 'session_id=valid-session' },
        }, env);

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            workspace: {
                id: 'ws_4',
                name: 'Team Four',
                slug: 'team-four',
                type: 'team',
            },
            tier: 'plus',
            quotas: {
                api_calls: { used: 2, limit: 10000 },
            },
            members: [
                { id: 'mem_1', workspaceId: 'ws_4', userId: 'user_4', role: 'owner', status: 'active' },
            ],
        });
    });

    it('validates workspace creation payloads and reports slug collisions', async () => {
        const db = makeDb();
        mocks.createDbMock.mockReturnValue(db);
        mocks.sessionValidateSessionMock.mockResolvedValue({ userId: 'user_5' });
        mocks.workspaceService.createTeamWorkspace.mockRejectedValueOnce(new Error('UNIQUE constraint failed: workspaces.slug'));

        const app = await makeApp();

        const invalidRes = await app.request('/api/workspaces', {
            method: 'POST',
            headers: {
                cookie: 'session_id=valid-session',
                'content-type': 'application/json',
            },
            body: JSON.stringify({ name: 'Missing slug' }),
        }, env);

        expect(invalidRes.status).toBe(400);
        expect(await invalidRes.json()).toEqual({ error: 'Name and slug are required' });

        const collisionRes = await app.request('/api/workspaces', {
            method: 'POST',
            headers: {
                cookie: 'session_id=valid-session',
                'content-type': 'application/json',
            },
            body: JSON.stringify({ name: 'Team Five', slug: 'team-five' }),
        }, env);

        expect(collisionRes.status).toBe(409);
        expect(await collisionRes.json()).toEqual({ error: 'Slug already taken' });
    });

    it('forbids non-managers from adding or removing members', async () => {
        const db = makeDb();
        mocks.createDbMock.mockReturnValue(db);
        mocks.sessionValidateSessionMock.mockResolvedValue({ userId: 'user_6' });
        mocks.workspaceService.hasRole.mockResolvedValue(false);

        const app = await makeApp();

        const addRes = await app.request('/api/workspaces/ws_6/members', {
            method: 'POST',
            headers: {
                cookie: 'session_id=valid-session',
                'content-type': 'application/json',
            },
            body: JSON.stringify({ targetUserId: 'user_7', role: 'member' }),
        }, env);

        expect(addRes.status).toBe(403);
        expect(await addRes.json()).toEqual({ error: 'Forbidden' });

        const removeRes = await app.request('/api/workspaces/ws_6/members/user_7', {
            method: 'DELETE',
            headers: { cookie: 'session_id=valid-session' },
        }, env);

        expect(removeRes.status).toBe(403);
        expect(await removeRes.json()).toEqual({ error: 'Forbidden' });
    });

    it('blocks banning the workspace owner', async () => {
        const db = makeDb();
        mocks.createDbMock.mockReturnValue(db);
        mocks.sessionValidateSessionMock.mockResolvedValue({ userId: 'admin_1' });
        mocks.workspaceService.hasRole.mockResolvedValue(true);
        mocks.workspaceService.getMember.mockResolvedValue({
            id: 'mem_owner',
            workspaceId: 'ws_7',
            userId: 'user_owner',
            role: 'owner',
            status: 'active',
        });

        const app = await makeApp();
        const res = await app.request('/api/workspaces/ws_7/members/user_owner/ban', {
            method: 'POST',
            headers: { cookie: 'session_id=valid-session' },
        }, env);

        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({ error: 'Cannot ban workspace owner' });
        expect(mocks.workspaceService.updateMemberStatus).not.toHaveBeenCalled();
    });

    it('returns 404 when unbanning a missing member', async () => {
        const db = makeDb();
        mocks.createDbMock.mockReturnValue(db);
        mocks.sessionValidateSessionMock.mockResolvedValue({ userId: 'admin_2' });
        mocks.workspaceService.hasRole.mockResolvedValue(true);
        mocks.workspaceService.getMember.mockResolvedValue(null);

        const app = await makeApp();
        const res = await app.request('/api/workspaces/ws_8/members/user_missing/unban', {
            method: 'POST',
            headers: { cookie: 'session_id=valid-session' },
        }, env);

        expect(res.status).toBe(404);
        expect(await res.json()).toEqual({ error: 'Member not found' });
        expect(mocks.workspaceService.updateMemberStatus).not.toHaveBeenCalled();
    });
});
