/**
 * Passkeys / WebAuthn Routes
 *
 * Registration (requires session):
 *   GET  /passkeys/register-options — generate challenge
 *   POST /passkeys/register         — verify & store credential
 *
 * Authentication (no session needed):
 *   GET  /passkeys/login-options     — generate challenge
 *   POST /passkeys/login             — verify & create session
 *
 * Management (requires session):
 *   GET    /passkeys/list            — list user's passkeys
 *   DELETE /passkeys/:id             — delete a passkey
 */
import { Hono } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import type { Env } from '../types';
import { createDb } from '../db/client';
import { users, passkeyCredentials } from '../db/schema';
import { eq, and } from 'drizzle-orm';
import { SessionService } from '../services/session';
import { generateId } from '../services/crypto';
import { verifyPassword } from '../services/password';
import { sanitizeRedirectUrl } from '../utils/security';
import {
    getWebAuthnConfig,
    getRegistrationOptions,
    verifyRegistration,
    getAuthenticationOptions,
    verifyAuthentication,
    uint8ArrayToBase64Url,
    type StoredCredential,
} from '../services/webauthn';


const passkeys = new Hono<{ Bindings: Env }>();

// ── Helpers ──

async function getSessionUser(c: any) {
    const sessionId = getCookie(c, 'session_id');
    if (!sessionId) return null;

    const db = createDb(c.env.DB);
    const sessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);
    const session = await sessionService.validateSession(sessionId);
    if (!session) return null;

    const rows = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
    return rows.length > 0 ? rows[0] : null;
}

async function getUserCredentials(db: any, userId: string): Promise<StoredCredential[]> {
    const rows = await db.select().from(passkeyCredentials).where(eq(passkeyCredentials.userId, userId));
    return rows.map((r: any) => ({
        credentialId: r.credentialId,
        publicKey: r.publicKey,
        counter: r.counter,
        transports: r.transports ? JSON.parse(r.transports) : undefined,
    }));
}

