import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import type { Env } from '../../types';
import { createDb } from '../../db/client';
import { users } from '../../db/schema';
import { eq } from 'drizzle-orm';
import { SessionService } from '../../services/session';
import { themeScript } from './shared';
import { generateCsrfToken, verifyCsrfToken } from '../../middleware/csrf';
import { resolveAdminWorkspaceContext } from './context';

// Import all sub-modules
import { dashboard } from './dashboard';
import { usersRouter } from './users';
import { clientsRouter } from './clients';
import { sessionsRouter } from './sessions';
import { webhooksRouter } from './webhooks';
import { logsRouter } from './logs';
import { settingsRouter } from './settings';
import { membersRouter } from './members';
import { subscriptionRouter } from './subscription';
import { appQuotasRouter } from './app-quotas';
import { systemRouter } from './system';
import { workspacesRouter } from './workspaces';

const admin = new Hono<{ Bindings: Env }>();

// Auth middleware — workspace owner/admin can access /admin/*
// Super Admin required for /admin/system/*
admin.use('*', async (c, next) => {
  const sessionId = getCookie(c, 'session_id');

  if (!sessionId) {
    return c.redirect('/login?next=/admin');
  }

  const db = createDb(c.env.DB);
  const sessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);

  const session = await sessionService.validateSession(sessionId);
  if (!session) {
    return c.redirect('/login?next=/admin');
  }

  // D1 cost opt: Try to use enriched session data first, fallback to D1 for legacy sessions
  let user: any;
  if (session.role && session.email) {
    // Fast path: use session KV data (no D1 read)
    user = {
      id: session.userId,
      tenantId: session.tenantId,
      email: session.email,
      role: session.role,
      displayName: session.displayName ?? null,
    };
  } else {
    // Fallback: legacy session without enriched data
    const userRows = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
    if (userRows.length === 0) {
      return c.redirect('/login?next=/admin');
    }
    user = userRows[0];
  }

  const adminWorkspaceContext = await resolveAdminWorkspaceContext({
    db,
    kv: c.env.SESSIONS,
    currentUser: user,
    path: c.req.path,
    requestedWorkspaceId: c.req.query('ws') ?? null,
  });

  // /admin/system/* requires super_admin and a provisioned system workspace context
  if (c.req.path.startsWith('/admin/system')) {
    if (user.role !== 'super_admin') {
      return c.html(`
        <html><head>
          ${themeScript}
          <style>
            :root,[data-theme="dark"]{--bg:#000;--text:#ececf1;--sub:#8e8ea0;--err:#ef4146;--link:#7c3aed}
            [data-theme="light"]{--bg:#fff;--text:#1a1a1a;--sub:#6b7280;--err:#dc2626;--link:#7c3aed}
            body{background:var(--bg);color:var(--text);display:flex;align-items:center;justify-content:center;min-height:100vh;font-family:sans-serif;margin:0}
          </style>
        </head><body>
        <div style="text-align:center;">
          <h1 style="color:var(--err);margin-bottom:1rem;">Access Denied</h1>
          <p style="color:var(--sub);margin-bottom:1rem;">Super Admin privileges required for system settings.</p>
          <a href="/admin" style="color:var(--link);">← Back to Admin</a>
        </div>
        </body></html>
      `);
    }
    if (!adminWorkspaceContext.currentWorkspace) {
      return c.html(`
        <html><head>
          ${themeScript}
          <style>
            :root,[data-theme="dark"]{--bg:#000;--text:#ececf1;--sub:#8e8ea0;--err:#ef4146;--link:#7c3aed}
            [data-theme="light"]{--bg:#fff;--text:#1a1a1a;--sub:#6b7280;--err:#dc2626;--link:#7c3aed}
            body{background:var(--bg);color:var(--text);display:flex;align-items:center;justify-content:center;min-height:100vh;font-family:sans-serif;margin:0}
          </style>
        </head><body>
        <div style="text-align:center;">
          <h1 style="color:var(--err);margin-bottom:1rem;">System Workspace Missing</h1>
          <p style="color:var(--sub);margin-bottom:1rem;">Unable to provision the platform workspace context.</p>
          <a href="/admin" style="color:var(--link);">← Back to Admin</a>
        </div>
        </body></html>
      `, 500);
    }
  } else {
    // For all other /admin/* routes, user needs to be workspace owner/admin or super_admin
    if (user.role !== 'super_admin') {
      if (adminWorkspaceContext.manageableWorkspaces.length === 0 || !adminWorkspaceContext.currentWorkspace) {
        return c.html(`
          <html><head>
            ${themeScript}
            <style>
              :root,[data-theme="dark"]{--bg:#000;--text:#ececf1;--sub:#8e8ea0;--err:#ef4146;--link:#7c3aed}
              [data-theme="light"]{--bg:#fff;--text:#1a1a1a;--sub:#6b7280;--err:#dc2626;--link:#7c3aed}
              body{background:var(--bg);color:var(--text);display:flex;align-items:center;justify-content:center;min-height:100vh;font-family:sans-serif;margin:0}
            </style>
          </head><body>
          <div style="text-align:center;">
            <h1 style="color:var(--err);margin-bottom:1rem;">Access Denied</h1>
            <p style="color:var(--sub);margin-bottom:1rem;">You need to be a workspace owner or admin.</p>
            <a href="/" style="color:var(--link);">← Back to Home</a>
          </div>
          </body></html>
        `);
      }
    }
  }

  c.set('currentUser' as never, user);
  c.set('currentWorkspace' as never, adminWorkspaceContext.currentWorkspace);
  c.set('adminWorkspaces' as never, adminWorkspaceContext.sidebarWorkspaces);
  c.set('systemWorkspace' as never, adminWorkspaceContext.systemWorkspace);

  // N4: CSRF protection for admin POST
  const csrfToken = await generateCsrfToken(sessionId!, c.env.JWT_SECRET);
  c.set('csrfToken' as never, csrfToken);

  if (c.req.method === 'POST') {
    // Clone the request to read _csrf without consuming the original body
    const clonedReq = c.req.raw.clone();
    const formData = await clonedReq.formData().catch(() => null);
    const submittedToken = formData?.get('_csrf') as string | null;
    if (!submittedToken || !(await verifyCsrfToken(sessionId!, c.env.JWT_SECRET, submittedToken))) {
      return c.html(`
        <html><head>
          ${themeScript}
          <style>
            :root,[data-theme="dark"]{--bg:#000;--text:#ececf1;--sub:#8e8ea0;--err:#ef4146;--link:#7c3aed}
            [data-theme="light"]{--bg:#fff;--text:#1a1a1a;--sub:#6b7280;--err:#dc2626;--link:#7c3aed}
            body{background:var(--bg);color:var(--text);display:flex;align-items:center;justify-content:center;min-height:100vh;font-family:sans-serif;margin:0}
          </style>
        </head><body>
        <div style="text-align:center;">
          <h1 style="color:var(--err);margin-bottom:1rem;">403 Forbidden</h1>
          <p style="color:var(--sub);margin-bottom:1rem;">Invalid or missing CSRF token. Please go back and try again.</p>
          <a href="/admin" style="color:var(--link);">← Back to Admin</a>
        </div>
        </body></html>
      `, 403);
    }
  }

  await next();

  // N4: Inject data-csrf into <body> tag for CSRF auto-injection JS
  if (c.req.method === 'GET' && c.res.headers.get('content-type')?.includes('text/html')) {
    const html = await c.res.text();
    const token = c.get('csrfToken' as never) as string;
    if (token && html.includes('<body')) {
      const injected = html.replace(/<body/i, `<body data-csrf="${token}"`);
      c.res = new Response(injected, {
        status: c.res.status,
        headers: c.res.headers,
      });
    }
  }
});

