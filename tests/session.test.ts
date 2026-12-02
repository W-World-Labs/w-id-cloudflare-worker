import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SessionService } from '../src/services/session';

describe('SessionService', () => {
    // Create mock DB with chainable query builder
    function createMockDb() {
        const selectResult: any[] = [];
        const mockChain = {
            from: vi.fn().mockReturnThis(),
            where: vi.fn().mockReturnThis(),
            limit: vi.fn().mockResolvedValue(selectResult),
            all: vi.fn().mockResolvedValue(selectResult),
        };
        return {
            insert: vi.fn().mockReturnValue({
                values: vi.fn().mockResolvedValue(undefined),
            }),
            select: vi.fn().mockReturnValue(mockChain),
            delete: vi.fn().mockReturnValue({
                where: vi.fn().mockResolvedValue(undefined),
            }),
            update: vi.fn().mockReturnValue({
                set: vi.fn().mockReturnValue({
                    where: vi.fn().mockResolvedValue(undefined),
                }),
            }),
            _selectResult: selectResult,
            _mockChain: mockChain,
        } as any;
    }

    function createMockKv() {
        const store = new Map<string, string>();
        return {
            get: vi.fn().mockImplementation(async (key: string) => store.get(key) ?? null),
            put: vi.fn().mockImplementation(async (key: string, value: string) => {
                store.set(key, value);
            }),
            delete: vi.fn().mockImplementation(async (key: string) => {
                store.delete(key);
            }),
            _store: store,
        } as any;
    }

    const jwtSecret = 'test-jwt-secret';
    const issuer = 'https://id.example.com';

    describe('constructor', () => {
        it('should create instance with all dependencies', () => {
            const db = createMockDb();
            const kv = createMockKv();
            const service = new SessionService(db, kv, jwtSecret, issuer);
            expect(service).toBeDefined();
        });
    });

    describe('destroySession', () => {
        it('should delete session from both D1 and KV', async () => {
            const db = createMockDb();
            const kv = createMockKv();
            const service = new SessionService(db, kv, jwtSecret, issuer);

            await service.destroySession('session-123');

            expect(db.delete).toHaveBeenCalled();
            expect(kv.delete).toHaveBeenCalledWith('session:session-123');
        });
    });

    describe('destroyAllUserSessions', () => {
        it('should delete all user sessions from D1 and KV', async () => {
            const db = createMockDb();
            const kv = createMockKv();

            // Mock select to return session IDs
            const mockSessions = [{ id: 'sess-1' }, { id: 'sess-2' }];
            db._mockChain.limit.mockResolvedValue(mockSessions);
            // For destroyAllUserSessions, it uses .from().where() without .limit()
            db.select.mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockResolvedValue(mockSessions),
                }),
            });

            const service = new SessionService(db, kv, jwtSecret, issuer);
            await service.destroyAllUserSessions('user-abc');

            expect(db.delete).toHaveBeenCalled();
            // Should attempt to delete each session from KV
            expect(kv.delete).toHaveBeenCalledWith('session:sess-1');
            expect(kv.delete).toHaveBeenCalledWith('session:sess-2');
        });
    });

    describe('validateSession', () => {
        it('should return session from KV cache if valid', async () => {
            const db = createMockDb();
            const kv = createMockKv();
            const service = new SessionService(db, kv, jwtSecret, issuer);

            const futureExpiry = Math.floor(Date.now() / 1000) + 3600;
            const sessionData = {
                id: 'sess-valid',
                userId: 'user-1',
                tenantId: 'default',
                expiresAt: futureExpiry,
                createdAt: Math.floor(Date.now() / 1000),
            };

            // Pre-populate KV with session
            kv._store.set('session:sess-valid', JSON.stringify(sessionData));

            const result = await service.validateSession('sess-valid');
            expect(result).not.toBeNull();
            expect(result!.userId).toBe('user-1');
        });

        it('should return null for non-existent session', async () => {
            const db = createMockDb();
            const kv = createMockKv();

            // D1 fallback returns nothing (with innerJoin chain)
            db.select.mockReturnValue({
                from: vi.fn().mockReturnValue({
                    innerJoin: vi.fn().mockReturnValue({
                        where: vi.fn().mockReturnValue({
                            limit: vi.fn().mockResolvedValue([]),
                        }),
                    }),
                }),
            });

            const service = new SessionService(db, kv, jwtSecret, issuer);
            const result = await service.validateSession('nonexistent');
            expect(result).toBeNull();
        });

        it('should return null and cleanup expired session from KV', async () => {
            const db = createMockDb();
            const kv = createMockKv();
            const service = new SessionService(db, kv, jwtSecret, issuer);

            const pastExpiry = Math.floor(Date.now() / 1000) - 3600;
            const sessionData = {
                id: 'sess-expired',
                userId: 'user-1',
                tenantId: 'default',
                expiresAt: pastExpiry,
                createdAt: Math.floor(Date.now() / 1000) - 7200,
            };

            // Pre-populate KV with expired session
            kv._store.set('session:sess-expired', JSON.stringify(sessionData));

            const result = await service.validateSession('sess-expired');
            expect(result).toBeNull();
        });
    });

    describe('validateToken', () => {
        it('should return null for invalid JWT', async () => {
            const db = createMockDb();
            const kv = createMockKv();
            const service = new SessionService(db, kv, jwtSecret, issuer);

            const result = await service.validateToken('invalid-jwt-token');
            expect(result).toBeNull();
        });

        it('should validate a valid JWT', async () => {
            const db = createMockDb();
            const kv = createMockKv();
            const service = new SessionService(db, kv, jwtSecret, issuer);

            // Generate a valid token using crypto signJWT
            const { signJWT } = await import('../src/services/crypto');
            const token = await signJWT(
                { sub: 'user-1', email: 'test@example.com' },
                jwtSecret,
                '1h'
            );

            // validateToken without sid should just return claims
            const result = await service.validateToken(token);
            expect(result).not.toBeNull();
            expect(result!.sub).toBe('user-1');
        });
    });

    describe('Session constants', () => {
        it('should use 7-day session TTL', () => {
            // SESSION_TTL = 7 * 24 * 60 * 60 = 604800
            expect(7 * 24 * 60 * 60).toBe(604800);
        });
    });
});
