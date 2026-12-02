import type { Database } from '../db/client';
import { workspaces, workspaceMembers, workspaceSubscriptions, workspaceQuotas, appQuotas, oauthClients } from '../db/schema';
import { eq, and } from 'drizzle-orm';
import { generateId } from './crypto';
import { SYSTEM_WORKSPACE_ID, SYSTEM_WORKSPACE_NAME, SYSTEM_WORKSPACE_SLUG } from '../policies/platform';

export interface Workspace {
    id: string;
    name: string;
    slug: string;
    avatarUrl: string | null;
    type: 'personal' | 'team' | 'system';
    createdAt: number;
    updatedAt: number;
}

export interface WorkspaceMember {
    id: string;
    workspaceId: string;
    userId: string;
    role: 'owner' | 'admin' | 'member';
    status: 'active' | 'banned';
    joinedAt: number;
}

export interface WorkspaceWithRole extends Workspace {
    role: 'owner' | 'admin' | 'member';
    tier: string;
}

const WORKSPACE_CACHE_TTL_SECONDS = 60;

export class WorkspaceService {
    constructor(private db: Database) { }

    private async initializeWorkspaceDefaults(workspaceId: string, now: number, tier: string = 'free'): Promise<void> {
        await this.db.insert(workspaceSubscriptions).values({
            id: generateId(),
            workspaceId,
            tier,
            startedAt: now,
            createdAt: now,
            updatedAt: now,
        });

        const resources = ['events', 'storage_mb', 'api_calls', 'oauth_clients'];
        for (const resource of resources) {
            await this.db.insert(workspaceQuotas).values({
                id: generateId(),
                workspaceId,
                resource,
                used: 0,
                periodStart: now,
                createdAt: now,
                updatedAt: now,
            });
        }
    }

    /**
     * Create a personal workspace for a new user
     */
    async createPersonalWorkspace(userId: string, username: string): Promise<Workspace> {
        const now = Math.floor(Date.now() / 1000);
        const workspaceId = `ws_personal_${userId}`;

        // Create workspace
        await this.db.insert(workspaces).values({
            id: workspaceId,
            name: username,
            slug: `${username.toLowerCase().replace(/[^a-z0-9-]/g, '-')}-${generateId(3)}`,
            type: 'personal',
            createdAt: now,
            updatedAt: now,
        });

        // Add user as owner
        await this.db.insert(workspaceMembers).values({
            id: generateId(),
            workspaceId,
            userId,
            role: 'owner',
            joinedAt: now,
        });

        await this.initializeWorkspaceDefaults(workspaceId, now);

        return this.findById(workspaceId) as Promise<Workspace>;
    }

    /**
     * Create a team workspace
     */
    async createTeamWorkspace(userId: string, name: string, slug: string): Promise<Workspace> {
        const now = Math.floor(Date.now() / 1000);
        const workspaceId = generateId();

        // Create workspace
        await this.db.insert(workspaces).values({
            id: workspaceId,
            name,
            slug: slug.toLowerCase().replace(/[^a-z0-9-]/g, '-'),
            type: 'team',
            createdAt: now,
            updatedAt: now,
        });

        // Add creator as owner
        await this.db.insert(workspaceMembers).values({
            id: generateId(),
            workspaceId,
            userId,
            role: 'owner',
            joinedAt: now,
        });

        await this.initializeWorkspaceDefaults(workspaceId, now);

        return this.findById(workspaceId) as Promise<Workspace>;
    }

    async ensureSystemWorkspace(): Promise<Workspace> {
        const existing = await this.findById(SYSTEM_WORKSPACE_ID);
        if (existing) {
            return existing;
        }

        const now = Math.floor(Date.now() / 1000);
        await this.db.insert(workspaces).values({
            id: SYSTEM_WORKSPACE_ID,
            name: SYSTEM_WORKSPACE_NAME,
            slug: SYSTEM_WORKSPACE_SLUG,
            type: 'system',
            createdAt: now,
            updatedAt: now,
        });

        await this.initializeWorkspaceDefaults(SYSTEM_WORKSPACE_ID, now, 'enterprise');

        return this.findById(SYSTEM_WORKSPACE_ID) as Promise<Workspace>;
    }