// ── Cache Flush endpoint ──
// Clears all KV-cached admin data (dashboard, system, workspaces)
admin.post('/cache/flush', async (c) => {
  const currentUser = c.get('currentUser' as never) as { id: string; role: string } | undefined;
  if (!currentUser) return c.redirect('/admin');

  // Delete known cache keys
  const keysToFlush = [
    'admin:system:snapshot',
  ];

  // Dashboard snapshots are workspace-scoped, delete the global one + user's workspaces
  keysToFlush.push('admin:dashboard:snapshot:global');

  // Also flush user's workspace cache
  keysToFlush.push(`user:workspaces:${currentUser.id}`);

  await Promise.all(keysToFlush.map(k => c.env.SESSIONS.delete(k)));

  // If super_admin, also flush workspace-scoped dashboard snapshots
  // by listing all workspace cache keys (best-effort, KV list is expensive)
  // For now we just redirect with success indicator
  return c.redirect('/admin?cache_flushed=1');
});

// Mount all sub-routers
admin.route('/', dashboard);
admin.route('/users', usersRouter);
admin.route('/members', membersRouter);
admin.route('/subscription', subscriptionRouter);
admin.route('/app-quotas', appQuotasRouter);
admin.route('/clients', clientsRouter);
admin.route('/sessions', sessionsRouter);
admin.route('/webhooks', webhooksRouter);
admin.route('/logs', logsRouter);
admin.route('/settings', settingsRouter);
admin.route('/workspaces', workspacesRouter);
admin.route('/system', systemRouter);

export { admin };
