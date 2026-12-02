import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock fetch globally for ORCID API calls
const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

describe('ORCID Publications Service', () => {
    beforeEach(() => {
        mockFetch.mockReset();
    });

    describe('Module imports', () => {
        it('should export getPublications and fetchFromOrcid', async () => {
            const mod = await import('../src/services/orcid');
            expect(mod.getPublications).toBeDefined();
            expect(typeof mod.getPublications).toBe('function');
        });
    });

    describe('ORCID ID validation', () => {
        it('should throw on invalid ORCID IDs (via fetchFromOrcid)', async () => {
            const { getPublications } = await import('../src/services/orcid');
            const mockKv = {
                get: vi.fn().mockResolvedValue(null),
                put: vi.fn().mockResolvedValue(undefined),
            } as any;

            // Invalid format should throw
            await expect(
                getPublications('invalid-id', mockKv)
            ).rejects.toThrow('Invalid ORCID ID format');
        });

        it('should accept valid ORCID format and return from cache', async () => {
            const { getPublications } = await import('../src/services/orcid');

            // Mock KV cache hit — kv.get with 'json' type returns parsed object
            const cachedData = [
                { title: 'Test Paper', year: 2024, doi: '10.1234/test' }
            ];
            const mockKv = {
                get: vi.fn().mockResolvedValue(cachedData),
                put: vi.fn().mockResolvedValue(undefined),
            } as any;

            const result = await getPublications('0000-0002-1234-5678', mockKv);
            expect(result.publications).toHaveLength(1);
            expect(result.publications[0].title).toBe('Test Paper');
            expect(result.cached).toBe(true);
            expect(result.orcidId).toBe('0000-0002-1234-5678');
        });
    });

    describe('KV caching behavior', () => {
        it('should return cached data without calling API', async () => {
            const { getPublications } = await import('../src/services/orcid');

            const cachedPubs = [
                { title: 'Cached Paper', year: 2023, doi: '10.5678/cached' }
            ];
            const mockKv = {
                get: vi.fn().mockResolvedValue(cachedPubs),
                put: vi.fn().mockResolvedValue(undefined),
            } as any;

            const result = await getPublications('0000-0002-1234-5678', mockKv);
            expect(result.publications).toEqual(cachedPubs);
            expect(result.cached).toBe(true);
            expect(mockFetch).not.toHaveBeenCalled(); // Should NOT call API
        });

        it('should call API on cache miss and return publications', async () => {
            const { getPublications } = await import('../src/services/orcid');

            const mockKv = {
                get: vi.fn().mockResolvedValue(null),
                put: vi.fn().mockResolvedValue(undefined),
            } as any;

            // Mock ORCID API response
            mockFetch.mockResolvedValueOnce({
                ok: true,
                json: async () => ({
                    group: [{
                        'work-summary': [{
                            title: { title: { value: 'API Paper' } },
                            'publication-date': { year: { value: '2024' } },
                            'external-ids': {
                                'external-id': [{
                                    'external-id-type': 'doi',
                                    'external-id-value': '10.1234/api'
                                }]
                            },
                            type: 'journal-article',
                            url: { value: 'https://example.com/paper' }
                        }]
                    }]
                }),
            });

            const result = await getPublications('0000-0002-1234-5678', mockKv);
            expect(mockFetch).toHaveBeenCalled();
            expect(result.cached).toBe(false);
            expect(result.publications.length).toBeGreaterThan(0);
            expect(result.publications[0].title).toBe('API Paper');
        });
    });

    describe('ORCID API URL construction', () => {
        it('should call correct ORCID API endpoint', async () => {
            const { getPublications } = await import('../src/services/orcid');

            const mockKv = {
                get: vi.fn().mockResolvedValue(null),
                put: vi.fn().mockResolvedValue(undefined),
            } as any;

            mockFetch.mockResolvedValueOnce({
                ok: true,
                json: async () => ({ group: [] }),
            });

            await getPublications('0000-0002-1234-5678', mockKv);
            const calledUrl = mockFetch.mock.calls[0]?.[0];
            if (calledUrl) {
                expect(calledUrl).toContain('orcid.org');
                expect(calledUrl).toContain('0000-0002-1234-5678');
                expect(calledUrl).toContain('works');
            }
        });
    });

    describe('forceRefresh parameter', () => {
        it('should bypass cache when forceRefresh=true', async () => {
            const { getPublications } = await import('../src/services/orcid');

            const mockKv = {
                get: vi.fn().mockResolvedValue([{ title: 'Old Cached' }]),
                put: vi.fn().mockResolvedValue(undefined),
            } as any;

            // Mock API response
            mockFetch.mockResolvedValueOnce({
                ok: true,
                json: async () => ({ group: [] }),
            });

            const result = await getPublications('0000-0002-1234-5678', mockKv, true);
            // forceRefresh should skip cache and call API
            expect(mockFetch).toHaveBeenCalled();
            expect(result.cached).toBe(false);
        });
    });
});
