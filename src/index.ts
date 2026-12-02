import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';
import { secureHeaders } from 'hono/secure-headers';
import type { Env } from './types';
import { auth } from './routes/auth';
import { oauth } from './routes/oauth';
import { api } from './routes/api';
import { adminApi } from './routes/admin/api';
import { wellknown } from './routes/wellknown';
import { assets } from './routes/assets';
import { magiclink } from './routes/magiclink';
import { register } from './routes/register';
import { admin } from './routes/admin/index';
import { login } from './routes/login';
import { docs } from './routes/docs';
import { profile } from './routes/profile';
import { mfa } from './routes/mfa';
import { workspace } from './routes/workspace';  // 🆕 Workspace API
import { publications } from './routes/publications';  // 🆕 ORCID Publications API
import { passkeys } from './routes/passkeys';  // 🆕 Passkeys / WebAuthn
import { sdk } from './routes/sdk';  // 🆕 JavaScript SDK CDN
import { pricing } from './routes/pricing';  // 🆕 Pricing Page
import { appMiddleware } from './middleware/domain';
import { loginRateLimit, apiRateLimit } from './middleware/ratelimit';
import { createDb } from './db/client';
import { users } from './db/schema';
import { eq } from 'drizzle-orm';
import { getCookie } from 'hono/cookie';
import { publicStyles, logoBase64, faviconBase64, themeScript, escapeHtml } from './routes/admin/shared';
import { APP_VERSION } from './version';
import { InboundEmailService } from './services/inbound-email';
import { DEFAULT_TENANT_ID } from './middleware/domain';
import { MailAddressService, extractEmailAddress } from './services/mail-address';
import { MailThreadService } from './services/mail-thread';
import { SYSTEM_WORKSPACE_ID } from './policies/platform';

const app = new Hono<{ Bindings: Env }>();

function normalizeHeaderValue(value: string | null): string {
  return value?.trim() ?? '';
}

function buildInboundEmailKey(messageId: string): string {
  const safeMessageId = messageId.replace(/[^a-zA-Z0-9._-]+/g, '_') || crypto.randomUUID();
  return `inbound-email/${Date.now()}-${safeMessageId}.eml`;
}

function parseInboundBodies(rawContent: string): { textBody: string | null; htmlBody: string | null } {
  const textMatch = rawContent.match(
    /Content-Type:\s*text\/plain[\s\S]*?\r?\n\r?\n([\s\S]*?)(?=\r?\n--|\r?\nContent-Type|\r?\n$)/i,
  );
  const htmlMatch = rawContent.match(
    /Content-Type:\s*text\/html[\s\S]*?\r?\n\r?\n([\s\S]*?)(?=\r?\n--|\r?\nContent-Type|\r?\n$)/i,
  );

  const textBody = textMatch?.[1]?.trim() || null;
  const htmlBody = htmlMatch?.[1]?.trim() || null;

  if (textBody || htmlBody) {
    return { textBody, htmlBody };
  }

  const [, body = ''] = rawContent.split(/\r?\n\r?\n/, 2);
  const normalized = body.trim() || null;
  return { textBody: normalized, htmlBody: null };
}

function headersToObject(headers: Headers): Record<string, string> {
  const result: Record<string, string> = {};
  headers.forEach((value, key) => {
    result[key] = value;
  });
  return result;
}

