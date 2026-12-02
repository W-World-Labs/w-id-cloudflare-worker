import type { Database } from '../db/client';
import { users, oauthIdentities } from '../db/schema';
import { eq, and } from 'drizzle-orm';
import { generateId, encrypt } from './crypto';
import { WorkspaceService } from './workspace';
import type { User } from '../types';

export class UserService {
    constructor(private db: Database) { }

    /**
     * Find or create a user from OAuth profile
     */
    async findOrCreateFromOAuth(
        tenantId: string,
        providerId: string,
        profile: {
            id: string;
            email: string;
            name?: string;
            avatar?: string;
            accessToken?: string;
            refreshToken?: string;
            expiresAt?: number;
            rawProfile?: string;
        },
        encryptionKey?: string
    ): Promise<User> {
        const now = Math.floor(Date.now() / 1000);

        // Check if identity already exists
        const existingIdentity = await this.db
            .select()
            .from(oauthIdentities)
            .where(
                and(
                    eq(oauthIdentities.providerId, providerId),
                    eq(oauthIdentities.providerUserId, profile.id)
                )
            )
            .limit(1);

        if (existingIdentity.length > 0) {
            // Update tokens and return user (encrypt if key available)
            const encAT = profile.accessToken && encryptionKey ? await encrypt(profile.accessToken, encryptionKey) : (profile.accessToken ?? null);
            const encRT = profile.refreshToken && encryptionKey ? await encrypt(profile.refreshToken, encryptionKey) : (profile.refreshToken ?? null);
            await this.db
                .update(oauthIdentities)
                .set({
                    accessToken: encAT,
                    refreshToken: encRT,
                    tokenExpiresAt: profile.expiresAt ?? null,
                    rawProfile: profile.rawProfile ?? null,
                    updatedAt: now,
                })
                .where(eq(oauthIdentities.id, existingIdentity[0].id));

            const user = await this.findById(existingIdentity[0].userId);
            if (!user) throw new Error('User not found for identity');
            return user;
        }

        // Check if user exists with this email in this tenant
        const existingUser = await this.db
            .select()
            .from(users)
            .where(and(eq(users.tenantId, tenantId), eq(users.email, profile.email)))
            .limit(1);

        let userId: string;

        if (existingUser.length > 0) {
            // Link new identity to existing user
            userId = existingUser[0].id;

            // Update user info if new data is better
            if (profile.name || profile.avatar) {
                await this.db
                    .update(users)
                    .set({
                        displayName: profile.name ?? existingUser[0].displayName,
                        avatarUrl: profile.avatar ?? existingUser[0].avatarUrl,
                        updatedAt: now,
                    })
                    .where(eq(users.id, userId));
            }
        } else {
            // Create new user
            userId = generateId();
            const username = profile.email.split('@')[0]; // Use email prefix as username

            await this.db.insert(users).values({
                id: userId,
                tenantId,
                email: profile.email,
                emailVerified: 1, // OAuth emails are considered verified
                displayName: profile.name ?? null,
                avatarUrl: profile.avatar ?? null,
                username: username,
                uid: `user-${userId.slice(0, 8)}`,
                role: 'user',
                createdAt: now,
                updatedAt: now,
            });

            // 🆕 Create personal workspace for new user
            const workspaceService = new WorkspaceService(this.db);
            await workspaceService.createPersonalWorkspace(userId, username);
        }

        // Create OAuth identity (encrypt tokens if key available)
        const newEncAT = profile.accessToken && encryptionKey ? await encrypt(profile.accessToken, encryptionKey) : (profile.accessToken ?? null);
        const newEncRT = profile.refreshToken && encryptionKey ? await encrypt(profile.refreshToken, encryptionKey) : (profile.refreshToken ?? null);
        await this.db.insert(oauthIdentities).values({
            id: generateId(),
            userId,
            providerId,
            providerUserId: profile.id,
            accessToken: newEncAT,
            refreshToken: newEncRT,
            tokenExpiresAt: profile.expiresAt ?? null,
            rawProfile: profile.rawProfile ?? null,
            createdAt: now,
            updatedAt: now,
        });

        const user = await this.findById(userId);
        if (!user) throw new Error('Failed to create user');
        return user;
    }

    /**
     * Find user by ID
     */
    async findById(id: string): Promise<User | null> {
        const rows = await this.db
            .select()
            .from(users)
            .where(eq(users.id, id))
            .limit(1);

        if (rows.length === 0) return null;

        const row = rows[0];
        return {
            id: row.id,
            tenantId: row.tenantId,
            email: row.email,
            emailVerified: row.emailVerified === 1,
            displayName: row.displayName,
            avatarUrl: row.avatarUrl,
            username: row.username,
            uid: row.uid,
            role: row.role || 'user',
            tier: row.tier || 'free',
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
        };
    }

    /**
     * Find user by email in tenant
     */
    async findByEmail(tenantId: string, email: string): Promise<User | null> {
        const rows = await this.db
            .select()
            .from(users)
            .where(and(eq(users.tenantId, tenantId), eq(users.email, email)))
            .limit(1);

        if (rows.length === 0) return null;

        const row = rows[0];
        return {
            id: row.id,
            tenantId: row.tenantId,
            email: row.email,
            emailVerified: row.emailVerified === 1,
            displayName: row.displayName,
            avatarUrl: row.avatarUrl,
            username: row.username,
            uid: row.uid,
            role: row.role || 'user',
            tier: row.tier || 'free',
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
        };
    }

    /**
     * Get all OAuth identities for a user
     */
    async getIdentities(userId: string) {
        return this.db
            .select()
            .from(oauthIdentities)
            .where(eq(oauthIdentities.userId, userId));
    }

    /**
     * Check if user is super admin
     */
    async isSuperAdmin(userId: string): Promise<boolean> {
        const rows = await this.db
            .select({ role: users.role })
            .from(users)
            .where(eq(users.id, userId))
            .limit(1);

        return rows.length > 0 && rows[0].role === 'super_admin';
    }

    /**
     * Set user as super admin
     */
    async setSuperAdmin(userId: string): Promise<void> {
        const now = Math.floor(Date.now() / 1000);
        await this.db
            .update(users)
            .set({ role: 'super_admin', updatedAt: now })
            .where(eq(users.id, userId));
    }
}
