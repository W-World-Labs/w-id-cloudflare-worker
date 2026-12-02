import { Hono } from 'hono';
import type { Env } from '../../types';
import { createDb } from '../../db/client';
import { users } from '../../db/schema';
import { inArray } from 'drizzle-orm';
import { sidebar, htmlPage, escapeHtml, sensitiveValue } from './shared';
import { WorkspaceService } from '../../services/workspace';

const membersRouter = new Hono<{ Bindings: Env }>();

// Members list page
membersRouter.get('/', async (c) => {
  const currentUser = c.get('currentUser' as never) as { id: string; role: string };
  const userRole = currentUser?.role;

  const userWorkspaces = (c.get('adminWorkspaces' as never) as Array<{ id: string; name: string; type: string }> | undefined) || [];
  const currentWs = (c.get('currentWorkspace' as never) as { id: string; name: string; type: string } | null | undefined) || null;

  let membersList = '';

  if (!currentWs) {
    membersList = '<div class="empty">No workspaces found</div>';
  } else if (currentWs.type === 'personal') {
    membersList = `
      <div class="card" style="text-align:center;padding:3rem;">
        <div style="font-size:3rem;margin-bottom:1rem;">👤</div>
        <h2 style="margin-bottom:0.5rem;">Personal Workspace</h2>
        <p style="color:var(--text-secondary);">Personal workspaces don't have team members.</p>
      </div>
    `;
  } else {
    const db = createDb(c.env.DB);
    const workspaceService = new WorkspaceService(db);
    const members = await workspaceService.getMembers(currentWs.id);

    // Batch fetch user data (fix N+1 query)
    const memberUserIds = members.map(m => m.userId);
    const enrichedMembers: any[] = [];
    if (memberUserIds.length > 0) {
      const userRows = await db.select().from(users).where(inArray(users.id, memberUserIds));
      const userMap = new Map(userRows.map(u => [u.id, u]));
      for (const m of members) {
        const user = userMap.get(m.userId);
        if (user) {
          enrichedMembers.push({ ...m, user });
        }
      }
    }

    if (enrichedMembers.length === 0) {
      membersList = '<div class="empty">No members in this workspace</div>';
    } else {
      const tierOptions = ['free', 'enterprise'];
      const tierInfo: Record<string, { color: string; icon: string; name: string }> = {
        free: { color: '#94a3b8', icon: '⚡', name: 'Free' },
        enterprise: { color: '#7c3aed', icon: '💎', name: 'Enterprise' },
      };

      membersList = `
        <table>
          <thead>
            <tr>
              <th>Member</th>
              <th>Role</th>
              <th>Subscription</th>
              <th>Status</th>
              <th>Joined</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${enrichedMembers.map(m => {
        const statusColor = m.status === 'banned' ? '#ef4444' : '#22c55e';
        const statusLabel = m.status === 'banned' ? '🚫 Banned' : '✓ Active';
        const roleClass = m.role === 'owner' ? 'role-admin' : 'role-user';
        const memberTier = (m as any).tier || 'free';
        return `
                <tr style="${m.status === 'banned' ? 'opacity:0.6;' : ''}">
                  <td>
                    <div class="user-info">
                      ${m.user.avatarUrl
            ? `<img src="${escapeHtml(m.user.avatarUrl)}" class="avatar" style="width:32px;height:32px;border-radius:50%;">`
            : `<div class="avatar">${escapeHtml((m.user.displayName || m.user.email)[0].toUpperCase())}</div>`
          }
                        <div>
                          <div>${escapeHtml(m.user.displayName || 'No name')}</div>
                        <div class="user-email">${sensitiveValue(m.user.email, { kind: 'email', revealLabel: 'Reveal member email' })}</div>
                      </div>
                    </div>
                  </td>
                  <td><span class="role-badge ${roleClass}">${m.role}</span></td>
                  <td>
                    <form method="POST" action="/admin/members/${m.userId}/tier" style="display:flex;gap:0.25rem;align-items:center;">
                      <select name="tier" style="padding:0.25rem 0.5rem;background:var(--bg-primary);color:var(--text-primary);border:1px solid var(--border-color);border-radius:4px;font-size:0.8rem;">
                        ${tierOptions.map(t => `
                          <option value="${t}" ${t === memberTier ? 'selected' : ''} style="color:${tierInfo[t].color};">${tierInfo[t].icon} ${tierInfo[t].name}</option>
                        `).join('')}
                      </select>
                      <button type="submit" class="btn btn-sm btn-primary" style="padding:0.2rem 0.5rem;">Save</button>
                    </form>
                  </td>
                  <td><span style="color:${statusColor};">${statusLabel}</span></td>
                  <td>${new Date(m.joinedAt * 1000).toLocaleDateString()}</td>
                  <td>
                    ${m.role !== 'owner' ? `
                      ${m.status === 'banned'
              ? `<form method="POST" action="/admin/members/${m.userId}/unban" style="display:inline;">
                            <button type="submit" class="btn btn-sm btn-primary">Unban</button>
                          </form>`
              : `<form method="POST" action="/admin/members/${m.userId}/ban" style="display:inline;">
                            <button type="submit" class="btn btn-sm btn-secondary">Ban</button>
                          </form>`
            }
                    ` : ''}
                  </td>
                </tr>
              `;
      }).join('')}
          </tbody>
        </table>
      `;
    }
  }

  const content = `
    <div class="layout">
      ${sidebar('/admin/members', currentWs, userRole, userWorkspaces)}
      <main class="main">
        <div class="header">
          <div>
            <h1>Workspace Members</h1>
            <p style="color:var(--text-secondary);margin-top:0.25rem;">${currentWs?.name || 'Select a workspace'}</p>
          </div>
        </div>
        
        <div class="card">
          ${membersList}
        </div>
      </main>
    </div>
  `;

  return c.html(htmlPage('Members', content));
});

// Ban member
membersRouter.post('/:userId/ban', async (c) => {
  const userId = c.req.param('userId');
  const currentWs = (c.get('currentWorkspace' as never) as { id?: string } | null | undefined) || null;

  if (currentWs?.id) {
    const db = createDb(c.env.DB);
    const workspaceService = new WorkspaceService(db);
    await workspaceService.updateMemberStatus(currentWs.id, userId, 'banned');
  }

  return c.redirect('/admin/members');
});

// Unban member
membersRouter.post('/:userId/unban', async (c) => {
  const userId = c.req.param('userId');
  const currentWs = (c.get('currentWorkspace' as never) as { id?: string } | null | undefined) || null;

  if (currentWs?.id) {
    const db = createDb(c.env.DB);
    const workspaceService = new WorkspaceService(db);
    await workspaceService.updateMemberStatus(currentWs.id, userId, 'active');
  }

  return c.redirect('/admin/members');
});

// Update member tier
membersRouter.post('/:userId/tier', async (c) => {
  const userId = c.req.param('userId');
  const body = await c.req.parseBody();
  const tier = body.tier as string;

  const validTiers = ['free', 'enterprise'];
  if (!validTiers.includes(tier)) {
    return c.redirect('/admin/members');
  }

  const currentWs = (c.get('currentWorkspace' as never) as { id?: string } | null | undefined) || null;

  if (currentWs?.id) {
    const db = createDb(c.env.DB);
    const workspaceService = new WorkspaceService(db);
    await workspaceService.updateMemberTier(currentWs.id, userId, tier);
  }

  return c.redirect('/admin/members');
});

export { membersRouter };