/** Sanitize user-provided passkey name to prevent XSS */
function sanitizePasskeyName(name: string | undefined | null): string {
    const raw = (name || 'Passkey').slice(0, 50);
    return raw.replace(/[<>"'&]/g, (ch) => {
        const map: Record<string, string> = { '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '&': '&amp;' };
        return map[ch] || ch;
    });
}

const MAX_PASSKEYS_PER_USER = 10;

// ══════════════════════════════════════════════
// Registration (authenticated user adding a passkey)
// ══════════════════════════════════════════════

/**
 * GET /passkeys/register-options
 * Generate WebAuthn registration challenge
 * Requires re-authentication (call POST /passkeys/verify-auth first)
 */
passkeys.get('/register-options', async (c) => {
    const user = await getSessionUser(c);
    if (!user) return c.json({ error: 'unauthorized' }, 401);

    // ── Security: require recent re-authentication ──
    const reAuthToken = await c.env.SESSIONS.get(`passkey_reauth:${user.id}`);
    if (!reAuthToken) {
        return c.json({ error: 'reauth_required', message: 'Please verify your password before adding a passkey' }, 403);
    }

    // ── Security: enforce passkey count limit ──
    const db = createDb(c.env.DB);
    const existing = await getUserCredentials(db, user.id);
    if (existing.length >= MAX_PASSKEYS_PER_USER) {
        return c.json({ error: 'limit_reached', message: `Maximum ${MAX_PASSKEYS_PER_USER} passkeys allowed` }, 400);
    }

    const config = getWebAuthnConfig(c.env.BASE_URL);

    const options = await getRegistrationOptions(
        { id: user.id, email: user.email, displayName: user.displayName },
        existing,
        config,
    );

    // Store challenge in KV for verification (5 min TTL)
    await c.env.SESSIONS.put(
        `webauthn_reg:${user.id}`,
        JSON.stringify({ challenge: options.challenge }),
        { expirationTtl: 300 },
    );

    return c.json(options);
});

/**
 * POST /passkeys/register
 * Verify registration response and store credential
 */
passkeys.post('/register', async (c) => {
    const user = await getSessionUser(c);
    if (!user) return c.json({ error: 'unauthorized' }, 401);

    // ── Security: also verify re-auth token on the actual register call ──
    const reAuthToken = await c.env.SESSIONS.get(`passkey_reauth:${user.id}`);
    if (!reAuthToken) {
        return c.json({ error: 'reauth_required', message: 'Re-authentication expired, please verify your password again' }, 403);
    }

    const body = await c.req.json();
    const { response, name } = body;

    if (!response) {
        return c.json({ error: 'missing_response' }, 400);
    }

    // Retrieve stored challenge
    const challengeData = await c.env.SESSIONS.get(`webauthn_reg:${user.id}`);
    if (!challengeData) {
        return c.json({ error: 'challenge_expired' }, 400);
    }
    const { challenge } = JSON.parse(challengeData);

    const config = getWebAuthnConfig(c.env.BASE_URL);

    let verification;
    try {
        verification = await verifyRegistration(response, challenge, config);
    } catch (err: any) {
        console.error('[WebAuthn] Registration verification failed:', err.message);
        return c.json({ error: 'verification_failed' }, 400);
    }

    if (!verification.verified || !verification.registrationInfo) {
        return c.json({ error: 'verification_failed' }, 400);
    }

    const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;

    // Store credential in D1
    const db = createDb(c.env.DB);
    const now = Math.floor(Date.now() / 1000);

    // ── Security: re-check count limit (TOCTOU protection) ──
    const existingCount = await db.select({ id: passkeyCredentials.id })
        .from(passkeyCredentials)
        .where(eq(passkeyCredentials.userId, user.id));
    if (existingCount.length >= MAX_PASSKEYS_PER_USER) {
        return c.json({ error: 'limit_reached', message: `Maximum ${MAX_PASSKEYS_PER_USER} passkeys allowed` }, 400);
    }

    await db.insert(passkeyCredentials).values({
        id: generateId(),
        userId: user.id,
        credentialId: credential.id,
        publicKey: uint8ArrayToBase64Url(credential.publicKey),
        counter: credential.counter,
        deviceType: credentialDeviceType,
        backedUp: credentialBackedUp ? 1 : 0,
        transports: credential.transports ? JSON.stringify(credential.transports) : null,
        name: sanitizePasskeyName(name),
        createdAt: now,
    });

    // Clean up challenge and consume re-auth token (one-use)
    await c.env.SESSIONS.delete(`webauthn_reg:${user.id}`);
    await c.env.SESSIONS.delete(`passkey_reauth:${user.id}`);

    return c.json({ verified: true, credentialId: credential.id });
});

// ══════════════════════════════════════════════
// Authentication (passwordless login with passkey)
// ══════════════════════════════════════════════

/**
 * GET /passkeys/login-options
 * Generate authentication challenge (no session needed)
 * Optional query param: ?email=user@example.com to scope to specific user
 */
passkeys.get('/login-options', async (c) => {
    const config = getWebAuthnConfig(c.env.BASE_URL);
    const email = c.req.query('email');
    const redirect = c.req.query('redirect');
    const db = createDb(c.env.DB);

    let credentials: StoredCredential[] = [];

    if (email) {
        // Find user by email and get their credentials
        const userRows = await db.select().from(users).where(eq(users.email, email)).limit(1);
        if (userRows.length > 0) {
            credentials = await getUserCredentials(db, userRows[0].id);
        }
        // NOTE: If user not found, we still generate empty options (discoverable)
        // This prevents user enumeration — the response shape is identical either way
    }

    // Always generate options — empty credentials = discoverable credential flow
    const options = await getAuthenticationOptions(credentials, config);

    // ── Store redirect alongside challenge for post-login routing ──
    const safeRedirect = (redirect && typeof redirect === 'string')
        ? sanitizeRedirectUrl(redirect, c.env.BASE_URL)
        : null;

    const challengeKey = `webauthn_auth:${options.challenge}`;
    await c.env.SESSIONS.put(
        challengeKey,
        JSON.stringify({ challenge: options.challenge, email: email || null, redirect: safeRedirect }),
        { expirationTtl: 300 },
    );

    return c.json(options);
});

/**
 * POST /passkeys/login
 * Verify authentication response and create session
 */
passkeys.post('/login', async (c) => {
    const body = await c.req.json();
    const { response, challenge } = body;

    if (!response || !challenge) {
        return c.json({ error: 'missing_fields' }, 400);
    }

    // Retrieve stored challenge
    const challengeKey = `webauthn_auth:${challenge}`;
    const challengeData = await c.env.SESSIONS.get(challengeKey);
    if (!challengeData) {
        return c.json({ error: 'challenge_expired' }, 400);
    }

    const db = createDb(c.env.DB);
    const config = getWebAuthnConfig(c.env.BASE_URL);

    // Find the credential by ID
    const credentialId = response.id;
    const credRows = await db.select().from(passkeyCredentials)
        .where(eq(passkeyCredentials.credentialId, credentialId))
        .limit(1);

    if (credRows.length === 0) {
        // Consume challenge even for missing credentials to prevent enumeration
        await c.env.SESSIONS.delete(challengeKey);
        return c.json({ error: 'credential_not_found' }, 400);
    }

    const storedCred = credRows[0];
    const credential: StoredCredential = {
        credentialId: storedCred.credentialId,
        publicKey: storedCred.publicKey,
        counter: storedCred.counter,
        transports: storedCred.transports ? JSON.parse(storedCred.transports) : undefined,
    };

    let verification;
    try {
        verification = await verifyAuthentication(response, credential, challenge, config);
    } catch (err: any) {
        console.error('[WebAuthn] Authentication verification failed:', err.message);
        await c.env.SESSIONS.delete(challengeKey);
        return c.json({ error: 'verification_failed' }, 400);
    }

    // ── Security: always consume challenge regardless of outcome ──
    await c.env.SESSIONS.delete(challengeKey);

    if (!verification.verified) {
        return c.json({ error: 'verification_failed' }, 400);
    }

    // Update counter for clone detection
    const newCounter = verification.authenticationInfo.newCounter;
    const now = Math.floor(Date.now() / 1000);

    // ── Security: counter anomaly detection (cloned authenticator) ──
    if (storedCred.counter > 0 && newCounter <= storedCred.counter) {
        console.error(`[WebAuthn] Counter anomaly for credential ${storedCred.credentialId}: stored=${storedCred.counter}, new=${newCounter}. Possible cloned authenticator.`);
        return c.json({ error: 'credential_compromised', message: 'This passkey may have been cloned. Please delete it and register a new one.' }, 403);
    }

    await db.update(passkeyCredentials)
        .set({
            counter: newCounter,
            lastUsedAt: now,
        })
        .where(eq(passkeyCredentials.id, storedCred.id));

    // Find the user and create session
    const userRows = await db.select().from(users)
        .where(eq(users.id, storedCred.userId))
        .limit(1);

    if (userRows.length === 0) {
        return c.json({ error: 'user_not_found' }, 400);
    }

    const user = userRows[0];

    const parsed = JSON.parse(challengeData);
    const redirectUrl = parsed.redirect && typeof parsed.redirect === 'string'
        ? sanitizeRedirectUrl(parsed.redirect, c.env.BASE_URL)
        : '/profile';

    // ── Security: check email verification status ──
    if (!user.emailVerified) {
        return c.json({
            error: 'email_not_verified',
            message: 'Please verify your email address before logging in.',
            redirect: `/login/verify-email?email=${encodeURIComponent(user.email)}&next=${encodeURIComponent(redirectUrl)}`,
        }, 403);
    }

    // Create session (passkey login bypasses MFA — the passkey IS the strong factor)
    const sessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);
    const { sessionId } = await sessionService.createSession(
        {
            id: user.id, tenantId: user.tenantId, email: user.email,
            emailVerified: !!user.emailVerified, displayName: user.displayName,
            avatarUrl: user.avatarUrl, username: user.username, uid: user.uid,
            role: user.role || 'user', tier: user.tier || 'free',
            createdAt: user.createdAt, updatedAt: user.updatedAt,
        },
    );

    // Set session cookie
    setCookie(c, 'session_id', sessionId, {
        httpOnly: true,
        secure: true,
        sameSite: 'Lax',
        maxAge: 7 * 24 * 60 * 60, // 7 days
        path: '/',
    });

    return c.json({
        verified: true,
        redirect: redirectUrl,
        user: { id: user.id, email: user.email, displayName: user.displayName },
    });
});

