import { Hono } from 'hono';
import { getCookie, deleteCookie } from 'hono/cookie';
import type { Env } from '../types';
import { createDb } from '../db/client';
import { oauthClients, authorizationCodes, refreshTokens, sessions, users } from '../db/schema';
import { eq, and } from 'drizzle-orm';
import { generateId, verifySecret, verifyCodeChallenge, signJWT } from '../services/crypto';
import { SessionService } from '../services/session';
import { UserService } from '../services/user';
import { AuditService } from '../services/audit';
import { sanitizeRedirectUrl } from '../utils/security';
import { WorkspaceService } from '../services/workspace';
import { publicStyles, themeScript, logoBase64, faviconBase64, escapeHtml } from './admin/shared';
import { canReceiveInternalClientClaims } from '../policies/platform';
import { normalizeScopeString, parseScopes } from '../utils/oauth-scopes';

const oauth = new Hono<{ Bindings: Env }>();

const CODE_TTL = 10 * 60; // 10 minutes
const REFRESH_TOKEN_TTL = 30 * 24 * 60 * 60; // 30 days

function promptRequestsLogin(prompt: string | undefined): boolean {
    return Boolean(prompt?.split(/\s+/).filter(Boolean).includes('login'));
}

function authorizeUrlWithoutLoginPrompt(rawUrl: string): string {
    const url = new URL(rawUrl);
    const prompts = (url.searchParams.get('prompt') || '')
        .split(/\s+/)
        .filter((item) => item && item !== 'login');
    if (prompts.length > 0) {
        url.searchParams.set('prompt', prompts.join(' '));
    } else {
        url.searchParams.delete('prompt');
    }
    return url.toString();
}

async function getTokenAudienceClient(db: ReturnType<typeof createDb>, claims: Record<string, unknown>) {
    const audience = claims.aud;
    const clientId = Array.isArray(audience) ? audience[0] : audience;
    if (typeof clientId !== 'string' || !clientId) {
        return null;
    }

    const clientRows = await db
        .select({
            id: oauthClients.id,
            workspaceId: oauthClients.workspaceId,
            isFirstParty: oauthClients.isFirstParty,
        })
        .from(oauthClients)
        .where(eq(oauthClients.id, clientId))
        .limit(1);

    return clientRows[0] ?? null;
}

/**
 * GET /oauth/authorize
 * Authorization endpoint - redirect user to consent page
 */
