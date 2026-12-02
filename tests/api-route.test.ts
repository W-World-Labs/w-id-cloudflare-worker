import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const createDbMock = vi.fn();
const sessionValidateSessionMock = vi.fn();
const sessionValidateTokenMock = vi.fn();
const workspaceGetMembersMock = vi.fn();
const workspaceGetPersonalWorkspaceMock = vi.fn();
const workspaceFindByIdMock = vi.fn();
const workspaceHasRoleMock = vi.fn();
const workspaceCheckQuotaMock = vi.fn();
const workspaceIncrementQuotaMock = vi.fn();
const generateIdMock = vi.fn();
const encryptMock = vi.fn();
const hashSecretMock = vi.fn();
const emailSendForWorkspaceMock = vi.fn();
const emailSendResultForWorkspaceMock = vi.fn();

type DbMock = ReturnType<typeof makeDbMockObject>;

let currentDb: DbMock | null = null;

vi.mock('../src/db/client', () => ({
    createDb: createDbMock,
}));

vi.mock('../src/services/session', () => ({
    SessionService: vi.fn(function MockSessionService() {
        return {
            validateSession: sessionValidateSessionMock,
            validateToken: sessionValidateTokenMock,
        };
    }),
}));

vi.mock('../src/services/workspace', () => ({
    WorkspaceService: vi.fn(function MockWorkspaceService() {
        return {
            getMembers: workspaceGetMembersMock,
            getPersonalWorkspace: workspaceGetPersonalWorkspaceMock,
            findById: workspaceFindByIdMock,
            hasRole: workspaceHasRoleMock,
            checkQuota: workspaceCheckQuotaMock,
            incrementQuota: workspaceIncrementQuotaMock,
        };
    }),
}));

vi.mock('../src/services/crypto', () => ({
    generateId: generateIdMock,
    encrypt: encryptMock,
    hashSecret: hashSecretMock,
}));

vi.mock('../src/services/email', () => ({
    EmailService: vi.fn(function MockEmailService() {
        return {
            sendForWorkspace: emailSendForWorkspaceMock,
            sendResultForWorkspace: emailSendResultForWorkspaceMock,
        };
    }),
}));

function createKvMock() {
    const store = new Map<string, string>();

    return {
        get: vi.fn(async (key: string) => store.get(key) ?? null),
        put: vi.fn(async (key: string, value: string) => {
            store.set(key, value);
        }),
        delete: vi.fn(async (key: string) => {
            store.delete(key);
        }),
        _store: store,
    } as any;
}

function makeDbMockObject(selectResults: unknown[] = []) {
    const insertValuesMock = vi.fn().mockResolvedValue(undefined);
    const deleteWhereMock = vi.fn().mockResolvedValue(undefined);
    const updateSetMock = vi.fn(() => ({
        where: vi.fn().mockResolvedValue(undefined),
    }));

    const makeSelectChain = (result: unknown) => {
        const chain: any = {
            from: vi.fn(() => chain),
            where: vi.fn(() => chain),
            innerJoin: vi.fn(() => chain),
            leftJoin: vi.fn(() => chain),
            orderBy: vi.fn(() => chain),
            limit: vi.fn(() => chain),
            offset: vi.fn(() => chain),
            all: vi.fn(async () => result),
            then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
                Promise.resolve(result).then(resolve, reject),
        };

        return chain;
    };

    const db = {
        select: vi.fn(() => makeSelectChain(selectResults.shift() ?? [])),
        insert: vi.fn(() => ({
            values: insertValuesMock,
        })),
        update: vi.fn(() => ({
            set: updateSetMock,
        })),
        delete: vi.fn(() => ({
            where: deleteWhereMock,
        })),
    };

    createDbMock.mockReturnValue(db as never);

    return { db, insertValuesMock, deleteWhereMock, updateSetMock };
}

function makeEnv(overrides: Record<string, string> = {}) {
    return {
        DB: {} as never,
        SESSIONS: createKvMock(),
        JWT_SECRET: 'jwt-secret',
        BASE_URL: 'https://id.example.com',
        ENCRYPTION_KEY: 'enc-secret',
        ...overrides,
    };
}

async function requestApi(
    path: string,
    init?: RequestInit,
    selectResults: unknown[] = [],
    envOverrides: Record<string, string> = {},
) {
    const { api } = await import('../src/routes/api');
    const app = new Hono<{ Bindings: any }>();
    app.route('/api', api);

    currentDb = makeDbMockObject(selectResults);

    return app.request(path, init, makeEnv(envOverrides) as never);
}

