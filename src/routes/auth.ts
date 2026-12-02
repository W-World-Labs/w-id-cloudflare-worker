import { Hono } from 'hono';
import type { Context } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { Env } from '../types';
import { createDb } from '../db/client';
import { oauthIdentities, oauthProviders, users } from '../db/schema';
import { DEFAULT_TENANT_ID } from '../middleware/domain';
import { WorkspaceService } from '../services/workspace';
import { eq } from 'drizzle-orm';
import { getProvider } from '../providers';
import { themeScript, escapeHtml } from './admin/shared';
import { generateState, generateCodeVerifier, generateCodeChallenge, decrypt, encrypt, generateId } from '../services/crypto';
import { SessionService } from '../services/session';
import { UserService } from '../services/user';
import { sanitizeRedirectUrl } from '../utils/security';

const auth = new Hono<{ Bindings: Env }>();

// State TTL: 10 minutes
const STATE_TTL = 10 * 60;

/**
 * Handle platform-level OAuth callback (for GitHub, ORCID, etc.)
 */
async function handlePlatformOAuthCallback(c: Context<{ Bindings: Env }>, providerType: string, code: string, state: string) {
    try {
        // Get state data from KV — state is mandatory for CSRF protection
        const stateData = await c.env.SESSIONS.get(`oauth_state:${state}`);
        if (!stateData) {
            return c.json({ error: 'invalid_state', details: 'OAuth state expired or already used. Please try again.' }, 400);
        }
        const parsed = JSON.parse(stateData);
        const redirectAfter = parsed.redirectAfter || '/';
        const linkUserId: string | null = parsed.linkUserId || null;
        await c.env.SESSIONS.delete(`oauth_state:${state}`);

        const provider = getProvider(providerType);
        if (!provider) {
            return c.json({ error: `${providerType} provider not available` }, 500);
        }

        // Get credentials based on provider type
        let clientId: string;
        let clientSecret: string;

        switch (providerType) {
            case 'github':
                clientId = c.env.GITHUB_CLIENT_ID;
                clientSecret = c.env.GITHUB_CLIENT_SECRET;
                break;
            case 'orcid':
                clientId = c.env.ORCID_CLIENT_ID;
                clientSecret = c.env.ORCID_CLIENT_SECRET;
                break;
            default:
                return c.json({ error: `Unsupported provider: ${providerType}` }, 400);
        }

        const config = {
            clientId,
            clientSecret,
            redirectUri: `${c.env.BASE_URL}/auth/${providerType}/callback`,
        };

        // Exchange code for tokens
        const tokens = await provider.exchangeCode(config, code);
        const profile = await provider.getUserProfile(tokens.accessToken);

        const db = createDb(c.env.DB);
        const now = Math.floor(Date.now() / 1000);

        // Check if user already exists
        // Check if we're linking to an existing user
        if (linkUserId) {
            const linkingSessionId = getCookie(c, 'session_id');
            if (!linkingSessionId) {
                return c.html(`
                    <html><head>${themeScript}<style>:root,[data-theme="dark"]{--bg:var(--bg-primary,#000);--t:var(--text-primary,#ececf1);--d:var(--danger-color,#ef4146);--p:var(--purple-accent,#7c3aed)}[data-theme="light"]{--bg:#fff;--t:#1a1a1a;--d:#dc2626;--p:#7c3aed}body{background:var(--bg);color:var(--t);display:flex;align-items:center;justify-content:center;min-height:100vh;font-family:sans-serif;margin:0}</style></head><body><div style="text-align:center;"><h1 style="color:var(--danger-color);">❌ Session Required</h1><p>Please sign in again before linking an external account.</p><a href="/profile" style="color:var(--purple-accent);">← Back to Profile</a></div></body></html>
                `, 403);
            }
            const linkingSessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);
            const linkingSession = await linkingSessionService.validateSession(linkingSessionId);
            if (!linkingSession || linkingSession.userId !== linkUserId) {
                return c.html(`
                    <html><head>${themeScript}<style>:root,[data-theme="dark"]{--bg:var(--bg-primary,#000);--t:var(--text-primary,#ececf1);--d:var(--danger-color,#ef4146);--p:var(--purple-accent,#7c3aed)}[data-theme="light"]{--bg:#fff;--t:#1a1a1a;--d:#dc2626;--p:#7c3aed}body{background:var(--bg);color:var(--t);display:flex;align-items:center;justify-content:center;min-height:100vh;font-family:sans-serif;margin:0}</style></head><body><div style="text-align:center;"><h1 style="color:var(--danger-color);">❌ Session Mismatch</h1><p>The active session no longer matches the account that started this linking flow.</p><a href="/profile" style="color:var(--purple-accent);">← Back to Profile</a></div></body></html>
                `, 403);
            }

            // Link mode: add this provider to existing user

            // Check if this provider identity is already linked to someone
            const existingIdentity = await db.select().from(oauthIdentities)
                .where(eq(oauthIdentities.providerUserId, profile.id))
                .limit(1);

            if (existingIdentity.length > 0) {
                // Already linked to someone (maybe same user, maybe different)
                if (existingIdentity[0].userId !== linkUserId) {
                    return c.html(`
                        <html><head>${themeScript}<style>:root,[data-theme="dark"]{--bg:var(--bg-primary,#000);--t:var(--text-primary,#ececf1);--d:var(--danger-color,#ef4146);--p:var(--purple-accent,#7c3aed)}[data-theme="light"]{--bg:#fff;--t:#1a1a1a;--d:#dc2626;--p:#7c3aed}body{background:var(--bg);color:var(--t);display:flex;align-items:center;justify-content:center;min-height:100vh;font-family:sans-serif;margin:0}</style></head><body style="background:var(--bg);color:var(--t);display:flex;align-items:center;justify-content:center;min-height:100vh;font-family:sans-serif;">
                        <div style="text-align:center;">
                            <h1 style="color:var(--danger-color);">❌ Account Already Linked</h1>
                            <p>This ${providerType} account is already linked to a different user.</p>
                            <a href="/profile" style="color:var(--purple-accent);">← Back to Profile</a>
                        </div>
                        </body></html>
                    `);
                }
                // Already linked to this user, just redirect
                return c.redirect(sanitizeRedirectUrl(redirectAfter, c.env.BASE_URL));
            }

            // Create the identity link (encrypt tokens at rest)
            const encAccessToken = await encrypt(tokens.accessToken, c.env.ENCRYPTION_KEY);
            const encRefreshToken = tokens.refreshToken ? await encrypt(tokens.refreshToken, c.env.ENCRYPTION_KEY) : null;
            await db.insert(oauthIdentities).values({
                id: generateId(),
                userId: linkUserId,
                providerId: providerType,
                providerUserId: profile.id,
                accessToken: encAccessToken,
                refreshToken: encRefreshToken,
                tokenExpiresAt: tokens.expiresIn ? Math.floor(Date.now() / 1000) + tokens.expiresIn : null,
                rawProfile: JSON.stringify(profile.raw ?? {}),
                createdAt: now,
                updatedAt: now,
            });

            return c.redirect(sanitizeRedirectUrl(redirectAfter, c.env.BASE_URL));
        }

        // Normal login flow
        // First: try finding user by provider identity (handles ORCID placeholder domain changes)
        const existingIdentityByProvider = await db.select().from(oauthIdentities)
            .where(eq(oauthIdentities.providerUserId, profile.id))
            .all();
        const matchingIdentity = existingIdentityByProvider.find(i => i.providerId === providerType);

        let existingUser: (typeof users.$inferSelect)[] = [];
        if (matchingIdentity) {
            // Found existing identity — load the linked user
            existingUser = await db.select().from(users)
                .where(eq(users.id, matchingIdentity.userId))
                .limit(1);
        }

        // Fallback: try finding by email (for GitHub and other providers with real emails)
        if (existingUser.length === 0) {
            existingUser = await db.select().from(users)
                .where(eq(users.email, profile.email))
                .limit(1);
        }

        let userId: string;
        let tenantId: string;
        let isNewUser = false;

        if (existingUser.length > 0) {
            // Existing user - update username if missing
            userId = existingUser[0].id;
            tenantId = existingUser[0].tenantId;

            // Update username if not set (for users created before this feature)
            // Only set username from GitHub login — ORCID IDs should not go here
            if (!existingUser[0].username && profile.id && providerType === 'github') {
                await db.update(users)
                    .set({ username: profile.id, updatedAt: now })
                    .where(eq(users.id, userId));
            }

            // Ensure oauthIdentities record exists for this provider
            const existingIdentity = await db.select().from(oauthIdentities)
                .where(eq(oauthIdentities.userId, userId))
                .all();
            const hasIdentity = existingIdentity.some(i => i.providerId === providerType);
            if (!hasIdentity) {
                const encAT = await encrypt(tokens.accessToken, c.env.ENCRYPTION_KEY);
                const encRT = tokens.refreshToken ? await encrypt(tokens.refreshToken, c.env.ENCRYPTION_KEY) : null;
                await db.insert(oauthIdentities).values({
                    id: generateId(),
                    userId,
                    providerId: providerType,
                    providerUserId: profile.id,
                    accessToken: encAT,
                    refreshToken: encRT,
                    tokenExpiresAt: tokens.expiresIn ? Math.floor(Date.now() / 1000) + tokens.expiresIn : null,
                    rawProfile: JSON.stringify(profile.raw ?? {}),
                    createdAt: now,
                    updatedAt: now,
                });
            } else {
                // Update existing identity with fresh tokens and profile
                const identity = existingIdentity.find(i => i.providerId === providerType)!;
                const updEncAT = await encrypt(tokens.accessToken, c.env.ENCRYPTION_KEY);
                const updEncRT = tokens.refreshToken ? await encrypt(tokens.refreshToken, c.env.ENCRYPTION_KEY) : null;
                await db.update(oauthIdentities)
                    .set({
                        accessToken: updEncAT,
                        refreshToken: updEncRT,
                        tokenExpiresAt: tokens.expiresIn ? Math.floor(Date.now() / 1000) + tokens.expiresIn : null,
                        rawProfile: JSON.stringify(profile.raw ?? {}),
                        updatedAt: now,
                    })
                    .where(eq(oauthIdentities.id, identity.id));
            }
        } else {
            // ORCID doesn't provide real email - show email collection form
            if (providerType === 'orcid') {
                // Store ORCID profile in KV for later completion
                const pendingId = generateId();
                await c.env.SESSIONS.put(`pending_orcid:${pendingId}`, JSON.stringify({
                    profile,
                    tokens,
                    redirectAfter,
                    linkUserId, // Include link user ID for account linking
                }), { expirationTtl: 600 }); // 10 minutes

                const isLinking = !!linkUserId;
                const title = isLinking ? '🔗 Link ORCID Account' : '🔬 Complete Registration';
                const description = isLinking
                    ? 'Link your ORCID to your existing account. Optionally add an email for your ORCID profile.'
                    : "ORCID doesn't share your email. Please enter it to complete registration.";
                const buttonText = isLinking ? 'Link Account' : 'Complete Registration';
                const cancelLink = isLinking ? '/profile' : '/login';
                const cancelText = isLinking ? '← Back to Profile' : 'Cancel and use different login';

                return c.html(`
                    <!DOCTYPE html>
                    <html><head>
                    <meta charset="UTF-8">
                    <meta name="viewport" content="width=device-width, initial-scale=1.0">
                    <title>${title} - W-ID</title>
                    ${themeScript}
                    <style>
                        body { background:var(--bg-primary);color:var(--text-primary);display:flex;align-items:center;justify-content:center;min-height:100vh;font-family:sans-serif;margin:0; }
                        .card { background:var(--bg-tertiary);border:1px solid var(--border-color);border-radius:16px;padding:2rem;max-width:400px;width:90%; }
                        h1 { color:var(--purple-accent);margin-bottom:0.5rem;font-size:1.5rem; }
                        p { color:var(--text-secondary);margin-bottom:1.5rem;font-size:0.9rem; }
                        .orcid-info { background:var(--bg-primary);padding:1rem;border-radius:8px;margin-bottom:1.5rem; }
                        .orcid-id { color:var(--purple-accent);font-family:monospace; }
                        label { display:block;color:var(--text-secondary);margin-bottom:0.5rem;font-size:0.85rem; }
                        input[type="email"] { width:100%;padding:0.75rem;background:var(--bg-primary);border:1px solid var(--border-color);border-radius:8px;color:var(--text-primary);font-size:1rem;box-sizing:border-box; }
                        input:focus { outline:none;border-color:var(--purple-accent); }
                        button { width:100%;padding:0.75rem;background:var(--purple-accent);color:white;border:none;border-radius:8px;font-size:1rem;cursor:pointer;margin-top:1rem; }
                        button:hover { background:#6d28d9; }
                        .alt { text-align:center;margin-top:1rem; }
                        .alt a { color:var(--text-secondary);font-size:0.85rem; }
                        .link-badge { background:rgba(34,197,94,0.2);color:var(--success-color);padding:0.5rem 1rem;border-radius:8px;text-align:center;margin-bottom:1rem; }
                    </style>
                    </head><body>
                    <div class="card">
                        <h1>${title}</h1>
                        ${isLinking ? '<div class="link-badge">✓ Linking to your existing account</div>' : ''}
                        <p>${description}</p>
                        <div class="orcid-info">
                            <div style="color:var(--text-secondary);font-size:0.85rem;">ORCID iD</div>
                            <div class="orcid-id">${escapeHtml(profile.id)}</div>
                            ${profile.name ? `<div style="margin-top:0.5rem;color:var(--text-primary);">${escapeHtml(profile.name)}</div>` : ''}
                        </div>
                        <form action="/auth/orcid/complete" method="POST">
                            <input type="hidden" name="pending_id" value="${pendingId}">
                            ${!isLinking ? `
                                <label for="email">Email Address (optional)</label>
                                <input type="email" id="email" name="email" placeholder="your@email.com (or skip)">
                            ` : ''}
                            <button type="submit">${buttonText}</button>
                        </form>
                        <div class="alt">
                            <a href="${cancelLink}">${cancelText}</a>
                        </div>
                    </div>
                    </body></html>
                `);
            }

            // New user - use platform default tenant + create personal workspace
            isNewUser = true;
            tenantId = DEFAULT_TENANT_ID;
            userId = generateId();

            await db.insert(users).values({
                id: userId,
                tenantId,
                email: profile.email,
                emailVerified: 1,
                displayName: profile.name ?? null,
                avatarUrl: profile.avatar ?? null,
                username: providerType === 'github' ? profile.id : null,
                uid: `user-${userId.slice(0, 8)}`,
                role: 'user',
                createdAt: now,
                updatedAt: now,
            });

            // Create oauthIdentities record for the new user (encrypt tokens at rest)
            const newEncAT = await encrypt(tokens.accessToken, c.env.ENCRYPTION_KEY);
            const newEncRT = tokens.refreshToken ? await encrypt(tokens.refreshToken, c.env.ENCRYPTION_KEY) : null;
            await db.insert(oauthIdentities).values({
                id: generateId(),
                userId,
                providerId: providerType,
                providerUserId: profile.id,
                accessToken: newEncAT,
                refreshToken: newEncRT,
                tokenExpiresAt: tokens.expiresIn ? Math.floor(Date.now() / 1000) + tokens.expiresIn : null,
                rawProfile: JSON.stringify(profile.raw ?? {}),
                createdAt: now,
                updatedAt: now,
            });

            // Create personal workspace (primary isolation unit)
            const workspaceService = new WorkspaceService(db);
            await workspaceService.createPersonalWorkspace(userId, profile.id);
        }

        // Create session
        const sessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);
        const user = {
            id: userId,
            tenantId,
            email: profile.email,
            emailVerified: true,
            displayName: profile.name ?? null,
            avatarUrl: profile.avatar ?? null,
            username: providerType === 'github' ? profile.id : (existingUser.length > 0 ? existingUser[0].username : null),
            uid: existingUser.length > 0 ? existingUser[0].uid : `user-${userId.slice(0, 8)}`,
            role: (existingUser.length > 0 ? existingUser[0].role : 'user') as 'user',
            tier: (existingUser.length > 0 ? existingUser[0].tier : 'free') as 'free',
            createdAt: now,
            updatedAt: now,
        };

        const { sessionId, token } = await sessionService.createSession(
            user,
            c.req.header('User-Agent'),
            c.req.header('CF-Connecting-IP')
        );

        // Check for super admin bootstrap (GitHub user matching SUPER_ADMIN_GITHUB env)
        if (providerType === 'github' && profile.raw && (profile.raw as Record<string, unknown>).login === c.env.SUPER_ADMIN_GITHUB) {
            const userService = new UserService(db);
            await userService.setSuperAdmin(userId);
        }

        // Clear register state cookie and set session cookies
        deleteCookie(c, 'register_state');
        setCookie(c, 'session_id', sessionId, {
            httpOnly: true,
            secure: true,
            sameSite: 'Lax',
            path: '/',
            maxAge: 7 * 24 * 60 * 60,
        });
        setCookie(c, 'token', token, {
            httpOnly: true,
            secure: true,
            sameSite: 'Lax',
            path: '/',
            maxAge: 24 * 60 * 60,
        });

        // Redirect to original page or onboarding for new users
        if (isNewUser) {
            return c.redirect('/register/onboarding');
        }
        return c.redirect(sanitizeRedirectUrl(redirectAfter, c.env.BASE_URL));
    } catch (error) {
        console.error(`${providerType} OAuth callback error:`, error);
        return c.json({
            error: 'Authentication failed',
            details: 'An unexpected error occurred. Please try again.'
        }, 500);
    }
}