oauth.get('/authorize', async (c) => {
    const clientId = c.req.query('client_id');
    const redirectUri = c.req.query('redirect_uri');
    const responseType = c.req.query('response_type');
    const scope = c.req.query('scope') ?? 'openid';
    const state = c.req.query('state');
    const codeChallenge = c.req.query('code_challenge');
    const codeChallengeMethod = c.req.query('code_challenge_method') ?? 'plain';
    const prompt = c.req.query('prompt');

    // Validate required params
    if (!clientId || !redirectUri || responseType !== 'code') {
        return c.json({ error: 'invalid_request' }, 400);
    }

    const db = createDb(c.env.DB);

    // Validate client
    const clientRows = await db.select().from(oauthClients).where(eq(oauthClients.id, clientId)).limit(1);
    if (clientRows.length === 0) {
        return c.json({ error: 'invalid_client' }, 400);
    }
    const client = clientRows[0];

    // Validate redirect URI
    const allowedUris = JSON.parse(client.redirectUris) as string[];
    if (!allowedUris.includes(redirectUri)) {
        return c.json({ error: 'invalid_redirect_uri' }, 400);
    }

    const requestedScopes = parseScopes(scope);
    const allowedScopes = new Set(parseScopes(client.allowedScopes));
    if (requestedScopes.some((requestedScope) => !allowedScopes.has(requestedScope))) {
        return c.json({ error: 'invalid_scope' }, 400);
    }
    const grantedScope = normalizeScopeString(scope || 'openid');

    if (promptRequestsLogin(prompt)) {
        const loginUrl = new URL('/login', c.env.BASE_URL);
        loginUrl.searchParams.set('next', authorizeUrlWithoutLoginPrompt(c.req.url));
        loginUrl.searchParams.set('reauth', '1');
        return c.redirect(loginUrl.toString());
    }

    // Check if user is logged in
    const sessionId = getCookie(c, 'session_id');
    if (!sessionId) {
        // Redirect to login with return URL
        const loginUrl = new URL('/login', c.env.BASE_URL);
        loginUrl.searchParams.set('next', c.req.url);
        return c.redirect(loginUrl.toString());
    }

    const sessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);
    const session = await sessionService.validateSession(sessionId);
    if (!session) {
        const loginUrl = new URL('/login', c.env.BASE_URL);
        loginUrl.searchParams.set('next', c.req.url);
        return c.redirect(loginUrl.toString());
    }

    // First-party apps (our own products) — auto-consent, skip consent page
    if (client.isFirstParty) {
        const code = generateId(32);
        const now = Math.floor(Date.now() / 1000);

        await db.insert(authorizationCodes).values({
            code,
            clientId,
            userId: session.userId,
            redirectUri,
            scopes: grantedScope,
            codeChallenge: codeChallenge ?? null,
            codeChallengeMethod: codeChallenge ? codeChallengeMethod : null,
            expiresAt: now + CODE_TTL,
            createdAt: now,
        });

        const callbackUrl = new URL(redirectUri);
        callbackUrl.searchParams.set('code', code);
        if (state) callbackUrl.searchParams.set('state', state);
        return c.redirect(callbackUrl.toString());
    }

    // R3: Generate CSRF token for consent form
    const csrfToken = generateId(32);
    await c.env.SESSIONS.put(`csrf:consent:${csrfToken}`, session.userId, { expirationTtl: 600 });

    // Third-party apps — show consent page for explicit user approval
    const scopeList = scope.split(' ').filter(Boolean);
    const scopeDescriptions: Record<string, string> = {
        openid: 'Verify your identity',
        profile: 'Read your name and avatar',
        email: 'Read your email address',
        offline_access: 'Stay signed in (refresh token)',
        workspace: 'Read your workspace context',
        quotas: 'Read workspace quota usage',
        platform_admin: 'Read platform admin flags',
        'mail.send': 'Send email for your workspace',
        'mail.read': 'Read workspace mail threads and messages',
        'mail.reply': 'Reply to workspace mail threads',
        'mail.delivery.read': 'Read workspace delivery status',
        'mail.settings.read': 'Read workspace mail domains and addresses',
        'mail.settings.write': 'Manage workspace mail domains and addresses',
        'mail.manage': 'Manage all workspace mail operations',
    };

    return c.html(`
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Authorize ${escapeHtml(client.name)} — W-ID</title>
    <link rel="icon" type="image/png" href="data:image/png;base64,${faviconBase64}">
    ${themeScript}
    <style>
        ${publicStyles}
        body { background: var(--bg-primary); }
        .app-name { font-size:1.25rem; font-weight:600; color:var(--text-primary); margin-bottom:0.25rem; }
        .scope-item { background:var(--bg-tertiary); border:1px solid var(--border-color); color:var(--text-primary); }
        .scope-icon { color:var(--accent-color); }
        .btn-allow { background:var(--accent-color); color:#fff; border:1px solid var(--accent-color); }
        .btn-allow:hover { background:var(--accent-hover); border-color:var(--accent-hover); }
    </style>
</head>
<body>
    <div class="card">
        <div class="logo" style="margin-bottom:1.5rem;">
            <img src="data:image/png;base64,${logoBase64}" alt="W-ID" />
            <span>W-ID</span>
        </div>
        <div class="app-name">${escapeHtml(client.name)}</div>
        <p class="subtitle">wants to access your account</p>
        <ul class="scope-list">
            ${scopeList.map(s => `<li class="scope-item"><span class="scope-icon">✓</span> ${scopeDescriptions[s] || s}</li>`).join('')}
        </ul>
        <div class="actions">
            <form method="GET" action="${escapeHtml(redirectUri)}" style="flex:1;">
                ${state ? `<input type="hidden" name="state" value="${escapeHtml(state)}">` : ''}
                <input type="hidden" name="error" value="access_denied">
                <button type="submit" class="btn btn-deny" style="width:100%;">Deny</button>
            </form>
            <form method="POST" action="/oauth/consent" style="flex:1;">
                <input type="hidden" name="csrf_token" value="${csrfToken}">
                <input type="hidden" name="client_id" value="${escapeHtml(clientId)}">
                <input type="hidden" name="redirect_uri" value="${escapeHtml(redirectUri)}">
                <input type="hidden" name="scope" value="${escapeHtml(grantedScope)}">
                <input type="hidden" name="state" value="${escapeHtml(state || '')}">
                <input type="hidden" name="code_challenge" value="${escapeHtml(codeChallenge || '')}">
                <input type="hidden" name="code_challenge_method" value="${escapeHtml(codeChallengeMethod)}">
                <button type="submit" class="btn btn-allow" style="width:100%;">Allow</button>
            </form>
        </div>
        <p class="redirect-info">Redirects to: ${escapeHtml(redirectUri)}</p>
    </div>
</body>
</html>
    `);
});

/**
 * POST /oauth/consent
 * Handle user consent submission — issue authorization code only after explicit approval
 */
