import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import type { Env } from '../types';
import { createDb } from '../db/client';
import { oauthProviders, oauthClients, users, apiKeys } from '../db/schema';
import { eq, and, count } from 'drizzle-orm';
import type { Context } from 'hono';
import { generateId, encrypt, hashSecret } from '../services/crypto';
import { SessionService } from '../services/session';
import { WorkspaceService } from '../services/workspace';
import { DEFAULT_TENANT_ID } from '../middleware/domain';
import { workspaceRateLimit } from '../middleware/ratelimit';
import { parseScopes, serializeAllowedScopes } from '../utils/oauth-scopes';
import { mailApi } from './api-mail';

const api = new Hono<{ Bindings: Env }>();
const API_KEY_ALLOWED_PATH_PREFIXES = ['/api/providers', '/api/clients', '/api/mail'];

/**
 * Middleware: Require authenticated user with workspace access.
 *
 * Auth methods (tried in order):
 *   1. Authorization: Bearer sk_xxx  → API key auth (for CI/CD, scripts)
 *   2. Authorization: Bearer <jwt>   → OAuth access token auth
 *   3. session_id cookie              → Browser/dashboard auth
 *
 * After auth, resolves workspace context and verifies membership.
 */
api.use('/*', async (c, next) => {
    if (c.req.path.startsWith('/api/admin')) {
        return next();
    }

    const db = createDb(c.env.DB);
    const workspaceService = new WorkspaceService(db);

    let userId: string | null = null;
    let userRole: string = 'user';
    let workspaceId: string | null = null;
    let authMethod: 'api_key' | 'oauth_token' | 'session' = 'session';
    let tokenScopes: string[] = [];

    const sessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);

    // --- Auth Method 1/2: Bearer API Key or OAuth Access Token ---
    const authHeader = c.req.header('Authorization');
    if (authHeader?.startsWith('Bearer ')) {
        const token = authHeader.slice(7);
        if (token.startsWith('sk_')) {
            const prefix = token.slice(0, 8);

            // Hash the token and look up by prefix + hash
            const tokenHash = await hashSecret(token);
            const keyRows = await db.select().from(apiKeys)
                .where(and(eq(apiKeys.keyPrefix, prefix), eq(apiKeys.keyHash, tokenHash)))
                .limit(1);

            if (keyRows.length === 0) {
                return c.json({ error: 'Invalid API key' }, 401);
            }

            const key = keyRows[0];

            // Check expiry
            if (key.expiresAt && key.expiresAt < Math.floor(Date.now() / 1000)) {
                return c.json({ error: 'API key expired' }, 401);
            }

            // Update last used
            await db.update(apiKeys).set({ lastUsedAt: Math.floor(Date.now() / 1000) }).where(eq(apiKeys.id, key.id));

            workspaceId = key.workspaceId;
            authMethod = 'api_key';

            // Resolve the workspace owner as the acting user
            if (workspaceId) {
                const members = await workspaceService.getMembers(workspaceId);
                const owner = members.find(m => m.role === 'owner');
                if (owner) {
                    userId = owner.userId;
                    const ownerRows = await db.select().from(users).where(eq(users.id, owner.userId)).limit(1);
                    if (ownerRows.length > 0) userRole = ownerRows[0].role ?? 'user';
                }
            }

            if (!userId) {
                return c.json({ error: 'API key not associated with a valid workspace' }, 401);
            }
        } else {
            const claims = await sessionService.validateToken(token);
            if (!claims || typeof claims.sub !== 'string') {
                return c.json({ error: 'Invalid OAuth token' }, 401);
            }

            const userRows = await db.select().from(users).where(eq(users.id, claims.sub)).limit(1);
            if (userRows.length === 0) {
                return c.json({ error: 'Invalid OAuth token' }, 401);
            }

            userId = userRows[0].id;
            userRole = userRows[0].role ?? 'user';
            authMethod = 'oauth_token';
            tokenScopes = parseScopes(typeof claims.scope === 'string' ? claims.scope : '');

            const requestedWorkspaceId = c.req.query('workspace_id');
            if (requestedWorkspaceId) {
                const ws = await workspaceService.findById(requestedWorkspaceId);
                if (!ws) {
                    return c.json({ error: 'Workspace not found' }, 404);
                }
                workspaceId = requestedWorkspaceId;
            } else if (typeof claims.wid === 'string' && claims.wid) {
                workspaceId = claims.wid;
            } else {
                const personalWorkspace = await workspaceService.getPersonalWorkspace(userId);
                workspaceId = personalWorkspace?.id ?? null;
            }
        }
    }

    // --- Auth Method 3: Session Cookie ---
    if (!userId) {
        const sessionId = getCookie(c, 'session_id');
        if (!sessionId) {
            return c.json({ error: 'Unauthorized. Use Authorization: Bearer <api_key|access_token> or session cookie.' }, 401);
        }

        const session = await sessionService.validateSession(sessionId);
        if (!session) {
            return c.json({ error: 'Unauthorized' }, 401);
        }

        const userRows = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
        if (userRows.length === 0) {
            return c.json({ error: 'Unauthorized' }, 401);
        }

        userId = userRows[0].id;
        userRole = userRows[0].role ?? 'user';

        // Resolve workspace from query param or default personal
        const requestedWorkspaceId = c.req.query('workspace_id');
        if (requestedWorkspaceId) {
            const ws = await workspaceService.findById(requestedWorkspaceId);
            if (!ws) {
                return c.json({ error: 'Workspace not found' }, 404);
            }
            workspaceId = requestedWorkspaceId;
        } else {
            const personalWorkspace = await workspaceService.getPersonalWorkspace(userId);
            workspaceId = personalWorkspace?.id ?? null;
        }
    }

    // API keys are scoped to automation-safe management endpoints only.
    // Sensitive user-identity endpoints require an interactive session.
    if (authMethod === 'api_key') {
        const path = c.req.path;
        const allowed = API_KEY_ALLOWED_PATH_PREFIXES.some(prefix => path.startsWith(prefix));
        if (!allowed) {
            return c.json({ error: 'Forbidden for API key: endpoint requires user session' }, 403);
        }
    }

    // Authorization: super_admin can access any workspace.
    // Mail business APIs allow any active workspace member; settings still gate at the route layer.
    // Other APIs keep the stricter owner/admin requirement.
    if (userRole !== 'super_admin' && workspaceId && authMethod !== 'api_key') {
        const allowedRoles = c.req.path.startsWith('/api/mail')
            ? ['owner', 'admin', 'member']
            : ['owner', 'admin'];
        const hasAccess = await workspaceService.hasRole(userId!, workspaceId, allowedRoles);
        if (!hasAccess) {
            return c.json({ error: 'Forbidden: insufficient workspace role' }, 403);
        }
    }

    c.set('user' as never, { id: userId, role: userRole });
    c.set('tenantId' as never, DEFAULT_TENANT_ID);
    c.set('workspaceId' as never, workspaceId);
    c.set('authMethod' as never, authMethod);
    c.set('tokenScopes' as never, tokenScopes);
    await next();
});

