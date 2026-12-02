import { beforeEach, describe, expect, it, vi } from 'vitest';

const { createDbMock, emailTemplateServiceMock } = vi.hoisted(() => {
    const emailTemplateServiceMock = {
        listDefaultTemplates: vi.fn(),
        resolveTemplate: vi.fn(),
        renderTemplate: vi.fn(),
        saveTemplateOverride: vi.fn(),
        resetTemplateOverride: vi.fn(),
        previewTemplate: vi.fn(),
    };

    return {
        createDbMock: vi.fn(() => ({})),
        emailTemplateServiceMock,
    };
});

const resolveAdminRuntimeContextMock = vi.fn();
const fetchAdminSessionsMock = vi.fn();
const fetchAdminLogsMock = vi.fn();
const fetchAdminEmailLogsMock = vi.fn();
const fetchAdminInboxMock = vi.fn();
const fetchAdminEmailOverviewMock = vi.fn();
const fetchAdminEmailInboxMessageMock = vi.fn();
const fetchAdminEmailThreadsMock = vi.fn();
const fetchAdminEmailThreadMock = vi.fn();
const fetchAdminEmailDeliveriesMock = vi.fn();
const fetchAdminEmailDeliveryMock = vi.fn();
const fetchAdminEmailDomainsMock = vi.fn();
const fetchAdminEmailAddressesMock = vi.fn();
const fetchAdminSystemOverviewMock = vi.fn();
const revokeAdminSessionMock = vi.fn();

vi.mock('../src/routes/admin/runtime', () => ({
    resolveAdminRuntimeContext: resolveAdminRuntimeContextMock,
    fetchAdminSessions: fetchAdminSessionsMock,
    fetchAdminLogs: fetchAdminLogsMock,
    fetchAdminEmailLogs: fetchAdminEmailLogsMock,
    fetchAdminInbox: fetchAdminInboxMock,
    fetchAdminEmailOverview: fetchAdminEmailOverviewMock,
    fetchAdminEmailInboxMessage: fetchAdminEmailInboxMessageMock,
    fetchAdminEmailThreads: fetchAdminEmailThreadsMock,
    fetchAdminEmailThread: fetchAdminEmailThreadMock,
    fetchAdminEmailDeliveries: fetchAdminEmailDeliveriesMock,
    fetchAdminEmailDelivery: fetchAdminEmailDeliveryMock,
    fetchAdminEmailDomains: fetchAdminEmailDomainsMock,
    fetchAdminEmailAddresses: fetchAdminEmailAddressesMock,
    fetchAdminSystemOverview: fetchAdminSystemOverviewMock,
    revokeAdminSession: revokeAdminSessionMock,
}));

vi.mock('../src/db/client', () => ({
    createDb: createDbMock,
}));

vi.mock('../src/services/email-template', () => ({
    EMAIL_TEMPLATE_KEYS: [
        'auth.magic_link',
        'auth.password_reset',
        'auth.email_verification_link',
        'auth.email_verification_code',
        'workspace.invitation',
        'admin.test_email',
    ],
    EmailTemplateService: class {
        constructor() {
            return emailTemplateServiceMock as never;
        }
    },
}));