oauth.post('/consent', async (c) => {
    const body = await c.req.parseBody();
    const csrfToken = body.csrf_token as string;
    const clientId = body.client_id as string;
    const redirectUri = body.redirect_uri as string;
    const scope = body.scope as string;
    const state = body.state as string;
    const codeChallenge = body.code_challenge as string;
    const codeChallengeMethod = (body.code_challenge_method as string) || 'plain';

    // Read session from cookie (never from form body — prevents session leakage in HTML)
    const sessionId = getCookie(c, 'session_id');

    if (!clientId || !redirectUri || !sessionId) {
        return c.json({ error: 'invalid_request' }, 400);
    }

    // R3: Validate CSRF token
    if (!csrfToken) {
        return c.json({ error: 'csrf_missing' }, 403);
    }
    const csrfUserId = await c.env.SESSIONS.get(`csrf:consent:${csrfToken}`);
    if (!csrfUserId) {
        return c.json({ error: 'csrf_invalid', error_description: 'CSRF token expired or invalid. Please try again.' }, 403);
    }
    await c.env.SESSIONS.delete(`csrf:consent:${csrfToken}`);

    const db = createDb(c.env.DB);

    // Re-validate session (prevent replays)
    const sessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);
    const session = await sessionService.validateSession(sessionId);
    if (!session) {
        return c.redirect('/login');
    }
    if (csrfUserId !== session.userId) {
        return c.json({ error: 'csrf_invalid', error_description: 'CSRF token does not match the active session.' }, 403);
    }

    // Re-validate client + redirect URI
    const clientRows = await db.select().from(oauthClients).where(eq(oauthClients.id, clientId)).limit(1);
    if (clientRows.length === 0) {
        return c.json({ error: 'invalid_client' }, 400);
    }
    const allowedUris = JSON.parse(clientRows[0].redirectUris) as string[];
    if (!allowedUris.includes(redirectUri)) {
        return c.json({ error: 'invalid_redirect_uri' }, 400);
    }
    const requestedScopes = parseScopes(scope);
    const allowedScopes = new Set(parseScopes(clientRows[0].allowedScopes));
    if (requestedScopes.some((requestedScope) => !allowedScopes.has(requestedScope))) {
        return c.json({ error: 'invalid_scope' }, 400);
    }
    const grantedScope = normalizeScopeString(scope || 'openid');

    // Generate authorization code
    const code = generateId(32);
    const now = Math.floor(Date.now() / 1000);

    await db.insert(authorizationCodes).values({
        code,
        clientId,
        userId: session.userId,
        redirectUri,
        scopes: grantedScope,
        codeChallenge: codeChallenge || null,
        codeChallengeMethod: codeChallenge ? codeChallengeMethod : null,
        expiresAt: now + CODE_TTL,
        createdAt: now,
    });

    // Redirect back to client with code
    const callbackUrl = new URL(redirectUri);
    callbackUrl.searchParams.set('code', code);
    if (state) callbackUrl.searchParams.set('state', state);

    return c.redirect(callbackUrl.toString());
});

/**
 * POST /oauth/token
 * Token endpoint - exchange code for tokens
 * Supports both HTTP Basic Auth and POST body for client credentials
 * R5: Rate limited to prevent brute-force on client_secret
 */
