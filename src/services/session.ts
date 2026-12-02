import type { KVNamespace } from '@cloudflare/workers-types';
import type { Database } from '../db/client';
import { sessions, users } from '../db/schema';
import { eq } from 'drizzle-orm';
import { generateId, signJWT, verifyJWT } from './crypto';
import { WorkspaceService } from './workspace';
import type { Session, User } from '../types';

const SESSION_TTL = 7 * 24 * 60 * 60; // 7 days in seconds
const JWT_EXPIRES = '24h';

export class SessionService {
    constructor(
        private db: Database,
        private kv: KVNamespace,
        private jwtSecret: string,
        private issuer: string
    ) { }

    /**
     * Create a new session for a user
     */
    async createSession(
        user: User,
        userAgent?: string,
        ipAddress?: string
    ): Promise<{ sessionId: string; token: string }> {
        const sessionId = generateId(32);
        const now = Math.floor(Date.now() / 1000);
        const expiresAt = now + SESSION_TTL;

        // Store in D1
        await this.db.insert(sessions).values({
            id: sessionId,
            userId: user.id,
            userAgent: userAgent ?? null,
            ipAddress: ipAddress ?? null,
            expiresAt,
            createdAt: now,
        });

        // Resolve workspace for session context
        let workspaceId: string | null = null;
        try {
            const ws = new WorkspaceService(this.db);
            const personalWs = await ws.getPersonalWorkspace(user.id);
            workspaceId = personalWs?.id ?? null;
        } catch { /* workspace lookup is best-effort */ }

        // Store in KV for fast lookup (enriched auth context)
        const sessionData: Session = {
            id: sessionId,
            userId: user.id,
            tenantId: user.tenantId,
            workspaceId,
            role: user.role,
            email: user.email,
            displayName: user.displayName,
            expiresAt,
            createdAt: now,
        };
        await this.kv.put(`session:${sessionId}`, JSON.stringify(sessionData), {
            expirationTtl: SESSION_TTL,
        });

        // Generate JWT token
        const token = await this.generateToken(user, sessionId);

        return { sessionId, token };
    }

    /**
     * Generate a JWT token for a user
     */
    async generateToken(user: User, sessionId?: string): Promise<string> {
        // Resolve workspace for wid claim (consistent with oauth.ts token endpoint)
        let workspaceId: string | null = null;
        try {
            const workspaceService = new WorkspaceService(this.db);
            const personalWs = await workspaceService.getPersonalWorkspace(user.id);
            workspaceId = personalWs?.id ?? null;
        } catch { /* workspace lookup is best-effort */ }

        const claims: Record<string, unknown> = {
            sub: user.id,
            tid: user.tenantId, // Legacy, kept for compatibility
            wid: workspaceId,
            email: user.email,
            name: user.displayName ?? undefined,
            picture: user.avatarUrl ?? undefined,
            iss: this.issuer,
            aud: this.issuer,
        };

        if (sessionId) {
            claims.sid = sessionId;
        }

        return signJWT(claims, this.jwtSecret, JWT_EXPIRES);
    }

    /**
     * Validate a session from session ID (cookie-based)
     */
    async validateSession(sessionId: string): Promise<Session | null> {
        // First check KV (fast path)
        const cached = await this.kv.get(`session:${sessionId}`);
        if (cached) {
            const session = JSON.parse(cached) as Session;
            if (session.expiresAt > Math.floor(Date.now() / 1000)) {
                return session;
            }
            // Expired, clean up
            await this.destroySession(sessionId);
            return null;
        }

        // Fallback to D1 — single query with JOIN for session + user data
        const rows = await this.db
            .select({
                id: sessions.id,
                userId: sessions.userId,
                expiresAt: sessions.expiresAt,
                createdAt: sessions.createdAt,
                tenantId: users.tenantId,
            })
            .from(sessions)
            .innerJoin(users, eq(sessions.userId, users.id))
            .where(eq(sessions.id, sessionId))
            .limit(1);

        if (rows.length === 0) return null;

        const row = rows[0];
        if (row.expiresAt < Math.floor(Date.now() / 1000)) {
            await this.destroySession(sessionId);
            return null;
        }

        // Resolve workspaceId (KV cache expired, so re-resolve)
        const workspaceService = new WorkspaceService(this.db);
        const personalWs = await workspaceService.getPersonalWorkspace(row.userId);

        // Also fetch user role/email for enriched session context
        const userRow = await this.db.select().from(users).where(eq(users.id, row.userId)).limit(1);

        const session: Session = {
            id: row.id,
            userId: row.userId,
            tenantId: row.tenantId,
            workspaceId: personalWs?.id ?? undefined,
            role: userRow[0]?.role ?? undefined,
            email: userRow[0]?.email ?? undefined,
            displayName: userRow[0]?.displayName ?? undefined,
            expiresAt: row.expiresAt,
            createdAt: row.createdAt,
        };

        // Re-cache to KV for fast subsequent lookups
        const remainingTtl = row.expiresAt - Math.floor(Date.now() / 1000);
        if (remainingTtl > 0) {
            await this.kv.put(`session:${sessionId}`, JSON.stringify(session), {
                expirationTtl: remainingTtl,
            });
        }

        return session;
    }

    /**
     * Validate a JWT token
     */
    async validateToken(token: string): Promise<Record<string, unknown> | null> {
        const claims = await verifyJWT<Record<string, unknown>>(token, this.jwtSecret);
        if (!claims) return null;

        // Check if associated session is still valid
        const sid = claims.sid as string | undefined;
        if (sid) {
            const session = await this.validateSession(sid);
            if (!session) return null;
        }

        return claims;
    }

    /**
     * Destroy a session
     */
    async destroySession(sessionId: string): Promise<void> {
        await Promise.all([
            this.db.delete(sessions).where(eq(sessions.id, sessionId)),
            this.kv.delete(`session:${sessionId}`),
        ]);
    }

    /**
     * Destroy all sessions for a user
     */
    async destroyAllUserSessions(userId: string): Promise<void> {
        const userSessions = await this.db
            .select({ id: sessions.id })
            .from(sessions)
            .where(eq(sessions.userId, userId));

        await Promise.all([
            this.db.delete(sessions).where(eq(sessions.userId, userId)),
            ...userSessions.map(s => this.kv.delete(`session:${s.id}`)),
        ]);
    }
}