    async getSystemWorkspace(): Promise<Workspace | null> {
        return this.findById(SYSTEM_WORKSPACE_ID);
    }

    async ensureSystemWorkspaceAccess(userId: string): Promise<boolean> {
        await this.ensureSystemWorkspace();
        const existingMember = await this.getMember(SYSTEM_WORKSPACE_ID, userId);
        if (existingMember && existingMember.status === 'active' && existingMember.role === 'owner') {
            return false;
        }

        const now = Math.floor(Date.now() / 1000);
        if (existingMember) {
            await this.db
                .update(workspaceMembers)
                .set({ role: 'owner', status: 'active' } as any)
                .where(
                    and(
                        eq(workspaceMembers.workspaceId, SYSTEM_WORKSPACE_ID),
                        eq(workspaceMembers.userId, userId)
                    )
                );
            return true;
        }

        await this.db.insert(workspaceMembers).values({
            id: generateId(),
            workspaceId: SYSTEM_WORKSPACE_ID,
            userId,
            role: 'owner',
            joinedAt: now,
        });
        return true;
    }

    /**
     * Find workspace by ID
     */
    async findById(id: string): Promise<Workspace | null> {
        const rows = await this.db
            .select()
            .from(workspaces)
            .where(eq(workspaces.id, id))
            .limit(1);

        if (rows.length === 0) return null;

        const row = rows[0];
        return {
            id: row.id,
            name: row.name,
            slug: row.slug,
            avatarUrl: row.avatarUrl,
            type: row.type as 'personal' | 'team' | 'system',
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
        };
    }

    /**
     * Get all workspaces for a user (batch query — fixes N+1)
     */
    async getWorkspacesForUser(userId: string): Promise<WorkspaceWithRole[]> {
        const memberships = await this.db
            .select()
            .from(workspaceMembers)
            .where(eq(workspaceMembers.userId, userId));

        if (memberships.length === 0) return [];

        // Batch fetch all workspaces
        const { inArray } = await import('drizzle-orm');
        const wsIds = memberships.map(m => m.workspaceId);
        const [allWorkspaces, allSubs] = await Promise.all([
            this.db.select().from(workspaces).where(inArray(workspaces.id, wsIds)),
            this.db.select().from(workspaceSubscriptions).where(inArray(workspaceSubscriptions.workspaceId, wsIds)),
        ]);

        const wsMap = new Map(allWorkspaces.map(ws => [ws.id, ws]));
        const subMap = new Map(allSubs.map(s => [s.workspaceId, s]));
        const now = Math.floor(Date.now() / 1000);

        const result: WorkspaceWithRole[] = [];
        for (const membership of memberships) {
            // N3: Skip banned memberships
            const memberStatus = (membership as any).status || 'active';
            if (memberStatus !== 'active') continue;

            const ws = wsMap.get(membership.workspaceId);
            if (ws) {
                const sub = subMap.get(ws.id);
                // Check subscription expiry
                const isExpired = sub?.expiresAt && sub.expiresAt < now;
                result.push({
                    id: ws.id,
                    name: ws.name,
                    slug: ws.slug,
                    avatarUrl: ws.avatarUrl,
                    type: ws.type as 'personal' | 'team' | 'system',
                    createdAt: ws.createdAt,
                    updatedAt: ws.updatedAt,
                    role: membership.role as 'owner' | 'admin' | 'member',
                    tier: isExpired ? 'free' : (sub?.tier || 'free'),
                });
            }
        }

        return result;
    }