/**
 * POST /auth/orcid/complete
 * Complete ORCID registration with optional email
 */
auth.post('/orcid/complete', async (c) => {
    const body = await c.req.parseBody();
    const pendingId = body.pending_id as string;
    const email = body.email as string | undefined;

    if (!pendingId) {
        return c.redirect('/login?error=invalid_request');
    }

    // Get pending ORCID data
    const pendingData = await c.env.SESSIONS.get(`pending_orcid:${pendingId}`);
    if (!pendingData) {
        return c.redirect('/login?error=expired');
    }
    await c.env.SESSIONS.delete(`pending_orcid:${pendingId}`);

    const { profile, tokens, redirectAfter, linkUserId } = JSON.parse(pendingData);

    const db = createDb(c.env.DB);
    const now = Math.floor(Date.now() / 1000);

    // If we're linking to an existing user
    if (linkUserId) {
        // Security: verify that the current session user matches linkUserId
        const sessionId = getCookie(c, 'session_id');
        if (sessionId) {
            const sessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);
            const session = await sessionService.validateSession(sessionId);
            if (!session || session.userId !== linkUserId) {
                return c.redirect('/login?error=session_mismatch');
            }
        } else {
            return c.redirect('/login?error=session_required');
        }

        // Create the identity link (encrypt tokens at rest)
        const encLinkAT = await encrypt(tokens.accessToken, c.env.ENCRYPTION_KEY);
        const encLinkRT = tokens.refreshToken ? await encrypt(tokens.refreshToken, c.env.ENCRYPTION_KEY) : null;
        await db.insert(oauthIdentities).values({
            id: generateId(),
            userId: linkUserId,
            providerId: 'orcid',
            providerUserId: profile.id,
            accessToken: encLinkAT,
            refreshToken: encLinkRT,
            tokenExpiresAt: tokens.expiresIn ? now + tokens.expiresIn : null,
            rawProfile: JSON.stringify(profile.raw ?? {}),
            createdAt: now,
            updatedAt: now,
        });

        return c.redirect(sanitizeRedirectUrl(redirectAfter, c.env.BASE_URL) || '/profile');
    }

    // Use provided email or fallback to non-routable placeholder
    const finalEmail = email?.trim() || `${profile.id}@noemail.ssoauth.internal`;

    // Check if email already exists
    const existingUser = await db.select().from(users).where(eq(users.email, finalEmail)).limit(1);

    let userId: string;
    let tenantId: string;

    if (existingUser.length > 0) {
        // Security: if user-provided email matches existing account,
        // do NOT auto-link — require the user to log in first and link from profile.
        if (email?.trim()) {
            return c.redirect('/login?error=email_exists&hint=orcid');
        }
        // Placeholder email match = same ORCID user returning, safe to link
        userId = existingUser[0].id;
        tenantId = existingUser[0].tenantId;
    } else {
        // Create new user with platform default tenant + personal workspace
        tenantId = DEFAULT_TENANT_ID;
        userId = generateId();

        await db.insert(users).values({
            id: userId,
            tenantId,
            email: finalEmail,
            emailVerified: 0, // Always unverified — placeholder or real email
            displayName: profile.name ?? null,
            avatarUrl: profile.avatar ?? null,
            username: null,
            uid: `user-${userId.slice(0, 8)}`,
            role: 'user',
            createdAt: now,
            updatedAt: now,
        });

        // Create personal workspace (primary isolation unit)
        const workspaceService = new WorkspaceService(db);
        await workspaceService.createPersonalWorkspace(userId, profile.id);
    }

    // Ensure oauthIdentities record exists for ORCID
    const existingIdentity = await db.select().from(oauthIdentities)
        .where(eq(oauthIdentities.userId, userId))
        .all();
    const hasOrcidIdentity = existingIdentity.some(i => i.providerId === 'orcid');
    if (!hasOrcidIdentity) {
        const orcidEncAT = await encrypt(tokens.accessToken, c.env.ENCRYPTION_KEY);
        const orcidEncRT = tokens.refreshToken ? await encrypt(tokens.refreshToken, c.env.ENCRYPTION_KEY) : null;
        await db.insert(oauthIdentities).values({
            id: generateId(),
            userId,
            providerId: 'orcid',
            providerUserId: profile.id,
            accessToken: orcidEncAT,
            refreshToken: orcidEncRT,
            tokenExpiresAt: tokens.expiresIn ? now + tokens.expiresIn : null,
            rawProfile: JSON.stringify(profile.raw ?? {}),
            createdAt: now,
            updatedAt: now,
        });
    } else {
        // Update existing identity with fresh tokens and profile
        const identity = existingIdentity.find(i => i.providerId === 'orcid')!;
        const updOrcidAT = await encrypt(tokens.accessToken, c.env.ENCRYPTION_KEY);
        const updOrcidRT = tokens.refreshToken ? await encrypt(tokens.refreshToken, c.env.ENCRYPTION_KEY) : null;
        await db.update(oauthIdentities)
            .set({
                accessToken: updOrcidAT,
                refreshToken: updOrcidRT,
                tokenExpiresAt: tokens.expiresIn ? now + tokens.expiresIn : null,
                rawProfile: JSON.stringify(profile.raw ?? {}),
                updatedAt: now,
            })
            .where(eq(oauthIdentities.id, identity.id));
    }

    // Create session
    const sessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);
    const user = {
        id: userId,
        tenantId,
        email: finalEmail,
        emailVerified: true,
        displayName: profile.name ?? null,
        avatarUrl: profile.avatar ?? null,
        username: null,
        uid: existingUser.length > 0 ? existingUser[0].uid : `user-${userId.slice(0, 8)}`,
        role: (existingUser.length > 0 ? existingUser[0].role : 'user') as 'user',
        tier: (existingUser.length > 0 ? existingUser[0].tier : 'free') as 'free',
        createdAt: now,
        updatedAt: now,
    };

    const { sessionId, token } = await sessionService.createSession(
        user,
        c.req.header('User-Agent'),
        c.req.header('CF-Connecting-IP')
    );

    setCookie(c, 'session_id', sessionId, {
        httpOnly: true,
        secure: true,
        sameSite: 'Lax',
        path: '/',
        maxAge: 7 * 24 * 60 * 60,
    });
    setCookie(c, 'token', token, {
        httpOnly: true,
        secure: true,
        sameSite: 'Lax',
        path: '/',
        maxAge: 24 * 60 * 60,
    });

    return c.redirect(sanitizeRedirectUrl(redirectAfter, c.env.BASE_URL));
});