// Workspace-level burst control after workspaceId has been resolved by auth middleware.
api.use('/*', workspaceRateLimit());

api.route('/mail', mailApi);

// ============================================
// Pagination Helper
// ============================================

function parsePagination(c: Context): { page: number; limit: number; offset: number } {
    const page = Math.max(1, parseInt(c.req.query('page') ?? '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(c.req.query('limit') ?? '50', 10) || 50));
    return { page, limit, offset: (page - 1) * limit };
}

// ============================================
// OAuth Provider Management
// ============================================


const createProviderSchema = z.object({
    type: z.enum(['github', 'google', 'microsoft', 'oidc']),
    name: z.string().min(1),
    clientId: z.string().min(1),
    clientSecret: z.string().min(1),
    authorizationUrl: z.string().url().optional(),
    tokenUrl: z.string().url().optional(),
    userinfoUrl: z.string().url().optional(),
    scopes: z.array(z.string()).optional(),
});

api.get('/providers', async (c) => {
    const workspaceId = c.get('workspaceId' as never) as string | null;
    const db = createDb(c.env.DB);
    const { page, limit, offset } = parsePagination(c);
    const condition = workspaceId ? eq(oauthProviders.workspaceId, workspaceId) : eq(oauthProviders.tenantId, DEFAULT_TENANT_ID);

    const [rows, [{ total }]] = await Promise.all([
        db.select({
            id: oauthProviders.id,
            type: oauthProviders.type,
            name: oauthProviders.name,
            clientId: oauthProviders.clientId,
            enabled: oauthProviders.enabled,
            createdAt: oauthProviders.createdAt,
        }).from(oauthProviders).where(condition).limit(limit).offset(offset),
        db.select({ total: count() }).from(oauthProviders).where(condition),
    ]);

    return c.json({ data: rows, pagination: { page, limit, total } });
});

api.post('/providers', zValidator('json', createProviderSchema), async (c) => {
    const workspaceId = c.get('workspaceId' as never) as string | null;
    const data = c.req.valid('json');
    const db = createDb(c.env.DB);
    const now = Math.floor(Date.now() / 1000);

    // Quota check: oauth_clients covers providers too
    if (workspaceId) {
        const workspaceService = new WorkspaceService(db);
        const quota = await workspaceService.checkQuota(workspaceId, 'oauth_clients');
        if (!quota.allowed) {
            return c.json({
                error: 'Quota exceeded',
                resource: 'oauth_clients',
                used: quota.used,
                limit: quota.limit,
                message: 'Upgrade your plan to create more providers',
            }, 403);
        }
    }

    // Encrypt client secret
    const clientSecretEncrypted = await encrypt(data.clientSecret, c.env.ENCRYPTION_KEY);

    const id = generateId();
    await db.insert(oauthProviders).values({
        id,
        tenantId: DEFAULT_TENANT_ID,
        workspaceId,
        type: data.type,
        name: data.name,
        clientId: data.clientId,
        clientSecretEncrypted,
        authorizationUrl: data.authorizationUrl ?? null,
        tokenUrl: data.tokenUrl ?? null,
        userinfoUrl: data.userinfoUrl ?? null,
        scopes: data.scopes ? JSON.stringify(data.scopes) : null,
        enabled: 1,
        createdAt: now,
        updatedAt: now,
    });

    // Increment quota
    if (workspaceId) {
        const workspaceService = new WorkspaceService(db);
        await workspaceService.incrementQuota(workspaceId, 'oauth_clients');
    }

    return c.json({ id, type: data.type, name: data.name });
});

api.delete('/providers/:id', async (c) => {
    const workspaceId = c.get('workspaceId' as never) as string | null;
    const providerId = c.req.param('id');
    const db = createDb(c.env.DB);

    const condition = workspaceId
        ? and(eq(oauthProviders.id, providerId), eq(oauthProviders.workspaceId, workspaceId))
        : eq(oauthProviders.id, providerId);
    await db.delete(oauthProviders).where(condition);

    return c.json({ success: true });
});

// ============================================
// OAuth Client Management
// ============================================

const createClientSchema = z.object({
    name: z.string().min(1),
    redirectUris: z.array(z.string().url()),
    allowedScopes: z.array(z.string()).optional(),
    // B4: Allow API consumers to specify client type
    tokenEndpointAuthMethod: z.enum(['client_secret_post', 'client_secret_basic', 'none']).optional().default('client_secret_post'),
});

api.get('/clients', async (c) => {
    const workspaceId = c.get('workspaceId' as never) as string | null;
    const db = createDb(c.env.DB);
    const { page, limit, offset } = parsePagination(c);
    const condition = workspaceId ? eq(oauthClients.workspaceId, workspaceId) : eq(oauthClients.tenantId, DEFAULT_TENANT_ID);

    const [rows, [{ total }]] = await Promise.all([
        db.select({
            id: oauthClients.id,
            name: oauthClients.name,
            redirectUris: oauthClients.redirectUris,
            allowedScopes: oauthClients.allowedScopes,
            tokenEndpointAuthMethod: oauthClients.tokenEndpointAuthMethod,
            createdAt: oauthClients.createdAt,
        }).from(oauthClients).where(condition).limit(limit).offset(offset),
        db.select({ total: count() }).from(oauthClients).where(condition),
    ]);

    return c.json({
        data: rows.map((r) => ({
            ...r,
            redirectUris: JSON.parse(r.redirectUris),
            allowedScopes: parseScopes(r.allowedScopes),
        })),
        pagination: { page, limit, total },
    });
});

api.post('/clients', zValidator('json', createClientSchema), async (c) => {
    const workspaceId = c.get('workspaceId' as never) as string | null;
    const data = c.req.valid('json');
    const db = createDb(c.env.DB);
    const now = Math.floor(Date.now() / 1000);

    // Quota check: oauth_clients
    if (workspaceId) {
        const workspaceService = new WorkspaceService(db);
        const quota = await workspaceService.checkQuota(workspaceId, 'oauth_clients');
        if (!quota.allowed) {
            return c.json({
                error: 'Quota exceeded',
                resource: 'oauth_clients',
                used: quota.used,
                limit: quota.limit,
                message: 'Upgrade your plan to create more OAuth clients',
            }, 403);
        }
    }

    const id = generateId();
    const isPublic = data.tokenEndpointAuthMethod === 'none';

    // B4: Public clients don't get a secret
    const clientSecret = isPublic ? null : generateId(32);
    const clientSecretHash = clientSecret ? await hashSecret(clientSecret) : 'public_no_secret';

    await db.insert(oauthClients).values({
        id,
        tenantId: DEFAULT_TENANT_ID,
        workspaceId,
        name: data.name,
        clientSecretHash,
        redirectUris: JSON.stringify(data.redirectUris),
        allowedScopes: serializeAllowedScopes((data.allowedScopes ?? ['openid', 'profile', 'email']).join(' ')),
        isFirstParty: 0,
        tokenEndpointAuthMethod: data.tokenEndpointAuthMethod, // B4: Write auth method
        createdAt: now,
        updatedAt: now,
    });

    // Increment quota
    if (workspaceId) {
        const workspaceService = new WorkspaceService(db);
        await workspaceService.incrementQuota(workspaceId, 'oauth_clients');
    }

    // Return secret only once (public clients don't have one)
    const response: Record<string, unknown> = {
        id,
        name: data.name,
        tokenEndpointAuthMethod: data.tokenEndpointAuthMethod,
        redirectUris: data.redirectUris,
    };
    if (clientSecret) {
        response.clientSecret = clientSecret; // Only shown once!
    }
    return c.json(response);
});

api.delete('/clients/:id', async (c) => {
    const workspaceId = c.get('workspaceId' as never) as string | null;
    const clientId = c.req.param('id');
    const db = createDb(c.env.DB);

    const condition = workspaceId
        ? and(eq(oauthClients.id, clientId), eq(oauthClients.workspaceId, workspaceId))
        : eq(oauthClients.id, clientId);
    await db.delete(oauthClients).where(condition);

    return c.json({ success: true });
});

// ============================================
// User Management
// ============================================

api.get('/users', async (c) => {
    const user = c.get('user' as never) as { id: string; role: string } | undefined;
    if (!user || user.role !== 'super_admin') {
        return c.json({ error: 'Super admin required' }, 403);
    }

    const db = createDb(c.env.DB);
    const { page, limit, offset } = parsePagination(c);
    const condition = eq(users.tenantId, DEFAULT_TENANT_ID);

    const [rows, [{ total }]] = await Promise.all([
        db.select({
            id: users.id,
            email: users.email,
            displayName: users.displayName,
            avatarUrl: users.avatarUrl,
            role: users.role,
            createdAt: users.createdAt,
        }).from(users).where(condition).limit(limit).offset(offset),
        db.select({ total: count() }).from(users).where(condition),
    ]);

    return c.json({ data: rows, pagination: { page, limit, total } });
});

export { api };
