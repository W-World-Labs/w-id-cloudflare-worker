import { Hono } from 'hono';
import type { Env } from '../../types';
import { createDb } from '../../db/client';
import { sidebar, adminStyles, themeScript, footer, scripts } from './shared';
import { getTierLimits } from '../../config/tiers';
import { WorkspaceService } from '../../services/workspace';

const appQuotasRouter = new Hono<{ Bindings: Env }>();

const resourceLabels: Record<string, string> = {
  events: '📊 Events',
  storage_mb: '💾 Storage (MB)',
  api_calls: '🔗 API Calls',
  oauth_clients: '🔑 OAuth Clients',
};

const resourceOrder = ['events', 'storage_mb', 'api_calls', 'oauth_clients'];

function buildQuotaCell(clientId: string, resource: string, allocated: number, used: number, defaults: Record<string, number>): string {
  const effectiveAlloc = allocated || defaults[resource] || 0;
  const isUnlimited = effectiveAlloc === -1;
  const percentage = isUnlimited ? 0 : (effectiveAlloc > 0 ? Math.min((used / effectiveAlloc) * 100, 100) : 0);
  const barColor = percentage >= 95 ? '#ef4444' : percentage >= 80 ? '#f59e0b' : '#22c55e';

  return `<td class="quota-cell">
    <div class="quota-bar-bg">
      <div class="quota-bar" style="width:${isUnlimited ? 0 : percentage}%;background:${barColor};"></div>
    </div>
    <div class="quota-numbers">
      <span style="color:${barColor};font-weight:500;">${used.toLocaleString()}</span>
      <span style="color:var(--text-secondary);"> / </span>
      <input type="number" name="q::${clientId}::${resource}"
             value="${isUnlimited ? -1 : effectiveAlloc}"
             min="-1" class="quota-input"
             title="${isUnlimited ? 'Unlimited (-1)' : effectiveAlloc.toLocaleString()}">
    </div>
  </td>`;
}