/**
 * GET /auth/:provider/login
 * Initiate OAuth flow - uses env secrets directly (single-tenant mode)
 */
auth.get('/:provider/login', async (c) => {
    const providerType = c.req.param('provider');
    const redirectAfter = c.req.query('redirect') ?? '/';
    const isLinking = c.req.query('link') === 'true';

    // If linking, get current user from session
    let linkUserId: string | null = null;
    if (isLinking) {
        const sessionId = getCookie(c, 'session_id');
        if (!sessionId) {
            return c.html(`
                <html><head>${themeScript}<style>:root,[data-theme="dark"]{--bg:var(--bg-primary,#000);--t:var(--text-primary,#ececf1);--d:var(--danger-color,#ef4146);--p:var(--purple-accent,#7c3aed)}[data-theme="light"]{--bg:#fff;--t:#1a1a1a;--d:#dc2626;--p:#7c3aed}body{background:var(--bg);color:var(--t);display:flex;align-items:center;justify-content:center;min-height:100vh;font-family:sans-serif;margin:0}</style></head><body><div style="text-align:center;"><h1 style="color:var(--danger-color);">❌ Session Required</h1><p>Please sign in again before linking an external account.</p><a href="/login" style="color:var(--purple-accent);">← Back to Login</a></div></body></html>
            `, 403);
        }

        const db = createDb(c.env.DB);
        const sessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);
        const session = await sessionService.validateSession(sessionId);
        if (!session) {
            return c.html(`
                <html><head>${themeScript}<style>:root,[data-theme="dark"]{--bg:var(--bg-primary,#000);--t:var(--text-primary,#ececf1);--d:var(--danger-color,#ef4146);--p:var(--purple-accent,#7c3aed)}[data-theme="light"]{--bg:#fff;--t:#1a1a1a;--d:#dc2626;--p:#7c3aed}body{background:var(--bg);color:var(--t);display:flex;align-items:center;justify-content:center;min-height:100vh;font-family:sans-serif;margin:0}</style></head><body><div style="text-align:center;"><h1 style="color:var(--danger-color);">❌ Session Required</h1><p>Please sign in again before linking an external account.</p><a href="/login" style="color:var(--purple-accent);">← Back to Login</a></div></body></html>
            `, 403);
        }
        linkUserId = session.userId;
    }

    // Get provider implementation
    const provider = getProvider(providerType);
    if (!provider) {
        return c.json({ error: `Provider ${providerType} not supported` }, 400);
    }

    // Get credentials from env secrets based on provider type
    let clientId: string;
    let clientSecret: string;

    switch (providerType) {
        case 'github':
            clientId = c.env.GITHUB_CLIENT_ID;
            clientSecret = c.env.GITHUB_CLIENT_SECRET;
            break;
        case 'orcid':
            clientId = c.env.ORCID_CLIENT_ID;
            clientSecret = c.env.ORCID_CLIENT_SECRET;
            break;
        default:
            return c.json({ error: `Unsupported provider: ${providerType}` }, 400);
    }

    if (!clientId || !clientSecret) {
        return c.json({ error: `Provider ${providerType} not configured in secrets` }, 500);
    }

    // Generate state and PKCE
    const state = generateState();
    const codeVerifier = generateCodeVerifier();
    const codeChallenge = await generateCodeChallenge(codeVerifier);

    // Store state in KV (include linkUserId if linking)
    const stateData = JSON.stringify({
        provider: providerType,
        codeVerifier,
        redirectAfter,
        linkUserId, // null if normal login, userId if linking
    });
    await c.env.SESSIONS.put(`oauth_state:${state}`, stateData, { expirationTtl: STATE_TTL });

    // Build authorization URL
    const redirectUri = `${c.env.BASE_URL}/auth/${providerType}/callback`;
    const config = { clientId, clientSecret, redirectUri };

    const authUrl = provider.getAuthorizationUrl(config, state, codeChallenge);

    return c.redirect(authUrl);
});

