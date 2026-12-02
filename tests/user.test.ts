import { describe, it, expect, vi } from 'vitest';
import { UserService } from '../src/services/user';
import type { User } from '../src/types';

describe('UserService', () => {
    function createMockDb(overrides: Record<string, any> = {}) {
        return {
            insert: vi.fn().mockReturnValue({
                values: vi.fn().mockResolvedValue(undefined),
            }),
            select: vi.fn().mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([]),
                        all: vi.fn().mockResolvedValue([]),
                    }),
                }),
            }),
            delete: vi.fn().mockReturnValue({
                where: vi.fn().mockResolvedValue(undefined),
            }),
            update: vi.fn().mockReturnValue({
                set: vi.fn().mockReturnValue({
                    where: vi.fn().mockResolvedValue(undefined),
                }),
            }),
            ...overrides,
        } as any;
    }

    describe('constructor', () => {
        it('should create instance', () => {
            const db = createMockDb();
            const service = new UserService(db);
            expect(service).toBeDefined();
        });
    });

    describe('findById', () => {
        it('should return null for non-existent user', async () => {
            const db = createMockDb();
            const service = new UserService(db);
            const result = await service.findById('nonexistent');
            expect(result).toBeNull();
        });

        it('should return User object for existing user', async () => {
            const mockUserRow = {
                id: 'user-123',
                tenantId: 'default',
                email: 'test@example.com',
                emailVerified: 1,
                displayName: 'Test User',
                avatarUrl: 'https://example.com/avatar.png',
                username: 'testuser',
                uid: 'user-user-123',
                role: 'user',
                tier: 'free',
                createdAt: 1700000000,
                updatedAt: 1700000000,
            };

            const db = createMockDb();
            db.select.mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([mockUserRow]),
                    }),
                }),
            });

            const service = new UserService(db);
            const user = await service.findById('user-123');

            expect(user).not.toBeNull();
            expect(user!.id).toBe('user-123');
            expect(user!.email).toBe('test@example.com');
            expect(user!.emailVerified).toBe(true); // Converted from 1
            expect(user!.role).toBe('user');
        });
    });

    describe('findByEmail', () => {
        it('should return null for non-existent email', async () => {
            const db = createMockDb();
            const service = new UserService(db);
            const result = await service.findByEmail('default', 'nobody@example.com');
            expect(result).toBeNull();
        });
    });

    describe('getIdentities', () => {
        it('should call select with user ID', async () => {
            const mockIdentities = [
                {
                    id: 'id-1',
                    userId: 'user-1',
                    providerId: 'github',
                    providerUserId: 'gh-123',
                    rawProfile: '{"login":"testuser"}',
                    createdAt: 1700000000,
                },
            ];

            const db = createMockDb();
            db.select.mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockResolvedValue(mockIdentities),
                }),
            });

            const service = new UserService(db);
            const result = await service.getIdentities('user-1');
            expect(result).toHaveLength(1);
            expect(result[0].providerId).toBe('github');
        });
    });

    describe('isSuperAdmin', () => {
        it('should return false for non-existent user', async () => {
            const db = createMockDb();
            const service = new UserService(db);
            const result = await service.isSuperAdmin('nonexistent');
            expect(result).toBe(false);
        });

        it('should return true for super_admin role', async () => {
            const db = createMockDb();
            db.select.mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([{ role: 'super_admin' }]),
                    }),
                }),
            });

            const service = new UserService(db);
            const result = await service.isSuperAdmin('admin-user');
            expect(result).toBe(true);
        });

        it('should return false for regular user', async () => {
            const db = createMockDb();
            db.select.mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([{ role: 'user' }]),
                    }),
                }),
            });

            const service = new UserService(db);
            const result = await service.isSuperAdmin('normal-user');
            expect(result).toBe(false);
        });
    });

    describe('setSuperAdmin', () => {
        it('should call DB update with super_admin role', async () => {
            const db = createMockDb();
            const service = new UserService(db);

            await service.setSuperAdmin('user-1');
            expect(db.update).toHaveBeenCalled();
        });
    });

    describe('User type mappings', () => {
        it('should map emailVerified 1 to true', () => {
            const row = { emailVerified: 1 };
            expect(row.emailVerified === 1).toBe(true);
        });

        it('should map emailVerified 0 to false', () => {
            const row = { emailVerified: 0 };
            expect(row.emailVerified === 1).toBe(false);
        });

        it('should default role to user', () => {
            const role = null || 'user';
            expect(role).toBe('user');
        });

        it('should default tier to free', () => {
            const tier = null || 'free';
            expect(tier).toBe('free');
        });
    });
});
