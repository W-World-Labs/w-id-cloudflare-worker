import { Hono } from 'hono';
import type { Env } from '../../types';
import { createDb } from '../../db/client';
import { sessions, users } from '../../db/schema';
import { desc, eq } from 'drizzle-orm';
import { adminStyles, themeScript, sidebar, footer, scripts, sensitiveValue } from './shared';
import { AuditService } from '../../services/audit';

const sessionsRouter = new Hono<{ Bindings: Env }>();

// Sessions list page
sessionsRouter.get('/', async (c) => {
  const db = createDb(c.env.DB);
  const currentUser = c.get('currentUser' as never) as { id: string; role: string } | undefined;
  const userRole = currentUser?.role;

  // N8: Global session management requires super_admin
  if (userRole !== 'super_admin') {
    return c.html('<html><body style="background:#000;color:#ececf1;display:flex;align-items:center;justify-content:center;min-height:100vh;font-family:sans-serif;"><div style="text-align:center;"><h1 style="color:#ef4146;">Access Denied</h1><p style="color:#8e8ea0;">Super Admin privileges required for session management.</p><a href="/admin" style="color:#7c3aed;">← Back to Admin</a></div></body></html>', 403);
  }

  const userWorkspaces = (c.get('adminWorkspaces' as never) as Array<{ id: string; name: string; type: string }> | undefined) || [];
  const currentWs = (c.get('currentWorkspace' as never) as { id?: string; name: string; type: string } | null | undefined) || null;

  const sessionList = await db
    .select({
      session: sessions,
      user: users,
    })
    .from(sessions)
    .leftJoin(users, eq(sessions.userId, users.id))
    .orderBy(desc(sessions.createdAt))
    .limit(100);

  return c.html(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Sessions - W-ID</title>
      ${themeScript}
      <style>${adminStyles}</style>
    </head>
    <body>
      <div class="layout">
        ${sidebar('/admin/sessions', currentWs, userRole, userWorkspaces)}
        <main class="main">
          <div class="header">
            <h1>Active Sessions</h1>
          </div>

          <div class="card">
            ${sessionList.length > 0 ? `
              <table>
                <thead>
                  <tr>
                    <th>User</th>
                    <th>IP Address</th>
                    <th>User Agent</th>
                    <th>Last Active</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${sessionList.map(({ session, user }) => `
                    <tr>
                      <td>${sensitiveValue(user?.email || 'Unknown', { kind: 'email', revealLabel: 'Reveal session user email' })}</td>
                      <td>${sensitiveValue(session.ipAddress || 'N/A', { kind: 'ip', code: true, revealLabel: 'Reveal IP address' })}</td>
                      <td style="max-width:280px;">${sensitiveValue(session.userAgent || 'N/A', { kind: 'userAgent', revealLabel: 'Reveal user agent' })}</td>
                      <td>${new Date(session.createdAt * 1000).toLocaleString()}</td>
                      <td>
                        <form method="POST" action="/admin/sessions/${session.id}/revoke" style="display:inline;">
                          <button type="submit" class="btn btn-danger btn-sm" onclick="return confirm('Revoke this session?')">Revoke</button>
                        </form>
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            ` : '<div class="empty">No active sessions</div>'}
          </div>
          ${footer}
        </main>
      </div>
      ${scripts}
    </body>
    </html>
  `);
});

// Revoke session (POST only for CSRF protection)
sessionsRouter.post('/:id/revoke', async (c) => {
  const db = createDb(c.env.DB);
  const currentUser = c.get('currentUser' as never) as { id: string; role: string };

  // N8: Revoking sessions requires super_admin
  if (currentUser.role !== 'super_admin') {
    return c.html('Access Denied', 403);
  }

  const sessionId = c.req.param('id');

  await db.delete(sessions).where(eq(sessions.id, sessionId));
  await c.env.SESSIONS.delete(`session:${sessionId}`);

  const audit = new AuditService(c.env.DB);
  await audit.log({
    userId: currentUser.id,
    action: 'session_revoke',
    ipAddress: c.req.header('CF-Connecting-IP') ?? undefined,
    userAgent: c.req.header('User-Agent') ?? undefined,
    metadata: { revokedSessionId: sessionId },
  });

  return c.redirect('/admin/sessions');
});

export { sessionsRouter };