oauth.post('/token', async (c) => {
    // R5: IP-level rate limiting for token endpoint (10 req/min)
    const ip = c.req.header('CF-Connecting-IP') || c.req.header('X-Forwarded-For') || 'unknown';
    const rlKey = `rl:token:${ip}`;
    const rlData = await c.env.SESSIONS.get(rlKey);
    let rlCount = 0;
    if (rlData) {
        const parsed = JSON.parse(rlData);
        if (parsed.ts > Date.now() - 60000) rlCount = parsed.count;
    }
    if (rlCount >= 10) {
        return c.json({ error: 'rate_limit_exceeded', error_description: 'Too many token requests. Try again later.' }, 429);
    }
    await c.env.SESSIONS.put(rlKey, JSON.stringify({ count: rlCount + 1, ts: Date.now() }), { expirationTtl: 60 });
    try {
        const body = await c.req.parseBody();
        const grantType = body.grant_type as string;

        // Support both HTTP Basic Auth and POST body for client credentials
        let clientId = body.client_id as string;
        let clientSecret = body.client_secret as string;

        const authHeader = c.req.header('Authorization');
        if (authHeader?.startsWith('Basic ')) {
            try {
                const decoded = atob(authHeader.slice(6));
                const colonIndex = decoded.indexOf(':');
                if (colonIndex > 0) {
                    clientId = decoded.slice(0, colonIndex);
                    clientSecret = decoded.slice(colonIndex + 1);
                }
            } catch {
                // Invalid base64, fall through to POST body
            }
        }

        if (!clientId) {
            return c.json({ error: 'invalid_request', error_description: 'Missing client_id' }, 400);
        }

        const db = createDb(c.env.DB);

        // Validate client
        const clientRows = await db.select().from(oauthClients).where(eq(oauthClients.id, clientId)).limit(1);
        if (clientRows.length === 0) {
            return c.json({ error: 'invalid_client' }, 401);
        }
        const client = clientRows[0];

        // A1: Use explicit tokenEndpointAuthMethod to determine client type
        const authMethod = client.tokenEndpointAuthMethod || 'client_secret_post';
        const isPublicClient = authMethod === 'none';

        if (!isPublicClient) {
            // Confidential client: client_secret is REQUIRED
            if (!clientSecret) {
                return c.json({ error: 'invalid_client', error_description: 'client_secret required for confidential clients' }, 401);
            }
            const secretValid = await verifySecret(clientSecret, client.clientSecretHash);
            if (!secretValid) {
                return c.json({ error: 'invalid_client' }, 401);
            }
        } else if (clientSecret) {
            // Public client sent a secret — still validate it if provided
            const secretValid = await verifySecret(clientSecret, client.clientSecretHash);
            if (!secretValid) {
                return c.json({ error: 'invalid_client' }, 401);
            }
        }

        if (grantType === 'authorization_code') {
            const code = body.code as string;
            const redirectUri = body.redirect_uri as string;
            const codeVerifier = body.code_verifier as string | undefined;

            // Atomic single-use: delete code first, then validate (prevents TOCTOU race)
            const codeRows = await db
                .select()
                .from(authorizationCodes)
                .where(and(eq(authorizationCodes.code, code), eq(authorizationCodes.clientId, clientId)))
                .limit(1);

            if (codeRows.length === 0) {
                return c.json({ error: 'invalid_grant' }, 400);
            }
            const authCode = codeRows[0];

            // Delete immediately (single-use enforcement)
            await db.delete(authorizationCodes).where(eq(authorizationCodes.code, code));

            // Check expiry (after deletion — code is already consumed)
            if (authCode.expiresAt < Math.floor(Date.now() / 1000)) {
                return c.json({ error: 'invalid_grant', error_description: 'Code expired' }, 400);
            }

            // Validate redirect URI
            if (authCode.redirectUri !== redirectUri) {
                return c.json({ error: 'invalid_grant', error_description: 'Redirect URI mismatch' }, 400);
            }

            // Validate PKCE
            if (authCode.codeChallenge) {
                if (!codeVerifier) {
                    return c.json({ error: 'invalid_grant', error_description: 'Code verifier required' }, 400);
                }
                const valid = await verifyCodeChallenge(codeVerifier, authCode.codeChallenge, authCode.codeChallengeMethod ?? 'plain');
                if (!valid) {
                    return c.json({ error: 'invalid_grant', error_description: 'PKCE verification failed' }, 400);
                }
            }

            // Get user
            const userService = new UserService(db);
            const user = await userService.findById(authCode.userId);
            if (!user) {
                return c.json({ error: 'invalid_grant' }, 400);
            }

            // Resolve user's workspace for JWT wid claim
            const workspaceService = new WorkspaceService(db);
            const personalWs = await workspaceService.getPersonalWorkspace(user.id);

            // B2: Create an OAuth session so access tokens can be immediately revoked
            const sessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);
            const { sessionId: oauthSessionId } = await sessionService.createSession(
                user,
                c.req.header('User-Agent'),
                c.req.header('CF-Connecting-IP')
            );

            // Generate tokens — access token now includes sid for immediate revocation
            const accessToken = await signJWT(
                {
                    sub: user.id,
                    tid: user.tenantId,
                    wid: personalWs?.id ?? null,
                    email: user.email,
                    name: user.displayName,
                    picture: user.avatarUrl,
                    iss: c.env.BASE_URL,
                    aud: clientId,
                    scope: authCode.scopes,
                    sid: oauthSessionId,
                },
                c.env.JWT_SECRET,
                '1h'
            );

            // Generate refresh token
            const refreshTokenId = generateId(32);
            const now = Math.floor(Date.now() / 1000);
            await db.insert(refreshTokens).values({
                id: refreshTokenId,
                clientId,
                userId: user.id,
                scopes: authCode.scopes,
                expiresAt: now + REFRESH_TOKEN_TTL,
                createdAt: now,
            });

            // Log OAuth login
            const audit = new AuditService(c.env.DB);
            await audit.log({
                userId: user.id,
                action: 'oauth_login',
                ipAddress: c.req.header('CF-Connecting-IP'),
                userAgent: c.req.header('User-Agent'),
                metadata: { clientId, clientName: client.name, scopes: authCode.scopes },
            });

            // B3: Trigger webhook for OAuth login event
            try {
                const { WebhookService } = await import('../services/webhook');
                const webhookSvc = new WebhookService(db, c.env.ENCRYPTION_KEY);
                await webhookSvc.trigger(user.tenantId, 'user.login', {
                    userId: user.id,
                    email: user.email,
                    clientId,
                    method: 'oauth',
                });
            } catch { /* webhook failure should not block token response */ }

            return c.json({
                access_token: accessToken,
                token_type: 'Bearer',
                expires_in: 3600,
                refresh_token: refreshTokenId,
                scope: authCode.scopes,
            });
        }

        if (grantType === 'refresh_token') {
            const refreshToken = body.refresh_token as string;

            const tokenRows = await db
                .select()
                .from(refreshTokens)
                .where(and(eq(refreshTokens.id, refreshToken), eq(refreshTokens.clientId, clientId)))
                .limit(1);

            if (tokenRows.length === 0) {
                return c.json({ error: 'invalid_grant' }, 400);
            }
            const token = tokenRows[0];

            if (token.expiresAt < Math.floor(Date.now() / 1000)) {
                await db.delete(refreshTokens).where(eq(refreshTokens.id, refreshToken));
                return c.json({ error: 'invalid_grant', error_description: 'Refresh token expired' }, 400);
            }

            // Get user
            const userService = new UserService(db);
            const user = await userService.findById(token.userId);
            if (!user) {
                return c.json({ error: 'invalid_grant' }, 400);
            }

            // Resolve user's workspace for JWT wid claim
            const wsSvc = new WorkspaceService(db);
            const refreshPersonalWs = await wsSvc.getPersonalWorkspace(user.id);

            // B2: Create a fresh OAuth session for the new access token
            const refreshSessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);
            const { sessionId: refreshOauthSessionId } = await refreshSessionService.createSession(
                user,
                c.req.header('User-Agent'),
                c.req.header('CF-Connecting-IP')
            );

            // Generate new access token with sid for immediate revocation
            const accessToken = await signJWT(
                {
                    sub: user.id,
                    tid: user.tenantId,
                    wid: refreshPersonalWs?.id ?? null,
                    email: user.email,
                    name: user.displayName,
                    picture: user.avatarUrl,
                    iss: c.env.BASE_URL,
                    aud: clientId,
                    scope: token.scopes,
                    sid: refreshOauthSessionId,
                },
                c.env.JWT_SECRET,
                '1h'
            );

            // Refresh token rotation: issue new token, revoke old
            const newRefreshTokenId = generateId(32);
            const now = Math.floor(Date.now() / 1000);
            await db.delete(refreshTokens).where(eq(refreshTokens.id, refreshToken));
            await db.insert(refreshTokens).values({
                id: newRefreshTokenId,
                clientId,
                userId: user.id,
                scopes: token.scopes,
                expiresAt: now + REFRESH_TOKEN_TTL,
                createdAt: now,
            });

            return c.json({
                access_token: accessToken,
                token_type: 'Bearer',
                expires_in: 3600,
                refresh_token: newRefreshTokenId,
                scope: token.scopes,
            });
        }

        return c.json({ error: 'unsupported_grant_type' }, 400);
    } catch (err) {
        console.error('Token endpoint error:', err);
        return c.json({
            error: 'server_error',
            error_description: 'An internal error occurred. Please try again later.'
        }, 500);
    }
});