// App Quotas management page
appQuotasRouter.get('/', async (c) => {
  const currentUser = c.get('currentUser' as never) as { id: string; role: string };
  const userRole = currentUser?.role;
  const message = c.req.query('message');

  const userWorkspaces = (c.get('adminWorkspaces' as never) as Array<{ id: string; name: string; type: string }> | undefined) || [];
  const currentWs = (c.get('currentWorkspace' as never) as { id: string; name: string; type: string; tier?: string } | null | undefined) || null;

  if (!currentWs) {
    return c.html(`<!DOCTYPE html><html lang="en"><head>
      <meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>App Quotas - W-ID</title>
      ${themeScript}
      <style>${adminStyles}</style>
      </head><body>
      <div class="layout">
        ${sidebar('/admin/app-quotas', null, userRole, userWorkspaces)}
        <main class="main">
          <div class="header"><h1>App Quotas</h1></div>
          <div class="empty">No workspaces found</div>
        </main>
      </div>${scripts}</body></html>`);
  }

  const db = createDb(c.env.DB);
  const workspaceService = new WorkspaceService(db);
  const tier = currentWs.tier || 'free';
  const defaults = getTierLimits(tier);

  // Get OAuth clients for the active workspace only
  const allClients = await workspaceService.getClientsForWorkspace(currentWs.id);
  const appQuotaData = await workspaceService.getAppQuotas(currentWs.id);

  // Build table rows
  const tableRows = allClients.map(client => {
    const quotas = appQuotaData[client.id] || {};
    const cells = resourceOrder.map(resource => {
      const q = quotas[resource] || { allocated: 0, used: 0 };
      return buildQuotaCell(client.id, resource, q.allocated, q.used, defaults);
    }).join('');

    const badge = client.isFirstParty
      ? '<span class="badge badge-primary">1st Party</span>'
      : '<span class="badge badge-secondary">3rd Party</span>';

    return `<tr>
      <td class="app-name-cell">
        <div class="app-name">${client.name}</div>
        ${badge}
        <code class="client-id">${client.id.slice(0, 8)}...</code>
      </td>
      ${cells}
      <td class="actions-cell">
        <button type="button" class="btn btn-sm btn-secondary"
                onclick="resetToDefaults('${client.id}', '${tier}')" title="Reset to tier defaults">
          🔄
        </button>
      </td>
    </tr>`;
  }).join('');

  // Tier summary header
  const tierSummary = resourceOrder.map(r => {
    const limit = defaults[r];
    return `<th class="tier-limit">${limit === -1 ? '∞' : limit.toLocaleString()}</th>`;
  }).join('');

  const alertHtml = message === 'saved' ? '<div class="alert alert-success">✓ Quotas saved successfully!</div>'
    : message === 'reset' ? '<div class="alert alert-success">✓ Reset to tier defaults!</div>'
      : message === 'error' ? '<div class="alert alert-error">Failed to update quotas</div>'
        : '';

  const tableHtml = allClients.length > 0 ? `
    <form method="POST" action="/admin/app-quotas/save">
      <input type="hidden" name="workspaceId" value="${currentWs.id}">
      <div class="card table-card">
        <div class="table-scroll">
          <table class="quota-table">
            <thead>
              <tr class="tier-row">
                <th>Tier Default (${tier})</th>
                ${tierSummary}
                <th></th>
              </tr>
              <tr>
                <th>Application</th>
                ${resourceOrder.map(r => `<th>${resourceLabels[r]}</th>`).join('')}
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${tableRows}
            </tbody>
          </table>
        </div>
        <div class="table-footer">
          <div class="hint">
            <span style="color:var(--text-secondary);">💡 Set to <code>-1</code> for unlimited · <code>0</code> to use tier default</span>
          </div>
          <div style="display:flex;gap:0.5rem;">
            <button type="submit" class="btn btn-primary">💾 Save All</button>
          </div>
        </div>
      </div>
    </form>
  ` : '<div class="card"><div class="empty">No OAuth clients registered yet. <a href="/admin/clients/new" style="color:var(--purple-accent);">Create one</a></div></div>';

  return c.html(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>App Quotas - W-ID Admin</title>
  <style>
    ${adminStyles}
    .table-card { padding: 0; overflow: hidden; }
    .table-scroll { overflow-x: auto; }
    .quota-table { width: 100%; border-collapse: collapse; font-size: 0.875rem; }
    .quota-table th {
      padding: 0.75rem 1rem; text-align: left; color: var(--text-secondary);
      font-weight: 600; font-size: 0.8rem; text-transform: uppercase;
      letter-spacing: 0.05em; border-bottom: 1px solid var(--border-color);
      white-space: nowrap;
    }
    .quota-table td { padding: 0.75rem 1rem; border-bottom: 1px solid var(--border-color); }
    .quota-table tbody tr:hover { background: #1e1e38; }
    .tier-row { background: var(--purple-accent)11; }
    .tier-row th { color: var(--purple-accent); font-size: 0.75rem; border-bottom: 2px solid rgba(124,58,237,0.2); }
    .tier-limit { text-align: center !important; }
    .app-name-cell { min-width: 180px; }
    .app-name { font-weight: 600; color: var(--text-primary); margin-bottom: 0.25rem; }
    .client-id { font-size: 0.7rem; color: var(--text-secondary); background: var(--bg-primary); padding: 0.1rem 0.4rem; border-radius: 4px; }
    .badge { font-size: 0.65rem; padding: 0.1rem 0.4rem; border-radius: 9999px; font-weight: 500; margin-left: 0.5rem; }
    .badge-primary { background: var(--purple-accent)33; color: var(--purple-accent); }
    .badge-secondary { background: rgba(34,197,94,0.2); color: #86efac; }
    .quota-cell { min-width: 150px; }
    .quota-bar-bg { height: 4px; background: var(--border-color); border-radius: 2px; margin-bottom: 0.4rem; }
    .quota-bar { height: 100%; border-radius: 2px; transition: width 0.3s ease; }
    .quota-numbers { display: flex; align-items: center; gap: 0.25rem; font-size: 0.8rem; }
    .quota-input {
      width: 80px; padding: 0.25rem 0.4rem; background: var(--bg-primary);
      border: 1px solid var(--border-color); border-radius: 4px; color: var(--text-primary);
      font-size: 0.8rem; text-align: right;
    }
    .quota-input:focus { outline: none; border-color: var(--purple-accent); }
    .quota-input:hover { border-color: #3d3d54; }
    .actions-cell { text-align: center; }
    .table-footer {
      display: flex; justify-content: space-between; align-items: center;
      padding: 1rem; border-top: 1px solid var(--border-color); background: #16162a;
    }
    .hint code { background: var(--bg-primary); padding: 0.1rem 0.3rem; border-radius: 3px; font-size: 0.75rem; }
  </style>
</head>
<body>
  <div class="layout">
    ${sidebar('/admin/app-quotas', currentWs, userRole, userWorkspaces)}
    <main class="main">
      <div class="header">
        <div>
          <h1>📊 App Quotas</h1>
          <p style="color:var(--text-secondary);margin-top:0.25rem;">${currentWs.name} · <span style="color:${tier === 'enterprise' ? '#7c3aed' : '#94a3b8'}">${tier.toUpperCase()}</span> plan</p>
        </div>
      </div>
      ${alertHtml}
      ${tableHtml}
      ${footer}
    </main>
  </div>
  ${scripts}
  <script>
    var tierDefaults = ${JSON.stringify({
      free: getTierLimits('free'),
      enterprise: getTierLimits('enterprise'),
    })};
    function resetToDefaults(clientId, tier) {
      if (!confirm('Reset this app to tier defaults?')) return;
      var defaults = tierDefaults[tier] || tierDefaults.free;
      for (var resource in defaults) {
        var input = document.querySelector('input[name="q::' + clientId + '::' + resource + '"]');
        if (input) input.value = defaults[resource];
      }
    }
  </script>
</body>
</html>`);
});

// Save app quotas
appQuotasRouter.post('/save', async (c) => {
  const db = createDb(c.env.DB);
  const workspaceService = new WorkspaceService(db);
  const body = await c.req.parseBody();
  const workspaceId = body.workspaceId as string;

  if (!workspaceId) {
    return c.redirect('/admin/app-quotas?message=error');
  }

  // N9: Verify the admin owns/manages this workspace
  const currentUser = c.get('currentUser' as never) as { id: string; role: string };
  if (currentUser.role !== 'super_admin') {
    const userWorkspaces = (c.get('adminWorkspaces' as never) as Array<{ id: string; role?: string }> | undefined) || [];
    const manageable = userWorkspaces.filter(ws => ws.role === 'owner' || ws.role === 'admin').map(ws => ws.id);
    if (!manageable.includes(workspaceId)) {
      return c.redirect('/admin/app-quotas?message=error');
    }
  }

  try {
    const allowedClientIds = new Set(
      (await workspaceService.getClientsForWorkspace(workspaceId)).map((client) => client.id)
    );

    // Parse all q::<clientId>::<resource> fields
    for (const [key, value] of Object.entries(body)) {
      if (key.startsWith('q::')) {
        const parts = key.split('::');
        // parts = ['q', clientId, resource]
        if (parts.length === 3) {
          const clientId = parts[1];
          const resource = parts[2];
          if (!allowedClientIds.has(clientId)) {
            throw new Error('client_outside_workspace');
          }
          const allocated = parseInt(value as string, 10);
          if (!isNaN(allocated)) {
            await workspaceService.setAppQuota(workspaceId, clientId, resource, allocated);
          }
        }
      }
    }

    return c.redirect('/admin/app-quotas?message=saved');
  } catch {
    return c.redirect('/admin/app-quotas?message=error');
  }
});

// Reset app quotas to tier defaults
appQuotasRouter.post('/reset', async (c) => {
  const db = createDb(c.env.DB);
  const workspaceService = new WorkspaceService(db);
  const body = await c.req.parseBody();
  const workspaceId = body.workspaceId as string;
  const clientId = body.clientId as string;

  if (!workspaceId || !clientId) {
    return c.redirect('/admin/app-quotas?message=error');
  }

  // N9: Verify the admin owns/manages this workspace
  const currentUser = c.get('currentUser' as never) as { id: string; role: string };
  if (currentUser.role !== 'super_admin') {
    const userWorkspaces = (c.get('adminWorkspaces' as never) as Array<{ id: string; role?: string }> | undefined) || [];
    const manageable = userWorkspaces.filter(ws => ws.role === 'owner' || ws.role === 'admin').map(ws => ws.id);
    if (!manageable.includes(workspaceId)) {
      return c.redirect('/admin/app-quotas?message=error');
    }
  }

  try {
    const allowedClientIds = new Set(
      (await workspaceService.getClientsForWorkspace(workspaceId)).map((client) => client.id)
    );
    if (!allowedClientIds.has(clientId)) {
      throw new Error('client_outside_workspace');
    }

    const sub = await workspaceService.getSubscription(workspaceId);
    const tier = sub?.tier || 'free';
    const defaults = getTierLimits(tier);

    await workspaceService.initAppQuotas(workspaceId, clientId, defaults);
    return c.redirect('/admin/app-quotas?message=reset');
  } catch {
    return c.redirect('/admin/app-quotas?message=error');
  }
});

export { appQuotasRouter };