    /**
     * Get all workspaces for a user with KV caching
     * Reduces D1 reads for admin sidebar and permission checks
     */
    static async cachedGetWorkspacesForUser(
        db: Database,
        userId: string,
        kv: import('@cloudflare/workers-types').KVNamespace
    ): Promise<WorkspaceWithRole[]> {
        const cacheKey = `user:workspaces:${userId}`;
        const cached = await kv.get(cacheKey);
        if (cached) {
            return JSON.parse(cached) as WorkspaceWithRole[];
        }

        const service = new WorkspaceService(db);
        const result = await service.getWorkspacesForUser(userId);

        // Cloudflare KV rejects expiration_ttl values below 60 seconds in production.
        await kv.put(cacheKey, JSON.stringify(result), { expirationTtl: WORKSPACE_CACHE_TTL_SECONDS });
        return result;
    }

    /**
     * Invalidate workspace cache for a user (call on membership/subscription changes)
     */
    static async invalidateWorkspaceCache(
        userId: string,
        kv: import('@cloudflare/workers-types').KVNamespace
    ): Promise<void> {
        await kv.delete(`user:workspaces:${userId}`);
    }

    /**
     * Get user's personal workspace
     */
    async getPersonalWorkspace(userId: string): Promise<WorkspaceWithRole | null> {
        const personalId = `ws_personal_${userId}`;
        const ws = await this.findById(personalId);
        if (!ws) return null;

        const sub = await this.getSubscription(ws.id);
        return {
            ...ws,
            role: 'owner',
            tier: sub?.tier || 'free',
        };
    }

    /**
     * Get workspace subscription (checks expiry)
     */
    async getSubscription(workspaceId: string) {
        const rows = await this.db
            .select()
            .from(workspaceSubscriptions)
            .where(eq(workspaceSubscriptions.workspaceId, workspaceId))
            .limit(1);

        if (rows.length === 0) return null;

        const sub = rows[0];
        // If subscription has expired, treat as free tier
        if (sub.expiresAt && sub.expiresAt < Math.floor(Date.now() / 1000)) {
            return { ...sub, tier: 'free', expired: true };
        }

        return sub;
    }

    /**
     * Get workspace quotas
     */
    async getQuotas(workspaceId: string) {
        const rows = await this.db
            .select()
            .from(workspaceQuotas)
            .where(eq(workspaceQuotas.workspaceId, workspaceId));

        const quotas: Record<string, { used: number; limit: number }> = {};
        const { getTierLimits } = await import('../config/tiers');

        const sub = await this.getSubscription(workspaceId);
        const tier = sub?.tier || 'free';
        const limits = getTierLimits(tier);

        for (const row of rows) {
            quotas[row.resource] = {
                used: row.used || 0,
                limit: limits[row.resource] || 0,
            };
        }

        return quotas;
    }

    /**
     * Update workspace subscription tier
     */
    async updateSubscription(workspaceId: string, tier: string): Promise<void> {
        const now = Math.floor(Date.now() / 1000);
        await this.db
            .update(workspaceSubscriptions)
            .set({ tier, updatedAt: now })
            .where(eq(workspaceSubscriptions.workspaceId, workspaceId));
    }

    /**
     * Update a specific quota usage for a workspace
     */
    async updateQuota(workspaceId: string, resource: string, used: number): Promise<void> {
        const now = Math.floor(Date.now() / 1000);
        await this.db
            .update(workspaceQuotas)
            .set({ used, updatedAt: now })
            .where(
                and(
                    eq(workspaceQuotas.workspaceId, workspaceId),
                    eq(workspaceQuotas.resource, resource)
                )
            );
    }

    /**
     * Get members of a workspace
     */
    async getMembers(workspaceId: string): Promise<WorkspaceMember[]> {
        const rows = await this.db
            .select()
            .from(workspaceMembers)
            .where(eq(workspaceMembers.workspaceId, workspaceId));

        return rows.map(row => ({
            id: row.id,
            workspaceId: row.workspaceId,
            userId: row.userId,
            role: row.role as 'owner' | 'admin' | 'member',
            status: (row as any).status || 'active',
            joinedAt: row.joinedAt,
        }));
    }

