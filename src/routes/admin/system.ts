import { Hono } from 'hono';
import type { Env } from '../../types';
import { createDb } from '../../db/client';
import { users, sessions, oauthClients, tenants, workspaces, workspaceMembers, workspaceSubscriptions, auditLogs, webhooks } from '../../db/schema';
import { WorkspaceService } from '../../services/workspace';
import { desc, sql, eq, inArray } from 'drizzle-orm';
import { adminStyles, themeScript, footer, scripts, escapeHtml, sensitiveValue, logoBase64, sidebarThemeToggle } from './shared';
import { AuditService } from '../../services/audit';
import { getTierLimits, TIERS } from '../../config/tiers';

const systemRouter = new Hono<{ Bindings: Env }>();

// Super Admin sidebar (different from regular admin)
function superAdminSidebar(active: string) {
  const items = [
    { href: '/admin/system', icon: '🌐', label: 'System Overview' },
    { href: '/admin/system/tenants', icon: '🏢', label: 'All Tenants' },
    { href: '/admin/system/workspaces', icon: '📁', label: 'All Workspaces' },
    { href: '/admin/system/users', icon: '👥', label: 'All Users' },
    { href: '/admin/system/subscriptions', icon: '💳', label: 'Subscriptions' },
    { href: '/admin/system/activity', icon: '📊', label: 'Platform Activity' },
    { href: '/admin', icon: '←', label: 'Back to Admin' },
  ];

  return `
    <aside class="sidebar">
      <div class="sidebar-logo">
        <img src="data:image/png;base64,${logoBase64}" alt="W-ID" />
        W-ID
      </div>
      <div style="background:#dc262633;border:1px solid #dc2626;border-radius:8px;padding:0.5rem;margin-bottom:1rem;text-align:center;">
        <span style="color:var(--danger-color);font-size:0.75rem;">⚡ Super Admin Platform Control</span>
      </div>
      <nav>
        ${items.map(item => `
          <a href="${item.href}" class="nav-item ${active === item.href ? 'active' : ''}">
            <span>${item.icon}</span>
            <span>${item.label}</span>
          </a>
        `).join('')}
      </nav>
      <div style="margin-top:auto;padding-top:1rem;border-top:1px solid var(--border-color);">
        ${sidebarThemeToggle}
        <a href="/" class="nav-item">← Back to Site</a>
        <a href="/oauth/logout" class="nav-item">🚪 Logout</a>
      </div>
    </aside>
  `;
}

// Check if user is super_admin middleware
systemRouter.use('*', async (c, next) => {
  const currentUser = c.get('currentUser' as never) as { role: string } | undefined;
  if (!currentUser || currentUser.role !== 'super_admin') {
    return c.html(`
      <html><body style="background:var(--bg-primary);color:var(--text-primary);display:flex;align-items:center;justify-content:center;min-height:100vh;font-family:sans-serif;">
      <div style="text-align:center;">
        <h1 style="color:var(--danger-color);margin-bottom:1rem;">🚫 Super Admin Required</h1>
        <p style="color:var(--text-secondary);margin-bottom:1rem;">Only platform super administrators can access this area.</p>
        <a href="/admin" style="color:var(--purple-accent);">← Back to Admin</a>
      </div>
      </body></html>
    `);
  }
  await next();
});

