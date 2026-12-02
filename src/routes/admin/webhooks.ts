import { Hono } from 'hono';
import type { Env } from '../../types';
import { createDb } from '../../db/client';
import { webhooks } from '../../db/schema';
import { desc, eq, and } from 'drizzle-orm';
import { adminStyles, themeScript, sidebar, footer, scripts, escapeHtml, sensitiveValue } from './shared';
import { generateId } from '../../services/crypto';
import { AuditService } from '../../services/audit';
import { getTenant } from '../../middleware/domain';

const webhooksRouter = new Hono<{ Bindings: Env }>();

// Webhooks list page
webhooksRouter.get('/', async (c) => {
  const db = createDb(c.env.DB);
  const currentUser = c.get('currentUser' as never) as { id: string; role: string } | undefined;
  const userRole = currentUser?.role;
  const userWorkspaces = (c.get('adminWorkspaces' as never) as Array<{ id: string; name: string; type: string }> | undefined) || [];
  const currentWs = (c.get('currentWorkspace' as never) as { id?: string; name: string; type: string } | null | undefined) || null;
  const workspaceId = currentWs?.id ?? null;

  const webhookList = workspaceId
    ? await db.select().from(webhooks).where(eq(webhooks.workspaceId, workspaceId)).orderBy(desc(webhooks.createdAt))
    : await db.select().from(webhooks).orderBy(desc(webhooks.createdAt));

  // B3-R2: Read webhook secret from KV flash nonce (not URL query)
  const flashNonce = c.req.query('flash');
  let newWebhookSecret: string | null = null;
  if (flashNonce) {
    newWebhookSecret = await c.env.SESSIONS.get(`flash:webhook_secret:${flashNonce}`);
    if (newWebhookSecret) {
      await c.env.SESSIONS.delete(`flash:webhook_secret:${flashNonce}`);
    }
  }

  return c.html(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Webhooks - W-ID</title>
      ${themeScript}
      <style>${adminStyles}
        .badge-success { background: rgba(34,197,94,0.2); color: #86efac; }
        .badge-warning { background: rgba(245,148,0,0.2); color: #fbbf24; }
      </style>
    </head>
    <body>
      <div class="layout">
        ${sidebar('/admin/webhooks', currentWs, userRole, userWorkspaces)}
        <main class="main">
          <div class="header">
            <h1>Webhooks</h1>
            <a href="/admin/webhooks/new" class="btn btn-primary">+ New Webhook</a>
          </div>

          <div class="card">
            ${newWebhookSecret ? `
            <div class="alert alert-success" style="padding:1rem;margin-bottom:1rem;">
              <div style="font-weight:600;color:#86efac;margin-bottom:0.5rem;">🔑 Webhook Secret (一次性展示)</div>
              ${sensitiveValue(newWebhookSecret, { kind: 'secret', code: true, revealLabel: 'Reveal webhook secret', copyable: true })}
              <div style="color:#f59e0b;font-size:0.8rem;margin-top:0.5rem;">⚠️ 请立即复制此密钥！刷新页面后将无法再次查看。客户端使用此密钥验证 webhook 签名。</div>
            </div>
            ` : ''}
            <p style="color:var(--text-secondary);margin-bottom:1rem;">
              Webhooks notify your applications when events occur (user signup, login, etc.)
            </p>

            ${webhookList.length > 0 ? `
              <table>
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>URL</th>
                    <th>Events</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${webhookList.map(wh => `
                    <tr>
                      <td><code style="font-size:0.75rem;">${wh.id.slice(0, 8)}...</code></td>
                      <td style="max-width:280px;">${sensitiveValue(wh.url, { kind: 'url', code: true, revealLabel: 'Reveal webhook URL' })}</td>
                      <td>${escapeHtml(wh.events)}</td>
                      <td><span class="role-badge ${wh.enabled ? 'badge-success' : 'badge-warning'}">${wh.enabled ? 'Active' : 'Disabled'}</span></td>
                      <td>
                        <form method="POST" action="/admin/webhooks/${wh.id}/delete" style="display:inline;">
                          <button type="submit" class="btn btn-danger btn-sm" onclick="return confirm('Delete this webhook?')">Delete</button>
                        </form>
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            ` : '<div class="empty">No webhooks configured. Create one to receive event notifications.</div>'}
          </div>
        ${footer}</main>
      </div>
    ${scripts}</body>
    </html>
  `);
});

// New webhook form
webhooksRouter.get('/new', async (c) => {
  const currentUser = c.get('currentUser' as never) as { id: string; role: string } | undefined;
  const userRole = currentUser?.role;

  const userWorkspaces = (c.get('adminWorkspaces' as never) as Array<{ id: string; name: string; type: string }> | undefined) || [];
  const currentWs = (c.get('currentWorkspace' as never) as { id?: string; name: string; type: string } | null | undefined) || null;
  return c.html(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>New Webhook - W-ID Admin</title>
      ${themeScript}
      <style>${adminStyles}
        .form-checkbox { display: flex; align-items: center; gap: 0.5rem; color: var(--text-primary); }
        .form-checkbox input { width: auto; }
      </style>
    </head>
    <body>
      <div class="layout">
        ${sidebar('/admin/webhooks', currentWs, userRole, userWorkspaces)}
        <main class="main">
          <div class="header">
            <h1>New Webhook</h1>
            <a href="/admin/webhooks" class="btn btn-secondary">← Back</a>
          </div>

          <div class="card">
            <form method="POST" action="/admin/webhooks">
              <div class="form-group">
                <label>Description</label>
                <input type="text" name="description" placeholder="Optional description">
              </div>

              <div class="form-group">
                <label>Endpoint URL *</label>
                <input type="url" name="url" placeholder="https://myapp.com/webhooks/ssoauth" required>
              </div>

              <div class="form-group">
                <label>Events</label>
                <div style="display:grid;gap:0.5rem;">
                  <label class="form-checkbox"><input type="checkbox" name="events" value="user.created" checked> user.created</label>
                  <label class="form-checkbox"><input type="checkbox" name="events" value="user.login" checked> user.login</label>
                  <label class="form-checkbox"><input type="checkbox" name="events" value="user.logout"> user.logout</label>
                  <label class="form-checkbox"><input type="checkbox" name="events" value="user.deleted"> user.deleted</label>
                  <label class="form-checkbox"><input type="checkbox" name="events" value="password.changed"> password.changed</label>
                </div>
              </div>

              <button type="submit" class="btn btn-primary">Create Webhook</button>
            </form>
          </div>
        ${footer}</main>
      </div>
    ${scripts}</body>
    </html>
  `);
});

// Create webhook
webhooksRouter.post('/', async (c) => {
  const db = createDb(c.env.DB);
  const tenant = getTenant(c);
  const body = await c.req.parseBody();
  const now = Math.floor(Date.now() / 1000);

  // N5: Store events as JSON array (not comma-separated)
  const events = JSON.stringify(Array.isArray(body.events) ? body.events : [body.events || 'user.created']);

  // B3: Generate raw secret, encrypt it for storage, show it to admin once
  const rawSecret = generateId(32);
  const { encrypt } = await import('../../services/crypto');
  const encryptedSecret = await encrypt(rawSecret, c.env.ENCRYPTION_KEY);

  const currentWs = (c.get('currentWorkspace' as never) as { id?: string } | null | undefined) || null;
  const workspaceId = currentWs?.id ?? null;

  await db.insert(webhooks).values({
    id: generateId(),
    tenantId: tenant.id,
    workspaceId,
    url: body.url as string,
    events,
    secretHash: encryptedSecret, // B3: Now stores encrypted raw secret, not hash
    enabled: 1,
    createdAt: now,
    updatedAt: now,
  });

  // B3-R2: Store secret in KV flash nonce, redirect with nonce ID (not secret in URL)
  const flashNonce = generateId(16);
  await c.env.SESSIONS.put(`flash:webhook_secret:${flashNonce}`, rawSecret, { expirationTtl: 60 });
  return c.redirect(`/admin/webhooks?flash=${flashNonce}`);
});

// Delete webhook (POST only for CSRF protection)
webhooksRouter.post('/:id/delete', async (c) => {
  const db = createDb(c.env.DB);
  const webhookId = c.req.param('id');

  const currentWs = (c.get('currentWorkspace' as never) as { id?: string } | null | undefined) || null;
  const workspaceId = currentWs?.id ?? null;

  const condition = workspaceId
    ? and(eq(webhooks.id, webhookId), eq(webhooks.workspaceId, workspaceId))
    : eq(webhooks.id, webhookId);
  await db.delete(webhooks).where(condition);

  const audit = new AuditService(c.env.DB);
  await audit.log({
    userId: (c.get('currentUser' as never) as { id: string })?.id,
    workspaceId: workspaceId ?? undefined,
    action: 'webhook_deleted',
    ipAddress: c.req.header('CF-Connecting-IP') ?? undefined,
    userAgent: c.req.header('User-Agent') ?? undefined,
    metadata: { webhookId },
  });

  return c.redirect('/admin/webhooks');
});

export { webhooksRouter };