beforeEach(() => {
    vi.clearAllMocks();

    sessionValidateSessionMock.mockResolvedValue({ userId: 'user_1' });
    sessionValidateTokenMock.mockResolvedValue(null);
    workspaceGetMembersMock.mockResolvedValue([{ role: 'owner', userId: 'user_1' }]);
    workspaceGetPersonalWorkspaceMock.mockResolvedValue({ id: 'ws_personal_user_1' });
    workspaceFindByIdMock.mockResolvedValue({ id: 'ws_1', name: 'Workspace 1' });
    workspaceHasRoleMock.mockResolvedValue(true);
    workspaceCheckQuotaMock.mockResolvedValue({ allowed: true, used: 1, limit: 5 });
    workspaceIncrementQuotaMock.mockResolvedValue(undefined);
    generateIdMock.mockImplementation((len?: number) => (len === 32 ? 'client-secret-1' : 'generated-id-1'));
    encryptMock.mockResolvedValue('encrypted-secret');
    hashSecretMock.mockImplementation(async (value: string) => `hash:${value}`);
    emailSendForWorkspaceMock.mockResolvedValue(true);
    emailSendResultForWorkspaceMock.mockResolvedValue({
        success: true,
        id: 'mail_1',
        deliveryJobId: 'mail_1',
        providerMessageId: 'provider_1',
        from: 'noreply@platform.example',
        to: ['user@example.com'],
        cc: [],
        bcc: [],
        replyTo: null,
        subject: 'Workspace alert',
        createdAt: 1700000000,
        status: 'sent',
    });
    currentDb = null;
});

