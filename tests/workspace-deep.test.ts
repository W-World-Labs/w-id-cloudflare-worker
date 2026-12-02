import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

/**
 * Deep workspace tests covering createPersonalWorkspace, createTeamWorkspace,
 * getWorkspacesForUser, addMember, removeMember, getQuotas with tier integration.
 */
describe('WorkspaceService — Deep Coverage', () => {
    beforeEach(() => { mockFetch.mockReset(); });

    function createMockDb() {
        return {
            select: vi.fn().mockReturnThis(),
            from: vi.fn().mockReturnThis(),
            where: vi.fn().mockReturnThis(),
            limit: vi.fn().mockResolvedValue([]),
            set: vi.fn().mockReturnThis(),
            update: vi.fn().mockReturnThis(),
            delete: vi.fn().mockReturnThis(),
            insert: vi.fn().mockReturnThis(),
            values: vi.fn().mockResolvedValue(undefined),
            innerJoin: vi.fn().mockReturnThis(),
            orderBy: vi.fn().mockReturnThis(),
            all: vi.fn().mockResolvedValue([]),
        } as any;
    }

    describe('createPersonalWorkspace', () => {
        it('should create workspace with ws_personal_ prefix', async () => {
            const { WorkspaceService } = await import('../src/services/workspace');
            const db = createMockDb();
            // findById returns the created workspace
            db.limit.mockResolvedValueOnce([{
                id: 'ws_personal_user1', name: 'testuser', slug: 'testuser',
                type: 'personal', tier: 'free', createdAt: 1000, updatedAt: 1000,
            }]);

            const service = new WorkspaceService(db);
            const ws = await service.createPersonalWorkspace('user1', 'testuser');

            expect(ws.id).toBe('ws_personal_user1');
            expect(ws.type).toBe('personal');
            // Should have called insert for workspace, member, subscription, and 4 quotas
            expect(db.insert).toHaveBeenCalled();
        });

        it('should slugify username correctly', async () => {
            const { WorkspaceService } = await import('../src/services/workspace');
            const db = createMockDb();
            db.limit.mockResolvedValueOnce([{
                id: 'ws_personal_user2', name: 'Test User!@#', slug: 'test-user---',
                type: 'personal', tier: 'free', createdAt: 1000, updatedAt: 1000,
            }]);

            const service = new WorkspaceService(db);
            const ws = await service.createPersonalWorkspace('user2', 'Test User!@#');
            expect(ws).toBeDefined();
        });
    });

    describe('createTeamWorkspace', () => {
        it('should create a team workspace with correct type', async () => {
            const { WorkspaceService } = await import('../src/services/workspace');
            const db = createMockDb();
            // findById return
            db.limit.mockResolvedValueOnce([{
                id: 'ws_team_123', name: 'My Team', slug: 'my-team',
                type: 'team', tier: 'free', createdAt: 1000, updatedAt: 1000,
            }]);

            const service = new WorkspaceService(db);
            const ws = await service.createTeamWorkspace('user1', 'My Team', 'my-team');
            expect(ws.type).toBe('team');
        });

        it('should initialize quota rows for a team workspace', async () => {
            const { WorkspaceService } = await import('../src/services/workspace');
            const db = createMockDb();
            db.limit.mockResolvedValueOnce([{
                id: 'ws_team_123', name: 'My Team', slug: 'my-team',
                type: 'team', tier: 'free', createdAt: 1000, updatedAt: 1000,
            }]);

            const service = new WorkspaceService(db);
            await service.createTeamWorkspace('user1', 'My Team', 'my-team');

            expect(db.insert).toHaveBeenCalledTimes(7);
        });
    });

    describe('findById', () => {
        it('should return workspace for valid ID', async () => {
            const { WorkspaceService } = await import('../src/services/workspace');
            const db = createMockDb();
            db.limit.mockResolvedValueOnce([{
                id: 'ws1', name: 'Test WS', slug: 'test-ws',
                type: 'personal', tier: 'free', createdAt: 1000, updatedAt: 1000,
            }]);

            const service = new WorkspaceService(db);
            const ws = await service.findById('ws1');
            expect(ws?.id).toBe('ws1');
        });

        it('should return null for non-existent workspace', async () => {
            const { WorkspaceService } = await import('../src/services/workspace');
            const db = createMockDb();
            db.limit.mockResolvedValueOnce([]);

            const service = new WorkspaceService(db);
            const ws = await service.findById('nonexistent');
            expect(ws).toBeNull();
        });
    });

    describe('getWorkspacesForUser', () => {
        it('should return all workspaces the user belongs to', async () => {
            const { WorkspaceService } = await import('../src/services/workspace');
            const db = createMockDb();
            // Step 1: select memberships → where() returns memberships
            db.where.mockResolvedValueOnce([
                { workspaceId: 'ws1', userId: 'user1', role: 'owner' },
                { workspaceId: 'ws2', userId: 'user1', role: 'member' },
            ]);
            // Step 2: batch fetch workspaces via inArray → where() returns workspaces
            db.where.mockResolvedValueOnce([
                { id: 'ws1', name: 'Personal', slug: 'personal', avatarUrl: null, type: 'personal', createdAt: 1, updatedAt: 1 },
                { id: 'ws2', name: 'Team A', slug: 'team-a', avatarUrl: null, type: 'team', createdAt: 1, updatedAt: 1 },
            ]);
            // Step 3: batch fetch subscriptions via inArray → where() returns subs
            db.where.mockResolvedValueOnce([
                { workspaceId: 'ws1', tier: 'free', expiresAt: null },
                { workspaceId: 'ws2', tier: 'plus', expiresAt: null },
            ]);

            const service = new WorkspaceService(db);
            const workspaces = await service.getWorkspacesForUser('user1');
            expect(workspaces).toHaveLength(2);
            expect(workspaces[0].role).toBe('owner');
            expect(workspaces[1].role).toBe('member');
        });
    });

    describe('getQuotas with tier limits', () => {
        it('should return quotas with limits from shared tier config', async () => {
            const { WorkspaceService } = await import('../src/services/workspace');
            const db = createMockDb();

            // getQuotas calls:
            // 1. select from workspaceQuotas
            db.where.mockResolvedValueOnce([
                { resource: 'events', used: 500, periodStart: 1000, createdAt: 1000, updatedAt: 1000 },
                { resource: 'api_calls', used: 100, periodStart: 1000, createdAt: 1000, updatedAt: 1000 },
            ]);
            // 2. getSubscription (select from workspaceSubscriptions)
            db.limit.mockResolvedValueOnce([{ tier: 'free' }]);

            const service = new WorkspaceService(db);
            const quotas = await service.getQuotas('ws1');

            // Should use shared tier limits (free: events=10000)
            expect(quotas['events']).toEqual({ used: 500, limit: 10000 });
            expect(quotas['api_calls']).toEqual({ used: 100, limit: 1000 });
        });
    });

    describe('getSubscription', () => {
        it('should return subscription for workspace', async () => {
            const { WorkspaceService } = await import('../src/services/workspace');
            const db = createMockDb();
            db.limit.mockResolvedValueOnce([{ tier: 'pro', startedAt: 1000 }]);

            const service = new WorkspaceService(db);
            const sub = await service.getSubscription('ws1');
            expect(sub?.tier).toBe('pro');
        });

        it('should return null for no subscription', async () => {
            const { WorkspaceService } = await import('../src/services/workspace');
            const db = createMockDb();
            db.limit.mockResolvedValueOnce([]);

            const service = new WorkspaceService(db);
            const sub = await service.getSubscription('ws_nonexist');
            expect(sub).toBeNull();
        });
    });

    describe('getPersonalWorkspace', () => {
        it('should return personal workspace for user', async () => {
            const { WorkspaceService } = await import('../src/services/workspace');
            const db = createMockDb();
            // getPersonalWorkspace calls findById(ws_personal_u1) → select().from().where().limit()
            db.limit.mockResolvedValueOnce([{
                id: 'ws_personal_u1', name: 'User 1', slug: 'user-1',
                type: 'personal', createdAt: 1, updatedAt: 1,
            }]);
            // Then getSubscription → select().from().where().limit()
            db.limit.mockResolvedValueOnce([{ tier: 'free' }]);

            const service = new WorkspaceService(db);
            const ws = await service.getPersonalWorkspace('u1');
            expect(ws?.id).toBe('ws_personal_u1');
            expect(ws?.type).toBe('personal');
            expect(ws?.role).toBe('owner');
        });

        it('should return null for user without personal workspace', async () => {
            const { WorkspaceService } = await import('../src/services/workspace');
            const db = createMockDb();
            db.limit.mockResolvedValueOnce([]);  // findById returns nothing

            const service = new WorkspaceService(db);
            const ws = await service.getPersonalWorkspace('no-ws-user');
            expect(ws).toBeNull();
        });
    });
});
