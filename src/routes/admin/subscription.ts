import { Hono } from 'hono';
import type { Env } from '../../types';
import { createDb } from '../../db/client';
import { sidebar, htmlPage, adminStyles, themeScript, footer, scripts } from './shared';
import { getTierLimits } from '../../config/tiers';
import { WorkspaceService } from '../../services/workspace';

const subscriptionRouter = new Hono<{ Bindings: Env }>();

const tierInfo: Record<string, { color: string; icon: string; name: string; price: string; limits: Record<string, number> }> = {
  free: {
    color: '#94a3b8',
    icon: '⚡',
    name: 'Free',
    price: '$0/month',
    limits: getTierLimits('free')
  },
  enterprise: {
    color: '#7c3aed',
    icon: '💎',
    name: 'Enterprise',
    price: 'Contact Us',
    limits: getTierLimits('enterprise')
  }
};

const resourceLabels: Record<string, string> = {
  events: 'Events',
  storage_mb: 'Storage (MB)',
  api_calls: 'API Calls',
  oauth_clients: 'OAuth Clients'
};

// Subscription page with tier selection
subscriptionRouter.get('/', async (c) => {
  const currentUser = c.get('currentUser' as never) as { id: string; role: string };
  const userRole = currentUser?.role;
  const db = createDb(c.env.DB);
  const workspaceService = new WorkspaceService(db);
  const message = c.req.query('message');
  const userWorkspaces = (c.get('adminWorkspaces' as never) as Array<{ id: string; name: string; type: string }> | undefined) || [];
  const currentWs = (c.get('currentWorkspace' as never) as { id: string; name: string; type: string; tier?: string } | null | undefined) || null;

  if (!currentWs) {
    const content = `
      <div class="layout">
        ${sidebar('/admin/subscription', null, userRole, userWorkspaces)}
        <main class="main">
          <div class="header"><h1>Subscription & Quotas</h1></div>
          <div class="empty">No workspaces found</div>
        </main>
      </div>
    `;
    return c.html(htmlPage('Subscription', content));
  }

  const tier = currentWs.tier || 'free';
  const currentInfo = tierInfo[tier] || tierInfo.free;
  const quotas = await workspaceService.getQuotas(currentWs.id);
  const canChangeTier = userRole === 'super_admin';

  // Generate tier cards for selection
  const tierCards = Object.entries(tierInfo).map(([key, info]) => {
    const isCurrent = key === tier;
    const isUpgrade = Object.keys(tierInfo).indexOf(key) > Object.keys(tierInfo).indexOf(tier);

    return `
      <div class="tier-card ${isCurrent ? 'current' : ''}" style="border-color:${isCurrent ? info.color : '#2d2d44'};">
        <div class="tier-header" style="background:${info.color}22;">
          <span class="tier-icon">${info.icon}</span>
          <span class="tier-name">${info.name}</span>
          ${isCurrent ? '<span class="current-badge">Current</span>' : ''}
        </div>
        <div class="tier-price">${info.price}</div>
        <ul class="tier-features">
          ${Object.entries(info.limits).map(([k, v]) => `
            <li>${resourceLabels[k]}: <strong>${v === -1 ? 'Unlimited' : v.toLocaleString()}</strong></li>
          `).join('')}
        </ul>
        ${isCurrent ? `
          <button class="btn btn-secondary" disabled>Current Plan</button>
        ` : !canChangeTier ? `
          <button class="btn btn-secondary" type="button" disabled title="Only super admins can change plans directly">
            Contact Support
          </button>
        ` : `
          <form method="POST" action="/admin/subscription/change" onsubmit="return confirm('${isUpgrade ? 'Upgrade' : 'Downgrade'} to ${info.name} plan?');">
            <input type="hidden" name="workspaceId" value="${currentWs.id}">
            <input type="hidden" name="tier" value="${key}">
            <button type="submit" class="btn ${isUpgrade ? 'btn-primary' : 'btn-secondary'}" style="${isUpgrade ? `background:${info.color};border-color:${info.color};` : ''}">
              ${isUpgrade ? '⬆️ Upgrade' : '⬇️ Downgrade'}
            </button>
          </form>
        `}
      </div>
    `;
  }).join('');

  // Usage cards with edit capability
  const usageCards = Object.entries(quotas).map(([resource, q]: [string, { used: number; limit: number }]) => {
    const limit = currentInfo.limits[resource] || 0;
    const isUnlimited = limit === -1;
    const percentage = isUnlimited ? 0 : (limit > 0 ? Math.min((q.used / limit) * 100, 100) : 0);
    const isWarning = percentage >= 80;
    const isDanger = percentage >= 95;
    const barColor = isDanger ? '#ef4444' : isWarning ? '#f59e0b' : '#22c55e';

    return `
      <div class="card quota-card" id="quota-${resource}">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.75rem;">
          <span style="font-weight:500;">${resourceLabels[resource] || resource}</span>
          <button type="button" onclick="toggleEditQuota('${resource}')" class="btn btn-sm btn-secondary" style="padding:0.25rem 0.5rem;">
            ✏️ Edit
          </button>
        </div>
        ${!isUnlimited ? `
          <div style="height:8px;background:var(--border-color);border-radius:4px;overflow:hidden;margin-bottom:0.5rem;">
            <div style="width:${percentage}%;height:100%;background:${barColor};border-radius:4px;"></div>
          </div>
        ` : ''}
        <div class="quota-display" style="color:var(--text-secondary);font-size:0.875rem;">
          <span style="color:${barColor};font-weight:500;">${q.used.toLocaleString()}</span>
          ${!isUnlimited ? ` / ${limit.toLocaleString()}` : ''}
          <span style="margin-left:0.5rem;color:${barColor};">${isUnlimited ? 'Unlimited' : `${percentage.toFixed(0)}%`}</span>
        </div>
        <form class="quota-edit-form" id="edit-${resource}" method="POST" action="/admin/subscription/quota" style="display:none;margin-top:0.75rem;padding-top:0.75rem;border-top:1px solid var(--border-color);">
          <input type="hidden" name="workspaceId" value="${currentWs.id}">
          <input type="hidden" name="resource" value="${resource}">
          <div style="display:flex;gap:0.5rem;align-items:center;">
            <label style="color:var(--text-secondary);font-size:0.85rem;">Used:</label>
            <input type="number" name="used" value="${q.used}" min="0" style="flex:1;padding:0.5rem;background:var(--bg-primary);border:1px solid var(--border-color);border-radius:6px;color:var(--text-primary);font-size:0.9rem;">
            <button type="submit" class="btn btn-primary btn-sm">Save</button>
            <button type="button" onclick="toggleEditQuota('${resource}')" class="btn btn-secondary btn-sm">Cancel</button>
          </div>
        </form>
      </div>
    `;
  }).join('');

  const content = `
    <div class="layout">
      ${sidebar('/admin/subscription', currentWs, userRole, userWorkspaces)}
      <main class="main">
        <div class="header">
          <div>
            <h1>Subscription & Quotas</h1>
            <p style="color:var(--text-secondary);margin-top:0.25rem;">${currentWs.name}</p>
          </div>
        </div>
        
        ${message === 'changed' ? '<div class="alert alert-success">✓ Subscription updated successfully!</div>' : ''}
        ${message === 'error' ? '<div class="alert alert-error">Failed to update subscription</div>' : ''}
        
        <!-- Current Plan Summary -->
        <div class="card" style="margin-bottom:1.5rem;background:linear-gradient(135deg, #1a1a2e 0%, #16213e 100%);border-color:${currentInfo.color};">
          <div style="display:flex;align-items:center;gap:1rem;">
            <div style="font-size:3rem;">${currentInfo.icon}</div>
            <div>
              <h2 style="color:${currentInfo.color};margin-bottom:0.25rem;">${currentInfo.name} Plan</h2>
              <p style="color:var(--text-secondary);font-size:0.875rem;">${tier === 'enterprise' ? 'Unlimited resources for your workspace' : `Upgrade to unlock more resources`}</p>
            </div>
          </div>
        </div>

        <!-- Select Plan -->
        <h3 style="margin-bottom:1rem;color:var(--text-primary);">📦 Choose Your Plan</h3>
        ${!canChangeTier ? '<div class="alert alert-warning">Plan changes are managed centrally. Contact Support or a super admin to update this workspace tier.</div>' : ''}
        <div class="tier-grid">
          ${tierCards}
        </div>

        <!-- Current Usage -->
        <h3 style="margin:1.5rem 0 1rem;color:var(--text-primary);">📊 Current Usage</h3>
        <div style="display:grid;grid-template-columns:repeat(2, 1fr);gap:1rem;">
          ${usageCards || '<div class="empty">No usage data available</div>'}
        </div>

        ${footer}
      </main>
    </div>
  `;

  return c.html(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Subscription - W-ID</title>
      ${themeScript}
      <style>
        ${adminStyles}
        .tier-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 1rem; margin-bottom: 1.5rem; }
        .tier-card { background: var(--bg-tertiary); border: 2px solid var(--border-color); border-radius: 12px; padding: 1.25rem; transition: all 0.2s; }
        .tier-card:hover { transform: translateY(-2px); box-shadow: 0 8px 24px rgba(0,0,0,0.3); }
        .tier-card.current { box-shadow: 0 0 20px rgba(124, 58, 237, 0.3); }
        .tier-header { display: flex; align-items: center; gap: 0.5rem; padding: 0.75rem; margin: -1.25rem -1.25rem 1rem; border-radius: 10px 10px 0 0; }
        .tier-icon { font-size: 1.5rem; }
        .tier-name { font-weight: 600; font-size: 1.1rem; }
        .current-badge { margin-left: auto; background: var(--purple-accent); color: white; padding: 0.125rem 0.5rem; border-radius: 9999px; font-size: 0.7rem; }
        .tier-price { font-size: 1.5rem; font-weight: 700; color: var(--text-primary); margin-bottom: 1rem; }
        .tier-features { list-style: none; padding: 0; margin: 0 0 1rem; }
        .tier-features li { color: var(--text-secondary); font-size: 0.85rem; padding: 0.25rem 0; }
        .tier-features li strong { color: var(--text-primary); }
        .tier-card .btn { width: 100%; }
      </style>
    </head>
    <body>
      ${content}
      ${scripts}
      <script>
        function toggleEditQuota(resource) {
          const form = document.getElementById('edit-' + resource);
          if (form.style.display === 'none') {
            form.style.display = 'block';
          } else {
            form.style.display = 'none';
          }
        }
      </script>
    </body>
    </html>
  `);
});

// Change subscription tier
subscriptionRouter.post('/change', async (c) => {
  const db = createDb(c.env.DB);
  const workspaceService = new WorkspaceService(db);
  const body = await c.req.parseBody();
  const workspaceId = body.workspaceId as string;
  const newTier = body.tier as string;

  // Validate tier
  if (!workspaceId || !tierInfo[newTier]) {
    return c.redirect('/admin/subscription?message=error');
  }

  // N9: Verify the admin owns/manages this workspace
  const currentUser = c.get('currentUser' as never) as { id: string; role: string };
  if (currentUser.role !== 'super_admin') {
    const userWorkspaces = (c.get('adminWorkspaces' as never) as Array<{ id: string; role?: string }> | undefined) || [];
    const manageable = userWorkspaces.filter(ws => ws.role === 'owner' || ws.role === 'admin').map(ws => ws.id);
    if (!manageable.includes(workspaceId)) {
      return c.redirect('/admin/subscription?message=error');
    }
  }

  try {
    // Update workspace subscription using WorkspaceService
    await workspaceService.updateSubscription(workspaceId, newTier);
    return c.redirect('/admin/subscription?message=changed');
  } catch {
    return c.redirect('/admin/subscription?message=error');
  }
});

// Update quota usage
subscriptionRouter.post('/quota', async (c) => {
  const db = createDb(c.env.DB);
  const workspaceService = new WorkspaceService(db);
  const body = await c.req.parseBody();
  const workspaceId = body.workspaceId as string;
  const resource = body.resource as string;
  const used = parseInt(body.used as string, 10);

  if (!workspaceId || !resource || isNaN(used) || used < 0) {
    return c.redirect('/admin/subscription?message=error');
  }

  // N9: Verify the admin owns/manages this workspace
  const currentUser = c.get('currentUser' as never) as { id: string; role: string };
  if (currentUser.role !== 'super_admin') {
    const userWorkspaces = (c.get('adminWorkspaces' as never) as Array<{ id: string; role?: string }> | undefined) || [];
    const manageable = userWorkspaces.filter(ws => ws.role === 'owner' || ws.role === 'admin').map(ws => ws.id);
    if (!manageable.includes(workspaceId)) {
      return c.redirect('/admin/subscription?message=error');
    }
  }

  try {
    await workspaceService.updateQuota(workspaceId, resource, used);
    return c.redirect('/admin/subscription?message=changed');
  } catch {
    return c.redirect('/admin/subscription?message=error');
  }
});

export { subscriptionRouter };