// ══════════════════════════════════════════════
// Management (list & delete passkeys)
// ══════════════════════════════════════════════

/**
 * GET /passkeys/list
 * List all passkeys for the current user
 */
passkeys.get('/list', async (c) => {
    const user = await getSessionUser(c);
    if (!user) return c.json({ error: 'unauthorized' }, 401);

    const db = createDb(c.env.DB);
    const rows = await db.select({
        id: passkeyCredentials.id,
        name: passkeyCredentials.name,
        deviceType: passkeyCredentials.deviceType,
        backedUp: passkeyCredentials.backedUp,
        createdAt: passkeyCredentials.createdAt,
        lastUsedAt: passkeyCredentials.lastUsedAt,
    }).from(passkeyCredentials).where(eq(passkeyCredentials.userId, user.id));

    return c.json({
        passkeys: rows,
        count: rows.length,
        max: MAX_PASSKEYS_PER_USER,
        hasPassword: !!user.passwordHash,
    });
});

/**
 * POST /passkeys/:id/delete
 * Delete a specific passkey (requires password confirmation)
 */
passkeys.post('/:id/delete', async (c) => {
    const user = await getSessionUser(c);
    if (!user) return c.json({ error: 'unauthorized' }, 401);

    const passkeyId = c.req.param('id');
    const db = createDb(c.env.DB);

    // ── Security: require password confirmation ──
    const body = await c.req.json().catch(() => ({} as any));
    const password = body.password;

    if (user.passwordHash) {
        // User has a password — require it to delete
        if (!password) {
            return c.json({ error: 'password_required', message: 'Please enter your password to delete this passkey' }, 400);
        }
        const valid = await verifyPassword(password, user.passwordHash);
        if (!valid) {
            return c.json({ error: 'invalid_password', message: 'Incorrect password' }, 403);
        }
    } else {
        // User has NO password (OAuth-only or passkey-only)
        // Prevent deleting the last passkey — would lock them out
        const allPasskeys = await db.select({ id: passkeyCredentials.id })
            .from(passkeyCredentials)
            .where(eq(passkeyCredentials.userId, user.id));
        if (allPasskeys.length <= 1) {
            return c.json({
                error: 'last_credential',
                message: 'Cannot delete your only passkey — you have no password set. Add a password first.',
            }, 400);
        }
    }

    // Ensure the passkey belongs to the current user
    await db.delete(passkeyCredentials)
        .where(and(
            eq(passkeyCredentials.id, passkeyId),
            eq(passkeyCredentials.userId, user.id),
        ));

    return c.json({ deleted: true });
});