    /**
     * Get a specific member by user ID
     */
    async getMember(workspaceId: string, userId: string): Promise<WorkspaceMember | null> {
        const rows = await this.db
            .select()
            .from(workspaceMembers)
            .where(
                and(
                    eq(workspaceMembers.workspaceId, workspaceId),
                    eq(workspaceMembers.userId, userId)
                )
            )
            .limit(1);

        if (rows.length === 0) return null;

        const row = rows[0];
        return {
            id: row.id,
            workspaceId: row.workspaceId,
            userId: row.userId,
            role: row.role as 'owner' | 'admin' | 'member',
            status: (row as any).status || 'active',
            joinedAt: row.joinedAt,
        };
    }

    /**
     * Update member status (active/banned)
     */
    async updateMemberStatus(workspaceId: string, userId: string, status: 'active' | 'banned'): Promise<void> {
        await this.db
            .update(workspaceMembers)
            .set({ status } as any)
            .where(
                and(
                    eq(workspaceMembers.workspaceId, workspaceId),
                    eq(workspaceMembers.userId, userId)
                )
            );
    }

    /**
     * Update member subscription tier
     */
    async updateMemberTier(workspaceId: string, userId: string, tier: string): Promise<void> {
        await this.db
            .update(workspaceMembers)
            .set({ tier } as any)
            .where(
                and(
                    eq(workspaceMembers.workspaceId, workspaceId),
                    eq(workspaceMembers.userId, userId)
                )
            );
    }

    /**
     * Check if user has role in workspace
     */
    async hasRole(userId: string, workspaceId: string, roles: string[]): Promise<boolean> {
        const rows = await this.db
            .select()
            .from(workspaceMembers)
            .where(
                and(
                    eq(workspaceMembers.userId, userId),
                    eq(workspaceMembers.workspaceId, workspaceId)
                )
            )
            .limit(1);

        if (rows.length === 0) return false;
        // N3: Banned members must not pass authorization checks
        const member = rows[0];
        const status = (member as any).status || 'active';
        if (status !== 'active') return false;
        return roles.includes(member.role);
    }

    /**
     * Add member to workspace
     */
    async addMember(workspaceId: string, userId: string, role: 'admin' | 'member', invitedBy: string): Promise<void> {
        const now = Math.floor(Date.now() / 1000);
        await this.db.insert(workspaceMembers).values({
            id: generateId(),
            workspaceId,
            userId,
            role,
            invitedBy,
            joinedAt: now,
        });
    }

    /**
     * Remove member from workspace
     */
    async removeMember(workspaceId: string, userId: string): Promise<void> {
        await this.db
            .delete(workspaceMembers)
            .where(
                and(
                    eq(workspaceMembers.workspaceId, workspaceId),
                    eq(workspaceMembers.userId, userId)
                )
            );
    }

    /**
     * Update member role
     */
    async updateMemberRole(workspaceId: string, userId: string, role: 'admin' | 'member'): Promise<void> {
        await this.db
            .update(workspaceMembers)
            .set({ role })
            .where(
                and(
                    eq(workspaceMembers.workspaceId, workspaceId),
                    eq(workspaceMembers.userId, userId)
                )
            );
    }

    /**
     * Check if workspace has remaining quota for a resource.
     * Returns false if the quota would be exceeded.
     */
    async checkQuota(workspaceId: string, resource: string): Promise<{ allowed: boolean; used: number; limit: number; remaining: number }> {
        const { getTierLimits } = await import('../config/tiers');
        const sub = await this.getSubscription(workspaceId);
        const tier = sub?.tier || 'free';
        const limits = getTierLimits(tier);
        const limit = limits[resource] ?? 0;

        // -1 = unlimited
        if (limit === -1) {
            return { allowed: true, used: 0, limit: -1, remaining: Infinity };
        }

        const rows = await this.db
            .select()
            .from(workspaceQuotas)
            .where(
                and(
                    eq(workspaceQuotas.workspaceId, workspaceId),
                    eq(workspaceQuotas.resource, resource)
                )
            )
            .limit(1);

        const used = rows.length > 0 ? (rows[0].used || 0) : 0;
        const remaining = Math.max(0, limit - used);

        return { allowed: used < limit, used, limit, remaining };
    }