function parseReferenceHeader(value: string): string[] {
  return value
    .split(/\s+/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function ensureMessageId(messageId: string): string {
  if (messageId) {
    return messageId;
  }

  return `<${crypto.randomUUID()}@mail.worker.invalid>`;
}

async function email(message: ForwardableEmailMessage, env: Env, ctx: ExecutionContext): Promise<void> {
  void ctx;

  const from = normalizeHeaderValue(message.headers.get('from')) || message.from;
  const to = normalizeHeaderValue(message.headers.get('to')) || message.to;
  const subject = normalizeHeaderValue(message.headers.get('subject'));
  const messageId = normalizeHeaderValue(message.headers.get('message-id'));
  const inReplyTo = normalizeHeaderValue(message.headers.get('in-reply-to'));
  const references = parseReferenceHeader(normalizeHeaderValue(message.headers.get('references')));
  const createdAt = Math.floor(Date.now() / 1000);
  const db = env.DB ? createDb(env.DB) : null;
  const inboundService = db ? new InboundEmailService(db) : null;
  const addressService = db ? new MailAddressService(db) : null;
  const threadService = db ? new MailThreadService(db) : null;
  const canForward = (message as { canBeForwarded?: boolean }).canBeForwarded !== false;

  try {
    const rawBuffer = await new Response(message.raw).arrayBuffer();
    const rawContent = new TextDecoder().decode(rawBuffer);
    const key = buildInboundEmailKey(messageId);
    const { textBody, htmlBody } = parseInboundBodies(rawContent);
    const routeAddress = extractEmailAddress(to) ?? to;
    const senderAddress = extractEmailAddress(from) ?? from;
    const resolvedMessageId = ensureMessageId(messageId);
    let messageWorkspaceId = SYSTEM_WORKSPACE_ID;

    const existingAddress = addressService ? await addressService.findByAddress(routeAddress) : null;
    if (existingAddress?.workspaceId) {
      messageWorkspaceId = existingAddress.workspaceId;
    }

    const recordId = inboundService
      ? await inboundService.record({
          tenantId: DEFAULT_TENANT_ID,
          routeAddress,
          senderEmail: from,
          subject,
          messageId: resolvedMessageId,
          rawSize: message.rawSize,
          headers: headersToObject(message.headers),
          rawStorageKey: key,
          textBody,
          htmlBody,
          status: 'received',
          createdAt,
        })
      : null;

    if (addressService && !existingAddress) {
      try {
        await addressService.ensureAddress({
          workspaceId: SYSTEM_WORKSPACE_ID,
          address: routeAddress,
          kind: 'inbox',
          routeType: 'worker',
          routeValue: 'cloudflare-email-routing',
          enabled: true,
          verified: true,
          providerType: 'cloudflare',
        });
      } catch (error) {
        console.error('Mail address ensure error:', error);
      }
    }

    if (threadService) {
      try {
        await threadService.recordMessage({
          workspaceId: messageWorkspaceId,
          direction: 'inbound',
          messageId: resolvedMessageId,
          inReplyTo: inReplyTo || null,
          references,
          fromEmail: senderAddress,
          toEmail: routeAddress,
          subject: subject || '(no subject)',
          textBody,
          htmlBody,
          headersJson: headersToObject(message.headers),
          rawStorageKey: key,
          status: 'received',
          createdAt,
        });
      } catch (error) {
        console.error('Mail thread record error:', error);
      }
    }

    await env.STORAGE.put(key, rawBuffer, {
      httpMetadata: { contentType: 'message/rfc822' },
      customMetadata: {
        from,
        to,
        subject,
        messageId,
        rawSize: String(message.rawSize),
      },
    });

    const forwardTo = env.INBOUND_EMAIL_FORWARD_TO?.trim();
    if (forwardTo && canForward) {
      try {
        await message.forward(forwardTo);
        if (inboundService && recordId) {
          await inboundService.markProcessed(recordId, {
            status: 'forwarded',
            forwardedTo: forwardTo,
            processedAt: Math.floor(Date.now() / 1000),
          });
        }
      } catch (error) {
        console.error('Inbound email forward failed:', error);
        if (inboundService && recordId) {
          await inboundService.markProcessed(recordId, {
            status: 'parsed',
            processedAt: Math.floor(Date.now() / 1000),
          });
        }
      }
    } else {
      if (inboundService && recordId) {
        await inboundService.markProcessed(recordId, {
          status: 'parsed',
          processedAt: Math.floor(Date.now() / 1000),
        });
      }
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    try {
      if (inboundService) {
        await inboundService.record({
          tenantId: DEFAULT_TENANT_ID,
          routeAddress: to,
          senderEmail: from,
          subject,
          messageId: messageId || null,
          rawSize: message.rawSize,
          headers: headersToObject(message.headers),
          status: 'rejected',
          rejectionReason: reason,
          createdAt,
          processedAt: createdAt,
        });
      }
    } catch {
      // Best-effort logging only.
    }
    if (!env.INBOUND_EMAIL_FORWARD_TO || !canForward) {
      message.setReject(`Inbound email processing failed: ${reason}`);
      return;
    }

    try {
      await message.forward(env.INBOUND_EMAIL_FORWARD_TO);
    } catch {
      message.setReject(`Inbound email processing failed: ${reason}`);
    }
  }
}

// Middleware
app.use('*', logger());
app.use('*', secureHeaders());
app.use('*', appMiddleware); // Load default tenant

// Request ID for tracing
app.use('*', async (c, next) => {
  const requestId = crypto.randomUUID();
  c.header('X-Request-Id', requestId);
  await next();
});


// N3: CORS allowlist — only trusted origins get credentials-mode CORS
// Allowed origins: BASE_URL + CORS_ALLOWED_ORIGINS env + localhost dev
const corsOriginCheck = (origin: string, c: any): string | null => {
    if (!origin) return null;
    const baseUrl = c.env?.BASE_URL || '';
    // Build allowlist from BASE_URL + env config
    const allowed = new Set<string>();
    if (baseUrl) allowed.add(baseUrl.replace(/\/$/, ''));
    // Parse comma-separated CORS_ALLOWED_ORIGINS from env
    const extra = c.env?.CORS_ALLOWED_ORIGINS || '';
    if (extra) extra.split(',').forEach((o: string) => allowed.add(o.trim().replace(/\/$/, '')));
    // Allow localhost only when explicitly enabled (development/staging).
    const allowLocalhostCors = c.env?.ALLOW_LOCALHOST_CORS === '1';
    if (allowLocalhostCors && (origin.startsWith('http://localhost:') || origin === 'http://localhost')) {
      return origin;
    }
    // Check allowlist
    const normalized = origin.replace(/\/$/, '');
    return allowed.has(normalized) ? origin : null;
};
const corsConfig = (c: any) => ({
    origin: (origin: string) => corsOriginCheck(origin, c),
    credentials: true,
});
app.use('/api/*', async (c, next) => {
    const corsMiddleware = cors(corsConfig(c));
    return corsMiddleware(c, next);
});
app.use('/api/*', apiRateLimit());
app.use('/oauth/*', async (c, next) => {
    const corsMiddleware = cors(corsConfig(c));
    return corsMiddleware(c, next);
});
app.use('/login', async (c, next) => {
    const corsMiddleware = cors(corsConfig(c));
    return corsMiddleware(c, next);
});
app.use('/auth/*', async (c, next) => {
    const corsMiddleware = cors(corsConfig(c));
    return corsMiddleware(c, next);
});
app.use('/login', loginRateLimit());
app.use('/mfa/*', loginRateLimit()); // Prevent TOTP brute-force (5 attempts / 15 min)

// C3: Cache API for public GET pages — reduces D1 reads and worker execution time
// Cached paths: /docs/*, /pricing, /.well-known/*, /robots.txt, /sitemap.xml
const PUBLIC_CACHE_PATHS = ['/docs/', '/pricing', '/.well-known/', '/robots.txt', '/sitemap.xml'];
app.use('*', async (c, next) => {
    const path = c.req.path;
    const method = c.req.method;

    // Only cache GET requests to public paths
    if (method !== 'GET' || !PUBLIC_CACHE_PATHS.some(p => path.startsWith(p) || path === p)) {
        return next();
    }

    // Skip cache if user is logged in (they might see personalized content)
    const { getCookie } = await import('hono/cookie');
    if (getCookie(c, 'session_id')) {
        return next();
    }

    try {
        const cache = (caches as any).default;
        if (!cache) return next();

        const cacheKey = new Request(c.req.url, { method: 'GET' });
        const cached = await cache.match(cacheKey);
        if (cached) {
            // Add cache hit header for debugging
            const resp = new Response(cached.body, cached);
            resp.headers.set('X-Cache', 'HIT');
            return resp;
        }

        // Cache miss — continue to origin
        await next();

        // Only cache successful HTML/JSON responses
        const status = c.res.status;
        if (status === 200) {
            const response = c.res.clone();
            const headers = new Headers(response.headers);
            headers.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=60');
            headers.set('X-Cache', 'MISS');
            const cachedResponse = new Response(response.body, { status, headers });
            // Don't await — use fire-and-forget to avoid blocking the response
            cache.put(cacheKey, cachedResponse);
        }
    } catch {
        // Cache API not available (e.g. in tests) — continue normally
        return next();
    }
});

// Global Error Handler
app.onError((err, c) => {
  console.error(`[ERROR] ${c.req.method} ${c.req.url}:`, err);

  // API routes return JSON errors
  if (c.req.path.startsWith('/api/') || c.req.path.startsWith('/oauth/token')) {
    return c.json({ error: 'internal_server_error', error_description: 'An unexpected error occurred' }, 500);
  }

  // HTML pages return themed error page
  const isDev = false; // Set to true for dev mode stack traces
  return c.html(`
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Error — W-ID</title>
  <link rel="icon" type="image/png" href="data:image/png;base64,${faviconBase64}">
  ${themeScript}
  <style>
    ${publicStyles}
    body { display:flex; align-items:center; justify-content:center; min-height:100vh; }
    .error-card { text-align:center; max-width:480px; width:90%; }
    .error-icon { font-size:3rem; margin-bottom:1rem; }
    .error-title { color:var(--danger-color); margin-bottom:0.5rem; }
    .error-msg { color:var(--text-secondary); margin-bottom:1.5rem; }
    .error-detail { background:var(--bg-tertiary); border:1px solid var(--border-color); border-radius:8px; padding:1rem; text-align:left; font-size:0.8rem; color:var(--text-secondary); overflow:auto; max-height:200px; margin-bottom:1rem; font-family:monospace; }
  </style>
</head>
<body>
  <div class="error-card">
    <div class="error-icon">⚠️</div>
    <h1 class="error-title">Something went wrong</h1>
    <p class="error-msg">An unexpected error occurred. Please try again later.</p>
    ${isDev ? `<div class="error-detail"><strong>${escapeHtml(err.message)}</strong><br><br>${escapeHtml(err.stack || '')}</div>` : ''}
    <a href="/" class="btn btn-primary">← Back to Home</a>
  </div>
</body>
</html>
  `, 500);
});

// 404 Handler
app.notFound((c) => {
  // API routes return JSON
  if (c.req.path.startsWith('/api/') || c.req.path.startsWith('/oauth/')) {
    return c.json({ error: 'not_found', error_description: 'The requested resource was not found' }, 404);
  }

  return c.html(`
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Page Not Found — W-ID</title>
  <link rel="icon" type="image/png" href="data:image/png;base64,${faviconBase64}">
  ${themeScript}
  <style>
    ${publicStyles}
    body { display:flex; align-items:center; justify-content:center; min-height:100vh; }
    .nf-card { text-align:center; max-width:400px; width:90%; }
    .nf-code { font-size:4rem; font-weight:700; color:var(--purple-accent); margin-bottom:0.5rem; }
    .nf-msg { color:var(--text-secondary); margin-bottom:1.5rem; }
  </style>
</head>
<body>
  <div class="nf-card">
    <div class="nf-code">404</div>
    <h1>Page Not Found</h1>
    <p class="nf-msg">The page you're looking for doesn't exist or has been moved.</p>
    <a href="/" class="btn btn-primary">← Back to Home</a>
  </div>
</body>
</html>
  `, 404);
});

// Health check
app.get('/health', (c) => c.json({ status: 'ok', version: APP_VERSION, time: Date.now() }));

// Public contact form (no auth required)
app.post('/api/contact', async (c) => {
  try {
    const body = await c.req.json();
    const name = (body.name as string)?.trim();
    const email = (body.email as string)?.trim().toLowerCase();
    const message = (body.message as string)?.trim();

    if (!name || !email || !email.includes('@')) {
      return c.json({ success: false, error: 'Name and valid email are required' }, 400);
    }

    // Rate limit: 3 submissions per IP per hour
    const ip = c.req.header('CF-Connecting-IP') || 'unknown';
    const rlKey = `rl:contact:${ip}`;
    const rlData = await c.env.SESSIONS.get(rlKey);
    const rlCount = rlData ? parseInt(rlData, 10) : 0;
    if (rlCount >= 3) {
      return c.json({ success: false, error: 'Too many submissions. Please try again later.' }, 429);
    }
    await c.env.SESSIONS.put(rlKey, String(rlCount + 1), { expirationTtl: 3600 });

    const db = createDb(c.env.DB);
    const { contactInquiries } = await import('./db/schema');
    const { generateId } = await import('./services/crypto');

    await db.insert(contactInquiries).values({
      id: generateId(),
      name,
      email,
      message: message || null,
      source: 'pricing',
      ipAddress: ip,
      createdAt: Math.floor(Date.now() / 1000),
    });

    return c.json({ success: true });
  } catch (err) {
    console.error('[Contact]', err);
    return c.json({ success: false, error: 'Internal error' }, 500);
  }
});

// robots.txt + sitemap
app.get('/robots.txt', (c) => {
  return new Response(`User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api\nDisallow: /oauth\n\nSitemap: ${c.env.BASE_URL}/sitemap.xml`, {
    headers: { 'Content-Type': 'text/plain' },
  });
});
app.get('/sitemap.xml', (c) => {
  const base = c.env.BASE_URL;
  const urls = ['/', '/docs', '/docs/sdk', '/docs/oauth', '/docs/api', '/docs/auth-methods', '/docs/webhooks', '/docs/workspaces', '/pricing', '/register', '/login'];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map(u => `\n  <url><loc>${base}${u}</loc></url>`).join('')}\n</urlset>`;
  return new Response(xml, { headers: { 'Content-Type': 'application/xml' } });
});

// Routes
app.route('/auth', auth);
app.route('/oauth', oauth);
app.route('/api/publications', publications);  // 🆕 ORCID Publications API (before /api to avoid admin middleware)
app.route('/api/workspaces', workspace);  // 🆕 Workspace API
app.route('/api/admin', adminApi);
app.route('/api', api);
app.route('/.well-known', wellknown);
app.route('/assets', assets);
app.route('/magic', magiclink);
app.route('/register', register);
app.route('/admin', admin);
app.route('/login', login);
app.route('/docs', docs);
app.route('/profile', profile);
app.route('/mfa', mfa);
app.route('/passkeys', passkeys);  // 🆕 Passkeys / WebAuthn
app.route('/sdk', sdk);  // 🆕 JavaScript SDK CDN
app.route('/pricing', pricing);  // 🆕 Pricing Page

// Landing page
app.get('/', async (c) => {
  const sessionId = getCookie(c, 'session_id');

  let isLoggedIn = false;
  let isAdmin = false;

  if (sessionId) {
    const db = createDb(c.env.DB);
    // Quick role check
    const sessionResult = await c.env.SESSIONS.get(`session:${sessionId}`);
    if (sessionResult) {
      const sessionData = JSON.parse(sessionResult);
      const userRows = await db.select().from(users).where(eq(users.id, sessionData.userId)).limit(1);
      if (userRows.length > 0) {
        isLoggedIn = true;
        isAdmin = userRows[0].role === 'admin' || userRows[0].role === 'super_admin';
      }
    }
  }

  // If logged in and not admin, redirect to profile
  if (isLoggedIn && !isAdmin) {
    return c.redirect('/profile');
  }

  return c.html(`
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>W-ID — Identity Infrastructure at the Edge</title>
  <meta name="description" content="One platform for SSO, OAuth, and multi-provider identity management. Runs on 300+ Cloudflare edge nodes worldwide.">
  <meta property="og:title" content="W-ID — Identity Infrastructure at the Edge">
  <meta property="og:description" content="One platform for SSO, OAuth, and multi-provider identity management. Runs on 300+ Cloudflare edge nodes.">
  <meta property="og:type" content="website">
  <meta property="og:url" content="${c.env.BASE_URL}">
  <meta name="twitter:card" content="summary">
  <meta name="twitter:title" content="W-ID — Identity at the Edge">
  <meta name="twitter:description" content="SSO, OAuth, Passkeys, and ORCID — deployed across Cloudflare's global edge network.">
  <link rel="icon" type="image/png" href="data:image/png;base64,${faviconBase64}">
  ${themeScript}
  <style>
    *, *::before, *::after { margin: 0; padding: 0; box-sizing: border-box; }

    :root {
      --bg: #09090b;
      --text: #fafafa;
      --text-secondary: #a1a1aa;
      --text-muted: #71717a;
      --text-dim: #52525b;
      --border: rgba(255,255,255,0.08);
      --accent: #10a37f;
      --accent-hover: #0d8c6d;
    }

    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      min-height: 100vh;
      -webkit-font-smoothing: antialiased;
      -moz-osx-font-smoothing: grayscale;
    }

    a { color: inherit; text-decoration: none; }

    /* ── Nav ── */
    .nav {
      display: flex; align-items: center; justify-content: space-between;
      max-width: 1080px; width: 100%; margin: 0 auto;
      padding: 1.25rem 2rem;
      border-bottom: 1px solid var(--border);
    }
    .nav-brand {
      display: flex; align-items: center; gap: 0.625rem;
      font-size: 1rem; font-weight: 600; color: var(--text);
    }
    .nav-brand img { width: 24px; height: 24px; filter: invert(1); }
    .nav-links { display: flex; align-items: center; gap: 1.5rem; }
    .nav-link {
      font-size: 0.875rem; font-weight: 400; color: var(--text-muted);
      transition: color 0.15s;
    }
    .nav-link:hover { color: var(--text); }
    .nav-link--cta {
      padding: 0.5rem 1.125rem; border-radius: 6px;
      border: 1px solid var(--border); color: var(--text-secondary);
      font-weight: 500; transition: all 0.15s;
    }
    .nav-link--cta:hover { border-color: rgba(255,255,255,0.2); color: var(--text); }

    /* ── Hero ── */
    .hero {
      max-width: 1080px; margin: 0 auto;
      padding: 8rem 2rem 6rem;
    }
    .hero-eyebrow {
      font-size: 0.75rem; font-weight: 600; letter-spacing: 0.1em;
      text-transform: uppercase; color: var(--text-muted);
      margin-bottom: 1.5rem;
    }
    .hero-title {
      font-size: clamp(2.75rem, 5.5vw, 4rem);
      font-weight: 800; line-height: 1.08; letter-spacing: -0.035em;
      color: var(--text);
      margin-bottom: 1.5rem;
      max-width: 640px;
    }
    .hero-desc {
      font-size: 1.125rem; line-height: 1.7; font-weight: 400;
      color: var(--text-muted);
      max-width: 520px;
      margin-bottom: 2.5rem;
    }
    .hero-actions { display: flex; gap: 0.75rem; flex-wrap: wrap; }

    .btn {
      display: inline-flex; align-items: center; gap: 0.375rem;
      padding: 0.75rem 1.5rem; border-radius: 8px;
      font-size: 0.9375rem; font-weight: 600;
      transition: all 0.15s; cursor: pointer; border: none;
    }
    .btn--primary {
      background: var(--accent); color: #fff;
    }
    .btn--primary:hover { background: var(--accent-hover); }
    .btn--ghost {
      background: transparent; color: var(--text-secondary);
      border: 1px solid var(--border);
    }
    .btn--ghost:hover { border-color: rgba(255,255,255,0.2); color: var(--text); }

    /* ── Features ── */
    .features {
      max-width: 1080px; margin: 0 auto;
      padding: 0 2rem 6rem;
    }
    .features-label {
      font-size: 0.6875rem; font-weight: 600; letter-spacing: 0.12em;
      text-transform: uppercase; color: var(--text-dim);
      margin-bottom: 2.5rem;
      padding-bottom: 1.5rem;
      border-bottom: 1px solid var(--border);
    }
    .features-grid {
      display: grid; grid-template-columns: repeat(4, 1fr);
      gap: 0;
    }
    .feature {
      padding: 0 2rem 0 0;
      border-right: 1px solid var(--border);
    }
    .feature:last-child { border-right: none; padding-right: 0; }
    .feature:first-child { padding-left: 0; }
    .feature:not(:first-child) { padding-left: 2rem; }

    .feature-icon {
      width: 40px; height: 40px; margin-bottom: 1rem;
      display: flex; align-items: center; justify-content: center;
    }
    .feature-icon svg { width: 24px; height: 24px; stroke-width: 1.5; }
    .feature-title {
      font-size: 0.9375rem; font-weight: 600; color: var(--text);
      margin-bottom: 0.5rem;
    }
    .feature-desc {
      font-size: 0.8125rem; line-height: 1.6; color: var(--text-muted);
    }

    /* ── Footer ── */
    .footer {
      max-width: 1080px; margin: 0 auto;
      padding: 2rem;
      border-top: 1px solid var(--border);
      display: flex; justify-content: space-between; align-items: center;
      font-size: 0.75rem; color: var(--text-dim);
    }
    .footer a { color: var(--text-muted); }
    .footer a:hover { color: var(--text); }

    /* ── Responsive ── */
    @media (max-width: 768px) {
      .hero { padding: 5rem 1.5rem 4rem; }
      .features { padding: 0 1.5rem 4rem; }
      .features-grid { grid-template-columns: 1fr 1fr; gap: 2rem 0; }
      .feature { border-right: none; padding: 0; }
      .feature:not(:first-child) { padding-left: 0; }
      .feature:nth-child(odd) { padding-right: 1.5rem; border-right: 1px solid var(--border); }
      .feature:nth-child(even) { padding-left: 1.5rem; }
      .feature:nth-child(n+3) { padding-top: 2rem; border-top: 1px solid var(--border); }
    }
    @media (max-width: 480px) {
      .nav { padding: 1rem 1.25rem; }
      .hero { padding: 3.5rem 1.25rem 3rem; }
      .hero-title { font-size: 2.25rem; }
      .features { padding: 0 1.25rem 3rem; }
      .features-grid { grid-template-columns: 1fr; }
      .feature { padding: 0 !important; border-right: none !important; }
      .feature:not(:first-child) { padding-top: 1.5rem !important; border-top: 1px solid var(--border); }
      .hero-actions { flex-direction: column; }
      .btn { justify-content: center; }
      .footer { flex-direction: column; gap: 0.5rem; text-align: center; }
      .code-preview { display: none; }
    }
  </style>
</head>
<body>
  <!-- Nav -->
  <nav class="nav">
    <a href="/" class="nav-brand">
      <img src="data:image/png;base64,${logoBase64}" alt="" />
      W-ID
    </a>
    <div class="nav-links">
      <a href="/docs" class="nav-link">Docs</a>
      <a href="/pricing" class="nav-link">Pricing</a>
      ${isAdmin
      ? `<a href="/admin" class="nav-link nav-link--cta">Dashboard →</a>`
      : `<a href="/login" class="nav-link nav-link--cta">Sign In →</a>`
    }
    </div>
  </nav>

  <!-- Hero -->
  <section class="hero">
    <div class="hero-eyebrow">Identity Infrastructure</div>
    <h1 class="hero-title">Authentication<br>at the edge.</h1>
    <p class="hero-desc">
      One platform for SSO, OAuth, and multi-provider identity management. 
      Runs on 300+ Cloudflare edge nodes worldwide.
    </p>
    <div class="hero-actions">
      ${isAdmin
      ? `<a href="/admin" class="btn btn--primary">Admin Dashboard →</a>`
      : `
        <div style="display:flex; flex-direction:column; gap:0.5rem; justify-content:center;">
            <a href="/login" class="btn btn--primary">Get Started Free →</a>
            <div style="font-size:0.75rem; color:var(--text-dim); text-align:center;">No credit card required</div>
        </div>
      `
    }
      <a href="/docs" class="btn btn--ghost">Read Docs</a>
    </div>
  </section>

  <!-- SDK Code Preview -->
  <div class="code-preview" style="max-width:620px; margin:-2rem auto 3rem; padding:0 2rem;">
    <div style="background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.08); border-radius:12px; padding:1.25rem 1.5rem; font-family:'SF Mono',SFMono-Regular,Consolas,monospace; font-size:0.82rem; line-height:1.8; color:var(--text-muted); position:relative;">
      <div style="position:absolute; top:0.75rem; right:1rem; font-size:0.65rem; text-transform:uppercase; letter-spacing:0.1em; color:var(--text-dim);">3 lines to integrate</div>
      <span style="color:#7c3aed;">const</span> <span style="color:var(--text);">auth</span> = <span style="color:#10a37f;">WID</span>.<span style="color:var(--text);">init</span>({ <span style="color:#f59e0b;">clientId</span>: <span style="color:#22c55e;">'your-id'</span> });<br>
      <span style="color:#7c3aed;">await</span> auth.<span style="color:var(--text);">login</span>();  <span style="color:var(--text-dim);">// Opens OAuth flow</span><br>
      <span style="color:#7c3aed;">const</span> <span style="color:var(--text);">user</span> = <span style="color:#7c3aed;">await</span> auth.<span style="color:var(--text);">getUser</span>(); <span style="color:var(--text-dim);">// { email, name, ... }</span>
    </div>
  </div>

  <!-- Features -->
  <section class="features">
    <div class="features-label">Capabilities</div>
    <div class="features-grid">
      <div class="feature">
        <div class="feature-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="var(--text-secondary)" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>
          </svg>
        </div>
        <div class="feature-title">Multi-Provider</div>
        <div class="feature-desc">GitHub, ORCID, and Passkey. Google and Microsoft coming in Q2 2026.</div>
      </div>
      <div class="feature">
        <div class="feature-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="var(--text-secondary)" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/>
          </svg>
        </div>
        <div class="feature-title">OAuth Server</div>
        <div class="feature-desc">Be an Identity Provider for all your apps. Full OAuth 2.0 and OIDC.</div>
      </div>
      <div class="feature">
        <div class="feature-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="var(--text-secondary)" stroke-linecap="round" stroke-linejoin="round">
            <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>
          </svg>
        </div>
        <div class="feature-title">Edge-Native</div>
        <div class="feature-desc">Sub-50ms latency from anywhere. Deployed across Cloudflare's global network.</div>
      </div>
      <div class="feature">
        <div class="feature-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="var(--text-secondary)" stroke-linecap="round" stroke-linejoin="round">
            <path d="M10 2v7.527a2 2 0 0 1-.211.896L4.72 20.55a1 1 0 0 0 .9 1.45h12.76a1 1 0 0 0 .9-1.45l-5.069-10.127A2 2 0 0 1 14 9.527V2"/>
            <path d="M8.5 2h7"/><path d="M7 16h10"/>
          </svg>
        </div>
        <div class="feature-title">Academic ID</div>
        <div class="feature-desc">Native ORCID integration for researchers and academic institutions.</div>
      </div>
    </div>
  </section>

  <!-- Footer -->
  <footer class="footer">
    <div>
        © ${new Date().getFullYear()} W-ID
    </div>
    <div style="display:flex; gap:1.5rem;">
        <a href="https://platform.example" target="_blank">Obscura Intelligence Lab</a>
    </div>
  </footer>
</body>
</html>
  `);
});

export default {
  fetch: app.fetch,
  email,
} satisfies ExportedHandler<Env>;
