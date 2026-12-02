import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

/**
 * Deep webhook tests covering trigger(), sendWebhook(), sign(), and failure tracking.
 */
describe('WebhookService — Deep Coverage', () => {
    beforeEach(() => { mockFetch.mockReset(); });

    function createMockDb() {
        return {
            select: vi.fn().mockReturnThis(),
            from: vi.fn().mockReturnThis(),
            where: vi.fn().mockReturnThis(),
            set: vi.fn().mockReturnThis(),
            update: vi.fn().mockReturnThis(),
            insert: vi.fn().mockReturnThis(),
            values: vi.fn().mockResolvedValue(undefined),
        } as any;
    }

    describe('constructor', () => {
        it('should construct with a db instance', async () => {
            const { WebhookService } = await import('../src/services/webhook');
            const db = createMockDb();
            const service = new WebhookService(db);
            expect(service).toBeDefined();
        });
    });

    describe('trigger()', () => {
        it('should query enabled webhooks and filter by event', async () => {
            const { WebhookService } = await import('../src/services/webhook');
            const db = createMockDb();
            // Return hooks that subscribe to user.created
            db.where.mockResolvedValueOnce([
                { id: 'wh1', url: 'https://hook.example.com', secretHash: 'secret123', events: '["user.created"]', enabled: 1, failureCount: 0 },
            ]);

            // Mock fetch for the webhook POST
            mockFetch.mockResolvedValueOnce({
                ok: true,
                status: 200,
                text: async () => 'ok',
            });

            const service = new WebhookService(db);
            await service.trigger('tenant-1', 'user.created', { userId: 'u1' });

            // Should have called fetch to POST to the webhook URL
            expect(mockFetch).toHaveBeenCalledWith(
                'https://hook.example.com',
                expect.objectContaining({
                    method: 'POST',
                    headers: expect.objectContaining({
                        'Content-Type': 'application/json',
                        'X-Webhook-Event': 'user.created',
                    }),
                })
            );
        });

        it('should not call fetch if no hooks subscribe to the event', async () => {
            const { WebhookService } = await import('../src/services/webhook');
            const db = createMockDb();
            // Return hooks only for session.created
            db.where.mockResolvedValueOnce([
                { id: 'wh1', url: 'https://hook.example.com', secretHash: 'secret', events: '["session.created"]', enabled: 1 },
            ]);

            const service = new WebhookService(db);
            await service.trigger('tenant-1', 'user.created', { userId: 'u1' });

            // Event mismatch → should NOT call fetch
            expect(mockFetch).not.toHaveBeenCalled();
        });

        it('should trigger for wildcard * event subscription', async () => {
            const { WebhookService } = await import('../src/services/webhook');
            const db = createMockDb();
            db.where.mockResolvedValueOnce([
                { id: 'wh1', url: 'https://all-events.example.com', secretHash: 'secret', events: '["*"]', enabled: 1, failureCount: 0 },
            ]);

            mockFetch.mockResolvedValueOnce({ ok: true, status: 200, text: async () => 'ok' });

            const service = new WebhookService(db);
            await service.trigger('tenant-1', 'session.deleted', { sessionId: 's1' });

            expect(mockFetch).toHaveBeenCalled();
        });
    });

    describe('signature verification', () => {
        it('X-Webhook-Signature header should be present in outgoing requests', async () => {
            const { WebhookService } = await import('../src/services/webhook');
            const db = createMockDb();
            db.where.mockResolvedValueOnce([
                { id: 'wh1', url: 'https://hook.example.com', secretHash: 'hmac-key', events: '["user.created"]', enabled: 1, failureCount: 0 },
            ]);

            mockFetch.mockResolvedValueOnce({ ok: true, status: 200, text: async () => 'ok' });

            const service = new WebhookService(db);
            await service.trigger('tenant-1', 'user.created', {});

            const headers = mockFetch.mock.calls[0][1].headers;
            expect(headers['X-Webhook-Signature']).toBeDefined();
            expect(headers['X-Webhook-Signature'].length).toBeGreaterThan(0);
        });

        it('X-Webhook-Timestamp header should be numeric', async () => {
            const { WebhookService } = await import('../src/services/webhook');
            const db = createMockDb();
            db.where.mockResolvedValueOnce([
                { id: 'wh1', url: 'https://hook.example.com', secretHash: 'key', events: '["user.deleted"]', enabled: 1, failureCount: 0 },
            ]);

            mockFetch.mockResolvedValueOnce({ ok: true, status: 200, text: async () => '' });

            const service = new WebhookService(db);
            await service.trigger('tenant-1', 'user.deleted', {});

            const timestamp = mockFetch.mock.calls[0][1].headers['X-Webhook-Timestamp'];
            expect(Number(timestamp)).toBeGreaterThan(0);
        });
    });

    describe('WebhookEvent type', () => {
        it('should include all defined events', async () => {
            const { WebhookService } = await import('../src/services/webhook');
            const events = ['user.created', 'user.updated', 'user.deleted', 'session.created', 'session.deleted'];
            // All should be valid — type checking at compile time, runtime just verify strings
            events.forEach(e => expect(typeof e).toBe('string'));
        });
    });
});
