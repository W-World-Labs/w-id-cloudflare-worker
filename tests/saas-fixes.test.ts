/**
 * SaaS Platform Fixes Tests
 * Covers: S1 (quota), S2 (workspace auth), S3 (workspace selection),
 *         S7 (N+1 fix), S8 (subscription expiry), S12 (register XSS)
 */
import { describe, it, expect, vi } from 'vitest';

// ================================================================
// S1: checkQuota — quota enforcement
// ================================================================
describe('S1: Quota Enforcement', () => {
    it('should export checkQuota from WorkspaceService', async () => {
        const { WorkspaceService } = await import('../src/services/workspace');
        const svc = new WorkspaceService({} as any);
        expect(typeof svc.checkQuota).toBe('function');
    });

    it('should allow when under quota', async () => {
        const { WorkspaceService } = await import('../src/services/workspace');
        const mockDb = {
            select: vi.fn().mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValueOnce([{ tier: 'free' }]) // subscription
                            .mockResolvedValueOnce([{ used: 0, resource: 'oauth_clients' }]) // quota
                    }),
                }),
            }),
        } as any;

        const svc = new WorkspaceService(mockDb);
        const result = await svc.checkQuota('ws1', 'oauth_clients');
        expect(result.allowed).toBe(true);
        expect(result.limit).toBe(1); // free tier
        expect(result.used).toBe(0);
        expect(result.remaining).toBe(1);
    });

    it('should block when at quota limit', async () => {
        const { WorkspaceService } = await import('../src/services/workspace');
        const mockDb = {
            select: vi.fn().mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValueOnce([{ tier: 'free' }]) // subscription
                            .mockResolvedValueOnce([{ used: 1, resource: 'oauth_clients' }]) // quota (at limit)
                    }),
                }),
            }),
        } as any;

        const svc = new WorkspaceService(mockDb);
        const result = await svc.checkQuota('ws1', 'oauth_clients');
        expect(result.allowed).toBe(false);
        expect(result.remaining).toBe(0);
    });

    it('should always allow for unlimited tier', async () => {
        const { WorkspaceService } = await import('../src/services/workspace');
        const mockDb = {
            select: vi.fn().mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValueOnce([{ tier: 'enterprise' }]) // enterprise = unlimited
                    }),
                }),
            }),
        } as any;

        const svc = new WorkspaceService(mockDb);
        const result = await svc.checkQuota('ws1', 'oauth_clients');
        expect(result.allowed).toBe(true);
        expect(result.limit).toBe(-1);
    });
});

// ================================================================
// S2+S3: API workspace-based auth
// ================================================================
describe('S2+S3: API Workspace Auth', () => {
    it('should not require global admin role in api.ts (code review)', async () => {
        const fs = await import('node:fs');
        const apiCode = fs.readFileSync('./src/routes/api.ts', 'utf-8');
        // Must NOT contain the old admin-only check
        expect(apiCode).not.toContain("user.role !== 'admin' && user.role !== 'super_admin'");
        // Must contain workspace-based auth
        expect(apiCode).toContain('workspace_id');
        expect(apiCode).toContain('hasRole');
    });

    it('should support workspace_id query param in api.ts', async () => {
        const fs = await import('node:fs');
        const apiCode = fs.readFileSync('./src/routes/api.ts', 'utf-8');
        expect(apiCode).toContain("c.req.query('workspace_id')");
    });

    it('should allow super_admin to bypass workspace check', async () => {
        const fs = await import('node:fs');
        const apiCode = fs.readFileSync('./src/routes/api.ts', 'utf-8');
        expect(apiCode).toContain("userRole !== 'super_admin'");
    });
});

// ================================================================
// S4: API Key support
// ================================================================
describe('S4: API Key Auth', () => {
    it('should support Bearer token auth in api.ts', async () => {
        const fs = await import('node:fs');
        const apiCode = fs.readFileSync('./src/routes/api.ts', 'utf-8');
        expect(apiCode).toContain('Authorization');
        expect(apiCode).toContain('Bearer ');
        expect(apiCode).toContain('apiKeys');
        expect(apiCode).toContain('keyHash');
    });
});