describe('api routes', () => {
    it('bypasses auth for /api/admin requests', async () => {
        const res = await requestApi('/api/admin/runtime');

        expect(res.status).toBe(404);
        expect(res.status).not.toBe(401);
    });

    it('allows API key auth on /api/providers before session auth runs', async () => {
        const res = await requestApi(
            '/api/providers',
            {
                headers: {
                    Authorization: 'Bearer sk_test_12345678',
                },
            },
            [
                [{ id: 'api_key_1', workspaceId: 'ws_1', expiresAt: null }],
                [{ id: 'user_owner', role: 'admin' }],
                [
                    {
                        id: 'prov_1',
                        type: 'github',
                        name: 'GitHub',
                        clientId: 'client-1',
                        enabled: 1,
                        createdAt: 1700000000,
                    },
                ],
                [{ total: 1 }],
            ],
        );

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            data: [
                {
                    id: 'prov_1',
                    type: 'github',
                    name: 'GitHub',
                    clientId: 'client-1',
                    enabled: 1,
                    createdAt: 1700000000,
                },
            ],
            pagination: {
                page: 1,
                limit: 50,
                total: 1,
            },
        });
    });

    it('forbids API keys on non-allowed endpoints', async () => {
        const res = await requestApi(
            '/api/users',
            {
                headers: {
                    Authorization: 'Bearer sk_test_12345678',
                    cookie: 'session_id=session-1',
                },
            },
            [
                [{ id: 'api_key_1', workspaceId: 'ws_1', expiresAt: null }],
                [{ id: 'user_owner', role: 'admin' }],
            ],
        );

        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({
            error: 'Forbidden for API key: endpoint requires user session',
        });
    });

    it('accepts OAuth access tokens on mail business APIs', async () => {
        sessionValidateTokenMock.mockResolvedValue({
            sub: 'user_1',
            wid: 'ws_1',
            scope: 'openid profile mail.read',
        });

        const res = await requestApi(
            '/api/mail/threads?workspace_id=ws_1',
            {
                headers: {
                    Authorization: 'Bearer jwt-token-1',
                },
            },
            [
                [{ id: 'user_1', role: 'admin' }],
                [{
                    id: 'thread_1',
                    workspaceId: 'ws_1',
                    subjectNormalized: 'project update',
                    lastMessageAt: 1700000000,
                    messageCount: 2,
                    createdAt: 1699999990,
                    updatedAt: 1700000000,
                }],
            ],
        );

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            threads: [{
                id: 'thread_1',
                workspaceId: 'ws_1',
                subjectNormalized: 'project update',
                lastMessageAt: 1700000000,
                messageCount: 2,
                createdAt: 1699999990,
                updatedAt: 1700000000,
            }],
            pagination: {
                page: 1,
                limit: 50,
            },
        });
    });

    it('rejects OAuth mail reads when the token scopes do not allow it', async () => {
        sessionValidateTokenMock.mockResolvedValue({
            sub: 'user_1',
            wid: 'ws_1',
            scope: 'openid profile',
        });

        const res = await requestApi(
            '/api/mail/threads?workspace_id=ws_1',
            {
                headers: {
                    Authorization: 'Bearer jwt-token-1',
                },
            },
            [
                [{ id: 'user_1', role: 'admin' }],
            ],
        );

        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({
            error: 'invalid_scope',
            message: 'The OAuth token is missing the required mail scope for this operation.',
            requiredScopes: ['mail.read', 'mail.reply', 'mail.manage'],
        });
    });

    it('allows workspace members to use mail business APIs with OAuth tokens', async () => {
        workspaceHasRoleMock.mockImplementation(async (_userId: string, _workspaceId: string, roles: string[]) => {
            return roles.includes('member');
        });
        sessionValidateTokenMock.mockResolvedValue({
            sub: 'user_1',
            wid: 'ws_1',
            scope: 'openid profile mail.read',
        });

        const res = await requestApi(
            '/api/mail/threads?workspace_id=ws_1',
            {
                headers: {
                    Authorization: 'Bearer jwt-token-1',
                },
            },
            [
                [{ id: 'user_1', role: 'user' }],
                [{
                    id: 'thread_1',
                    workspaceId: 'ws_1',
                    subjectNormalized: 'project update',
                    lastMessageAt: 1700000000,
                    messageCount: 2,
                    createdAt: 1699999990,
                    updatedAt: 1700000000,
                }],
            ],
        );

        expect(res.status).toBe(200);
    });

    it('keeps mail settings behind owner/admin roles', async () => {
        workspaceHasRoleMock.mockImplementation(async (_userId: string, _workspaceId: string, roles: string[]) => {
            return roles.length === 3 && roles.includes('member');
        });
        sessionValidateTokenMock.mockResolvedValue({
            sub: 'user_1',
            wid: 'ws_1',
            scope: 'openid profile mail.settings.read',
        });

        const res = await requestApi(
            '/api/mail/domains?workspace_id=ws_1',
            {
                headers: {
                    Authorization: 'Bearer jwt-token-1',
                },
            },
            [
                [{ id: 'user_1', role: 'user' }],
            ],
        );

        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({
            error: 'forbidden',
            message: 'Your workspace role does not permit this mail operation.',
            requiredRoles: ['owner', 'admin'],
        });
    });

    it('allows API keys to use mail business APIs', async () => {
        const res = await requestApi(
            '/api/mail/deliveries?workspace_id=ws_1',
            {
                headers: {
                    Authorization: 'Bearer sk_test_12345678',
                },
            },
            [
                [{ id: 'api_key_1', workspaceId: 'ws_1', expiresAt: null }],
                [{ id: 'user_owner', role: 'admin' }],
                [{
                    id: 'job_1',
                    workspaceId: 'ws_1',
                    addressId: 'addr_1',
                    templateKey: 'auth.magic_link',
                    payloadJson: '{}',
                    providerType: 'cloudflare',
                    status: 'queued',
                    attempts: 0,
                    nextAttemptAt: null,
                    lockedAt: null,
                    sentAt: null,
                    failureReason: null,
                    providerMessageId: null,
                    idempotencyKey: 'job_1',
                    createdAt: 1700000000,
                    updatedAt: 1700000000,
                }],
            ],
        );

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            deliveries: [expect.objectContaining({ id: 'job_1', workspaceId: 'ws_1' })],
            pagination: {
                page: 1,
                limit: 50,
            },
        });
    });

    it('sends workspace mail through EmailService for mail.send scopes', async () => {
        sessionValidateTokenMock.mockResolvedValue({
            sub: 'user_1',
            wid: 'ws_1',
            scope: 'openid mail.send',
        });

        const res = await requestApi(
            '/api/mail/send?workspace_id=ws_1',
            {
                method: 'POST',
                headers: {
                    Authorization: 'Bearer jwt-token-1',
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    to: 'user@example.com',
                    subject: 'Workspace alert',
                    text: 'Hello from W-ID Mail',
                }),
            },
            [
                [{ id: 'user_1', role: 'admin' }],
            ],
        );

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            id: 'mail_1',
            object: 'email',
            from: 'noreply@platform.example',
            to: ['user@example.com'],
            cc: [],
            bcc: [],
            reply_to: null,
            subject: 'Workspace alert',
            created_at: 1700000000,
            delivery_id: 'mail_1',
            provider_message_id: 'provider_1',
            status: 'sent',
        });
        expect(emailSendResultForWorkspaceMock).toHaveBeenCalledWith(
            'default',
            'ws_1',
            expect.objectContaining({
                to: 'user@example.com',
                subject: 'Workspace alert',
            }),
            'api.mail.send',
            undefined,
        );
    });

    it('accepts developer-friendly mail send payloads and preserves the richer response envelope', async () => {
        sessionValidateTokenMock.mockResolvedValue({
            sub: 'user_1',
            wid: 'ws_1',
            scope: 'openid mail.send',
        });
        emailSendResultForWorkspaceMock.mockResolvedValueOnce({
            success: true,
            id: 'mail_dev_1',
            deliveryJobId: 'mail_dev_1',
            providerMessageId: 'provider_dev_1',
            from: 'hello@platform.example',
            to: ['user@example.com', 'ops@example.com'],
            cc: ['lead@example.com'],
            bcc: ['audit@example.com'],
            replyTo: 'support@platform.example',
            subject: 'Launch update',
            createdAt: 1700000100,
            status: 'sent',
        });

        const res = await requestApi(
            '/api/mail/send?workspace_id=ws_1',
            {
                method: 'POST',
                headers: {
                    Authorization: 'Bearer jwt-token-1',
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    from: 'hello@platform.example',
                    to: ['user@example.com', 'ops@example.com'],
                    cc: 'lead@example.com',
                    bcc: ['audit@example.com'],
                    reply_to: 'support@platform.example',
                    subject: 'Launch update',
                    html: '<p>Ready</p>',
                    headers: {
                        'X-Campaign': 'spring',
                    },
                    tags: {
                        environment: 'production',
                    },
                }),
            },
            [
                [{ id: 'user_1', role: 'admin' }],
            ],
        );

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            id: 'mail_dev_1',
            object: 'email',
            from: 'hello@platform.example',
            to: ['user@example.com', 'ops@example.com'],
            cc: ['lead@example.com'],
            bcc: ['audit@example.com'],
            reply_to: 'support@platform.example',
            subject: 'Launch update',
            created_at: 1700000100,
            delivery_id: 'mail_dev_1',
            provider_message_id: 'provider_dev_1',
            status: 'sent',
        });
        expect(emailSendResultForWorkspaceMock).toHaveBeenCalledWith(
            'default',
            'ws_1',
            {
                from: 'hello@platform.example',
                to: ['user@example.com', 'ops@example.com'],
                cc: ['lead@example.com'],
                bcc: ['audit@example.com'],
                replyTo: 'support@platform.example',
                subject: 'Launch update',
                html: '<p>Ready</p>',
                headers: {
                    'X-Campaign': 'spring',
                },
                tags: {
                    environment: 'production',
                },
            },
            'api.mail.send',
            undefined,
        );
    });

    it('replies to an existing thread through workspace mail', async () => {
        sessionValidateTokenMock.mockResolvedValue({
            sub: 'user_1',
            wid: 'ws_1',
            scope: 'openid mail.reply',
        });

        const res = await requestApi(
            '/api/mail/threads/thread_1/reply?workspace_id=ws_1',
            {
                method: 'POST',
                headers: {
                    Authorization: 'Bearer jwt-token-1',
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    text: 'Reply body',
                }),
            },
            [
                [{ id: 'user_1', role: 'admin' }],
                [{
                    id: 'thread_1',
                    workspaceId: 'ws_1',
                    subjectNormalized: 'project update',
                    lastMessageAt: 1700000000,
                    messageCount: 2,
                    createdAt: 1699999990,
                    updatedAt: 1700000000,
                }],
                [{
                    id: 'message_1',
                    threadId: 'thread_1',
                    workspaceId: 'ws_1',
                    direction: 'inbound',
                    fromEmail: 'sender@example.com',
                    toEmail: 'team@example.com',
                    subject: 'Project Update',
                    createdAt: 1700000000,
                }],
            ],
        );

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ success: true });
        expect(emailSendForWorkspaceMock).toHaveBeenCalledWith(
            'default',
            'ws_1',
            expect.objectContaining({
                to: 'sender@example.com',
                subject: 'Re: Project Update',
            }),
            'api.mail.reply',
        );
    });

    it('returns 404 for an invalid session workspace_id', async () => {
        workspaceFindByIdMock.mockResolvedValueOnce(null);

        const res = await requestApi(
            '/api/providers?workspace_id=ws_missing',
            {
                headers: {
                    cookie: 'session_id=session-1',
                },
            },
            [
                [{ id: 'user_1', role: 'admin' }],
            ],
        );

        expect(res.status).toBe(404);
        expect(await res.json()).toEqual({
            error: 'Workspace not found',
        });
    });

    it('returns 403 for a forbidden session workspace_id', async () => {
        workspaceHasRoleMock.mockResolvedValueOnce(false);

        const res = await requestApi(
            '/api/providers?workspace_id=ws_2',
            {
                headers: {
                    cookie: 'session_id=session-1',
                },
            },
            [
                [{ id: 'user_1', role: 'admin' }],
            ],
        );

        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({
            error: 'Forbidden: insufficient workspace role',
        });
    });

    it('applies default pagination when query params are invalid', async () => {
        const res = await requestApi(
            '/api/providers?page=0&limit=999',
            {
                headers: {
                    cookie: 'session_id=session-1',
                },
            },
            [
                [{ id: 'user_1', role: 'super_admin' }],
                [
                    {
                        id: 'prov_1',
                        type: 'google',
                        name: 'Google',
                        clientId: 'client-1',
                        enabled: 1,
                        createdAt: 1700000000,
                    },
                ],
                [{ total: 1 }],
            ],
        );

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            data: [
                {
                    id: 'prov_1',
                    type: 'google',
                    name: 'Google',
                    clientId: 'client-1',
                    enabled: 1,
                    createdAt: 1700000000,
                },
            ],
            pagination: {
                page: 1,
                limit: 100,
                total: 1,
            },
        });
    });

    it('applies requested pagination when query params are valid', async () => {
        const res = await requestApi(
            '/api/clients?page=3&limit=10',
            {
                headers: {
                    cookie: 'session_id=session-1',
                },
            },
            [
                [{ id: 'user_1', role: 'super_admin' }],
                [
                    {
                        id: 'client_1',
                        name: 'App',
                        redirectUris: JSON.stringify(['https://app.example/callback']),
                        allowedScopes: JSON.stringify(['openid', 'profile']),
                        tokenEndpointAuthMethod: 'client_secret_post',
                        createdAt: 1700000000,
                    },
                ],
                [{ total: 25 }],
            ],
        );

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            data: [
                {
                    id: 'client_1',
                    name: 'App',
                    redirectUris: ['https://app.example/callback'],
                    allowedScopes: ['openid', 'profile'],
                    tokenEndpointAuthMethod: 'client_secret_post',
                    createdAt: 1700000000,
                },
            ],
            pagination: {
                page: 3,
                limit: 10,
                total: 25,
            },
        });
    });

    it('creates a provider and increments quota for a workspace', async () => {
        const res = await requestApi(
            '/api/providers?workspace_id=ws_1',
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    cookie: 'session_id=session-1',
                },
                body: JSON.stringify({
                    type: 'github',
                    name: 'GitHub',
                    clientId: 'client-id',
                    clientSecret: 'secret-value',
                }),
            },
            [
                [{ id: 'user_1', role: 'super_admin' }],
            ],
        );

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            id: 'generated-id-1',
            type: 'github',
            name: 'GitHub',
        });
        expect(currentDb?.insertValuesMock).toHaveBeenCalledWith(expect.objectContaining({
            id: 'generated-id-1',
            workspaceId: 'ws_1',
            clientSecretEncrypted: 'encrypted-secret',
            type: 'github',
            name: 'GitHub',
        }));
        expect(workspaceIncrementQuotaMock).toHaveBeenCalledWith('ws_1', 'oauth_clients');
    });

    it('returns quota details when provider creation is over limit', async () => {
        workspaceCheckQuotaMock.mockResolvedValueOnce({ allowed: false, used: 5, limit: 5 });

        const res = await requestApi(
            '/api/providers?workspace_id=ws_1',
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    cookie: 'session_id=session-1',
                },
                body: JSON.stringify({
                    type: 'google',
                    name: 'Google',
                    clientId: 'client-id',
                    clientSecret: 'secret-value',
                }),
            },
            [
                [{ id: 'user_1', role: 'super_admin' }],
            ],
        );

        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({
            error: 'Quota exceeded',
            resource: 'oauth_clients',
            used: 5,
            limit: 5,
            message: 'Upgrade your plan to create more providers',
        });
    });

    it('deletes a provider successfully', async () => {
        const res = await requestApi(
            '/api/providers/prov_1?workspace_id=ws_1',
            {
                method: 'DELETE',
                headers: {
                    cookie: 'session_id=session-1',
                },
            },
            [
                [{ id: 'user_1', role: 'super_admin' }],
            ],
        );

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ success: true });
    });

    it('creates a public client without returning a secret', async () => {
        const res = await requestApi(
            '/api/clients?workspace_id=ws_1',
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    cookie: 'session_id=session-1',
                },
                body: JSON.stringify({
                    name: 'Public App',
                    redirectUris: ['https://app.example/callback'],
                    tokenEndpointAuthMethod: 'none',
                }),
            },
            [
                [{ id: 'user_1', role: 'super_admin' }],
            ],
        );

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            id: 'generated-id-1',
            name: 'Public App',
            tokenEndpointAuthMethod: 'none',
            redirectUris: ['https://app.example/callback'],
        });
    });

    it('creates a confidential client and returns the secret once', async () => {
        const res = await requestApi(
            '/api/clients?workspace_id=ws_1',
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    cookie: 'session_id=session-1',
                },
                body: JSON.stringify({
                    name: 'Confidential App',
                    redirectUris: ['https://app.example/callback'],
                }),
            },
            [
                [{ id: 'user_1', role: 'super_admin' }],
            ],
        );

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            id: 'generated-id-1',
            name: 'Confidential App',
            tokenEndpointAuthMethod: 'client_secret_post',
            redirectUris: ['https://app.example/callback'],
            clientSecret: 'client-secret-1',
        });
    });

    it('returns quota details when client creation is over limit', async () => {
        workspaceCheckQuotaMock.mockResolvedValueOnce({ allowed: false, used: 3, limit: 3 });

        const res = await requestApi(
            '/api/clients?workspace_id=ws_1',
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    cookie: 'session_id=session-1',
                },
                body: JSON.stringify({
                    name: 'Quota App',
                    redirectUris: ['https://app.example/callback'],
                }),
            },
            [
                [{ id: 'user_1', role: 'super_admin' }],
            ],
        );

        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({
            error: 'Quota exceeded',
            resource: 'oauth_clients',
            used: 3,
            limit: 3,
            message: 'Upgrade your plan to create more OAuth clients',
        });
    });

    it('deletes a client successfully', async () => {
        const res = await requestApi(
            '/api/clients/client_1?workspace_id=ws_1',
            {
                method: 'DELETE',
                headers: {
                    cookie: 'session_id=session-1',
                },
            },
            [
                [{ id: 'user_1', role: 'super_admin' }],
            ],
        );

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ success: true });
    });

    it('rejects /api/users for non-super-admin sessions', async () => {
        const res = await requestApi(
            '/api/users',
            {
                headers: {
                    cookie: 'session_id=session-1',
                },
            },
            [
                [{ id: 'user_1', role: 'admin' }],
            ],
        );

        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({
            error: 'Super admin required',
        });
    });

    it('lists users for a super admin session', async () => {
        const res = await requestApi(
            '/api/users?page=2&limit=5',
            {
                headers: {
                    cookie: 'session_id=session-1',
                },
            },
            [
                [{ id: 'root', role: 'super_admin' }],
                [
                    {
                        id: 'user_1',
                        email: 'user@example.com',
                        displayName: 'Example User',
                        avatarUrl: null,
                        role: 'user',
                        createdAt: 1700000000,
                    },
                ],
                [{ total: 12 }],
            ],
        );

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            data: [
                {
                    id: 'user_1',
                    email: 'user@example.com',
                    displayName: 'Example User',
                    avatarUrl: null,
                    role: 'user',
                    createdAt: 1700000000,
                },
            ],
            pagination: {
                page: 2,
                limit: 5,
                total: 12,
            },
        });
    });
});
