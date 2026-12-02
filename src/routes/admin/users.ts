import { Hono } from 'hono';
import type { Env } from '../../types';
import { createDb } from '../../db/client';
import { users } from '../../db/schema';
import { desc, eq, sql } from 'drizzle-orm';
import { adminStyles, themeScript, sidebar, footer, scripts, escapeHtml, sensitiveValue } from './shared';
import { AuditService } from '../../services/audit';

const usersRouter = new Hono<{ Bindings: Env }>();

// Users list page
usersRouter.get('/', async (c) => {
  const db = createDb(c.env.DB);
  const currentUser = c.get('currentUser' as never) as { id: string; role: string } | undefined;
  const userRole = currentUser?.role;

  // N8: Global user management requires super_admin
  if (userRole !== 'super_admin') {
    return c.html('<html><body style="background:#000;color:#ececf1;display:flex;align-items:center;justify-content:center;min-height:100vh;font-family:sans-serif;"><div style="text-align:center;"><h1 style="color:#ef4146;">Access Denied</h1><p style="color:#8e8ea0;">Super Admin privileges required for user management.</p><a href="/admin" style="color:#7c3aed;">← Back to Admin</a></div></body></html>', 403);
  }

  const search = c.req.query('search') || '';

  const userWorkspaces = (c.get('adminWorkspaces' as never) as Array<{ id: string; name: string; type: string }> | undefined) || [];
  const currentWs = (c.get('currentWorkspace' as never) as { id?: string; name: string; type: string } | null | undefined) || null;

  let userList;
  if (search) {
    userList = await db.select().from(users).where(
      sql`${users.email} LIKE ${'%' + search + '%'} OR ${users.displayName} LIKE ${'%' + search + '%'}`
    ).orderBy(desc(users.createdAt)).limit(100);
  } else {
    userList = await db.select().from(users).orderBy(desc(users.createdAt)).limit(100);
  }

  return c.html(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Users - W-ID</title>
      ${themeScript}
      <style>${adminStyles}</style>
    </head>
    <body>
      <div class="layout">
        ${sidebar('/admin/users', currentWs, userRole, userWorkspaces)}
        <main class="main">
          <div class="header">
            <h1>Users</h1>
            <form method="GET" action="/admin/users">
              <input type="text" name="search" placeholder="Search users..." class="search-box" value="${escapeHtml(search)}">
            </form>
          </div>

          <div class="card">
            ${userList.length > 0 ? `
              <table>
                <thead>
                  <tr>
                    <th>User</th>
                    <th>Role</th>
                    <th>Subscription</th>
                    <th>Email Verified</th>
                    <th>Joined</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${userList.map(user => {
    const userTier = (user as any).tier || 'free';
    const tierOptions = ['free', 'enterprise'];
    const tierInfo: Record<string, { color: string; icon: string; name: string }> = {
      free: { color: '#94a3b8', icon: '⚡', name: 'Free' },
      enterprise: { color: '#7c3aed', icon: '💎', name: 'Enterprise' },
    };
    return `
                    <tr>
                      <td>
                        <div class="user-info">
                          ${user.avatarUrl ? `<img src="${escapeHtml(user.avatarUrl)}" class="avatar" alt="">` : '<div class="avatar"></div>'}
                          <div>
                            <div>${escapeHtml(user.displayName || 'No name')}</div>
                            <div class="user-email">${sensitiveValue(user.email, { kind: 'email', revealLabel: 'Reveal user email' })}</div>
                          </div>
                        </div>
                      </td>
                      <td><span class="role-badge role-${user.role}">${user.role}</span></td>
                      <td>
                        <form method="POST" action="/admin/users/${user.id}/tier" style="display:flex;gap:0.25rem;align-items:center;">
                          <select name="tier" style="padding:0.25rem 0.5rem;background:var(--bg-primary);color:var(--text-primary);border:1px solid var(--border-color);border-radius:4px;font-size:0.8rem;">
                            ${tierOptions.map(t => `
                              <option value="${t}" ${t === userTier ? 'selected' : ''}>${tierInfo[t].icon} ${tierInfo[t].name}</option>
                            `).join('')}
                          </select>
                          <button type="submit" class="btn btn-sm btn-primary" style="padding:0.2rem 0.5rem;">Save</button>
                        </form>
                      </td>
                      <td>${user.emailVerified ? '✅' : '❌'}</td>
                      <td>${new Date(user.createdAt * 1000).toLocaleDateString()}</td>
                      <td>
                        <a href="/admin/users/${user.id}" class="btn btn-primary btn-sm">Edit</a>
                      </td>
                    </tr>
                  `}).join('')}
                </tbody>
              </table>
            ` : '<div class="empty">No users found</div>'}
          </div>
        ${footer}</main>
      </div>
    ${scripts}</body>
    </html>
  `);
});

// User detail/edit page
usersRouter.get('/:id', async (c) => {
  const db = createDb(c.env.DB);
  const currentUser = c.get('currentUser' as never) as { id: string; role: string } | undefined;
  const userRole = currentUser?.role;

  // A5: User detail requires super_admin
  if (userRole !== 'super_admin') {
    return c.html('<html><body style="background:#000;color:#ececf1;display:flex;align-items:center;justify-content:center;min-height:100vh;font-family:sans-serif;"><div style="text-align:center;"><h1 style="color:#ef4146;">Access Denied</h1><p style="color:#8e8ea0;">Super Admin privileges required to view user details.</p><a href="/admin" style="color:#7c3aed;">← Back to Admin</a></div></body></html>', 403);
  }

  const userId = c.req.param('id');
  const message = c.req.query('message');

  // Get workspaces for sidebar (KV cached)
  const userWorkspaces = (c.get('adminWorkspaces' as never) as Array<{ id: string; name: string; type: string }> | undefined) || [];
  const currentWs = (c.get('currentWorkspace' as never) as { id?: string; name: string; type: string } | null | undefined) || null;

  const userRows = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (userRows.length === 0) {
    return c.redirect('/admin/users');
  }
  const user = userRows[0];

  // Get linked identities
  const { oauthIdentities, auditLogs, sessions } = await import('../../db/schema');
  const identities = await db.select().from(oauthIdentities)
    .where(eq(oauthIdentities.userId, userId));

  // Get recent OAuth logins
  const oauthLogins = await db.select().from(auditLogs)
    .where(sql`${auditLogs.userId} = ${userId} AND ${auditLogs.action} = 'oauth_login'`)
    .orderBy(desc(auditLogs.createdAt))
    .limit(10);

  // Get active sessions
  const userSessions = await db.select().from(sessions)
    .where(eq(sessions.userId, userId))
    .orderBy(desc(sessions.createdAt))
    .limit(10);

  const providerIcons: Record<string, string> = {
    github: '🐙',
    orcid: '🎓',
    google: '🔷',
    microsoft: '🟦',
  };

  return c.html(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>User Detail - W-ID Admin</title>
      ${themeScript}
      <style>${adminStyles}
        .empty-state { color: var(--text-secondary); padding: 1rem 0; }
      </style>
    </head>
    <body>
      <div class="layout">
        ${sidebar('/admin/users', currentWs, userRole, userWorkspaces)}
        <main class="main">
          <div class="header">
            <h1>User Detail</h1>
            <a href="/admin/users" class="btn btn-secondary">← Back to Users</a>
          </div>

          ${message === 'saved' ? '<div class="alert alert-success">✓ User saved successfully</div>' : ''}

          <!-- User Profile Card -->
          <div class="card">
            <div class="detail-hero">
              ${user.avatarUrl ? `<img src="${escapeHtml(user.avatarUrl)}" style="width:80px;height:80px;border-radius:50%;">` : '<div style="width:80px;height:80px;border-radius:50%;background:var(--border-color);"></div>'}
              <div class="detail-summary">
                <h2 style="margin:0 0 0.5rem;">${escapeHtml(user.displayName || 'No name')}</h2>
                <div style="color:var(--text-secondary);margin:0 0 0.5rem;">${sensitiveValue(user.email, { kind: 'email', revealLabel: 'Reveal user email' })}</div>
                <span class="role-badge role-${escapeHtml(user.role)}">${escapeHtml(user.role)}</span>
                ${user.mfaEnabled ? '<span style="background:#22c55e33;color:var(--success-color);padding:0.25rem 0.5rem;border-radius:4px;margin-left:0.5rem;">🛡️ MFA</span>' : ''}
              </div>
            </div>

            <div class="info-grid">
              <div class="info-item">
                <div class="info-label">User ID</div>
                <div class="info-value">${sensitiveValue(user.id, { kind: 'id', code: true, revealLabel: 'Reveal user ID', copyable: true })}</div>
              </div>
              <div class="info-item">
                <div class="info-label">Username</div>
                <div class="info-value">${escapeHtml(user.username || '-')}</div>
              </div>
              <div class="info-item">
                <div class="info-label">Email Verified</div>
                <div class="info-value">${user.emailVerified ? '✅ Yes' : '❌ No'}</div>
              </div>
              <div class="info-item">
                <div class="info-label">Joined</div>
                <div class="info-value">${new Date(user.createdAt * 1000).toLocaleString()}</div>
              </div>
              <div class="info-item">
                <div class="info-label">Last Updated</div>
                <div class="info-value">${new Date(user.updatedAt * 1000).toLocaleString()}</div>
              </div>
            </div>

            <form method="POST" action="/admin/users/${user.id}">
              <div class="form-group">
                <label>Display Name</label>
                <input type="text" name="displayName" value="${escapeHtml(user.displayName || '')}">
              </div>

              <div class="form-group">
                <label>Role</label>
                <select name="role">
                  <option value="user" ${user.role === 'user' ? 'selected' : ''}>User</option>
                  <option value="admin" ${user.role === 'admin' ? 'selected' : ''}>Admin</option>
                </select>
              </div>

              <div style="display:flex;gap:1rem;">
                <button type="submit" class="btn btn-primary">Save Changes</button>
                <button type="submit" formaction="/admin/users/${user.id}/delete" formmethod="POST" class="btn btn-danger" onclick="return confirm('Delete this user?')">Delete User</button>
              </div>
            </form>
          </div>

          <!-- Linked Identities -->
          <div class="card">
            <h3 class="section-title">🔗 Linked Identities</h3>
            ${identities.length > 0 ? identities.map(id => `
              <div class="identity-item">
                <span>${providerIcons[id.providerId] || '🔑'}</span>
                <div style="flex:1;">
                  <div>${id.providerId.charAt(0).toUpperCase() + id.providerId.slice(1)}</div>
                  <div style="color:var(--text-secondary);font-size:0.85rem;">${escapeHtml(id.providerUserId)}</div>
                </div>
                <div style="color:var(--text-secondary);font-size:0.85rem;">
                  Linked ${new Date(id.createdAt * 1000).toLocaleDateString()}
                </div>
              </div>
            `).join('') : '<p class="empty-state">No linked identities</p>'}
          </div>

          <!-- OAuth Login History -->
          <div class="card">
            <h3 class="section-title">📱 Recent OAuth Logins</h3>
            ${oauthLogins.length > 0 ? `
              <table>
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Application</th>
                    <th>IP Address</th>
                  </tr>
                </thead>
                <tbody>
                  ${oauthLogins.map(log => {
    let appName = '-';
    try { const m = JSON.parse(log.metadata || '{}'); appName = m.clientName || '-'; } catch { }
    return `
                      <tr>
                        <td>${new Date(log.createdAt * 1000).toLocaleString()}</td>
                        <td><strong>${escapeHtml(appName)}</strong></td>
                        <td>${sensitiveValue(log.ipAddress || '-', { kind: 'ip', code: true, revealLabel: 'Reveal IP address' })}</td>
                      </tr>
                    `;
  }).join('')}
                </tbody>
              </table>
            ` : '<p class="empty-state">No OAuth login history</p>'}
          </div>

          <!-- Active Sessions -->
          <div class="card">
            <h3 class="section-title">💻 Active Sessions</h3>
            ${userSessions.length > 0 ? `
              <table>
                <thead>
                  <tr>
                    <th>Session ID</th>
                    <th>Last Active</th>
                    <th>IP Address</th>
                  </tr>
                </thead>
                <tbody>
                  ${userSessions.map(s => `
                    <tr>
                      <td>${sensitiveValue(s.id, { kind: 'id', code: true, revealLabel: 'Reveal session ID', copyable: true })}</td>
                      <td>${new Date(s.createdAt * 1000).toLocaleString()}</td>
                      <td>${sensitiveValue(s.ipAddress || '-', { kind: 'ip', code: true, revealLabel: 'Reveal IP address' })}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            ` : '<p class="empty-state">No active sessions</p>'}
          </div>
        ${footer}</main>
      </div>
    ${scripts}</body>
    </html>
  `);
});

// Update user
usersRouter.post('/:id', async (c) => {
  const db = createDb(c.env.DB);
  const currentUser = c.get('currentUser' as never) as { id: string; role: string };

  // N8: Editing users requires super_admin
  if (currentUser.role !== 'super_admin') {
    return c.html('Access Denied', 403);
  }

  const userId = c.req.param('id');
  const body = await c.req.parseBody();

  await db.update(users).set({
    displayName: body.displayName as string || null,
    role: body.role as string,
    updatedAt: Math.floor(Date.now() / 1000),
  }).where(eq(users.id, userId));

  const audit = new AuditService(c.env.DB);
  await audit.log({
    userId: currentUser.id,
    action: 'user_update',
    ipAddress: c.req.header('CF-Connecting-IP') ?? undefined,
    userAgent: c.req.header('User-Agent') ?? undefined,
    metadata: { targetUserId: userId, role: body.role },
  });

  return c.redirect(`/admin/users/${userId}?message=saved`);
});

// Delete user
usersRouter.post('/:id/delete', async (c) => {
  const db = createDb(c.env.DB);
  const currentUser = c.get('currentUser' as never) as { id: string; role: string };

  // N8: Deleting users requires super_admin
  if (currentUser.role !== 'super_admin') {
    return c.html('Access Denied', 403);
  }

  const userId = c.req.param('id');

  if (userId === currentUser.id) {
    return c.redirect('/admin/users?message=cannot_delete_self');
  }

  // N2: Save user info before delete for webhook payload
  const userRows = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  const deletedUser = userRows[0];

  await db.delete(users).where(eq(users.id, userId));

  const audit = new AuditService(c.env.DB);
  await audit.log({
    userId: currentUser.id,
    action: 'user_delete',
    ipAddress: c.req.header('CF-Connecting-IP') ?? undefined,
    userAgent: c.req.header('User-Agent') ?? undefined,
    metadata: { targetUserId: userId },
  });

  // N2: Trigger user.deleted webhook
  if (deletedUser) {
    try {
      const { WebhookService } = await import('../../services/webhook');
      const webhookSvc = new WebhookService(db, c.env.ENCRYPTION_KEY);
      await webhookSvc.trigger(deletedUser.tenantId, 'user.deleted', {
        userId: deletedUser.id,
        email: deletedUser.email,
        deletedBy: currentUser.id,
      });
    } catch { /* webhook failure should not block deletion */ }
  }

  return c.redirect('/admin/users?message=deleted');
});

// Update user subscription tier
usersRouter.post('/:id/tier', async (c) => {
  const db = createDb(c.env.DB);
  const currentUser = c.get('currentUser' as never) as { id: string; role: string };

  // N8: Changing user tier requires super_admin
  if (currentUser.role !== 'super_admin') {
    return c.html('Access Denied', 403);
  }

  const userId = c.req.param('id');
  const body = await c.req.parseBody();
  const tier = body.tier as string;

  const validTiers = ['free', 'enterprise'];
  if (!validTiers.includes(tier)) {
    return c.redirect('/admin/users');
  }

  await db.update(users).set({
    tier: tier,
    updatedAt: Math.floor(Date.now() / 1000),
  } as any).where(eq(users.id, userId));

  return c.redirect('/admin/users');
});

export { usersRouter };