    /**
     * Increment quota usage
     */
    async incrementQuota(workspaceId: string, resource: string, amount: number = 1): Promise<void> {
        const now = Math.floor(Date.now() / 1000);
        const rows = await this.db
            .select()
            .from(workspaceQuotas)
            .where(
                and(
                    eq(workspaceQuotas.workspaceId, workspaceId),
                    eq(workspaceQuotas.resource, resource)
                )
            )
            .limit(1);

        if (rows.length > 0) {
            await this.db
                .update(workspaceQuotas)
                .set({
                    used: (rows[0].used || 0) + amount,
                    updatedAt: now,
                })
                .where(eq(workspaceQuotas.id, rows[0].id));
        }
    }

    // ============================================
    // Per-App Quota Management
    // ============================================

    /**
     * Get all per-app quotas for a workspace, grouped by client
     */
    async getAppQuotas(workspaceId: string): Promise<Record<string, Record<string, { allocated: number; used: number }>>> {
        const rows = await this.db
            .select()
            .from(appQuotas)
            .where(eq(appQuotas.workspaceId, workspaceId));

        const result: Record<string, Record<string, { allocated: number; used: number }>> = {};

        for (const row of rows) {
            if (!result[row.clientId]) {
                result[row.clientId] = {};
            }
            result[row.clientId][row.resource] = {
                allocated: row.allocated || 0,
                used: row.used || 0,
            };
        }

        return result;
    }

    /**
     * Get per-app quotas for a specific client in a workspace
     */
    async getAppQuota(workspaceId: string, clientId: string): Promise<Record<string, { allocated: number; used: number }>> {
        const rows = await this.db
            .select()
            .from(appQuotas)
            .where(
                and(
                    eq(appQuotas.workspaceId, workspaceId),
                    eq(appQuotas.clientId, clientId)
                )
            );

        const result: Record<string, { allocated: number; used: number }> = {};
        for (const row of rows) {
            result[row.resource] = {
                allocated: row.allocated || 0,
                used: row.used || 0,
            };
        }

        return result;
    }

    /**
     * Set per-app quota allocation for a specific resource
     */
    async setAppQuota(workspaceId: string, clientId: string, resource: string, allocated: number): Promise<void> {
        const now = Math.floor(Date.now() / 1000);

        // Try update first
        const existing = await this.db
            .select()
            .from(appQuotas)
            .where(
                and(
                    eq(appQuotas.workspaceId, workspaceId),
                    eq(appQuotas.clientId, clientId),
                    eq(appQuotas.resource, resource)
                )
            )
            .limit(1);

        if (existing.length > 0) {
            await this.db
                .update(appQuotas)
                .set({ allocated, updatedAt: now })
                .where(eq(appQuotas.id, existing[0].id));
        } else {
            await this.db.insert(appQuotas).values({
                id: generateId(),
                workspaceId,
                clientId,
                resource,
                allocated,
                used: 0,
                periodStart: now,
                createdAt: now,
                updatedAt: now,
            });
        }
    }

    /**
     * Initialize default quotas for an app based on tier limits
     */
    async initAppQuotas(workspaceId: string, clientId: string, tierLimits: Record<string, number>): Promise<void> {
        for (const [resource, limit] of Object.entries(tierLimits)) {
            await this.setAppQuota(workspaceId, clientId, resource, limit);
        }
    }

    /**
     * Get OAuth clients for a single workspace.
     */
    async getClientsForWorkspace(workspaceId: string): Promise<Array<{ id: string; name: string; isFirstParty: number | null }>> {
        const rows = await this.db
            .select({ id: oauthClients.id, name: oauthClients.name, isFirstParty: oauthClients.isFirstParty })
            .from(oauthClients)
            .where(eq(oauthClients.workspaceId, workspaceId));
        return rows;
    }
}
