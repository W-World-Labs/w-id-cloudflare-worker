import { beforeEach, describe, expect, it, vi } from 'vitest';

const workspaceMocks = vi.hoisted(() => ({
    getPersonalWorkspace: vi.fn(),
}));

vi.mock('../src/services/workspace', () => ({
    WorkspaceService: class {
        getPersonalWorkspace = workspaceMocks.getPersonalWorkspace;
    },
}));

import { SessionService } from '../src/services/session';
import { signJWT, verifyJWT } from '../src/services/crypto';

type DbSelectChain = {
    from: ReturnType<typeof vi.fn>;
    innerJoin?: ReturnType<typeof vi.fn>;
    where: ReturnType<typeof vi.fn>;
    limit?: ReturnType<typeof vi.fn>;
};

function createMockDb(selectChains: DbSelectChain[] = []) {
    const insertValues = vi.fn().mockResolvedValue(undefined);
    const deleteWhere = vi.fn().mockResolvedValue(undefined);

    return {
        insert: vi.fn().mockReturnValue({
            values: insertValues,
        }),
        select: vi.fn().mockImplementation(() => {
            const next = selectChains.shift();
            if (!next) {
                throw new Error('Unexpected select call');
            }
            return next;
        }),
        delete: vi.fn().mockReturnValue({
            where: deleteWhere,
        }),
        _insertValues: insertValues,
        _deleteWhere: deleteWhere,
    } as any;
}

function createJoinChain(rows: any[]) {
    return {
        from: vi.fn().mockReturnThis(),
        innerJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue(rows),
    } as any;
}

function createSimpleSelectChain(rows: any[]) {
    return {
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue(rows),
    } as any;
}

function createWhereRowsChain(rows: any[]) {
    return {
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockResolvedValue(rows),
    } as any;
}

function createKv() {
    const store = new Map<string, string>();
    const put = vi.fn().mockImplementation(async (key: string, value: string, options?: { expirationTtl?: number }) => {
        store.set(key, value);
        return options;
    });

    return {
        get: vi.fn().mockImplementation(async (key: string) => store.get(key) ?? null),
        put,
        delete: vi.fn().mockImplementation(async (key: string) => {
            store.delete(key);
        }),
        _store: store,
        _put: put,
    } as any;
}

