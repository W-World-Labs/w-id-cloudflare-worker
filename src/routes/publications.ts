/**
 * ORCID Publications API - Authenticated user can view their publications
 * Also supports public access via ORCID ID
 */
import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import type { Env } from '../types';
import { createDb } from '../db/client';
import { oauthIdentities } from '../db/schema';
import { eq } from 'drizzle-orm';
import { SessionService } from '../services/session';
import { getPublications } from '../services/orcid';

const publications = new Hono<{ Bindings: Env }>();

/**
 * GET /api/publications/me
 * Get current user's ORCID publications (requires auth)
 */
publications.get('/me', async (c) => {
    const sessionId = getCookie(c, 'session_id');
    if (!sessionId) {
        return c.json({ error: 'Unauthorized', message: 'Please log in to view publications' }, 401);
    }

    const db = createDb(c.env.DB);
    const sessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);
    const session = await sessionService.validateSession(sessionId);
    if (!session) {
        return c.json({ error: 'Unauthorized' }, 401);
    }

    // Find user's ORCID identity
    const identities = await db.select().from(oauthIdentities)
        .where(eq(oauthIdentities.userId, session.userId));

    const orcidIdentity = identities.find(i =>
        i.providerId.includes('orcid')
    );

    if (!orcidIdentity) {
        return c.json({ error: 'no_orcid', message: 'No ORCID account linked. Link your ORCID in your profile to see publications.' }, 404);
    }

    const orcidId = orcidIdentity.providerUserId;
    const refresh = c.req.query('refresh') === '1';

    try {
        const result = await getPublications(orcidId, c.env.SESSIONS, refresh);
        return c.json({
            orcidId: result.orcidId,
            orcidUrl: `https://orcid.org/${result.orcidId}`,
            total: result.publications.length,
            cached: result.cached,
            publications: result.publications,
        });
    } catch (_error) {
        console.error(`ORCID publications fetch failed for ${orcidId}`);
        return c.json({ error: 'Failed to fetch publications from ORCID' }, 502);
    }
});

/**
 * GET /api/publications/:orcidId
 * Get publications by ORCID ID (public, rate-limited)
 */
publications.get('/:orcidId', async (c) => {
    const orcidId = c.req.param('orcidId');

    // Validate ORCID ID format (0000-0000-0000-0000)
    if (!/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(orcidId)) {
        return c.json({ error: 'Invalid ORCID ID format. Expected: 0000-0000-0000-0000' }, 400);
    }

    // Rate limit: 30 requests per minute per IP
    const ip = c.req.header('CF-Connecting-IP') || 'unknown';
    const rateLimitKey = `rl:pub:${ip}`;
    const currentCount = parseInt(await c.env.SESSIONS.get(rateLimitKey) || '0', 10);
    if (currentCount >= 30) {
        return c.json({ error: 'Too many requests. Please try again later.' }, 429);
    }
    await c.env.SESSIONS.put(rateLimitKey, String(currentCount + 1), { expirationTtl: 60 });

    const refresh = c.req.query('refresh') === '1';

    try {
        const result = await getPublications(orcidId, c.env.SESSIONS, refresh);
        return c.json({
            orcidId: result.orcidId,
            orcidUrl: `https://orcid.org/${result.orcidId}`,
            total: result.publications.length,
            cached: result.cached,
            publications: result.publications,
        });
    } catch (_error) {
        console.error(`ORCID publications fetch failed for ${orcidId}`);
        return c.json({ error: 'Failed to fetch publications from ORCID' }, 502);
    }
});

export { publications };
