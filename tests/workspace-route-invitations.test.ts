import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
    const createDbMock = vi.fn();
    const generateIdMock = vi.fn();
    const sessionValidateSessionMock = vi.fn();
    const workspaceService = {
        hasRole: vi.fn(),
        getMembers: vi.fn(),
        addMember: vi.fn(),
    };
    const auditLogMock = vi.fn();
    const emailSendMock = vi.fn();
    const userService = {
        isSuperAdmin: vi.fn(),
    };
    return {
        createDbMock,
        generateIdMock,
        sessionValidateSessionMock,
        workspaceService,
        auditLogMock,
        emailSendMock,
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
    },
}));

vi.mock('../src/services/audit', () => ({
    AuditService: class {
        log = mocks.auditLogMock;
    },
}));

vi.mock('../src/services/email', () => ({
    EmailService: class {
        send = mocks.emailSendMock;
    },
}));

vi.mock('../src/services/user', () => ({
    UserService: class {
        isSuperAdmin = mocks.userService.isSuperAdmin;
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

describe('workspace route invitations coverage', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.generateIdMock.mockImplementationOnce(() => 'invite_1').mockImplementationOnce(() => 'token_1');
        mocks.sessionValidateSessionMock.mockReset();
        mocks.workspaceService.hasRole.mockReset();
        mocks.workspaceService.getMembers.mockReset();
        mocks.workspaceService.addMember.mockReset();
        mocks.auditLogMock.mockReset();
        mocks.emailSendMock.mockReset();
        mocks.userService.isSuperAdmin.mockReset();
    });

    it('validates invitation emails and roles', async () => {
        const db = makeDb();
        mocks.createDbMock.mockReturnValue(db);
        mocks.sessionValidateSessionMock.mockResolvedValue({ userId: 'admin_1' });
        mocks.workspaceService.hasRole.mockResolvedValue(true);

        const app = await makeApp();

        const invalidEmailRes = await app.request('/api/workspaces/ws_1/invitations', {
            method: 'POST',
            headers: {
                cookie: 'session_id=valid-session',
                'content-type': 'application/json',
            },
            body: JSON.stringify({ email: 'invalid', role: 'member' }),
        }, env);

        expect(invalidEmailRes.status).toBe(400);
        expect(await invalidEmailRes.json()).toEqual({ error: 'Valid email required' });

        const invalidRoleRes = await app.request('/api/workspaces/ws_1/invitations', {
            method: 'POST',
            headers: {
                cookie: 'session_id=valid-session',
                'content-type': 'application/json',
            },
            body: JSON.stringify({ email: 'member@example.com', role: 'owner' }),
        }, env);

        expect(invalidRoleRes.status).toBe(400);
        expect(await invalidRoleRes.json()).toEqual({ error: 'Role must be admin or member' });
    });

    it('rejects duplicate pending invitations for the same email', async () => {
        const db = makeDb({
            selectResults: [
                [{ id: 'user_2' }],
                [{ id: 'invite_1', acceptedAt: null, expiresAt: Math.floor(Date.now() / 1000) + 1000 }],
                [{ name: 'Team Alpha' }],
            ],
        });
        mocks.createDbMock.mockReturnValue(db);
        mocks.sessionValidateSessionMock.mockResolvedValue({ userId: 'admin_2' });
        mocks.workspaceService.hasRole.mockResolvedValue(true);
        mocks.workspaceService.getMembers.mockResolvedValue([]);

        const app = await makeApp();
        const res = await app.request('/api/workspaces/ws_2/invitations', {
            method: 'POST',
            headers: {
                cookie: 'session_id=valid-session',
                'content-type': 'application/json',
            },
            body: JSON.stringify({ email: 'member@example.com', role: 'member' }),
        }, env);

        expect(res.status).toBe(409);
        expect(await res.json()).toEqual({ error: 'Invitation already pending' });
        expect(db.insert).not.toHaveBeenCalled();
    });

    it('rejects invitation acceptance when the logged-in email does not match', async () => {
        const db = makeDb({
            selectResults: [
                [{
                    id: 'invite_1',
                    workspaceId: 'ws_3',
                    email: 'target@example.com',
                    role: 'member',
                    invitedBy: 'admin_3',
                    expiresAt: Math.floor(Date.now() / 1000) + 1000,
                    acceptedAt: null,
                    createdAt: Math.floor(Date.now() / 1000) - 10,
                }],
                [{ id: 'user_3', email: 'other@example.com' }],
            ],
        });
        mocks.createDbMock.mockReturnValue(db);
        mocks.sessionValidateSessionMock.mockResolvedValue({ userId: 'user_3' });

        const app = await makeApp();
        const res = await app.request('/api/workspaces/invitations/accept', {
            method: 'POST',
            headers: {
                cookie: 'session_id=valid-session',
                'content-type': 'application/json',
            },
            body: JSON.stringify({ token: 'token-1' }),
        }, env);

        expect(res.status).toBe(403);
        expect(await res.json()).toEqual(expect.objectContaining({
            error: 'email_mismatch',
        }));
        expect(mocks.workspaceService.addMember).not.toHaveBeenCalled();
    });

    it('accepts an invitation and returns the workspace and role', async () => {
        const now = Math.floor(Date.now() / 1000);
        const db = makeDb({
            selectResults: [
                [{
                    id: 'invite_2',
                    workspaceId: 'ws_4',
                    email: 'member@example.com',
                    role: 'admin',
                    invitedBy: 'admin_4',
                    expiresAt: now + 1000,
                    acceptedAt: null,
                    createdAt: now - 10,
                }],
                [{ id: 'user_4', email: 'member@example.com' }],
            ],
        });
        mocks.createDbMock.mockReturnValue(db);
        mocks.sessionValidateSessionMock.mockResolvedValue({ userId: 'user_4' });

        const app = await makeApp();
        const res = await app.request('/api/workspaces/invitations/accept', {
            method: 'POST',
            headers: {
                cookie: 'session_id=valid-session',
                'content-type': 'application/json',
            },
            body: JSON.stringify({ token: 'token-1' }),
        }, env);

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            success: true,
            workspaceId: 'ws_4',
            role: 'admin',
        });
        expect(mocks.workspaceService.addMember).toHaveBeenCalledWith('ws_4', 'user_4', 'admin', 'admin_4');
    });

    it('forbids cleanup for non-super-admin users', async () => {
        const db = makeDb();
        mocks.createDbMock.mockReturnValue(db);
        mocks.sessionValidateSessionMock.mockResolvedValue({ userId: 'admin_5' });
        mocks.userService.isSuperAdmin.mockResolvedValue(false);

        const app = await makeApp();
        const res = await app.request('/api/workspaces/cleanup', {
            method: 'POST',
            headers: { cookie: 'session_id=valid-session' },
        }, env);

        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: 'Forbidden: super_admin only' });
    });

    it('cleans all expired auth artifacts for a super admin', async () => {
        const db = makeDb({
            deleteResults: [
                [{ id: 'code_1' }, { id: 'code_2' }],
                [{ id: 'refresh_1' }],
                [{ id: 'magic_1' }, { id: 'magic_2' }, { id: 'magic_3' }],
                [{ id: 'reset_1' }],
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
                magic_links: 3,
                password_reset_tokens: 1,
            },
            timestamp: expect.any(String),
        });
    });
});
