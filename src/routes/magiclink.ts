import { Hono } from 'hono';
import { setCookie } from 'hono/cookie';
import type { Env } from '../types';
import { createDb } from '../db/client';
import { magicLinks, users } from '../db/schema';
import { eq, and } from 'drizzle-orm';
import { generateId, generateState, hashSecret } from '../services/crypto';
import { EmailService } from '../services/email';
import { SessionService } from '../services/session';
import { UserService } from '../services/user';
import { WorkspaceService } from '../services/workspace';
import { getTenant } from '../middleware/domain';
import { sanitizeRedirectUrl } from '../utils/security';

const magiclink = new Hono<{ Bindings: Env }>();

const MAGIC_LINK_TTL = 15 * 60; // 15 minutes

/**
 * POST /magic/send
 * Send a magic link to the user's email
 */
magiclink.post('/send', async (c) => {
    const tenant = getTenant(c);
    if (!tenant) {
        return c.json({ error: 'Tenant required' }, 400);
    }

    const body = await c.req.json<{ email: string; redirectTo?: string }>();
    const { email, redirectTo } = body;

    if (!email || !email.includes('@')) {
        return c.json({ error: 'Valid email required' }, 400);
    }

    const db = createDb(c.env.DB);
    const now = Math.floor(Date.now() / 1000);

    // Generate token
    const token = generateState() + generateState(); // 64 chars
    const tokenHash = await hashSecret(token);
    const id = generateId();

    // Store magic link
    await db.insert(magicLinks).values({
        id,
        tenantId: tenant.id,
        email: email.toLowerCase(),
        token: tokenHash,
        redirectTo: sanitizeRedirectUrl(redirectTo, c.env.BASE_URL),
        expiresAt: now + MAGIC_LINK_TTL,
        createdAt: now,
    });

    // Build magic link URL
    const magicLinkUrl = `${c.env.BASE_URL}/magic/verify?token=${token}`;

    // Send email
    const emailService = new EmailService(db, c.env.ENCRYPTION_KEY, c.env.EMAIL);
    const sent = await emailService.sendMagicLink(
        tenant.id,
        email,
        magicLinkUrl,
        tenant.name
    );

    if (!sent) {
        return c.json({ error: 'Failed to send email. Check email provider configuration.' }, 500);
    }

    return c.json({ success: true, message: 'Magic link sent' });
});

/**
 * GET /magic/verify
 * Verify magic link and create session
 */
magiclink.get('/verify', async (c) => {
    const tenant = getTenant(c);
    if (!tenant) {
        return c.json({ error: 'Tenant required' }, 400);
    }

    const token = c.req.query('token');
    if (!token) {
        return c.json({ error: 'Token required' }, 400);
    }

    const db = createDb(c.env.DB);
    const now = Math.floor(Date.now() / 1000);
    const tokenHash = await hashSecret(token);

    // Find magic link
    const linkRows = await db
        .select()
        .from(magicLinks)
        .where(and(
            eq(magicLinks.token, tokenHash),
            eq(magicLinks.tenantId, tenant.id)
        ))
        .limit(1);

    if (linkRows.length === 0) {
        return c.html(errorPage('Invalid or expired link'));
    }

    const link = linkRows[0];

    // Check if expired or used
    if (link.expiresAt < now || link.used === 1) {
        return c.html(errorPage('This link has expired or already been used'));
    }

    // Mark as used
    await db
        .update(magicLinks)
        .set({ used: 1 })
        .where(eq(magicLinks.id, link.id));

    // Find or create user
    const userService = new UserService(db);
    let user = await userService.findByEmail(tenant.id, link.email);

    if (!user) {
        // Create new user
        const userId = generateId();
        await db.insert(users).values({
            id: userId,
            tenantId: tenant.id,
            email: link.email,
            emailVerified: 1, // Magic link = verified
            uid: `user-${userId.slice(0, 8)}`,
            role: 'user',
            createdAt: now,
            updatedAt: now,
        });
        user = await userService.findById(userId);

        // Create personal workspace (matching OAuth flow for consistency)
        if (user) {
            const workspaceService = new WorkspaceService(db);
            await workspaceService.createPersonalWorkspace(userId, user.displayName || link.email);
        }
    } else {
        // Mark email as verified
        await db
            .update(users)
            .set({ emailVerified: 1, updatedAt: now })
            .where(eq(users.id, user.id));
    }

    if (!user) {
        return c.html(errorPage('Failed to create user'));
    }

    // Create session
    const sessionService = new SessionService(
        db,
        c.env.SESSIONS,
        c.env.JWT_SECRET,
        c.env.BASE_URL
    );
    const { sessionId, token: jwtToken } = await sessionService.createSession(
        user,
        c.req.header('User-Agent'),
        c.req.header('CF-Connecting-IP')
    );

    // Set cookies and redirect (N6: use Hono setCookie API instead of manual header)
    const redirectTo = sanitizeRedirectUrl(link.redirectTo, c.env.BASE_URL);

    setCookie(c, 'session_id', sessionId, {
        httpOnly: true,
        secure: true,
        sameSite: 'Lax',
        path: '/',
        maxAge: 7 * 24 * 60 * 60,
    });
    setCookie(c, 'token', jwtToken, {
        httpOnly: true,
        secure: true,
        sameSite: 'Lax',
        path: '/',
        maxAge: 24 * 60 * 60,
    });

    return c.redirect(redirectTo);
});

function errorPage(message: string): string {
    return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Error</title>
  <style>
    body { font-family: sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; background: var(--bg-tertiary); color: #fff; }
    .card { background: rgba(255,255,255,0.05); padding: 2rem; border-radius: 12px; text-align: center; }
    h1 { color: var(--danger-color); }
  </style>
</head>
<body>
  <div class="card">
    <h1>⚠️ Error</h1>
    <p>${message}</p>
    <p><a href="/" style="color: var(--purple-accent);">Go back</a></p>
  </div>
</body>
</html>
  `;
}

export { magiclink };
