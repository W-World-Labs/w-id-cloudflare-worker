import { describe, it, expect, vi, beforeEach } from 'vitest';
import { WebhookService } from '../src/services/webhook';

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

function createMockDb() {
    return {
        select: vi.fn().mockReturnThis(),
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue([]),
        update: vi.fn().mockReturnThis(),
        set: vi.fn().mockReturnThis(),
        insert: vi.fn().mockReturnThis(),
        values: vi.fn().mockResolvedValue(undefined),
    } as any;
}

describe('ORCID and Webhook service extras', () => {
    beforeEach(() => {
        mockFetch.mockReset();
    });

    it('caches a fresh ORCID response on cache miss', async () => {
        const { getPublications } = await import('../src/services/orcid');
        const mockKv = {
            get: vi.fn().mockResolvedValue(null),
            put: vi.fn().mockResolvedValue(undefined),
        } as any;

        mockFetch.mockResolvedValueOnce({
            ok: true,
            json: async () => ({
                group: [
                    {
                        'work-summary': [
                            {
                                'put-code': 7,
                                title: { title: { value: 'Fresh Paper' } },
                                type: 'journal-article',
                                'publication-date': { year: { value: '2024' } },
                                'journal-title': { value: 'Journal of Testing' },
                                'external-ids': {
                                    'external-id': [
                                        {
                                            'external-id-type': 'doi',
                                            'external-id-value': '10.1234/fresh',
                                            'external-id-relationship': 'self',
                                        },
                                    ],
                                },
                            },
                        ],
                    },
                ],
            }),
        });

        const result = await getPublications('0000-0002-1234-5678', mockKv);

        expect(result.cached).toBe(false);
        expect(result.publications).toEqual([
            expect.objectContaining({
                title: 'Fresh Paper',
                type: 'journal-article',
                year: 2024,
                journal: 'Journal of Testing',
                doi: '10.1234/fresh',
                doiUrl: 'https://doi.org/10.1234/fresh',
                putCode: 7,
            }),
        ]);
        expect(mockKv.put).toHaveBeenCalledWith(
            'orcid_works:0000-0002-1234-5678',
            JSON.stringify(result.publications),
            { expirationTtl: 3600 }
        );
    });

    it('skips the ORCID cache when forceRefresh is set', async () => {
        const { getPublications } = await import('../src/services/orcid');
        const mockKv = {
            get: vi.fn().mockResolvedValue([{ title: 'Stale Paper' }]),
            put: vi.fn().mockResolvedValue(undefined),
        } as any;

        mockFetch.mockResolvedValueOnce({
            ok: true,
            json: async () => ({ group: [] }),
        });

        const result = await getPublications('0000-0002-1234-5678', mockKv, true);

        expect(mockKv.get).not.toHaveBeenCalled();
        expect(result.cached).toBe(false);
        expect(result.publications).toEqual([]);
    });

    it('does not disable a webhook after a successful retry delivery', async () => {
        const db = createMockDb();
        db.where.mockResolvedValueOnce([
            {
                id: 'wh-1',
                url: 'https://hook.example.com',
                secretHash: 'secret',
                events: '["user.created"]',
                enabled: 1,
                failureCount: 10,
            },
        ]);

        mockFetch.mockResolvedValueOnce({
            ok: true,
            status: 200,
            text: async () => 'ok',
        });

        const service = new WebhookService(db);
        await service.trigger('tenant-1', 'user.created', { userId: 'u1' });

        expect(mockFetch).toHaveBeenCalledTimes(1);
        expect(db.update).toHaveBeenCalledTimes(1);
    });

    it('retries 429 webhook responses and shapes the payload once', async () => {
        const db = createMockDb();
        db.where.mockResolvedValueOnce([
            {
                id: 'wh-2',
                url: 'https://hook.example.com',
                secretHash: 'secret',
                events: '["user.updated"]',
                enabled: 1,
                failureCount: 0,
            },
        ]);

        mockFetch
            .mockResolvedValueOnce({ ok: false, status: 429, text: async () => 'rate limited' })
            .mockResolvedValueOnce({ ok: false, status: 429, text: async () => 'rate limited' })
            .mockResolvedValueOnce({ ok: true, status: 200, text: async () => 'ok' });

        const sleepSpy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((cb: TimerHandler) => {
            if (typeof cb === 'function') cb();
            return 0 as any;
        }) as any);

        try {
            const service = new WebhookService(db);
            const data = { userId: 'u-2', role: 'admin' };
            await service.trigger('tenant-1', 'user.updated', data);

            expect(mockFetch).toHaveBeenCalledTimes(3);

            const firstCall = mockFetch.mock.calls[0];
            const firstBody = JSON.parse(firstCall[1].body as string);
            expect(firstBody).toEqual(expect.objectContaining({
                event: 'user.updated',
                data,
            }));
            expect(typeof firstBody.timestamp).toBe('number');
            expect(firstCall[1].headers['X-Webhook-Attempt']).toBe('1');
            expect(mockFetch.mock.calls[1][1].headers['X-Webhook-Attempt']).toBe('2');
            expect(mockFetch.mock.calls[2][1].headers['X-Webhook-Attempt']).toBe('3');
            expect(db.values).toHaveBeenCalledWith(expect.objectContaining({
                attempts: 3,
                success: 1,
                responseBody: 'ok',
            }));
        } finally {
            sleepSpy.mockRestore();
        }
    });
});
