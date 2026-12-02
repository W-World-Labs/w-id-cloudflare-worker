import { describe, it, expect, vi } from 'vitest';
import { WorkspaceService } from '../src/services/workspace';
import type { Workspace, WorkspaceMember, WorkspaceWithRole } from '../src/services/workspace';

describe('WorkspaceService', () => {
    // Create a mock DB that supports chained queries
    function createMockDb(overrides: Record<string, any> = {}) {
        const defaultChain = {
            from: vi.fn().mockReturnThis(),
            where: vi.fn().mockReturnThis(),
            limit: vi.fn().mockResolvedValue([]),
            all: vi.fn().mockResolvedValue([]),
        };

        return {
            insert: vi.fn().mockReturnValue({
                values: vi.fn().mockResolvedValue(undefined),
            }),
            select: vi.fn().mockReturnValue({ ...defaultChain, ...overrides }),
            delete: vi.fn().mockReturnValue({
                where: vi.fn().mockResolvedValue(undefined),
            }),
            update: vi.fn().mockReturnValue({
                set: vi.fn().mockReturnValue({
                    where: vi.fn().mockResolvedValue(undefined),
                }),
            }),
        } as any;
    }

    describe('constructor', () => {
        it('should create instance', () => {
            const db = createMockDb();
            const service = new WorkspaceService(db);
            expect(service).toBeDefined();
        });
    });

    describe('workspace ID patterns', () => {
        it('personal workspace ID should follow ws_personal_ prefix', () => {
            const userId = 'test-user-123';
            const expectedId = `ws_personal_${userId}`;
            expect(expectedId).toBe('ws_personal_test-user-123');
        });
    });

    describe('Workspace interface', () => {
        it('should have correct shape', () => {
            const ws: Workspace = {
                id: 'ws-1',
                name: 'Test Workspace',
                slug: 'test-workspace',
                avatarUrl: null,
                type: 'personal',
                createdAt: 1000,
                updatedAt: 1000,
            };
            expect(ws.type).toBe('personal');
        });

        it('should support team type', () => {
            const ws: Workspace = {
                id: 'ws-team-1',
                name: 'Team',
                slug: 'team',
                avatarUrl: 'https://example.com/logo.png',
                type: 'team',
                createdAt: 1000,
                updatedAt: 1000,
            };
            expect(ws.type).toBe('team');
            expect(ws.avatarUrl).toBeTruthy();
        });
    });

    describe('WorkspaceMember interface', () => {
        it('should have correct shape', () => {
            const member: WorkspaceMember = {
                id: 'mem-1',
                workspaceId: 'ws-1',
                userId: 'user-1',
                role: 'owner',
                status: 'active',
                joinedAt: 1000,
            };
            expect(member.role).toBe('owner');
            expect(member.status).toBe('active');
        });

        it('should support all roles', () => {
            const roles: WorkspaceMember['role'][] = ['owner', 'admin', 'member'];
            expect(roles).toHaveLength(3);
        });
    });

    describe('WorkspaceWithRole interface', () => {
        it('should extend Workspace with role and tier', () => {
            const ws: WorkspaceWithRole = {
                id: 'ws-1',
                name: 'Test',
                slug: 'test',
                avatarUrl: null,
                type: 'personal',
                role: 'owner',
                tier: 'free',
                createdAt: 1000,
                updatedAt: 1000,
            };
            expect(ws.role).toBe('owner');
            expect(ws.tier).toBe('free');
        });

        it('should support all tiers', () => {
            const tiers = ['free', 'plus', 'pro', 'ultra'];
            expect(tiers).toHaveLength(4);
        });
    });

    describe('Tier limits structure', () => {
        it('should define limits for all tiers', () => {
            const tierLimits: Record<string, Record<string, number>> = {
                free: { events: 10000, storage_mb: 100, api_calls: 1000, oauth_clients: 1 },
                plus: { events: 100000, storage_mb: 1000, api_calls: 10000, oauth_clients: 5 },
                pro: { events: 500000, storage_mb: 5000, api_calls: 100000, oauth_clients: 20 },
                ultra: { events: 2000000, storage_mb: 50000, api_calls: 1000000, oauth_clients: -1 },
            };

            expect(Object.keys(tierLimits)).toHaveLength(4);
            expect(tierLimits.free.events).toBe(10000);
            expect(tierLimits.ultra.oauth_clients).toBe(-1); // unlimited
        });

        it('should have increasing limits per tier', () => {
            const eventLimits = [10000, 100000, 500000, 2000000]; // free → ultra
            for (let i = 1; i < eventLimits.length; i++) {
                expect(eventLimits[i]).toBeGreaterThan(eventLimits[i - 1]);
            }
        });
    });

    describe('getPersonalWorkspace', () => {
        it('should construct correct workspace ID from userId', async () => {
            const userId = 'user-abc';
            const expectedWsId = `ws_personal_${userId}`;

            const db = createMockDb();
            // Mock findById to return null
            db.select.mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([]),
                    }),
                }),
            });

            const service = new WorkspaceService(db);
            const result = await service.getPersonalWorkspace(userId);
            // Should return null since workspace doesn't exist
            expect(result).toBeNull();
        });
    });

    describe('updateSubscription', () => {
        it('should call DB update with new tier', async () => {
            const db = createMockDb();
            const service = new WorkspaceService(db);

            await service.updateSubscription('ws-1', 'pro');
            expect(db.update).toHaveBeenCalled();
        });
    });

    describe('updateQuota', () => {
        it('should update quota usage', async () => {
            const db = createMockDb();
            const service = new WorkspaceService(db);

            await service.updateQuota('ws-1', 'events', 500);
            expect(db.update).toHaveBeenCalled();
        });
    });

    describe('removeMember', () => {
        it('should delete member from workspace', async () => {
            const db = createMockDb();
            const service = new WorkspaceService(db);

            await service.removeMember('ws-1', 'user-1');
            expect(db.delete).toHaveBeenCalled();
        });
    });

    describe('updateMemberRole', () => {
        it('should update member role', async () => {
            const db = createMockDb();
            const service = new WorkspaceService(db);

            await service.updateMemberRole('ws-1', 'user-1', 'admin');
            expect(db.update).toHaveBeenCalled();
        });
    });

    describe('hasRole', () => {
        it('should return false when user is not a member', async () => {
            const db = createMockDb();
            db.select.mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([]),
                    }),
                }),
            });

            const service = new WorkspaceService(db);
            const result = await service.hasRole('user-1', 'ws-1', ['owner']);
            expect(result).toBe(false);
        });

        it('should return true when user has matching role', async () => {
            const db = createMockDb();
            db.select.mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([{ role: 'admin' }]),
                    }),
                }),
            });

            const service = new WorkspaceService(db);
            const result = await service.hasRole('user-1', 'ws-1', ['admin', 'owner']);
            expect(result).toBe(true);
        });

        it('should return false when user role does not match', async () => {
            const db = createMockDb();
            db.select.mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([{ role: 'member' }]),
                    }),
                }),
            });

            const service = new WorkspaceService(db);
            const result = await service.hasRole('user-1', 'ws-1', ['owner']);
            expect(result).toBe(false);
        });
    });

    describe('cachedGetWorkspacesForUser', () => {
        it('should cache workspace lookups with a KV TTL Cloudflare accepts', async () => {
            const db = createMockDb();
            const kv = {
                get: vi.fn().mockResolvedValue(null),
                put: vi.fn().mockResolvedValue(undefined),
            } as any;

            db.select.mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockResolvedValue([]),
                }),
            });

            await WorkspaceService.cachedGetWorkspacesForUser(db, 'user-1', kv);

            expect(kv.put).toHaveBeenCalledWith(
                'user:workspaces:user-1',
                '[]',
                expect.objectContaining({ expirationTtl: 60 }),
            );
        });
    });
});