// ================================================================
// S7: getWorkspacesForUser batch query
// ================================================================
describe('S7: Batch Query Fix', () => {
    it('should not have N+1 loop in getWorkspacesForUser', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/services/workspace.ts', 'utf-8');
        // Should use inArray for batch fetching
        expect(code).toContain('inArray');
        expect(code).toContain('Promise.all');
    });

    it('should return empty array for user with no workspaces', async () => {
        const { WorkspaceService } = await import('../src/services/workspace');
        const mockDb = {
            select: vi.fn().mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockResolvedValue([]), // no memberships
                }),
            }),
        } as any;

        const svc = new WorkspaceService(mockDb);
        const result = await svc.getWorkspacesForUser('nobody');
        expect(result).toEqual([]);
    });
});

// ================================================================
// S8: Subscription expiry
// ================================================================
describe('S8: Subscription Expiry', () => {
    it('should return free tier for expired subscription', async () => {
        const { WorkspaceService } = await import('../src/services/workspace');
        const pastTimestamp = Math.floor(Date.now() / 1000) - 86400; // yesterday
        const mockDb = {
            select: vi.fn().mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([{
                            id: 'sub1', workspaceId: 'ws1', tier: 'pro',
                            expiresAt: pastTimestamp, startedAt: 1000,
                            createdAt: 1000, updatedAt: 1000,
                        }]),
                    }),
                }),
            }),
        } as any;

        const svc = new WorkspaceService(mockDb);
        const sub = await svc.getSubscription('ws1');
        expect(sub).not.toBeNull();
        expect(sub!.tier).toBe('free'); // Expired → free
        expect((sub as any).expired).toBe(true);
    });

    it('should keep tier for non-expired subscription', async () => {
        const { WorkspaceService } = await import('../src/services/workspace');
        const futureTimestamp = Math.floor(Date.now() / 1000) + 86400; // tomorrow
        const mockDb = {
            select: vi.fn().mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([{
                            id: 'sub2', workspaceId: 'ws2', tier: 'pro',
                            expiresAt: futureTimestamp, startedAt: 1000,
                            createdAt: 1000, updatedAt: 1000,
                        }]),
                    }),
                }),
            }),
        } as any;

        const svc = new WorkspaceService(mockDb);
        const sub = await svc.getSubscription('ws2');
        expect(sub!.tier).toBe('pro'); // Not expired → keep tier
    });

    it('should keep tier for subscription with no expiry', async () => {
        const { WorkspaceService } = await import('../src/services/workspace');
        const mockDb = {
            select: vi.fn().mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([{
                            id: 'sub3', workspaceId: 'ws3', tier: 'ultra',
                            expiresAt: null, startedAt: 1000,
                            createdAt: 1000, updatedAt: 1000,
                        }]),
                    }),
                }),
            }),
        } as any;

        const svc = new WorkspaceService(mockDb);
        const sub = await svc.getSubscription('ws3');
        expect(sub!.tier).toBe('ultra'); // No expiry → keep
    });
});

// ================================================================
// S12: register.ts errorPage XSS fix
// ================================================================
describe('S12: Register ErrorPage XSS', () => {
    it('should use escapeHtml in register.ts errorPage', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/routes/register.ts', 'utf-8');
        expect(code).toContain('escapeHtml(message)');
        expect(code).not.toContain('${message}</p>');
    });
});

// ================================================================
// Admin panel auth fix
// ================================================================
describe('Admin Panel Auth', () => {
    it('should require super_admin for /admin/system/* only', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/routes/admin/index.ts', 'utf-8');
        expect(code).toContain("/admin/system");
        expect(code).toContain("super_admin");
        expect(code).toContain("resolveAdminWorkspaceContext");
    });

    it('should allow workspace owners to access general admin panel', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/routes/admin/index.ts', 'utf-8');
        // Must NOT require global admin for non-system routes
        expect(code).not.toContain("userRows[0].role !== 'admin' && userRows[0].role !== 'super_admin'");
    });
});
