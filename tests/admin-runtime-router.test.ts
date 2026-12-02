import { beforeEach, describe, expect, it, vi } from 'vitest';
import { adminApi } from '../src/routes/admin/api';

const { createDbMock } = vi.hoisted(() => ({
    createDbMock: vi.fn(),
}));

vi.mock('../src/db/client', () => ({
    createDb: createDbMock,
}));

function makeAwaitableQuery(result: unknown) {
    const resolved = Promise.resolve(result);
    const chain: any = {
        from: vi.fn(() => chain),
        leftJoin: vi.fn(() => chain),
        where: vi.fn(() => chain),
        orderBy: vi.fn(() => chain),
        limit: vi.fn(() => resolved),
        then: resolved.then.bind(resolved),
        catch: resolved.catch.bind(resolved),
        finally: resolved.finally.bind(resolved),
    };

    return chain;
}

describe('admin api route shape', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('mounts runtime, sessions, logs, system overview, and the next mail read endpoints', () => {
        const routes = adminApi.routes.map((route) => `${route.method} ${route.path}`);

        expect(routes).toContain('GET /runtime');
        expect(routes).toContain('GET /sessions');
        expect(routes).toContain('POST /sessions/:id/revoke');
        expect(routes).toContain('GET /logs');
        expect(routes).toContain('GET /email/logs');
        expect(routes).toContain('GET /email/inbox');
        expect(routes).toContain('GET /email/overview');
        expect(routes).toContain('GET /email/inbox/:id');
        expect(routes).toContain('GET /email/threads');
        expect(routes).toContain('GET /email/threads/:id');
        expect(routes).toContain('GET /email/deliveries');
        expect(routes).toContain('GET /email/deliveries/:id');
        expect(routes).toContain('GET /email/domains');
        expect(routes).toContain('POST /email/domains');
        expect(routes).toContain('PUT /email/domains/:id');
        expect(routes).toContain('GET /email/addresses');
        expect(routes).toContain('POST /email/addresses');
        expect(routes).toContain('PUT /email/addresses/:id');
        expect(routes).toContain('GET /system/overview');
        expect(routes).toContain('GET /email/templates');
        expect(routes).toContain('GET /email/templates/:key');
        expect(routes).toContain('POST /email/templates/:key/preview');
        expect(routes).toContain('PUT /email/templates/:key');
        expect(routes).toContain('POST /email/templates/:key/reset');
    });

    it('maps inbox rows into a JSON-safe envelope', async () => {
        const rows = [{
            message: {
                id: 'email_log_1',
                createdAt: 1700000000,
                receivedAt: 1700000005,
                fromEmail: 'sender@example.com',
                toEmail: 'user@example.com',
                subject: 'Welcome',
                snippet: 'Hello there',
                provider: 'resend',
                status: 'received',
                workspaceId: 'ws_1',
                metadata: '{"tenantId":"default"}',
            },
        }];

        const query = makeAwaitableQuery(rows);

        createDbMock.mockReturnValue({ select: vi.fn(() => query) });

        const { fetchAdminInbox } = await import('../src/routes/admin/runtime');
        const logs = await fetchAdminInbox({ env: { DB: {} } } as any, null);

        expect(logs).toEqual([
            expect.objectContaining({
                id: 'email_log_1',
                fromEmail: 'sender@example.com',
                toEmail: 'user@example.com',
                provider: 'resend',
                metadata: { tenantId: 'default' },
            }),
        ]);
    });

    it('maps inbound inbox detail rows into a JSON-safe envelope', async () => {
        const rows = [{
            message: {
                id: 'inbox_1',
                createdAt: 1700000200,
                processedAt: 1700000205,
                fromEmail: 'sender@example.com',
                toEmail: 'inbox@example.com',
                subject: 'Status update',
                textBody: 'This is the body',
                htmlBody: '<p>This is the body</p>',
                headersJson: '{"references":["msg-1"]}',
                routeAddress: 'inbox@example.com',
                status: 'received',
                messageId: 'msg-2',
            },
        }];

        const query = makeAwaitableQuery(rows);

        createDbMock.mockReturnValue({ select: vi.fn(() => query) });

        const { fetchAdminEmailInboxMessage } = await import('../src/routes/admin/runtime');
        const inbox = await fetchAdminEmailInboxMessage({ env: { DB: {} } } as any, 'inbox_1');

        expect(inbox).toEqual(expect.objectContaining({
            id: 'inbox_1',
            fromEmail: 'sender@example.com',
            toEmail: 'inbox@example.com',
            metadata: { references: ['msg-1'] },
        }));
    });

    it('maps delivery rows into a JSON-safe envelope', async () => {
        const rows = [{
            log: {
                id: 'delivery_1',
                createdAt: 1700000300,
                completedAt: 1700000310,
                recipientEmail: 'recipient@example.com',
                senderEmail: 'sender@example.com',
                subject: 'Delivered',
                providerType: 'resend',
                templateKey: 'admin.test_email',
                source: 'admin',
                status: 'sent',
                success: 1,
                providerMessageId: 'msg_123',
                errorMessage: null,
                workspaceId: 'ws_1',
                userId: 'user_1',
                metadata: '{"attempt":1}',
            },
        }];

        const query = makeAwaitableQuery(rows);

        createDbMock.mockReturnValue({ select: vi.fn(() => query) });

        const { fetchAdminEmailDelivery } = await import('../src/routes/admin/runtime');
        const delivery = await fetchAdminEmailDelivery({ env: { DB: {} } } as any, 'delivery_1');

        expect(delivery).toEqual(expect.objectContaining({
            id: 'delivery_1',
            recipientEmail: 'recipient@example.com',
            senderEmail: 'sender@example.com',
            metadata: { attempt: 1 },
            success: true,
        }));
    });
});