/**
 * GET /auth/:provider/callback
 * Handle OAuth callback - supports both platform and tenant level
 */
auth.get('/:provider/callback', async (c) => {
    const providerType = c.req.param('provider');
    const code = c.req.query('code');
    const state = c.req.query('state');
    const error = c.req.query('error');

    if (error) {
        const errorDesc = c.req.query('error_description') || '';
        return c.json({ error: `OAuth error: ${error}`, description: errorDesc }, 400);
    }

    if (!code || !state) {
        // Debug: show what we received
        const rawUrl = c.req.url;
        return c.json({
            error: 'Missing code or state',
            debug: {
                code: code || 'missing',
                state: state || 'missing',
                url: rawUrl,
            }
        }, 400);
    }

    const db = createDb(c.env.DB);

    // For GitHub and ORCID, use platform OAuth (simplified single-tenant mode)
    if (providerType === 'github' || providerType === 'orcid') {
        return handlePlatformOAuthCallback(c, providerType, code, state);
    }

    // Retrieve and validate state from KV (tenant-level)
    const stateData = await c.env.SESSIONS.get(`oauth_state:${state}`);
    if (!stateData) {
        return c.json({ error: 'Invalid or expired state' }, 400);
    }
    await c.env.SESSIONS.delete(`oauth_state:${state}`);

    const { providerId, tenantId, codeVerifier, redirectAfter } = JSON.parse(stateData);

    // Get provider config
    const providerRows = await db.select().from(oauthProviders).where(eq(oauthProviders.id, providerId)).limit(1);
    if (providerRows.length === 0) {
        return c.json({ error: 'Provider not found' }, 404);
    }
    const providerConfig = providerRows[0];

    // Get provider implementation
    const provider = getProvider(providerType);
    if (!provider) {
        return c.json({ error: `Provider ${providerType} not supported` }, 400);
    }

    // Decrypt client secret
    const clientSecret = await decrypt(providerConfig.clientSecretEncrypted, c.env.ENCRYPTION_KEY);
    const redirectUri = `${c.env.BASE_URL}/auth/${providerType}/callback`;

    // Exchange code for tokens
    const tokens = await provider.exchangeCode(
        { clientId: providerConfig.clientId, clientSecret, redirectUri },
        code,
        codeVerifier
    );

    // Get user profile
    const profile = await provider.getUserProfile(tokens.accessToken);

    // Find or create user
    const userService = new UserService(db);
    const user = await userService.findOrCreateFromOAuth(tenantId, providerId, {
        id: profile.id,
        email: profile.email,
        name: profile.name,
        avatar: profile.avatar,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresAt: tokens.expiresIn ? Math.floor(Date.now() / 1000) + tokens.expiresIn : undefined,
        rawProfile: JSON.stringify(profile.raw),
    });

    // Check for super admin bootstrap
    if (providerType === 'github' && profile.raw && (profile.raw as Record<string, unknown>).login === c.env.SUPER_ADMIN_GITHUB) {
        await userService.setSuperAdmin(user.id);
    }

    // Create session
    const sessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);
    const { sessionId, token } = await sessionService.createSession(
        user,
        c.req.header('User-Agent'),
        c.req.header('CF-Connecting-IP')
    );

    // Set session cookie
    setCookie(c, 'session_id', sessionId, {
        httpOnly: true,
        secure: true,
        sameSite: 'Lax',
        path: '/',
        maxAge: 7 * 24 * 60 * 60, // 7 days
    });

    // Also set JWT in cookie for API access
    setCookie(c, 'token', token, {
        httpOnly: true,
        secure: true,
        sameSite: 'Lax',
        path: '/',
        maxAge: 24 * 60 * 60, // 24 hours
    });

    return c.redirect(sanitizeRedirectUrl(redirectAfter, c.env.BASE_URL));
});