/**
 * GET /oauth/userinfo
 * OIDC UserInfo endpoint
 */
oauth.get('/userinfo', async (c) => {
    const authHeader = c.req.header('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
        return c.json({ error: 'invalid_token' }, 401);
    }

    const token = authHeader.slice(7);
    const db = createDb(c.env.DB);
    const sessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);
    const claims = await sessionService.validateToken(token);

    if (!claims) {
        return c.json({ error: 'invalid_token' }, 401);
    }

    const userService = new UserService(db);
    const user = await userService.findById(claims.sub as string);
    if (!user) {
        return c.json({ error: 'invalid_token' }, 401);
    }

    const callingClient = await getTokenAudienceClient(db, claims);
    const includeInternalClaims = canReceiveInternalClientClaims(callingClient);
    const grantedScopes = new Set(parseScopes(typeof claims.scope === 'string' ? claims.scope : ''));
    const canReadEmail = grantedScopes.has('email');
    const canReadProfile = grantedScopes.has('profile');
    const canReadWorkspace = includeInternalClaims && (grantedScopes.has('workspace') || canReadProfile);
    const canReadQuotas = includeInternalClaims && (grantedScopes.has('quotas') || canReadProfile);
    const canReadPlatformAdmin = includeInternalClaims && (grantedScopes.has('platform_admin') || canReadProfile);

    // 🆕 Get workspace info for first-party apps
    const workspaceService = new WorkspaceService(db);
    const workspaces = await workspaceService.getWorkspacesForUser(user.id);
    const personalWorkspace = workspaces.find(ws => ws.type === 'personal');

    // Get quotas for personal workspace (primary workspace)
    let quotas = {};
    if (personalWorkspace) {
        quotas = await workspaceService.getQuotas(personalWorkspace.id);
    }

    // Resolve GitHub login and ORCID ID from identities
    const userIdentities = await userService.getIdentities(user.id);
    let githubLogin = user.username; // fallback to users.username
    let orcidId: string | null = null;
    for (const identity of userIdentities) {
        if (identity.providerId.includes('github') && identity.rawProfile) {
            try {
                const raw = JSON.parse(identity.rawProfile);
                if (raw.login) githubLogin = raw.login;
            } catch { /* ignore parse errors */ }
        } else if (identity.providerId.includes('orcid')) {
            orcidId = identity.providerUserId;
        }
    }

    const response: Record<string, unknown> = {
        sub: user.id,
    };

    if (canReadEmail) {
        response.email = user.email;
        response.email_verified = !!user.emailVerified;
    }

    if (grantedScopes.has('profile')) {
        response.name = user.displayName;
        response.picture = user.avatarUrl;
        response.login = githubLogin || user.email.split('@')[0];
        response.id = user.id;
        response.uid = user.uid || `user-${user.id.slice(0, 8)}`;
        response.orcid_id = orcidId;
        response.created_at = new Date(user.createdAt * 1000).toISOString();
        response.updated_at = new Date(user.updatedAt * 1000).toISOString();
    }

    if (canReadPlatformAdmin) {
        response.role = user.role;
        response.is_platform_admin = user.role === 'admin' || user.role === 'super_admin';
    }

    if (canReadWorkspace) {
        response.workspace = personalWorkspace ? {
            id: personalWorkspace.id,
            name: personalWorkspace.name,
            type: personalWorkspace.type,
            role: personalWorkspace.role,
            tier: personalWorkspace.tier,
        } : null;
        response.tier = personalWorkspace?.tier || 'free';
        response.workspaces = workspaces.map(ws => ({
            id: ws.id,
            name: ws.name,
            type: ws.type,
            role: ws.role,
            tier: ws.tier,
        }));
    }

    if (canReadQuotas) {
        response.quotas = quotas;
    }

    return c.json(response);
});