describe('admin api request flow', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        emailTemplateServiceMock.listDefaultTemplates.mockReset();
        emailTemplateServiceMock.resolveTemplate.mockReset();
        emailTemplateServiceMock.renderTemplate.mockReset();
        emailTemplateServiceMock.saveTemplateOverride.mockReset();
        emailTemplateServiceMock.resetTemplateOverride.mockReset();
        emailTemplateServiceMock.previewTemplate.mockReset();
        fetchAdminEmailLogsMock.mockReset();
        fetchAdminEmailOverviewMock.mockReset();
        fetchAdminEmailInboxMessageMock.mockReset();
        fetchAdminEmailThreadsMock.mockReset();
        fetchAdminEmailThreadMock.mockReset();
        fetchAdminEmailDeliveriesMock.mockReset();
        fetchAdminEmailDeliveryMock.mockReset();
        fetchAdminEmailDomainsMock.mockReset();
        fetchAdminEmailAddressesMock.mockReset();
    });

    async function requestAdminApi(path: string, init?: RequestInit) {
        const { Hono } = await import('hono');
        const { appMiddleware } = await import('../src/middleware/domain');
        const { adminApi } = await import('../src/routes/admin/api');
        const app = new Hono();
        app.use('*', appMiddleware);
        app.route('/api/admin', adminApi);
        return app.request(
            `/api/admin${path}`,
            init,
            {
                DB: {} as never,
                SESSIONS: {} as never,
                JWT_SECRET: 'test-secret',
                BASE_URL: 'https://example.com',
            } as never,
        );
    }

    it('returns runtime payload for an authorized admin request', async () => {
        resolveAdminRuntimeContextMock.mockResolvedValue({
            actor: { id: 'user_1', email: 'owner@example.com', role: 'admin', displayName: 'Owner' },
            currentWorkspace: { id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' },
            sidebarWorkspaces: [{ id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' }],
            manageableWorkspaces: [{ id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' }],
            systemWorkspace: null,
        });

        const res = await requestAdminApi('/runtime');

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual(expect.objectContaining({
            actor: expect.objectContaining({ email: 'owner@example.com' }),
            navigation: expect.objectContaining({ workspaceQueryKey: 'ws' }),
        }));
    });

    it('passes through an unauthorized response from the runtime resolver', async () => {
        resolveAdminRuntimeContextMock.mockResolvedValue(
            new Response(JSON.stringify({ error: 'unauthorized' }), {
                status: 401,
                headers: { 'content-type': 'application/json; charset=utf-8' },
            }),
        );

        const res = await requestAdminApi('/runtime');

        expect(res.status).toBe(401);
        expect(await res.json()).toEqual({ error: 'unauthorized' });
        expect(fetchAdminSessionsMock).not.toHaveBeenCalled();
        expect(fetchAdminLogsMock).not.toHaveBeenCalled();
        expect(fetchAdminSystemOverviewMock).not.toHaveBeenCalled();
        expect(revokeAdminSessionMock).not.toHaveBeenCalled();
    });

    it('forbids non-super-admin runtime requests without a current workspace and manageable workspace', async () => {
        resolveAdminRuntimeContextMock.mockResolvedValue({
            actor: { id: 'user_1', email: 'owner@example.com', role: 'admin', displayName: 'Owner' },
            currentWorkspace: null,
            sidebarWorkspaces: [],
            manageableWorkspaces: [],
            systemWorkspace: null,
        });

        const res = await requestAdminApi('/runtime');

        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: 'forbidden' });
    });

    it('blocks non-super-admin requests from session management', async () => {
        resolveAdminRuntimeContextMock.mockResolvedValue({
            actor: { id: 'user_1', email: 'owner@example.com', role: 'admin', displayName: 'Owner' },
            currentWorkspace: { id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' },
            sidebarWorkspaces: [{ id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' }],
            manageableWorkspaces: [{ id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' }],
            systemWorkspace: null,
        });

        const res = await requestAdminApi('/sessions');

        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: 'forbidden' });
    });

    it('forbids non-super-admin log requests without a current workspace', async () => {
        resolveAdminRuntimeContextMock.mockResolvedValue({
            actor: { id: 'user_1', email: 'owner@example.com', role: 'admin', displayName: 'Owner' },
            currentWorkspace: null,
            sidebarWorkspaces: [],
            manageableWorkspaces: [{ id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' }],
            systemWorkspace: null,
        });

        const res = await requestAdminApi('/logs');

        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: 'forbidden' });
    });

    it('returns the logs envelope for authorized requests', async () => {
        resolveAdminRuntimeContextMock.mockResolvedValue({
            actor: { id: 'user_1', email: 'owner@example.com', role: 'admin', displayName: 'Owner' },
            currentWorkspace: { id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' },
            sidebarWorkspaces: [{ id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' }],
            manageableWorkspaces: [{ id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' }],
            systemWorkspace: null,
        });
        fetchAdminLogsMock.mockResolvedValue([
            { id: 'log_1', action: 'login', workspaceId: 'ws_1' },
        ]);

        const res = await requestAdminApi('/logs');

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            logs: [{ id: 'log_1', action: 'login', workspaceId: 'ws_1' }],
        });
        expect(fetchAdminLogsMock).toHaveBeenCalledWith(expect.anything(), 'ws_1');
    });

    it('forbids non-super-admin email log requests', async () => {
        resolveAdminRuntimeContextMock.mockResolvedValue({
            actor: { id: 'user_1', email: 'owner@example.com', role: 'admin', displayName: 'Owner' },
            currentWorkspace: { id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' },
            sidebarWorkspaces: [{ id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' }],
            manageableWorkspaces: [{ id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' }],
            systemWorkspace: null,
        });

        const res = await requestAdminApi('/email/logs');

        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: 'forbidden' });
        expect(fetchAdminEmailLogsMock).not.toHaveBeenCalled();
    });

    it('forbids non-super-admin inbox requests', async () => {
        resolveAdminRuntimeContextMock.mockResolvedValue({
            actor: { id: 'user_1', email: 'owner@example.com', role: 'admin', displayName: 'Owner' },
            currentWorkspace: { id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' },
            sidebarWorkspaces: [{ id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' }],
            manageableWorkspaces: [{ id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' }],
            systemWorkspace: null,
        });

        const res = await requestAdminApi('/email/inbox');

        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: 'forbidden' });
        expect(fetchAdminInboxMock).not.toHaveBeenCalled();
    });

    it.each([
        ['/email/overview', fetchAdminEmailOverviewMock],
        ['/email/inbox/inbox_1', fetchAdminEmailInboxMessageMock],
        ['/email/threads', fetchAdminEmailThreadsMock],
        ['/email/threads/thread_1', fetchAdminEmailThreadMock],
        ['/email/deliveries', fetchAdminEmailDeliveriesMock],
        ['/email/deliveries/delivery_1', fetchAdminEmailDeliveryMock],
        ['/email/domains', fetchAdminEmailDomainsMock],
        ['/email/addresses', fetchAdminEmailAddressesMock],
    ])('forbids non-super-admin access to %s', async (path) => {
        resolveAdminRuntimeContextMock.mockResolvedValue({
            actor: { id: 'user_1', email: 'owner@example.com', role: 'admin', displayName: 'Owner' },
            currentWorkspace: { id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' },
            sidebarWorkspaces: [{ id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' }],
            manageableWorkspaces: [{ id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' }],
            systemWorkspace: null,
        });

        const res = await requestAdminApi(path);

        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: 'forbidden' });
    });

    it('returns the inbox envelope for super admins', async () => {
        resolveAdminRuntimeContextMock.mockResolvedValue({
            actor: { id: 'root', email: 'root@example.com', role: 'super_admin', displayName: 'Root' },
            currentWorkspace: null,
            sidebarWorkspaces: [],
            manageableWorkspaces: [],
            systemWorkspace: { id: 'ws_system_platform', name: 'Platform', slug: 'platform', type: 'system', role: 'owner', tier: 'enterprise' },
        });
        fetchAdminInboxMock.mockResolvedValue([
            {
                id: 'inbox_1',
                receivedAt: 1700000100,
                fromEmail: 'sender@example.com',
                toEmail: 'inbox@example.com',
                subject: 'Hello',
                snippet: 'A quick note',
                provider: 'mailgun',
                status: 'received',
                workspaceId: 'ws_1',
                workspaceName: 'Alpha',
                metadata: { forwarded: true },
            },
        ]);

        const res = await requestAdminApi('/email/inbox');

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            inbox: [
                {
                    id: 'inbox_1',
                    receivedAt: 1700000100,
                    fromEmail: 'sender@example.com',
                    toEmail: 'inbox@example.com',
                    subject: 'Hello',
                    snippet: 'A quick note',
                    provider: 'mailgun',
                    status: 'received',
                    workspaceId: 'ws_1',
                    workspaceName: 'Alpha',
                    metadata: { forwarded: true },
                },
            ],
        });
        expect(fetchAdminInboxMock).toHaveBeenCalledWith(expect.anything(), null);
    });

    it('returns the email logs envelope for super admins', async () => {
        resolveAdminRuntimeContextMock.mockResolvedValue({
            actor: { id: 'root', email: 'root@example.com', role: 'super_admin', displayName: 'Root' },
            currentWorkspace: null,
            sidebarWorkspaces: [],
            manageableWorkspaces: [],
            systemWorkspace: { id: 'ws_system_platform', name: 'Platform', slug: 'platform', type: 'system', role: 'owner', tier: 'enterprise' },
        });
        fetchAdminEmailLogsMock.mockResolvedValue([
            {
                id: 'email_log_1',
                createdAt: 1700000000,
                completedAt: 1700000005,
                recipientEmail: 'user@example.com',
                subject: 'Welcome',
                templateKey: 'auth.magic_link',
                source: 'auth',
                providerType: 'resend',
                status: 'sent',
                success: true,
                providerMessageId: 'msg_1',
                errorMessage: null,
                workspaceId: 'ws_1',
                userId: 'user_1',
                metadata: { tenantId: 'default' },
            },
        ]);

        const res = await requestAdminApi('/email/logs');

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            logs: [
                {
                    id: 'email_log_1',
                    createdAt: 1700000000,
                    completedAt: 1700000005,
                    recipientEmail: 'user@example.com',
                    subject: 'Welcome',
                    templateKey: 'auth.magic_link',
                    source: 'auth',
                    providerType: 'resend',
                    status: 'sent',
                    success: true,
                    providerMessageId: 'msg_1',
                    errorMessage: null,
                    workspaceId: 'ws_1',
                    userId: 'user_1',
                    metadata: { tenantId: 'default' },
                },
            ],
        });
        expect(fetchAdminEmailLogsMock).toHaveBeenCalledWith(expect.anything(), null);
    });

    it('returns the email overview envelope for super admins', async () => {
        resolveAdminRuntimeContextMock.mockResolvedValue({
            actor: { id: 'root', email: 'root@example.com', role: 'super_admin', displayName: 'Root' },
            currentWorkspace: null,
            sidebarWorkspaces: [],
            manageableWorkspaces: [],
            systemWorkspace: { id: 'ws_system_platform', name: 'Platform', slug: 'platform', type: 'system', role: 'owner', tier: 'enterprise' },
        });
        fetchAdminEmailOverviewMock.mockResolvedValue({
            counts: {
                inboundMessages: 3,
                outboundDeliveries: 7,
                queueBacklog: 0,
            },
            recentInbound: [{ id: 'inbox_1' }],
            recentDeliveries: [{ id: 'delivery_1' }],
        });

        const res = await requestAdminApi('/email/overview');

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            overview: {
                counts: {
                    inboundMessages: 3,
                    outboundDeliveries: 7,
                    queueBacklog: 0,
                },
                recentInbound: [{ id: 'inbox_1' }],
                recentDeliveries: [{ id: 'delivery_1' }],
            },
        });
    });

    it('returns a single inbox record for super admins', async () => {
        resolveAdminRuntimeContextMock.mockResolvedValue({
            actor: { id: 'root', email: 'root@example.com', role: 'super_admin', displayName: 'Root' },
            currentWorkspace: null,
            sidebarWorkspaces: [],
            manageableWorkspaces: [],
            systemWorkspace: { id: 'ws_system_platform', name: 'Platform', slug: 'platform', type: 'system', role: 'owner', tier: 'enterprise' },
        });
        fetchAdminEmailInboxMessageMock.mockResolvedValue({
            id: 'inbox_1',
            fromEmail: 'sender@example.com',
            toEmail: 'inbox@example.com',
            subject: 'Hello',
            snippet: 'A quick note',
        });

        const res = await requestAdminApi('/email/inbox/inbox_1');

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            inbox: {
                id: 'inbox_1',
                fromEmail: 'sender@example.com',
                toEmail: 'inbox@example.com',
                subject: 'Hello',
                snippet: 'A quick note',
            },
        });
    });

    it('returns the thread list for super admins', async () => {
        resolveAdminRuntimeContextMock.mockResolvedValue({
            actor: { id: 'root', email: 'root@example.com', role: 'super_admin', displayName: 'Root' },
            currentWorkspace: null,
            sidebarWorkspaces: [],
            manageableWorkspaces: [],
            systemWorkspace: { id: 'ws_system_platform', name: 'Platform', slug: 'platform', type: 'system', role: 'owner', tier: 'enterprise' },
        });
        fetchAdminEmailThreadsMock.mockResolvedValue([{ id: 'thread_1', subject: 'Hello', messageCount: 2 }]);

        const res = await requestAdminApi('/email/threads');

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            threads: [{ id: 'thread_1', subject: 'Hello', messageCount: 2 }],
        });
    });

    it('returns a single thread record for super admins', async () => {
        resolveAdminRuntimeContextMock.mockResolvedValue({
            actor: { id: 'root', email: 'root@example.com', role: 'super_admin', displayName: 'Root' },
            currentWorkspace: null,
            sidebarWorkspaces: [],
            manageableWorkspaces: [],
            systemWorkspace: { id: 'ws_system_platform', name: 'Platform', slug: 'platform', type: 'system', role: 'owner', tier: 'enterprise' },
        });
        fetchAdminEmailThreadMock.mockResolvedValue({
            id: 'thread_1',
            subject: 'Hello',
            messageCount: 2,
        });

        const res = await requestAdminApi('/email/threads/thread_1');

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            thread: {
                id: 'thread_1',
                subject: 'Hello',
                messageCount: 2,
            },
        });
    });

    it('returns the delivery list for super admins', async () => {
        resolveAdminRuntimeContextMock.mockResolvedValue({
            actor: { id: 'root', email: 'root@example.com', role: 'super_admin', displayName: 'Root' },
            currentWorkspace: null,
            sidebarWorkspaces: [],
            manageableWorkspaces: [],
            systemWorkspace: { id: 'ws_system_platform', name: 'Platform', slug: 'platform', type: 'system', role: 'owner', tier: 'enterprise' },
        });
        fetchAdminEmailDeliveriesMock.mockResolvedValue([{ id: 'delivery_1', status: 'sent' }]);

        const res = await requestAdminApi('/email/deliveries');

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            deliveries: [{ id: 'delivery_1', status: 'sent' }],
        });
    });

    it('returns a single delivery record for super admins', async () => {
        resolveAdminRuntimeContextMock.mockResolvedValue({
            actor: { id: 'root', email: 'root@example.com', role: 'super_admin', displayName: 'Root' },
            currentWorkspace: null,
            sidebarWorkspaces: [],
            manageableWorkspaces: [],
            systemWorkspace: { id: 'ws_system_platform', name: 'Platform', slug: 'platform', type: 'system', role: 'owner', tier: 'enterprise' },
        });
        fetchAdminEmailDeliveryMock.mockResolvedValue({
            id: 'delivery_1',
            status: 'sent',
        });

        const res = await requestAdminApi('/email/deliveries/delivery_1');

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            delivery: {
                id: 'delivery_1',
                status: 'sent',
            },
        });
    });

    it('forbids non-super-admin system overview requests', async () => {
        resolveAdminRuntimeContextMock.mockResolvedValue({
            actor: { id: 'user_1', email: 'owner@example.com', role: 'admin', displayName: 'Owner' },
            currentWorkspace: { id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' },
            sidebarWorkspaces: [{ id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' }],
            manageableWorkspaces: [{ id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' }],
            systemWorkspace: null,
        });

        const res = await requestAdminApi('/system/overview');

        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: 'forbidden' });
    });

    it('returns the system overview envelope for super admins', async () => {
        resolveAdminRuntimeContextMock.mockResolvedValue({
            actor: { id: 'root', email: 'root@example.com', role: 'super_admin', displayName: 'Root' },
            currentWorkspace: null,
            sidebarWorkspaces: [],
            manageableWorkspaces: [],
            systemWorkspace: { id: 'ws_system_platform', name: 'Platform', slug: 'platform', type: 'system', role: 'owner', tier: 'enterprise' },
        });
        fetchAdminSystemOverviewMock.mockResolvedValue({
            counts: {
                totalUsers: 12,
                totalSessions: 8,
            },
            roleDistribution: [{ role: 'admin', count: 2 }],
        });

        const res = await requestAdminApi('/system/overview');

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            overview: {
                counts: {
                    totalUsers: 12,
                    totalSessions: 8,
                },
                roleDistribution: [{ role: 'admin', count: 2 }],
            },
        });
        expect(fetchAdminSystemOverviewMock).toHaveBeenCalledWith(expect.anything());
    });

    it('returns the domain and address snapshots for super admins', async () => {
        resolveAdminRuntimeContextMock.mockResolvedValue({
            actor: { id: 'root', email: 'root@example.com', role: 'super_admin', displayName: 'Root' },
            currentWorkspace: null,
            sidebarWorkspaces: [],
            manageableWorkspaces: [],
            systemWorkspace: { id: 'ws_system_platform', name: 'Platform', slug: 'platform', type: 'system', role: 'owner', tier: 'enterprise' },
        });
        fetchAdminEmailDomainsMock.mockResolvedValue([{ id: 'domain_1', domain: 'example.com', status: 'verified' }]);
        fetchAdminEmailAddressesMock.mockResolvedValue([{ id: 'address_1', address: 'hello@example.com', enabled: true }]);

        const domainsRes = await requestAdminApi('/email/domains');
        const addressesRes = await requestAdminApi('/email/addresses');

        expect(domainsRes.status).toBe(200);
        expect(await domainsRes.json()).toEqual({
            domains: [{ id: 'domain_1', domain: 'example.com', status: 'verified' }],
        });
        expect(addressesRes.status).toBe(200);
        expect(await addressesRes.json()).toEqual({
            addresses: [{ id: 'address_1', address: 'hello@example.com', enabled: true }],
        });
    });

    it('allows super admins to revoke sessions through the JSON endpoint', async () => {
        resolveAdminRuntimeContextMock.mockResolvedValue({
            actor: { id: 'root', email: 'root@example.com', role: 'super_admin', displayName: 'Root' },
            currentWorkspace: null,
            sidebarWorkspaces: [],
            manageableWorkspaces: [],
            systemWorkspace: { id: 'ws_system_platform', name: 'Platform', slug: 'platform', type: 'system', role: 'owner', tier: 'enterprise' },
        });
        revokeAdminSessionMock.mockResolvedValue(undefined);

        const res = await requestAdminApi('/sessions/sess_1/revoke', {
            method: 'POST',
        });

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ success: true });
        expect(revokeAdminSessionMock).toHaveBeenCalledWith(expect.anything(), 'sess_1', 'root');
    });

    it('returns the available email templates for super admins', async () => {
        resolveAdminRuntimeContextMock.mockResolvedValue({
            actor: { id: 'root', email: 'root@example.com', role: 'super_admin', displayName: 'Root' },
            currentWorkspace: null,
            sidebarWorkspaces: [],
            manageableWorkspaces: [],
            systemWorkspace: { id: 'ws_system_platform', name: 'Platform', slug: 'platform', type: 'system', role: 'owner', tier: 'enterprise' },
        });
        emailTemplateServiceMock.listDefaultTemplates.mockReturnValue([
            {
                key: 'admin.test_email',
                name: 'Test email',
                description: 'Simple test email for admin delivery checks.',
                subjectTemplate: 'Test email from {{tenantName}}',
                htmlTemplate: '<p>This is a test email from {{tenantName}}.</p>',
                textTemplate: 'This is a test email from {{tenantName}}.',
                variables: ['tenantName'],
                enabled: true,
            },
        ]);
        emailTemplateServiceMock.resolveTemplate.mockResolvedValue({
            key: 'admin.test_email',
            name: 'Test email',
            description: 'Simple test email for admin delivery checks.',
            subjectTemplate: 'Test email from {{tenantName}}',
            htmlTemplate: '<p>This is a test email from {{tenantName}}.</p>',
            textTemplate: 'This is a test email from {{tenantName}}.',
            variables: ['tenantName'],
            enabled: true,
        });

        const res = await requestAdminApi('/email/templates');

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            templates: expect.arrayContaining([
                expect.objectContaining({
                    template: expect.objectContaining({
                        key: 'admin.test_email',
                        name: 'Test email',
                    }),
                    defaultTemplate: expect.objectContaining({
                        key: 'admin.test_email',
                    }),
                }),
            ]),
        });
    });

    it('forbids non-super-admin access to email templates', async () => {
        resolveAdminRuntimeContextMock.mockResolvedValue({
            actor: { id: 'user_1', email: 'owner@example.com', role: 'admin', displayName: 'Owner' },
            currentWorkspace: { id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' },
            sidebarWorkspaces: [{ id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' }],
            manageableWorkspaces: [{ id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' }],
            systemWorkspace: null,
        });

        const res = await requestAdminApi('/email/templates');

        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: 'forbidden' });
    });

    it('returns 404 for an invalid email template key', async () => {
        resolveAdminRuntimeContextMock.mockResolvedValue({
            actor: { id: 'root', email: 'root@example.com', role: 'super_admin', displayName: 'Root' },
            currentWorkspace: null,
            sidebarWorkspaces: [],
            manageableWorkspaces: [],
            systemWorkspace: { id: 'ws_system_platform', name: 'Platform', slug: 'platform', type: 'system', role: 'owner', tier: 'enterprise' },
        });
        emailTemplateServiceMock.resolveTemplate.mockResolvedValue(null);

        const res = await requestAdminApi('/email/templates/not.a.real.key');

        expect(res.status).toBe(404);
        expect(await res.json()).toEqual({ error: 'not_found' });
    });

    it('returns 400 for invalid json when updating an email template', async () => {
        resolveAdminRuntimeContextMock.mockResolvedValue({
            actor: { id: 'root', email: 'root@example.com', role: 'super_admin', displayName: 'Root' },
            currentWorkspace: null,
            sidebarWorkspaces: [],
            manageableWorkspaces: [],
            systemWorkspace: { id: 'ws_system_platform', name: 'Platform', slug: 'platform', type: 'system', role: 'owner', tier: 'enterprise' },
        });

        const res = await requestAdminApi('/email/templates/admin.test_email', {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: '{"subjectTemplate":',
        });

        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({ error: 'invalid_json' });
        expect(emailTemplateServiceMock.saveTemplateOverride).not.toHaveBeenCalled();
    });

    it('returns 400 for invalid template schema when previewing an email template', async () => {
        resolveAdminRuntimeContextMock.mockResolvedValue({
            actor: { id: 'root', email: 'root@example.com', role: 'super_admin', displayName: 'Root' },
            currentWorkspace: null,
            sidebarWorkspaces: [],
            manageableWorkspaces: [],
            systemWorkspace: { id: 'ws_system_platform', name: 'Platform', slug: 'platform', type: 'system', role: 'owner', tier: 'enterprise' },
        });

        const res = await requestAdminApi('/email/templates/admin.test_email/preview', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ variables: 'not-an-object' }),
        });

        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({ error: 'invalid_schema' });
    });
});