/**
 * POST /auth/logout
 * Destroy session
 */
auth.post('/logout', async (c) => {
    const sessionId = getCookie(c, 'session_id');

    if (sessionId) {
        const db = createDb(c.env.DB);
        const sessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);
        await sessionService.destroySession(sessionId);
    }

    deleteCookie(c, 'session_id');
    deleteCookie(c, 'token');

    const redirect = c.req.query('redirect') ?? '/';
    return c.redirect(sanitizeRedirectUrl(redirect, c.env.BASE_URL));
});

/**
 * GET /auth/me
 * Get current user info
 */
auth.get('/me', async (c) => {
    const sessionId = getCookie(c, 'session_id');

    if (!sessionId) {
        return c.json({ authenticated: false }, 401);
    }

    const db = createDb(c.env.DB);
    const sessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);
    const session = await sessionService.validateSession(sessionId);

    if (!session) {
        deleteCookie(c, 'session_id');
        deleteCookie(c, 'token');
        return c.json({ authenticated: false }, 401);
    }

    const userService = new UserService(db);
    const user = await userService.findById(session.userId);

    if (!user) {
        deleteCookie(c, 'session_id');
        deleteCookie(c, 'token');
        return c.json({ authenticated: false }, 401);
    }

    return c.json({
        authenticated: true,
        user: {
            id: user.id,
            email: user.email,
            displayName: user.displayName,
            avatarUrl: user.avatarUrl,
        },
    });
});

export { auth };