/**
 * GET /oauth/subscription
 * Dedicated endpoint for querying user's current subscription/tier
 * Returns only subscription-related data (lighter than full userinfo)
 */
oauth.get('/subscription', async (c) => {
    const authHeader = c.req.header('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
        return c.json({ error: 'invalid_token' }, 401);
    }

    const token = authHeader.slice(7);
    const db = createDb(c.env.DB);
    const sessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);
    const claims = await sessionService.validateToken(token);

    if (!claims) {
        return c.json({ error: 'invalid_token' }, 401);
    }

    const userService = new UserService(db);
    const user = await userService.findById(claims.sub as string);
    if (!user) {
        return c.json({ error: 'invalid_token' }, 401);
    }

    const callingClient = await getTokenAudienceClient(db, claims);
    if (!canReceiveInternalClientClaims(callingClient)) {
        return c.json({ error: 'forbidden', error_description: 'Platform first-party client required' }, 403);
    }

    const workspaceService = new WorkspaceService(db);
    const workspaces = await workspaceService.getWorkspacesForUser(user.id);
    const personalWorkspace = workspaces.find(ws => ws.type === 'personal');

    let quotas = {};
    if (personalWorkspace) {
        quotas = await workspaceService.getQuotas(personalWorkspace.id);
    }

    // Tier limits — single source of truth from config/tiers.ts
    const { getTierLimits } = await import('../config/tiers');

    const tier = personalWorkspace?.tier || user.tier || 'free';
    const tierLimits = { [tier]: getTierLimits(tier) };

    return c.json({
        user_id: user.id,
        tier,
        workspace: personalWorkspace ? {
            id: personalWorkspace.id,
            name: personalWorkspace.name,
            type: personalWorkspace.type,
            tier: personalWorkspace.tier,
        } : null,
        quotas,
        limits: tierLimits[tier] || tierLimits.free,
        all_workspaces: workspaces.map(ws => ({
            id: ws.id,
            name: ws.name,
            type: ws.type,
            tier: ws.tier,
        })),
    });
});

