import { Hono } from 'hono';
import type { Env } from '../../types';
import { createDb } from '../../db/client';
import { users, sessions, oauthClients } from '../../db/schema';
import { desc, eq, inArray, sql } from 'drizzle-orm';
import { adminStyles, themeScript, sidebar, footer, scripts, escapeHtml, sensitiveValue } from './shared';
import { WorkspaceService } from '../../services/workspace';

const dashboard = new Hono<{ Bindings: Env }>();

// Dashboard page
dashboard.get('/', async (c) => {
  const currentUser = c.get('currentUser' as never) as { id: string; role: string } | undefined;
  const userRole = currentUser?.role;
  const userWorkspaces = (c.get('adminWorkspaces' as never) as Array<{ id: string; name: string; type: string }> | undefined) || [];
  const currentWs = (c.get('currentWorkspace' as never) as { id?: string; name: string; type: string } | null | undefined) || null;

  // D1 cost opt: Cache dashboard stats in KV (60s TTL)
  const cacheKey = `admin:dashboard:snapshot:${currentWs?.id || 'global'}`;
  let statsData: any = null;

  const cached = await c.env.SESSIONS.get(cacheKey);
  if (cached) {
    statsData = JSON.parse(cached);
  } else {
    const db = createDb(c.env.DB);
    const workspaceService = new WorkspaceService(db);
    const members = currentWs?.id ? await workspaceService.getMembers(currentWs.id) : [];
    const memberUserIds = members.map((member) => member.userId);
    const userCount = currentWs?.id
      ? [{ count: memberUserIds.length }]
      : await db.select({ count: sql<number>`count(*)` }).from(users);
    const sessionCount = currentWs?.id
      ? memberUserIds.length > 0
        ? await db.select({ count: sql<number>`count(*)` }).from(sessions).where(inArray(sessions.userId, memberUserIds))
        : [{ count: 0 }]
      : await db.select({ count: sql<number>`count(*)` }).from(sessions);
    const clientCount = currentWs?.id
      ? await db.select({ count: sql<number>`count(*)` }).from(oauthClients).where(eq(oauthClients.workspaceId, currentWs.id))
      : await db.select({ count: sql<number>`count(*)` }).from(oauthClients);
    const recentUsers = currentWs?.id
      ? memberUserIds.length > 0
        ? await db.select().from(users).where(inArray(users.id, memberUserIds)).orderBy(desc(users.createdAt)).limit(5)
        : []
      : await db.select().from(users).orderBy(desc(users.createdAt)).limit(5);

    statsData = {
      userCount: userCount[0].count,
      sessionCount: sessionCount[0].count,
      clientCount: clientCount[0].count,
      recentUsers,
    };

    await c.env.SESSIONS.put(cacheKey, JSON.stringify(statsData), { expirationTtl: 60 });
  }

  return c.html(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Dashboard - W-ID</title>
      ${themeScript}
      <style>${adminStyles}</style>
    </head>
    <body>
      <div class="layout">
        ${sidebar('/admin', currentWs, userRole, userWorkspaces)}
        <main class="main">
          <div class="header">
            <h1>Dashboard</h1>
          </div>
          
          ${statsData.clientCount === 0 ? `
          <div style="background:linear-gradient(135deg, rgba(16,163,127,0.08), rgba(124,58,237,0.06)); border:1px solid rgba(16,163,127,0.2); border-radius:12px; padding:1.5rem; margin-bottom:2rem;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:1rem;">
              <div>
                <h3 style="font-size:1rem; font-weight:600;">👋 Welcome! Complete your setup</h3>
                <p style="font-size:0.82rem; color:var(--text-secondary); margin-top:0.25rem;">Finish these steps to start authenticating users with W-ID.</p>
              </div>
              <div style="font-size:0.75rem; color:var(--accent-color); font-weight:600;">0/3</div>
            </div>
            <div style="display:flex; gap:0.75rem; flex-wrap:wrap;">
              <a href="/admin/settings" style="flex:1; min-width:160px; display:flex; align-items:center; gap:0.75rem; padding:0.75rem 1rem; background:var(--bg-primary); border:1px solid var(--border-color); border-radius:8px; text-decoration:none; color:var(--text-primary); transition:all 0.15s;" onmouseover="this.style.borderColor='var(--accent-color)'" onmouseout="this.style.borderColor='var(--border-color)'">
                <span style="font-size:1.25rem;">✉️</span>
                <div>
                  <div style="font-size:0.82rem; font-weight:600;">Configure Email</div>
                  <div style="font-size:0.72rem; color:var(--text-secondary);">Set up sender for login links</div>
                </div>
              </a>
              <a href="/admin/clients/new" style="flex:1; min-width:160px; display:flex; align-items:center; gap:0.75rem; padding:0.75rem 1rem; background:var(--bg-primary); border:1px solid var(--border-color); border-radius:8px; text-decoration:none; color:var(--text-primary); transition:all 0.15s;" onmouseover="this.style.borderColor='var(--accent-color)'" onmouseout="this.style.borderColor='var(--border-color)'">
                <span style="font-size:1.25rem;">🔑</span>
                <div>
                  <div style="font-size:0.82rem; font-weight:600;">Create OAuth Client</div>
                  <div style="font-size:0.72rem; color:var(--text-secondary);">Get your Client ID & Secret</div>
                </div>
              </a>
              <a href="/docs/sdk" style="flex:1; min-width:160px; display:flex; align-items:center; gap:0.75rem; padding:0.75rem 1rem; background:var(--bg-primary); border:1px solid var(--border-color); border-radius:8px; text-decoration:none; color:var(--text-primary); transition:all 0.15s;" onmouseover="this.style.borderColor='var(--accent-color)'" onmouseout="this.style.borderColor='var(--border-color)'">
                <span style="font-size:1.25rem;">📦</span>
                <div>
                  <div style="font-size:0.82rem; font-weight:600;">Integrate SDK</div>
                  <div style="font-size:0.72rem; color:var(--text-secondary);">Add 3 lines of JavaScript</div>
                </div>
              </a>
            </div>
          </div>
          ` : ''}

          <div class="stats">
            <div class="stat-card">
              <div class="stat-value">${statsData.userCount}</div>
              <div class="stat-label">Total Users</div>
            </div>
            <div class="stat-card">
              <div class="stat-value">${statsData.sessionCount}</div>
              <div class="stat-label">Active Sessions</div>
            </div>
            <div class="stat-card">
              <div class="stat-value">${statsData.clientCount}</div>
              <div class="stat-label">OAuth Clients</div>
            </div>
          </div>
          
          <div class="card">
            <h2 style="margin-bottom:1rem;">Recent Users</h2>
            ${statsData.recentUsers.length > 0 ? `
              <table>
                <thead>
                  <tr>
                    <th>User</th>
                    <th>Role</th>
                    <th>Joined</th>
                  </tr>
                </thead>
                <tbody>
                  ${statsData.recentUsers.map((user: any) => `
                    <tr>
                      <td>
                        <div class="user-info">
                          ${user.avatarUrl
      ? `<img src="${escapeHtml(user.avatarUrl)}" class="avatar" alt="">`
      : `<div class="avatar">${escapeHtml((user.displayName || user.email)[0].toUpperCase())}</div>`
    }
                          <div>
                            <div>${escapeHtml(user.displayName || 'No name')}</div>
                            <div class="user-email">${sensitiveValue(user.email, { kind: 'email', revealLabel: 'Reveal user email' })}</div>
                          </div>
                        </div>
                      </td>
                      <td><span class="role-badge role-${user.role}">${user.role}</span></td>
                      <td>${new Date(user.createdAt * 1000).toLocaleDateString()}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            ` : '<div class="empty">No users yet</div>'}
          </div>
          ${footer}
        </main>
      </div>
      ${scripts}
    </body>
    </html>
  `);
});

export { dashboard };
