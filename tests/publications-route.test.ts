import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const createDbMock = vi.fn();
const validateSessionMock = vi.fn();
const getPublicationsMock = vi.fn();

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

vi.mock('../src/services/orcid', () => ({
    getPublications: getPublicationsMock,
}));

function makeKv() {
    const store = new Map<string, string>();
    return {
        _store: store,
        get: vi.fn(async (key: string) => store.get(key) ?? null),
        put: vi.fn(async (key: string, value: string) => {
            store.set(key, value);
        }),
        delete: vi.fn(async (key: string) => {
            store.delete(key);
        }),
    } as any;
}

function makeDb(identities: any[] = []) {
    return {
        select: vi.fn(() => ({
            from: vi.fn(() => ({
                where: vi.fn(async () => identities),
            })),
        })),
    } as any;
}

async function makeApp() {
    const { publications } = await import('../src/routes/publications');
    const app = new Hono<{ Bindings: any }>();
    app.route('/api/publications', publications);
    return app;
}

describe('publications route coverage', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        validateSessionMock.mockReset();
        getPublicationsMock.mockReset();
    });

    it('returns 401 when the session cookie is missing', async () => {
        createDbMock.mockReturnValue(makeDb());
        const app = await makeApp();

        const res = await app.request('/api/publications/me', {
            headers: {},
        }, {
            DB: {},
            SESSIONS: makeKv(),
            JWT_SECRET: 'test-jwt-secret',
            BASE_URL: 'https://example.com',
        } as any);

        expect(res.status).toBe(401);
        expect(await res.json()).toEqual({
            error: 'Unauthorized',
            message: 'Please log in to view publications',
        });
        expect(validateSessionMock).not.toHaveBeenCalled();
        expect(getPublicationsMock).not.toHaveBeenCalled();
    });

    it('returns 404 when the user has no linked ORCID identity', async () => {
        createDbMock.mockReturnValue(makeDb([{ providerId: 'github', providerUserId: 'github-1' }]));
        validateSessionMock.mockResolvedValue({ userId: 'user_1' });
        const app = await makeApp();

        const res = await app.request('/api/publications/me', {
            headers: { Cookie: 'session_id=session_1' },
        }, {
            DB: {},
            SESSIONS: makeKv(),
            JWT_SECRET: 'test-jwt-secret',
            BASE_URL: 'https://example.com',
        } as any);

        expect(res.status).toBe(404);
        expect(await res.json()).toEqual({
            error: 'no_orcid',
            message: 'No ORCID account linked. Link your ORCID in your profile to see publications.',
        });
        expect(getPublicationsMock).not.toHaveBeenCalled();
    });

    it('passes refresh=1 through to the ORCID lookup on /me', async () => {
        createDbMock.mockReturnValue(makeDb([{ providerId: 'orcid', providerUserId: '0000-0002-1234-5678' }]));
        validateSessionMock.mockResolvedValue({ userId: 'user_1' });
        getPublicationsMock.mockResolvedValue({
            orcidId: '0000-0002-1234-5678',
            cached: false,
            publications: [{ title: 'Paper', type: 'journal-article', year: 2024, journal: null, doi: null, doiUrl: null, putCode: 1 }],
        });
        const app = await makeApp();

        const res = await app.request('/api/publications/me?refresh=1', {
            headers: { Cookie: 'session_id=session_1' },
        }, {
            DB: {},
            SESSIONS: makeKv(),
            JWT_SECRET: 'test-jwt-secret',
            BASE_URL: 'https://example.com',
        } as any);

        expect(res.status).toBe(200);
        expect(getPublicationsMock).toHaveBeenCalledWith('0000-0002-1234-5678', expect.anything(), true);
        expect(await res.json()).toMatchObject({
            orcidId: '0000-0002-1234-5678',
            total: 1,
            cached: false,
        });
    });

    it('rate limits the public ORCID path after 30 requests from the same IP', async () => {
        createDbMock.mockReturnValue(makeDb());
        getPublicationsMock.mockResolvedValue({
            orcidId: '0000-0002-1234-5678',
            cached: false,
            publications: [],
        });
        const app = await makeApp();
        const kv = makeKv();
        const env = {
            DB: {},
            SESSIONS: kv,
            JWT_SECRET: 'test-jwt-secret',
            BASE_URL: 'https://example.com',
        } as any;

        for (let i = 0; i < 30; i++) {
            const res = await app.request('/api/publications/0000-0002-1234-5678', {
                headers: { 'CF-Connecting-IP': '203.0.113.9' },
            }, env);
            expect(res.status).toBe(200);
        }

        const limited = await app.request('/api/publications/0000-0002-1234-5678', {
            headers: { 'CF-Connecting-IP': '203.0.113.9' },
        }, env);

        expect(limited.status).toBe(429);
        expect(await limited.json()).toEqual({
            error: 'Too many requests. Please try again later.',
        });
    });

    it('returns 502 when the public ORCID lookup fails', async () => {
        createDbMock.mockReturnValue(makeDb());
        getPublicationsMock.mockRejectedValue(new Error('ORCID down'));
        const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const app = await makeApp();

        const res = await app.request('/api/publications/0000-0002-1234-5678', {
            headers: { 'CF-Connecting-IP': '203.0.113.9' },
        }, {
            DB: {},
            SESSIONS: makeKv(),
            JWT_SECRET: 'test-jwt-secret',
            BASE_URL: 'https://example.com',
        } as any);

        expect(res.status).toBe(502);
        expect(await res.json()).toEqual({
            error: 'Failed to fetch publications from ORCID',
        });
        expect(consoleErrorSpy).toHaveBeenCalledWith('ORCID publications fetch failed for 0000-0002-1234-5678');
        consoleErrorSpy.mockRestore();
    });
});