/**
 * GET /oauth/app-quotas
 * Get per-app quota allocation for the authenticated user's workspace
 * Query param: client_id (optional) - if provided, returns quotas for that specific app only
 */
oauth.get('/app-quotas', async (c) => {
    const authHeader = c.req.header('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
        return c.json({ error: 'invalid_token' }, 401);
    }

    const token = authHeader.slice(7);
    const db = createDb(c.env.DB);
    const sessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);
    const claims = await sessionService.validateToken(token);

    if (!claims) {
        return c.json({ error: 'invalid_token' }, 401);
    }

    const userService = new UserService(db);
    const user = await userService.findById(claims.sub as string);
    if (!user) {
        return c.json({ error: 'invalid_token' }, 401);
    }

    const callingClient = await getTokenAudienceClient(db, claims);
    if (!canReceiveInternalClientClaims(callingClient)) {
        return c.json({ error: 'forbidden', error_description: 'Platform first-party client required' }, 403);
    }

    const workspaceService = new WorkspaceService(db);
    const personalWorkspace = await workspaceService.getPersonalWorkspace(user.id);

    if (!personalWorkspace) {
        return c.json({ error: 'no_workspace', message: 'User has no personal workspace' }, 404);
    }

    const clientId = c.req.query('client_id');

    if (clientId) {
        // Return quotas for a specific app
        const quotas = await workspaceService.getAppQuota(personalWorkspace.id, clientId);
        return c.json({
            workspace_id: personalWorkspace.id,
            client_id: clientId,
            tier: personalWorkspace.tier,
            quotas,
        });
    }

    // Return all app quotas for the workspace
    const allQuotas = await workspaceService.getAppQuotas(personalWorkspace.id);
    return c.json({
        workspace_id: personalWorkspace.id,
        tier: personalWorkspace.tier,
        app_quotas: allQuotas,
    });
});

/**
 * GET /oauth/identities
 * Get all linked OAuth identities for the current user
 * Returns provider-specific usernames (GitHub login, ORCID ID, etc.)
 */
oauth.get('/identities', async (c) => {
    const authHeader = c.req.header('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
        return c.json({ error: 'invalid_token' }, 401);
    }

    const token = authHeader.slice(7);
    const db = createDb(c.env.DB);
    const sessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);
    const claims = await sessionService.validateToken(token);

    if (!claims) {
        return c.json({ error: 'invalid_token' }, 401);
    }

    const userService = new UserService(db);
    const user = await userService.findById(claims.sub as string);
    if (!user) {
        return c.json({ error: 'invalid_token' }, 401);
    }

    // Get all OAuth identities for this user
    const identities = await userService.getIdentities(user.id);

    // Parse and format identities with provider-specific info
    const formattedIdentities = identities.map(identity => {
        let providerUsername = null;
        let providerAvatar = null;

        // Try to extract username from raw profile
        if (identity.rawProfile) {
            try {
                const raw = JSON.parse(identity.rawProfile);
                if (identity.providerId.includes('github')) {
                    providerUsername = raw.login;
                    providerAvatar = raw.avatar_url;
                } else if (identity.providerId.includes('orcid')) {
                    providerUsername = identity.providerUserId; // ORCID ID format
                } else if (identity.providerId.includes('google')) {
                    providerUsername = raw.email;
                    providerAvatar = raw.picture;
                }
            } catch { }
        }

        return {
            provider: identity.providerId,
            provider_user_id: identity.providerUserId,
            username: providerUsername || identity.providerUserId,
            avatar_url: providerAvatar,
            connected_at: new Date(identity.createdAt * 1000).toISOString(),
        };
    });

    return c.json({
        user_id: user.id,
        email: user.email,
        primary_username: user.username || user.email.split('@')[0],
        identities: formattedIdentities,
        // Convenience: direct access to GitHub login if linked
        github_login: formattedIdentities.find(i => i.provider.includes('github'))?.username || null,
        orcid_id: formattedIdentities.find(i => i.provider.includes('orcid'))?.username || null,
    });
});

/**
 * POST /oauth/revoke
 * Token revocation endpoint
 */