// System Overview Dashboard
systemRouter.get('/', async (c) => {
  try {
    const db = createDb(c.env.DB);

    // D1 cost opt: Cache system stats in KV (60s TTL)
    const cacheKey = 'admin:system:snapshot';
    let stats: any = null;

    const cached = await c.env.SESSIONS.get(cacheKey);
    if (cached) {
      stats = JSON.parse(cached);
    } else {
      // Platform-wide statistics
      const [
        totalUsers,
        totalSessions,
        totalClients,
        totalTenants,
        totalWorkspaces,
        totalAuditLogs,
        totalWebhooks,
        superAdmins,
        recentUsers,
        recentActivity,
      ] = await Promise.all([
        db.select({ count: sql<number>`count(*)` }).from(users),
        db.select({ count: sql<number>`count(*)` }).from(sessions),
        db.select({ count: sql<number>`count(*)` }).from(oauthClients),
        db.select({ count: sql<number>`count(*)` }).from(tenants),
        db.select({ count: sql<number>`count(*)` }).from(workspaces),
        db.select({ count: sql<number>`count(*)` }).from(auditLogs),
        db.select({ count: sql<number>`count(*)` }).from(webhooks),
        db.select({ count: sql<number>`count(*)` }).from(users).where(eq(users.role, 'super_admin')),
        db.select().from(users).orderBy(desc(users.createdAt)).limit(5),
        db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(10),
      ]);

      // Role distribution
      const roleDistribution = await db.select({
        role: users.role,
        count: sql<number>`count(*)`
      }).from(users).groupBy(users.role);

      // Workspace type distribution
      const workspaceTypes = await db.select({
        type: workspaces.type,
        count: sql<number>`count(*)`
      }).from(workspaces).groupBy(workspaces.type);

      stats = {
        totalUsers: totalUsers[0].count,
        totalSessions: totalSessions[0].count,
        totalClients: totalClients[0].count,
        totalTenants: totalTenants[0].count,
        totalWorkspaces: totalWorkspaces[0].count,
        totalAuditLogs: totalAuditLogs[0].count,
        totalWebhooks: totalWebhooks[0].count,
        superAdmins: superAdmins[0].count,
        recentUsers,
        recentActivity,
        roleDistribution,
        workspaceTypes,
      };

      await c.env.SESSIONS.put(cacheKey, JSON.stringify(stats), { expirationTtl: 60 });
    }

    return c.html(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>System Overview - Super Admin</title>
      ${themeScript}
      <style>
        ${adminStyles}
        .super-badge { background: linear-gradient(135deg, #dc2626, #ef4444); color: white; padding: 0.25rem 0.75rem; border-radius: 9999px; font-size: 0.75rem; font-weight: 600; }
        .stat-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 1rem; margin-bottom: 2rem; }
        .stat-card-super { background: linear-gradient(135deg, #1a1a2e 0%, #16213e 100%); border: 1px solid var(--border-color); border-radius: 12px; padding: 1.25rem; }
        .stat-card-super.highlight { border-color: var(--purple-accent); box-shadow: 0 0 20px rgba(124, 58, 237, 0.2); }
        .stat-value { font-size: 1.75rem; font-weight: 700; color: var(--purple-accent); }
        .stat-value.danger { color: var(--danger-color); }
        .stat-value.success { color: var(--success-color); }
        .stat-label { color: var(--text-secondary); font-size: 0.8rem; margin-top: 0.25rem; }
        .section-title { font-size: 1.1rem; color: var(--text-primary); margin-bottom: 1rem; display: flex; align-items: center; gap: 0.5rem; }
        .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; }
        @media (max-width: 900px) { .two-col { grid-template-columns: 1fr; } }
        .activity-item { padding: 0.75rem; border-bottom: 1px solid var(--border-color); display: flex; justify-content: space-between; align-items: center; }
        .activity-item:last-child { border-bottom: none; }
        .activity-action { font-size: 0.875rem; }
        .activity-time { color: var(--text-secondary); font-size: 0.75rem; }
        .distribution-bar { display: flex; height: 24px; border-radius: 6px; overflow: hidden; margin-bottom: 0.5rem; }
        .distribution-segment { display: flex; align-items: center; justify-content: center; font-size: 0.7rem; font-weight: 600; }
      </style>
    </head>
    <body>
      <div class="layout">
        ${superAdminSidebar('/admin/system')}
        <main class="main">
          <div class="header">
            <div>
              <h1 style="display:flex;align-items:center;gap:0.75rem;">
                🌐 System Overview
                <span class="super-badge">SUPER ADMIN</span>
              </h1>
              <p style="color:var(--text-secondary);font-size:0.875rem;margin-top:0.25rem;">Platform-wide statistics and health</p>
            </div>
            <div style="text-align:right;">
              <div style="color:var(--text-secondary);font-size:0.75rem;">Last updated</div>
              <div style="color:var(--text-primary);font-size:0.875rem;">${new Date().toLocaleString()}</div>
            </div>
          </div>

          <!-- Main Stats Grid -->
          <div class="stat-grid">
            <div class="stat-card-super highlight">
              <div class="stat-value">${stats.totalUsers}</div>
              <div class="stat-label">👥 Total Users</div>
            </div>
            <div class="stat-card-super">
              <div class="stat-value success">${stats.totalSessions}</div>
              <div class="stat-label">🔑 Active Sessions</div>
            </div>
            <div class="stat-card-super">
              <div class="stat-value">${stats.totalTenants}</div>
              <div class="stat-label">🏢 Tenants</div>
            </div>
            <div class="stat-card-super">
              <div class="stat-value">${stats.totalWorkspaces}</div>
              <div class="stat-label">📁 Workspaces</div>
            </div>
            <div class="stat-card-super">
              <div class="stat-value">${stats.totalClients}</div>
              <div class="stat-label">🔗 OAuth Clients</div>
            </div>
            <div class="stat-card-super">
              <div class="stat-value">${stats.totalWebhooks}</div>
              <div class="stat-label">🔔 Webhooks</div>
            </div>
            <div class="stat-card-super">
              <div class="stat-value">${stats.totalAuditLogs}</div>
              <div class="stat-label">📋 Audit Logs</div>
            </div>
            <div class="stat-card-super">
              <div class="stat-value danger">${stats.superAdmins}</div>
              <div class="stat-label">⚡ Super Admins</div>
            </div>
          </div>

          <div class="two-col">
            <!-- Role Distribution -->
            <div class="card">
              <div class="section-title">👤 User Role Distribution</div>
              <div class="distribution-bar">
                ${stats.roleDistribution.map((r: any, i: number) => {
      const colors = ['#7c3aed', '#22c55e', '#ef4444', '#f59e0b'];
      const total = stats.roleDistribution.reduce((sum: number, x: any) => sum + x.count, 0);
      const pct = total > 0 ? (r.count / total * 100) : 0;
      return `<div class="distribution-segment" style="flex:${r.count};background:${colors[i % colors.length]};">${pct > 10 ? r.role : ''}</div>`;
    }).join('')}
              </div>
              <div style="display:flex;flex-wrap:wrap;gap:1rem;margin-top:1rem;">
                ${stats.roleDistribution.map((r: any, i: number) => {
      const colors = ['#7c3aed', '#22c55e', '#ef4444', '#f59e0b'];
      return `
                    <div style="display:flex;align-items:center;gap:0.5rem;">
                      <span style="width:12px;height:12px;border-radius:2px;background:${colors[i % colors.length]};"></span>
                      <span style="color:var(--text-secondary);font-size:0.875rem;">${r.role}: ${r.count}</span>
                    </div>
                  `;
    }).join('')}
              </div>
            </div>

            <!-- Workspace Types -->
            <div class="card">
              <div class="section-title">📁 Workspace Types</div>
              <div class="distribution-bar">
                ${stats.workspaceTypes.map((w: any, i: number) => {
      const colors = ['#3b82f6', '#8b5cf6'];
      const total = stats.workspaceTypes.reduce((sum: number, x: any) => sum + x.count, 0);
      const pct = total > 0 ? (w.count / total * 100) : 0;
      return `<div class="distribution-segment" style="flex:${w.count || 1};background:${colors[i % colors.length]};">${pct > 10 ? w.type : ''}</div>`;
    }).join('')}
              </div>
              <div style="display:flex;flex-wrap:wrap;gap:1rem;margin-top:1rem;">
                ${stats.workspaceTypes.map((w: any, i: number) => {
      const colors = ['#3b82f6', '#8b5cf6'];
      return `
                    <div style="display:flex;align-items:center;gap:0.5rem;">
                      <span style="width:12px;height:12px;border-radius:2px;background:${colors[i % colors.length]};"></span>
                      <span style="color:var(--text-secondary);font-size:0.875rem;">${w.type}: ${w.count}</span>
                    </div>
                  `;
    }).join('')}
              </div>
            </div>
          </div>

          <div class="two-col" style="margin-top:1rem;">
            <!-- Recent Users -->
            <div class="card">
              <div class="section-title">🆕 Recent Users</div>
              ${stats.recentUsers.length > 0 ? stats.recentUsers.map((user: any) => `
                <div class="activity-item">
                  <div style="display:flex;align-items:center;gap:0.75rem;">
                    ${user.avatarUrl
        ? `<img src="${escapeHtml(user.avatarUrl)}" style="width:32px;height:32px;border-radius:50%;" alt="">`
        : `<div style="width:32px;height:32px;border-radius:50%;background:var(--purple-accent);display:flex;align-items:center;justify-content:center;font-weight:600;">${escapeHtml((user.displayName || user.email)[0].toUpperCase())}</div>`
      }
                      <div>
                        <div style="font-size:0.875rem;">${escapeHtml(user.displayName || 'No name')}</div>
                      <div style="font-size:0.75rem;color:var(--text-secondary);">${sensitiveValue(user.email, { kind: 'email', revealLabel: 'Reveal user email' })}</div>
                    </div>
                  </div>
                  <span class="role-badge role-${user.role}">${user.role}</span>
                </div>
              `).join('') : '<div class="empty">No users yet</div>'}
            </div>

            <!-- Recent Activity -->
            <div class="card">
              <div class="section-title">📋 Recent Platform Activity</div>
              ${stats.recentActivity.length > 0 ? stats.recentActivity.map((log: any) => `
                <div class="activity-item">
                  <span class="activity-action">${log.action}</span>
                  <span class="activity-time">${new Date(log.createdAt * 1000).toLocaleString()}</span>
                </div>
              `).join('') : '<div class="empty">No activity yet</div>'}
            </div>
          </div>

          ${footer}
        </main>
      </div>
      ${scripts}
    </body>
    </html>
  `);
  } catch (err) {
    return c.html(`<html><body style="background:var(--bg-primary);color:var(--text-primary);padding:2rem;font-family:sans-serif;">
      <h1 style="color:var(--danger-color);">Error</h1>
      <pre style="background:var(--bg-tertiary);padding:1rem;border-radius:8px;overflow:auto;">${String(err)}</pre>
      <a href="/admin" style="color:var(--purple-accent);">← Back to Admin</a>
    </body></html>`);
  }
});

// All Tenants page
systemRouter.get('/tenants', async (c) => {
  const db = createDb(c.env.DB);
  const tenantList = await db.select().from(tenants).orderBy(desc(tenants.createdAt)).limit(100);

  return c.html(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>All Tenants - Super Admin</title>
      ${themeScript}
      <style>${adminStyles} .super-badge { background: linear-gradient(135deg, #dc2626, #ef4444); color: white; padding: 0.25rem 0.75rem; border-radius: 9999px; font-size: 0.75rem; font-weight: 600; }</style>
    </head>
    <body>
      <div class="layout">
        ${superAdminSidebar('/admin/system/tenants')}
        <main class="main">
          <div class="header">
            <h1 style="display:flex;align-items:center;gap:0.75rem;">🏢 All Tenants <span class="super-badge">SUPER ADMIN</span></h1>
          </div>
          <div class="card">
            ${tenantList.length > 0 ? `
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Slug</th>
                    <th>Custom Domain</th>
                    <th>Created</th>
                  </tr>
                </thead>
                <tbody>
                  ${tenantList.map(t => `
                    <tr>
                      <td><strong>${t.name}</strong></td>
                      <td><code style="color:var(--text-secondary);">${t.slug}</code></td>
                      <td>${t.customDomain || '<span style="color:var(--text-secondary);">—</span>'}</td>
                      <td>${new Date(t.createdAt * 1000).toLocaleDateString()}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            ` : '<div class="empty">No tenants found</div>'}
          </div>
          ${footer}
        </main>
      </div>
      ${scripts}
    </body>
    </html>
  `);
});

// All Workspaces page
systemRouter.get('/workspaces', async (c) => {
  const db = createDb(c.env.DB);

  // Get workspaces with member count
  const workspaceList = await db.select({
    id: workspaces.id,
    name: workspaces.name,
    slug: workspaces.slug,
    type: workspaces.type,
    avatarUrl: workspaces.avatarUrl,
    createdAt: workspaces.createdAt,
  }).from(workspaces).orderBy(desc(workspaces.createdAt)).limit(100);

  // Get member counts for each workspace
  const memberCounts = await db.select({
    workspaceId: workspaceMembers.workspaceId,
    count: sql<number>`count(*)`
  }).from(workspaceMembers).groupBy(workspaceMembers.workspaceId);

  const memberCountMap = new Map(memberCounts.map(m => [m.workspaceId, m.count]));

  return c.html(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>All Workspaces - Super Admin</title>
      ${themeScript}
      <style>${adminStyles} .super-badge { background: linear-gradient(135deg, #dc2626, #ef4444); color: white; padding: 0.25rem 0.75rem; border-radius: 9999px; font-size: 0.75rem; font-weight: 600; } .type-badge { padding: 0.125rem 0.5rem; border-radius: 4px; font-size: 0.75rem; } .type-personal { background: #3b82f633; color: #60a5fa; } .type-team { background: #8b5cf633; color: var(--purple-accent); }</style>
    </head>
    <body>
      <div class="layout">
        ${superAdminSidebar('/admin/system/workspaces')}
        <main class="main">
          <div class="header">
            <h1 style="display:flex;align-items:center;gap:0.75rem;">📁 All Workspaces <span class="super-badge">SUPER ADMIN</span></h1>
          </div>
          <div class="card">
            ${workspaceList.length > 0 ? `
              <table>
                <thead>
                  <tr>
                    <th>Workspace</th>
                    <th>Type</th>
                    <th>Members</th>
                    <th>Created</th>
                  </tr>
                </thead>
                <tbody>
                  ${workspaceList.map(ws => `
                    <tr>
                      <td>
                        <div style="display:flex;align-items:center;gap:0.75rem;">
                          ${ws.avatarUrl
      ? `<img src="${ws.avatarUrl}" style="width:32px;height:32px;border-radius:8px;" alt="">`
      : `<div style="width:32px;height:32px;border-radius:8px;background:var(--purple-accent);display:flex;align-items:center;justify-content:center;font-weight:600;">${ws.name[0].toUpperCase()}</div>`
    }
                          <div>
                            <div><strong>${ws.name}</strong></div>
                            <div style="font-size:0.75rem;color:var(--text-secondary);">${ws.slug}</div>
                          </div>
                        </div>
                      </td>
                      <td><span class="type-badge type-${ws.type}">${ws.type}</span></td>
                      <td>${memberCountMap.get(ws.id) || 0} members</td>
                      <td>${new Date(ws.createdAt * 1000).toLocaleDateString()}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            ` : '<div class="empty">No workspaces found</div>'}
          </div>
          ${footer}
        </main>
      </div>
      ${scripts}
    </body>
    </html>
  `);
});

// All Users page (platform-wide)
systemRouter.get('/users', async (c) => {
  const db = createDb(c.env.DB);
  const search = c.req.query('search') || '';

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
      <title>All Users - Super Admin</title>
      ${themeScript}
      <style>${adminStyles} .super-badge { background: linear-gradient(135deg, #dc2626, #ef4444); color: white; padding: 0.25rem 0.75rem; border-radius: 9999px; font-size: 0.75rem; font-weight: 600; } .role-super_admin { background: #dc262633; color: #fca5a5; }</style>
    </head>
    <body>
      <div class="layout">
        ${superAdminSidebar('/admin/system/users')}
        <main class="main">
          <div class="header">
            <h1 style="display:flex;align-items:center;gap:0.75rem;">👥 All Users <span class="super-badge">SUPER ADMIN</span></h1>
            <form method="GET" action="/admin/system/users">
              <input type="text" name="search" placeholder="Search all users..." class="search-box" value="${search}">
            </form>
          </div>
          <div class="card">
            ${userList.length > 0 ? `
              <table>
                <thead>
                  <tr>
                    <th>User</th>
                    <th>Role</th>
                    <th>Email Verified</th>
                    <th>MFA</th>
                    <th>Created</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${userList.map(user => `
                    <tr>
                      <td>
                        <div class="user-info">
                          ${user.avatarUrl
      ? `<img src="${user.avatarUrl}" class="avatar" alt="">`
      : `<div class="avatar">${(user.displayName || user.email)[0].toUpperCase()}</div>`
    }
                          <div>
                            <div>${user.displayName || 'No name'}</div>
                            <div class="user-email">${sensitiveValue(user.email, { kind: 'email', revealLabel: 'Reveal user email' })}</div>
                          </div>
                        </div>
                      </td>
                      <td><span class="role-badge role-${user.role}">${user.role}</span></td>
                      <td>${user.emailVerified ? '✅' : '❌'}</td>
                      <td>${user.mfaEnabled ? '🛡️' : '—'}</td>
                      <td>${new Date(user.createdAt * 1000).toLocaleDateString()}</td>
                      <td>
                        <a href="/admin/system/users/${user.id}" class="btn btn-primary btn-sm">View</a>
                        ${user.role !== 'super_admin' ? `
                          <form method="POST" action="/admin/system/users/${user.id}/promote" style="display:inline;" onsubmit="return confirm('Promote this user to Super Admin?')"><button type="submit" class="btn btn-secondary btn-sm">⚡ Promote</button></form>
                        ` : ''}
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            ` : '<div class="empty">No users found</div>'}
          </div>
          ${footer}
        </main>
      </div>
      ${scripts}
    </body>
    </html>
  `);
});

// Promote user to super_admin
systemRouter.post('/users/:id/promote', async (c) => {
  const db = createDb(c.env.DB);
  const userId = c.req.param('id');
  const now = Math.floor(Date.now() / 1000);

  await db.update(users)
    .set({ role: 'super_admin', updatedAt: now })
    .where(eq(users.id, userId));

  const currentUser = c.get('currentUser' as never) as { id: string };
  const audit = new AuditService(c.env.DB);
  await audit.log({
    userId: currentUser.id,
    action: 'user_promote',
    ipAddress: c.req.header('CF-Connecting-IP') ?? undefined,
    userAgent: c.req.header('User-Agent') ?? undefined,
    metadata: { targetUserId: userId },
  });

  return c.redirect('/admin/system/users?promoted=1');
});

// Demote super_admin to admin
systemRouter.post('/users/:id/demote', async (c) => {
  const db = createDb(c.env.DB);
  const userId = c.req.param('id');
  const currentUser = c.get('currentUser' as never) as { id: string };
  const now = Math.floor(Date.now() / 1000);

  // Prevent self-demotion
  if (userId === currentUser.id) {
    return c.redirect('/admin/system/users?error=cannot_demote_self');
  }

  await db.update(users)
    .set({ role: 'admin', updatedAt: now })
    .where(eq(users.id, userId));

  const audit = new AuditService(c.env.DB);
  await audit.log({
    userId: currentUser.id,
    action: 'user_demote',
    ipAddress: c.req.header('CF-Connecting-IP') ?? undefined,
    userAgent: c.req.header('User-Agent') ?? undefined,
    metadata: { targetUserId: userId },
  });

  return c.redirect('/admin/system/users?demoted=1');
});

// Super Admin User Detail Page (platform-level)
systemRouter.get('/users/:id', async (c) => {
  const db = createDb(c.env.DB);
  const userId = c.req.param('id');
  const message = c.req.query('message');
  const currentUser = c.get('currentUser' as never) as { id: string };

  const userRows = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (userRows.length === 0) {
    return c.redirect('/admin/system/users');
  }
  const user = userRows[0];

  // Get linked identities
  const { oauthIdentities } = await import('../../db/schema');
  const identities = await db.select().from(oauthIdentities)
    .where(eq(oauthIdentities.userId, userId));

  // Get user's workspace memberships
  const memberships = await db.select({
    workspace: workspaces,
    member: workspaceMembers
  }).from(workspaceMembers)
    .leftJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
    .where(eq(workspaceMembers.userId, userId));

  const providerIcons: Record<string, string> = {
    github: '🐙',
    orcid: '🎓',
    google: '🔷',
    microsoft: '🟦',
  };

  const isSelf = userId === currentUser.id;

  return c.html(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>${escapeHtml(user.displayName || user.email)} - Super Admin</title>
      ${themeScript}
      <style>
        ${adminStyles}
        .super-badge { background: linear-gradient(135deg, #dc2626, #ef4444); color: white; padding: 0.25rem 0.75rem; border-radius: 9999px; font-size: 0.75rem; font-weight: 600; }
        .role-super_admin { background: #dc262633; color: #fca5a5; }
        .alert { padding: 1rem; border-radius: 8px; margin-bottom: 1rem; }
        .alert-success { background: rgba(34,197,94,0.2); color: #86efac; }
        .alert-warning { background: #f59e0b33; color: #fbbf24; }
        .section-title { margin: 1.5rem 0 1rem; color: var(--text-secondary); font-size: 0.9rem; text-transform: uppercase; letter-spacing: 0.05em; }
        .info-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 1rem; margin-bottom: 1.5rem; }
        .info-item { background: var(--bg-primary); padding: 1rem; border-radius: 8px; }
        .info-label { color: var(--text-secondary); font-size: 0.8rem; margin-bottom: 0.25rem; }
        .info-value { color: var(--text-primary); font-size: 1rem; }
        .identity-item { display: flex; align-items: center; gap: 0.75rem; padding: 0.75rem; background: var(--bg-primary); border-radius: 8px; margin-bottom: 0.5rem; }
        .danger-zone { border: 1px solid #dc262666; border-radius: 12px; padding: 1.5rem; margin-top: 1.5rem; }
        .danger-zone h3 { color: var(--danger-color); margin-bottom: 1rem; }
      </style>
    </head>
    <body>
      <div class="layout">
        ${superAdminSidebar('/admin/system/users')}
        <main class="main">
          <div class="header">
            <h1 style="display:flex;align-items:center;gap:0.75rem;">
              User Detail
              <span class="super-badge">SUPER ADMIN</span>
            </h1>
            <a href="/admin/system/users" class="btn btn-secondary">← Back to Users</a>
          </div>

          ${message === 'saved' ? '<div class="alert alert-success">✓ User saved successfully</div>' : ''}

          <!-- User Profile Card -->
          <div class="card">
            <div class="detail-hero">
              ${user.avatarUrl ? `<img src="${escapeHtml(user.avatarUrl)}" style="width:80px;height:80px;border-radius:50%;">` : '<div style="width:80px;height:80px;border-radius:50%;background:var(--purple-accent);display:flex;align-items:center;justify-content:center;font-size:2rem;font-weight:600;">' + escapeHtml((user.displayName || user.email)[0].toUpperCase()) + '</div>'}
              <div class="detail-summary">
                <h2 style="margin:0 0 0.5rem;">${escapeHtml(user.displayName || 'No name')}</h2>
                <div style="color:var(--text-secondary);margin:0 0 0.5rem;">${sensitiveValue(user.email, { kind: 'email', revealLabel: 'Reveal user email' })}</div>
                <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
                  <span class="role-badge role-${user.role}">${user.role}</span>
                  ${user.mfaEnabled ? '<span style="background:rgba(34,197,94,0.2);color:var(--success-color);padding:0.25rem 0.5rem;border-radius:4px;">🛡️ MFA</span>' : ''}
                  ${user.emailVerified ? '<span style="background:#3b82f633;color:#60a5fa;padding:0.25rem 0.5rem;border-radius:4px;">✓ Verified</span>' : '<span style="background:#f59e0b33;color:var(--warning-color);padding:0.25rem 0.5rem;border-radius:4px;">Unverified</span>'}
                  ${isSelf ? '<span style="background:var(--purple-accent)33;color:var(--purple-accent);padding:0.25rem 0.5rem;border-radius:4px;">👤 You</span>' : ''}
                </div>
              </div>
            </div>

            <div class="info-grid">
              <div class="info-item">
                <div class="info-label">User ID</div>
                <div class="info-value">${sensitiveValue(user.id, { kind: 'id', code: true, revealLabel: 'Reveal user ID', copyable: true })}</div>
              </div>
              <div class="info-item">
                <div class="info-label">Username</div>
                <div class="info-value">${user.username || '—'}</div>
              </div>
              <div class="info-item">
                <div class="info-label">Tenant ID</div>
                <div class="info-value">${sensitiveValue(user.tenantId, { kind: 'id', code: true, revealLabel: 'Reveal tenant ID' })}</div>
              </div>
              <div class="info-item">
                <div class="info-label">Created</div>
                <div class="info-value">${new Date(user.createdAt * 1000).toLocaleString()}</div>
              </div>
              <div class="info-item">
                <div class="info-label">Last Updated</div>
                <div class="info-value">${new Date(user.updatedAt * 1000).toLocaleString()}</div>
              </div>
            </div>

            <form method="POST" action="/admin/system/users/${user.id}">
              <div class="form-group">
                <label>Display Name</label>
                <input type="text" name="displayName" value="${user.displayName || ''}">
              </div>

              <div class="form-group">
                <label>Role (Platform-level)</label>
                <select name="role" ${isSelf ? 'disabled' : ''}>
                  <option value="user" ${user.role === 'user' ? 'selected' : ''}>User</option>
                  <option value="admin" ${user.role === 'admin' ? 'selected' : ''}>Admin (Workspace)</option>
                  <option value="super_admin" ${user.role === 'super_admin' ? 'selected' : ''}>Super Admin (Platform)</option>
                </select>
                ${isSelf ? '<small style="color:#f59e0b;">Cannot change your own role</small>' : ''}
              </div>

              <button type="submit" class="btn btn-primary" ${isSelf ? 'disabled' : ''}>💾 Save Changes</button>
            </form>
          </div>

          <!-- Linked Identities -->
          <div class="card">
            <h3 class="section-title">🔗 Linked OAuth Identities</h3>
            ${identities.length > 0 ? identities.map(id => `
              <div class="identity-item">
                <span style="font-size:1.5rem;">${providerIcons[id.providerId] || '🔑'}</span>
                <div style="flex:1;">
                  <div style="font-weight:500;">${id.providerId.charAt(0).toUpperCase() + id.providerId.slice(1)}</div>
                  <div style="color:var(--text-secondary);font-size:0.85rem;">${id.providerUserId}</div>
                </div>
                <div style="color:var(--text-secondary);font-size:0.75rem;">
                  Linked ${new Date(id.createdAt * 1000).toLocaleDateString()}
                </div>
              </div>
            `).join('') : '<p style="color:var(--text-secondary);">No linked identities</p>'}
          </div>

          <!-- Workspace Memberships -->
          <div class="card">
            <h3 class="section-title">📁 Workspace Memberships</h3>
            ${memberships.length > 0 ? `
              <table>
                <thead>
                  <tr>
                    <th>Workspace</th>
                    <th>Role</th>
                    <th>Status</th>
                    <th>Joined</th>
                  </tr>
                </thead>
                <tbody>
                  ${memberships.map(m => `
                    <tr>
                      <td>${m.workspace?.name || 'Unknown'}</td>
                      <td><span class="role-badge ${m.member.role === 'owner' ? 'role-admin' : 'role-user'}">${m.member.role}</span></td>
                      <td>${m.member.status === 'active' ? '<span style="color:var(--success-color);">Active</span>' : '<span style="color:var(--danger-color);">Banned</span>'}</td>
                      <td>${new Date(m.member.joinedAt * 1000).toLocaleDateString()}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            ` : '<p style="color:var(--text-secondary);">Not a member of any workspace</p>'}
          </div>

          <!-- Danger Zone -->
          ${!isSelf ? `
            <div class="danger-zone">
              <h3>⚠️ Danger Zone</h3>
              <p style="color:var(--text-secondary);margin-bottom:1rem;">These actions are irreversible. Use with extreme caution.</p>
              <div style="display:flex;gap:1rem;flex-wrap:wrap;">
                ${user.role === 'super_admin' ? `
                  <form method="POST" action="/admin/system/users/${user.id}/demote" style="display:inline;" onsubmit="return confirm('Demote this Super Admin to regular Admin?')"><button type="submit" class="btn btn-secondary" style="border-color:var(--warning-color);color:var(--warning-color);">⬇️ Demote to Admin</button></form>
                ` : user.role !== 'super_admin' ? `
                  <form method="POST" action="/admin/system/users/${user.id}/promote" style="display:inline;" onsubmit="return confirm('Promote this user to Super Admin?')"><button type="submit" class="btn btn-secondary" style="border-color:var(--success-color);color:var(--success-color);">⚡ Promote to Super Admin</button></form>
                ` : ''}
                <form method="POST" action="/admin/system/users/${user.id}/delete" style="display:inline;" onsubmit="return confirm('Permanently delete this user? This cannot be undone!')"><button type="submit" class="btn btn-danger">🗑️ Delete User</button></form>
              </div>
            </div>
          ` : ''}

          ${footer}
        </main>
      </div>
      ${scripts}
    </body>
    </html>
  `);
});

// Update user (Super Admin)
systemRouter.post('/users/:id', async (c) => {
  const db = createDb(c.env.DB);
  const userId = c.req.param('id');
  const currentUser = c.get('currentUser' as never) as { id: string };
  const body = await c.req.parseBody();
  const now = Math.floor(Date.now() / 1000);

  // Prevent self role change
  if (userId === currentUser.id) {
    return c.redirect(`/admin/system/users/${userId}?message=cannot_edit_self`);
  }

  // Validate role against whitelist (prevent injection)
  const validRoles = ['user', 'admin', 'super_admin'];
  const requestedRole = body.role as string;
  if (!validRoles.includes(requestedRole)) {
    return c.redirect(`/admin/system/users/${userId}?message=invalid_role`);
  }

  await db.update(users).set({
    displayName: body.displayName as string || null,
    role: requestedRole,
    updatedAt: now,
  }).where(eq(users.id, userId));

  const audit = new AuditService(c.env.DB);
  await audit.log({
    userId: currentUser.id,
    action: 'user_update',
    ipAddress: c.req.header('CF-Connecting-IP') ?? undefined,
    userAgent: c.req.header('User-Agent') ?? undefined,
    metadata: { targetUserId: userId, role: body.role },
  });

  return c.redirect(`/admin/system/users/${userId}?message=saved`);
});

// Delete user (Super Admin)
systemRouter.post('/users/:id/delete', async (c) => {
  const db = createDb(c.env.DB);
  const userId = c.req.param('id');
  const currentUser = c.get('currentUser' as never) as { id: string };

  // Prevent self-deletion
  if (userId === currentUser.id) {
    return c.redirect('/admin/system/users?error=cannot_delete_self');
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

  return c.redirect('/admin/system/users?deleted=1');
});

// Platform Activity page
systemRouter.get('/activity', async (c) => {
  const db = createDb(c.env.DB);
  const logs = await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(100);

  return c.html(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Platform Activity - Super Admin</title>
      ${themeScript}
      <style>${adminStyles} .super-badge { background: linear-gradient(135deg, #dc2626, #ef4444); color: white; padding: 0.25rem 0.75rem; border-radius: 9999px; font-size: 0.75rem; font-weight: 600; }</style>
    </head>
    <body>
      <div class="layout">
        ${superAdminSidebar('/admin/system/activity')}
        <main class="main">
          <div class="header">
            <h1 style="display:flex;align-items:center;gap:0.75rem;">📊 Platform Activity <span class="super-badge">SUPER ADMIN</span></h1>
          </div>
          <div class="card">
            ${logs.length > 0 ? `
              <table>
                <thead>
                  <tr>
                    <th>Action</th>
                    <th>IP Address</th>
                    <th>User Agent</th>
                    <th>Time</th>
                  </tr>
                </thead>
                <tbody>
                  ${logs.map(log => `
                    <tr>
                      <td><strong>${log.action}</strong></td>
                      <td><code style="color:var(--text-secondary);">${log.ipAddress || '—'}</code></td>
                      <td style="max-width:300px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text-secondary);font-size:0.75rem;">${log.userAgent || '—'}</td>
                      <td>${new Date(log.createdAt * 1000).toLocaleString()}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            ` : '<div class="empty">No activity logs yet</div>'}
          </div>
          ${footer}
        </main>
      </div>
      ${scripts}
    </body>
    </html>
  `);
});

// Tier info for subscriptions
const tierInfo: Record<string, { color: string; icon: string; name: string; limits: Record<string, number> }> = {
  free: { color: '#94a3b8', icon: '⚡', name: 'Free', limits: getTierLimits('free') },
  enterprise: { color: '#7c3aed', icon: '💎', name: 'Enterprise', limits: getTierLimits('enterprise') },
};

// Super Admin - All Subscriptions page
systemRouter.get('/subscriptions', async (c) => {
  const db = createDb(c.env.DB);
  const message = c.req.query('message');

  // Get all workspaces
  const workspaceList = await db.select().from(workspaces).orderBy(desc(workspaces.createdAt)).limit(100);

  const subscriptions = workspaceList.length > 0
    ? await db
        .select()
        .from(workspaceSubscriptions)
        .where(inArray(workspaceSubscriptions.workspaceId, workspaceList.map((ws) => ws.id)))
    : [];

  const subscriptionMap = new Map(subscriptions.map((sub) => [sub.workspaceId, sub]));
  const now = Math.floor(Date.now() / 1000);
  const workspacesWithTier: { ws: typeof workspaceList[0]; tier: string }[] = workspaceList.map((ws) => {
    const sub = subscriptionMap.get(ws.id);
    const tier = sub?.expiresAt && sub.expiresAt < now ? 'free' : (sub?.tier || 'free');
    return { ws, tier };
  });

  return c.html(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>All Subscriptions - Super Admin</title>
      <style>
        ${adminStyles}
        .super-badge { background: linear-gradient(135deg, #dc2626, #ef4444); color: white; padding: 0.25rem 0.75rem; border-radius: 9999px; font-size: 0.75rem; font-weight: 600; }
        .tier-badge { padding: 0.25rem 0.75rem; border-radius: 9999px; font-size: 0.75rem; font-weight: 600; display: inline-flex; align-items: center; gap: 0.25rem; }
        .alert { padding: 1rem; border-radius: 8px; margin-bottom: 1rem; }
        .alert-success { background: rgba(34,197,94,0.2); color: #86efac; }
      </style>
    </head>
    <body>
      <div class="layout">
        ${superAdminSidebar('/admin/system/subscriptions')}
        <main class="main">
          <div class="header">
            <h1 style="display:flex;align-items:center;gap:0.75rem;">💳 All Subscriptions <span class="super-badge">SUPER ADMIN</span></h1>
          </div>
          
          ${message === 'changed' ? '<div class="alert alert-success">✓ Subscription updated successfully!</div>' : ''}
          
          <div class="card">
            ${workspacesWithTier.length > 0 ? `
              <table>
                <thead>
                  <tr>
                    <th>Workspace</th>
                    <th>Type</th>
                    <th>Current Tier</th>
                    <th>Change Tier</th>
                  </tr>
                </thead>
                <tbody>
                  ${workspacesWithTier.map(({ ws, tier }) => {
    const info = tierInfo[tier] || tierInfo.free;
    return `
                      <tr>
                        <td>
                          <div style="display:flex;align-items:center;gap:0.75rem;">
                            ${ws.avatarUrl ? `<img src="${ws.avatarUrl}" style="width:32px;height:32px;border-radius:8px;">` : `<div style="width:32px;height:32px;border-radius:8px;background:var(--purple-accent);display:flex;align-items:center;justify-content:center;font-weight:600;">${ws.name[0].toUpperCase()}</div>`}
                            <div>
                              <div><strong>${ws.name}</strong></div>
                              <div style="font-size:0.75rem;color:var(--text-secondary);">${ws.slug}</div>
                            </div>
                          </div>
                        </td>
                        <td><span style="color:var(--text-secondary);">${ws.type}</span></td>
                        <td>
                          <span class="tier-badge" style="background:${info.color}33;color:${info.color};">
                            ${info.icon} ${info.name}
                          </span>
                        </td>
                        <td>
                          <form method="POST" action="/admin/system/subscriptions/${ws.id}/change" style="display:flex;gap:0.5rem;align-items:center;">
                            <select name="tier" style="padding:0.375rem;border-radius:4px;background:var(--bg-primary);color:var(--text-primary);border:1px solid var(--border-color);">
                              ${TIERS.map((key) => {
                                const t = tierInfo[key];
                                return `
                                <option value="${key}" ${key === tier ? 'selected' : ''}>${t.icon} ${t.name}</option>
                              `;
                              }).join('')}
                            </select>
                            <button type="submit" class="btn btn-primary btn-sm">Save</button>
                          </form>
                        </td>
                      </tr>
                    `;
  }).join('')}
                </tbody>
              </table>
            ` : '<div class="empty">No workspaces found</div>'}
          </div>
          ${footer}
        </main>
      </div>
      ${scripts}
    </body>
    </html>
  `);
});

// Super Admin - Change workspace subscription
systemRouter.post('/subscriptions/:id/change', async (c) => {
  const db = createDb(c.env.DB);
  const workspaceService = new WorkspaceService(db);
  const workspaceId = c.req.param('id');
  const body = await c.req.parseBody();
  const newTier = body.tier as string;

  // Validate tier
  if (!tierInfo[newTier]) {
    return c.redirect('/admin/system/subscriptions');
  }

  const workspaceRows = await db.select().from(workspaces).where(eq(workspaces.id, workspaceId)).limit(1);
  if (workspaceRows.length === 0) {
    return c.redirect('/admin/system/subscriptions?message=error');
  }

  // Update workspace subscription using WorkspaceService
  await workspaceService.updateSubscription(workspaceId, newTier);

  return c.redirect('/admin/system/subscriptions?message=changed');
});

export { systemRouter };