describe('SessionService deep coverage', () => {
    const jwtSecret = 'test-jwt-secret';
    const issuer = 'https://id.example.com';
    const now = 1_700_000_000;
    const nowSpy = vi.spyOn(Date, 'now');

    beforeEach(() => {
        vi.clearAllMocks();
        nowSpy.mockReturnValue(now * 1000);
    });

    it('createSession stores D1 and KV rows even when workspace lookup fails', async () => {
        const db = createMockDb();
        const kv = createKv();
        const service = new SessionService(db, kv, jwtSecret, issuer);
        const user = {
            id: 'user-1',
            tenantId: 'tenant-1',
            email: 'user@example.com',
            emailVerified: true,
            displayName: 'User One',
            avatarUrl: null,
            username: 'user1',
            uid: null,
            role: 'member',
            tier: 'free',
            createdAt: now,
            updatedAt: now,
        };

        workspaceMocks.getPersonalWorkspace.mockRejectedValue(new Error('workspace lookup failed'));

        const { sessionId, token } = await service.createSession(user);

        expect(sessionId).toHaveLength(32);
        expect(db.insert).toHaveBeenCalledTimes(1);
        expect(db._insertValues).toHaveBeenCalledWith(
            expect.objectContaining({
                id: sessionId,
                userId: user.id,
                userAgent: null,
                ipAddress: null,
                expiresAt: now + 7 * 24 * 60 * 60,
                createdAt: now,
            })
        );

        const stored = JSON.parse(kv._store.get(`session:${sessionId}`)!);
        expect(stored).toMatchObject({
            id: sessionId,
            userId: user.id,
            tenantId: user.tenantId,
            workspaceId: null,
            email: user.email,
            displayName: user.displayName,
            expiresAt: now + 7 * 24 * 60 * 60,
            createdAt: now,
        });

        const claims = await verifyJWT<Record<string, unknown>>(token, jwtSecret);
        expect(claims).not.toBeNull();
        expect(claims).toMatchObject({
            sub: user.id,
            tid: user.tenantId,
            sid: sessionId,
            wid: null,
            email: user.email,
            iss: issuer,
            aud: issuer,
        });
    });

    it('generateToken includes wid and sid claims when a workspace is available', async () => {
        const db = createMockDb();
        const kv = createKv();
        const service = new SessionService(db, kv, jwtSecret, issuer);
        const user = {
            id: 'user-2',
            tenantId: 'tenant-2',
            email: 'user2@example.com',
            emailVerified: true,
            displayName: 'User Two',
            avatarUrl: 'https://cdn.example.com/avatar.png',
            username: 'user2',
            uid: null,
            role: 'member',
            tier: 'free',
            createdAt: now,
            updatedAt: now,
        };

        workspaceMocks.getPersonalWorkspace.mockResolvedValueOnce({ id: 'ws-personal-2' });

        const token = await service.generateToken(user, 'sess-2');
        const claims = await verifyJWT<Record<string, unknown>>(token, jwtSecret);

        expect(claims).not.toBeNull();
        expect(claims).toMatchObject({
            sub: user.id,
            tid: user.tenantId,
            wid: 'ws-personal-2',
            sid: 'sess-2',
            email: user.email,
            name: user.displayName,
            picture: user.avatarUrl,
            iss: issuer,
            aud: issuer,
        });
    });

    it('validateSession rehydrates D1 data and refreshes KV with remaining TTL', async () => {
        const d1Row = {
            id: 'sess-d1',
            userId: 'user-3',
            expiresAt: now + 3600,
            createdAt: now - 100,
            tenantId: 'tenant-3',
        };
        const userRow = [{
            id: 'user-3',
            tenantId: 'tenant-3',
            email: 'user3@example.com',
            displayName: 'User Three',
            role: 'admin',
        }];
        const db = createMockDb([
            createJoinChain([d1Row]),
            createSimpleSelectChain(userRow),
        ]);
        const kv = createKv();
        const service = new SessionService(db, kv, jwtSecret, issuer);

        workspaceMocks.getPersonalWorkspace.mockResolvedValueOnce({ id: 'ws-personal-3' });

        const result = await service.validateSession('sess-d1');

        expect(result).toEqual({
            id: 'sess-d1',
            userId: 'user-3',
            tenantId: 'tenant-3',
            workspaceId: 'ws-personal-3',
            role: 'admin',
            email: 'user3@example.com',
            displayName: 'User Three',
            expiresAt: now + 3600,
            createdAt: now - 100,
        });
        expect(kv._put).toHaveBeenCalledWith(
            'session:sess-d1',
            JSON.stringify(result),
            { expirationTtl: 3600 }
        );
    });

    it('validateSession deletes expired D1 sessions', async () => {
        const db = createMockDb([
            createJoinChain([{
                id: 'sess-expired',
                userId: 'user-4',
                expiresAt: now - 1,
                createdAt: now - 10,
                tenantId: 'tenant-4',
            }]),
        ]);
        const kv = createKv();
        const service = new SessionService(db, kv, jwtSecret, issuer);

        const result = await service.validateSession('sess-expired');

        expect(result).toBeNull();
        expect(db.delete).toHaveBeenCalledTimes(1);
        expect(kv.delete).toHaveBeenCalledWith('session:sess-expired');
    });

    it('validateToken rejects tokens whose sid session is no longer valid', async () => {
        const db = createMockDb([
            createJoinChain([]),
        ]);
        const kv = createKv();
        const service = new SessionService(db, kv, jwtSecret, issuer);

        const token = await signJWT(
            {
                sub: 'user-5',
                tid: 'tenant-5',
                sid: 'sess-missing',
                email: 'user5@example.com',
            },
            jwtSecret,
            '1h'
        );

        const result = await service.validateToken(token);

        expect(result).toBeNull();
    });

    it('destroyAllUserSessions deletes every KV session key gathered from D1', async () => {
        const db = createMockDb([
            createWhereRowsChain([{ id: 'sess-a' }, { id: 'sess-b' }, { id: 'sess-c' }]),
        ]);
        const kv = createKv();
        const service = new SessionService(db, kv, jwtSecret, issuer);

        await service.destroyAllUserSessions('user-6');

        expect(db.delete).toHaveBeenCalledTimes(1);
        expect(kv.delete).toHaveBeenCalledWith('session:sess-a');
        expect(kv.delete).toHaveBeenCalledWith('session:sess-b');
        expect(kv.delete).toHaveBeenCalledWith('session:sess-c');
    });
});