// ══════════════════════════════════════════════
// Re-authentication (required before adding/deleting passkeys)
// ══════════════════════════════════════════════

/**
 * POST /passkeys/verify-auth
 * Verify user's password to grant a 5-minute re-auth window
 * Body: { password: string }
 */
passkeys.post('/verify-auth', async (c) => {
    const user = await getSessionUser(c);
    if (!user) return c.json({ error: 'unauthorized' }, 401);

    const body = await c.req.json();
    const { password } = body;

    if (!password || !user.passwordHash) {
        return c.json({ error: 'password_required', message: 'Password verification is required' }, 400);
    }

    // ── Security: brute-force protection (max 5 attempts per 15 minutes) ──
    const rateLimitKey = `passkey_verify_attempts:${user.id}`;
    const attemptsStr = await c.env.SESSIONS.get(rateLimitKey);
    const attempts = attemptsStr ? parseInt(attemptsStr, 10) : 0;
    if (attempts >= 5) {
        return c.json({ error: 'rate_limited', message: 'Too many attempts. Please try again later.' }, 429);
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
        // Increment attempt counter
        await c.env.SESSIONS.put(rateLimitKey, String(attempts + 1), { expirationTtl: 900 });
        return c.json({ error: 'invalid_password', message: 'Incorrect password' }, 403);
    }

    // Reset attempt counter on success
    await c.env.SESSIONS.delete(rateLimitKey);

    // Grant re-auth token (5 min TTL)
    await c.env.SESSIONS.put(
        `passkey_reauth:${user.id}`,
        JSON.stringify({ verified: true, at: Date.now() }),
        { expirationTtl: 300 },
    );

    return c.json({ verified: true, expiresIn: 300 });
});

// ── Client-side JS served as a separate file to avoid template literal escaping ──
import { passkeysClientJs } from './passkeys-client';

passkeys.get('/client.js', (_c) => {
    return new Response(passkeysClientJs, {
        headers: {
            'Content-Type': 'application/javascript; charset=utf-8',
            'Cache-Control': 'no-cache',
        },
    });
});

export { passkeys };