oauth.post('/revoke', async (c) => {
    const body = await c.req.parseBody();
    const token = body.token as string;
    const tokenTypeHint = body.token_type_hint as string | undefined;

    if (!token) {
        return c.json({ error: 'invalid_request' }, 400);
    }

    const db = createDb(c.env.DB);

    // Try to revoke as refresh token
    if (!tokenTypeHint || tokenTypeHint === 'refresh_token') {
        await db.delete(refreshTokens).where(eq(refreshTokens.id, token));
    }

    // B2: Try to revoke access token by destroying its associated session
    // If the token is a JWT with a sid claim, destroy that session
    if (!tokenTypeHint || tokenTypeHint === 'access_token') {
        try {
            const { verifyJWT } = await import('../services/crypto');
            const claims = await verifyJWT<Record<string, unknown>>(token, c.env.JWT_SECRET);
            if (claims?.sid) {
                const sessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);
                await sessionService.destroySession(claims.sid as string);
            }
        } catch {
            // Token is not a valid JWT — ignore (it might be a refresh token)
        }
    }

    return c.body(null, 200);
});

/**
 * GET /oauth/logout
 * SSO Federated Logout - clears session and redirects back to client
 */
oauth.get('/logout', async (c) => {
    const postLogoutRedirectUri = c.req.query('post_logout_redirect_uri');
    const clientId = c.req.query('client_id');

    // Get and delete session
    const sessionId = getCookie(c, 'session_id');
    if (sessionId) {
        // Look up session for webhook before deleting
        const db = createDb(c.env.DB);
        const sessionRows = await db.select().from(sessions).where(eq(sessions.id, sessionId)).limit(1);

        // Delete from KV
        await c.env.SESSIONS.delete(`session:${sessionId}`);

        // Delete from D1
        await db.delete(sessions).where(eq(sessions.id, sessionId));

        // Webhook: user.logout — N1: use real tenant, not 'default'
        if (sessionRows.length > 0) {
            try {
                const { WebhookService } = await import('../services/webhook');
                const webhookSvc = new WebhookService(db, c.env.ENCRYPTION_KEY);
                // Look up user to get real tenantId
                const logoutUser = await db.select().from(users).where(eq(users.id, sessionRows[0].userId)).limit(1);
                const tenantId = logoutUser[0]?.tenantId || 'default';
                await webhookSvc.trigger(tenantId, 'user.logout', { userId: sessionRows[0].userId });
            } catch { /* webhook failure should not block logout */ }
        }
    }

    // Clear cookies
    deleteCookie(c, 'session_id', { path: '/' });
    deleteCookie(c, 'token', { path: '/' });

    // R4: Validate post_logout_redirect_uri against registered client redirect URIs.
    // Cross-origin redirect requires explicit client_id and exact URI registration.
    if (postLogoutRedirectUri) {
        // First check if it's a same-origin relative path
        const sanitized = sanitizeRedirectUrl(postLogoutRedirectUri, c.env.BASE_URL);
        if (sanitized !== '/') {
            return c.redirect(sanitized);
        }

        if (!clientId) {
            return c.json({
                error: 'invalid_request',
                error_description: 'post_logout_redirect_uri requires client_id',
            }, 400);
        }

        const db = createDb(c.env.DB);
        const clientRows = await db.select({ redirectUris: oauthClients.redirectUris })
            .from(oauthClients)
            .where(eq(oauthClients.id, clientId))
            .limit(1);

        if (clientRows.length === 0) {
            return c.json({
                error: 'invalid_client',
                error_description: 'Unknown client_id for logout redirect',
            }, 400);
        }

        let registeredUris: string[] = [];
        try {
            registeredUris = JSON.parse(clientRows[0].redirectUris || '[]') as string[];
        } catch {
            registeredUris = [];
        }

        if (registeredUris.includes(postLogoutRedirectUri)) {
            return c.redirect(postLogoutRedirectUri);
        }

        return c.json({
            error: 'invalid_request',
            error_description: 'post_logout_redirect_uri is not registered for client_id',
        }, 400);
    }

    // Default logout confirmation page
    return c.html(`
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Logged Out - W-ID</title>
    ${themeScript}
    <style>
        body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            background: var(--bg-primary);
            color: var(--text-primary);
            min-height: 100vh;
            display: flex;
            align-items: center;
            justify-content: center;
        }
        .card {
            background: var(--bg-tertiary);
            border: 1px solid var(--border-color);
            border-radius: 16px;
            padding: 2.5rem;
            text-align: center;
            max-width: 400px;
        }
        h1 { color: #10b981; margin-bottom: 1rem; }
        p { color: var(--text-secondary); margin-bottom: 1.5rem; }
        a {
            display: inline-block;
            padding: 0.75rem 1.5rem;
            background: var(--purple-accent);
            color: white;
            text-decoration: none;
            border-radius: 8px;
        }
        a:hover { background: #6d28d9; }
    </style>
</head>
<body>
    <div class="card">
        <h1>✓ Logged Out</h1>
        <p>You have been successfully logged out of W-ID.</p>
        <a href="/login">Sign in again</a>
    </div>
</body>
</html>
    `);
});

export { oauth };
