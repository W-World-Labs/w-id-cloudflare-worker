import { Hono } from 'hono';
import type { Env } from '../../types';
import { createDb } from '../../db/client';
import { auditLogs, users } from '../../db/schema';
import { desc, eq } from 'drizzle-orm';
import { adminStyles, themeScript, sidebar, footer, scripts, escapeHtml, sensitiveValue } from './shared';

const logsRouter = new Hono<{ Bindings: Env }>();

// Audit logs page
logsRouter.get('/', async (c) => {
  const db = createDb(c.env.DB);
  const currentUser = c.get('currentUser' as never) as { id: string; role: string } | undefined;
  const userRole = currentUser?.role;

  const userWorkspaces = (c.get('adminWorkspaces' as never) as Array<{ id: string; name: string; type: string }> | undefined) || [];
  const currentWs = (c.get('currentWorkspace' as never) as { id?: string; name: string; type: string } | null | undefined) || null;
  const workspaceId = currentWs?.id ?? null;

  const logs = await db
    .select({
      log: auditLogs,
      user: users,
    })
    .from(auditLogs)
    .leftJoin(users, eq(auditLogs.userId, users.id))
    .where(workspaceId ? eq(auditLogs.workspaceId, workspaceId) : undefined)
    .orderBy(desc(auditLogs.createdAt))
    .limit(100);

  const actionLabels: Record<string, string> = {
    login: '🔓 Login',
    logout: '🔒 Logout',
    register: '✨ Register',
    password_change: '🔑 Password Changed',
    password_reset_request: '📧 Password Reset',
    mfa_setup: '🛡️ MFA Setup',
    mfa_disable: '🛡️ MFA Disabled',
    user_update: '✏️ User Updated',
    user_delete: '🗑️ User Deleted',
    session_revoke: '❌ Session Revoked',
    oauth_login: '🔗 OAuth Login',
    oauth_refresh: '🔄 Token Refresh',
  };

  function formatMetadata(log: typeof logs[0]['log']): string {
    if (!log.metadata) return '-';
    try {
      const meta = JSON.parse(log.metadata);
      if (log.action === 'oauth_login' && meta.clientName) {
        return `App: <strong>${escapeHtml(meta.clientName)}</strong>`;
      }
      if (meta.method) return `Method: ${escapeHtml(meta.method)}`;
      return Object.entries(meta).slice(0, 2).map(([k, v]) => `${escapeHtml(k)}: ${escapeHtml(String(v))}`).join(', ');
    } catch {
      return escapeHtml(log.metadata);
    }
  }

  return c.html(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Audit Logs - W-ID</title>
      ${themeScript}
      <style>${adminStyles}</style>
    </head>
    <body>
      <div class="layout">
        ${sidebar('/admin/logs', currentWs, userRole, userWorkspaces)}
        <main class="main">
          <div class="header">
            <h1>Audit Logs</h1>
          </div>

          <div class="card">
            <p style="color:var(--text-secondary);margin-bottom:1rem;">
              Recent authentication and security events. Showing last 100 entries.
            </p>

            ${logs.length > 0 ? `
              <table>
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Action</th>
                    <th>User</th>
                    <th>IP Address</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  ${logs.map(({ log, user }) => `
                    <tr>
                      <td>${new Date(log.createdAt * 1000).toLocaleString()}</td>
                      <td>${actionLabels[log.action] || log.action}</td>
                      <td>${sensitiveValue(user?.email || log.userId || '-', { kind: user?.email ? 'email' : 'id', revealLabel: 'Reveal user identity' })}</td>
                      <td>${sensitiveValue(log.ipAddress || '-', { kind: 'ip', code: true, revealLabel: 'Reveal IP address' })}</td>
                      <td style="max-width:200px;">${formatMetadata(log)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            ` : '<div class="empty">No audit logs yet.</div>'}
          </div>
          ${footer}
        </main>
      </div>
      ${scripts}
    </body>
    </html>
  `);
});

export { logsRouter };
