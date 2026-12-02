import { Hono } from 'hono';
import type { Env } from '../../types';
import { createDb } from '../../db/client';
import { tenants, emailProviders } from '../../db/schema';
import { eq, and, desc } from 'drizzle-orm';
import { adminStyles, themeScript, sidebar, footer, scripts } from './shared';
import { getTenant } from '../../middleware/domain';
import { generateId, encrypt } from '../../services/crypto';
import { AuditService } from '../../services/audit';
import {
  CLOUDFLARE_EMAIL_FROM_OPTIONS,
  CLOUDFLARE_EMAIL_SENDER_DOMAIN,
  isAllowedCloudflareFromEmail,
  normalizeCloudflareFromEmail,
} from '../../config/cloudflare-email';

const settingsRouter = new Hono<{ Bindings: Env }>();

function providerDisplayName(type: string) {
  switch (type) {
    case 'cloudflare':
      return 'Cloudflare Email Sending';
    case 'sendgrid':
      return 'SendGrid';
    case 'mailgun':
      return 'Mailgun';
    case 'resend':
      return 'Resend';
    default:
      return type.charAt(0).toUpperCase() + type.slice(1);
  }
}

function renderCloudflareSenderOptions(selectedEmail: string | null | undefined) {
  const normalized = normalizeCloudflareFromEmail(selectedEmail);
  return CLOUDFLARE_EMAIL_FROM_OPTIONS
    .map((option) => `<option value="${option.value}" ${option.value === normalized ? 'selected' : ''}>${option.label}</option>`)
    .join('');
}

// Settings page
settingsRouter.get('/', async (c) => {
  const tenant = getTenant(c);
  const db = createDb(c.env.DB);
  const currentUser = c.get('currentUser' as never) as { id: string; role: string } | undefined;
  const userRole = currentUser?.role;

  // A2: Tenant-global settings page requires super_admin
  if (userRole !== 'super_admin') {
    return c.html('<html><body style="background:#000;color:#ececf1;display:flex;align-items:center;justify-content:center;min-height:100vh;font-family:sans-serif;"><div style="text-align:center;"><h1 style="color:#ef4146;">Access Denied</h1><p style="color:#8e8ea0;">Super Admin privileges required for global settings.</p><a href="/admin" style="color:#7c3aed;">\u2190 Back to Admin</a></div></body></html>', 403);
  }

  const userWorkspaces = (c.get('adminWorkspaces' as never) as Array<{ id: string; name: string; type: string }> | undefined) || [];
  const currentWs = (c.get('currentWorkspace' as never) as { id?: string; name: string; type: string } | null | undefined) || null;

  // Get current email provider
  const emailProviderRows = await db.select().from(emailProviders)
    .where(and(eq(emailProviders.tenantId, tenant.id), eq(emailProviders.enabled, 1)))
    .orderBy(desc(emailProviders.updatedAt), desc(emailProviders.createdAt))
    .limit(1);
  const emailProvider = emailProviderRows[0] ?? null;
  const cloudflareSenderInvalid = emailProvider?.type === 'cloudflare' && !isAllowedCloudflareFromEmail(emailProvider?.fromEmail);

  const message = c.req.query('message');
  const cloudflareSenderOptionsHtml = renderCloudflareSenderOptions(emailProvider?.fromEmail);
  const alertsByMessage: Record<string, string> = {
    saved: '<div class="alert alert-success">✓ Settings saved successfully</div>',
    email_saved: '<div class="alert alert-success">✓ Email provider configured</div>',
    email_disabled: '<div class="alert alert-warning">Email provider disabled</div>',
    error: '<div class="alert alert-error">Please fill in all required fields.</div>',
    cloudflare_unavailable: '<div class="alert alert-error">Cloudflare Email Sending binding is not configured for this worker.</div>',
    cloudflare_sender_invalid: '<div class="alert alert-error">Cloudflare Email Sending must use one of the platform-approved sender addresses.</div>',
    test_sent: '<div class="alert alert-success">✓ Test email sent successfully</div>',
    test_failed: '<div class="alert alert-error">✗ Failed to send test email. Check configuration.</div>',
  };
  const messageAlertHtml = message ? (alertsByMessage[message] ?? '') : '';
  const senderWarningHtml = cloudflareSenderInvalid
    ? '<div class="alert alert-warning">The current Cloudflare sender is no longer approved. Select a platform-approved sender address before saving.</div>'
    : '';
  const providerStatusHtml = emailProvider ? `
              <div style="margin-top:1.5rem;padding-top:1.5rem;border-top:1px solid var(--border-color);">
                <p style="margin-bottom:0.75rem;"><strong>Status:</strong> <span style="color:var(--success-color);">✓ ${providerDisplayName(emailProvider.type)} configured</span></p>
                <form method="POST" action="/admin/settings/email/test" style="display:inline;">
                  <button type="submit" class="btn btn-secondary">Send Test Email</button>
                </form>
              </div>
            ` : '';

  const html = `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Settings - W-ID</title>
      ${themeScript}
      <style>${adminStyles}</style>
    </head>
    <body>
      <div class="layout">
        ${sidebar('/admin/settings', currentWs, userRole, userWorkspaces)}
        <main class="main">
          <div class="header">
            <h1>Settings</h1>
          </div>

          ${messageAlertHtml}
          ${senderWarningHtml}

          <div class="card">
            <h2 style="margin-bottom:1rem;">General</h2>
            <form method="POST" action="/admin/settings">
              <div class="form-group">
                <label>Site Name</label>
                <input type="text" name="siteName" value="${tenant.name}">
              </div>
              <button type="submit" class="btn btn-primary">Save Settings</button>
            </form>
          </div>

          <div class="card">
            <h2 style="margin-bottom:1rem;">📧 Email Provider</h2>
            <p style="color:var(--text-secondary);margin-bottom:1rem;">Configure email for Magic Link login, password reset, and email verification.</p>
            <div class="alert alert-info" style="margin-bottom:1rem;">
              <strong>Platform Mail Service:</strong> W-ID products should call <code>/api/mail/*</code> with OAuth mail scopes. Cloudflare Email Sending is restricted to platform-approved <code>${CLOUDFLARE_EMAIL_SENDER_DOMAIN}</code> sender addresses.
            </div>
            
            <form method="POST" action="/admin/settings/email">
              <div class="form-group">
                <label>Provider</label>
                <select name="type" onchange="updateEmailFields(this.value)">
                  <option value="">-- Select Provider --</option>
                  <option value="cloudflare" ${emailProvider?.type === 'cloudflare' ? 'selected' : ''}>Cloudflare Email Sending</option>
                  <option value="resend" ${emailProvider?.type === 'resend' ? 'selected' : ''}>Resend (Recommended)</option>
                  <option value="sendgrid" ${emailProvider?.type === 'sendgrid' ? 'selected' : ''}>SendGrid</option>
                  <option value="mailgun" ${emailProvider?.type === 'mailgun' ? 'selected' : ''}>Mailgun</option>
                </select>
              </div>
              
              <div id="email-fields" style="${emailProvider ? '' : 'display:none;'}">
                <div class="form-group" id="email-api-key-group" style="${emailProvider?.type === 'cloudflare' ? 'display:none;' : ''}">
                  <label>API Key</label>
                  <input type="password" name="apiKey" placeholder="${emailProvider ? '••••••••••••' : 'Enter API key'}" autocomplete="new-password">
                  <small style="color:var(--text-secondary);">Leave blank to keep existing key. Cloudflare Email Sending does not require an API key here.</small>
                </div>
                
                <div class="form-group" id="cloudflare-from-email-group" style="${emailProvider?.type === 'cloudflare' ? '' : 'display:none;'}">
                  <label>From Email</label>
                  <select name="cloudflareFromEmail">
                    ${cloudflareSenderOptionsHtml}
                  </select>
                  <small style="color:var(--text-secondary);">Cloudflare Email Sending can only send from platform-approved ${CLOUDFLARE_EMAIL_SENDER_DOMAIN} addresses.</small>
                </div>

                <div class="form-group" id="generic-from-email-group" style="${emailProvider?.type === 'cloudflare' ? 'display:none;' : ''}">
                  <label>From Email</label>
                  <input type="email" name="fromEmail" value="${emailProvider?.fromEmail || ''}" placeholder="noreply@platform.example">
                  <small style="color:var(--text-secondary);">Cloudflare Email Sending currently uses the ${CLOUDFLARE_EMAIL_SENDER_DOMAIN} sender domain.</small>
                </div>
                
                <div class="form-group">
                  <label>From Name (Optional)</label>
                  <input type="text" name="fromName" value="${emailProvider?.fromName || ''}" placeholder="W-ID">
                </div>
                
                <div style="display:flex;gap:0.75rem;flex-wrap:wrap;">
                  <button type="submit" class="btn btn-primary">Save Email Settings</button>
                  ${emailProvider ? `<button type="submit" formaction="/admin/settings/email/disable" class="btn btn-secondary" style="background:var(--danger-color)33;border-color:var(--danger-color);">Disable</button>` : ''}
                </div>
              </div>
            </form>
            
            ${providerStatusHtml}
          </div>

          <script>
            function updateEmailFields(value) {
              document.getElementById('email-fields').style.display = value ? 'block' : 'none';
              var apiKeyGroup = document.getElementById('email-api-key-group');
              var genericFromEmailGroup = document.getElementById('generic-from-email-group');
              var cloudflareFromEmailGroup = document.getElementById('cloudflare-from-email-group');
              if (apiKeyGroup) {
                apiKeyGroup.style.display = value === 'cloudflare' ? 'none' : 'block';
              }
              if (genericFromEmailGroup) {
                genericFromEmailGroup.style.display = value === 'cloudflare' ? 'none' : 'block';
              }
              if (cloudflareFromEmailGroup) {
                cloudflareFromEmailGroup.style.display = value === 'cloudflare' ? 'block' : 'none';
              }
            }
          </script>

          <div class="card">
            <h2 style="margin-bottom:1rem;">OAuth Login Providers</h2>
            <p style="color:var(--text-secondary);margin-bottom:1rem;">Providers configured via environment variables.</p>
            <table>
              <thead>
                <tr>
                  <th>Provider</th>
                  <th>Status</th>
                  <th>Login URL</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>🐙 GitHub</td>
                  <td>✅ Configured</td>
                  <td><code class="code-box">${c.env.BASE_URL}/auth/github/login</code></td>
                </tr>
                <tr>
                  <td>🎓 ORCID</td>
                  <td>✅ Configured</td>
                  <td><code class="code-box">${c.env.BASE_URL}/auth/orcid/login</code></td>
                </tr>
                <tr>
                  <td>🔷 Google</td>
                  <td style="color:var(--text-secondary);">🔜 Coming Soon</td>
                  <td>-</td>
                </tr>
                <tr>
                  <td>🟦 Microsoft</td>
                  <td style="color:var(--text-secondary);">🔜 Coming Soon</td>
                  <td>-</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div class="card">
            <h2 style="margin-bottom:1rem;">API Endpoints</h2>
            <p style="color:var(--text-secondary);margin-bottom:1rem;">Use these endpoints to integrate with your applications.</p>
            <div style="display:grid;gap:0.75rem;">
              <div><strong>Health Check:</strong> <code class="code-box">${c.env.BASE_URL}/health</code></div>
              <div><strong>OIDC Discovery:</strong> <code class="code-box">${c.env.BASE_URL}/.well-known/openid-configuration</code></div>
              <div><strong>OAuth Authorize:</strong> <code class="code-box">${c.env.BASE_URL}/oauth/authorize</code></div>
              <div><strong>OAuth Token:</strong> <code class="code-box">${c.env.BASE_URL}/oauth/token</code></div>
              <div><strong>User Info:</strong> <code class="code-box">${c.env.BASE_URL}/oauth/userinfo</code></div>
            </div>
          </div>
        ${footer}</main>
      </div>
    ${scripts}</body>
    </html>
  `;

  return c.html(html);
});

// Update general settings
settingsRouter.post('/', async (c) => {
  const db = createDb(c.env.DB);
  const tenant = getTenant(c);

  // A3: Modifying tenant settings requires super_admin
  const currentUser = c.get('currentUser' as never) as { id: string; role: string };
  if (currentUser.role !== 'super_admin') {
    return c.html('Access Denied', 403);
  }

  const body = await c.req.parseBody();

  await db.update(tenants).set({
    name: body.siteName as string,
    updatedAt: Math.floor(Date.now() / 1000),
  }).where(eq(tenants.id, tenant.id));

  const audit = new AuditService(c.env.DB);
  await audit.log({
    userId: currentUser.id,
    action: 'settings_updated',
    ipAddress: c.req.header('CF-Connecting-IP') ?? undefined,
    userAgent: c.req.header('User-Agent') ?? undefined,
    metadata: { tenantId: tenant.id, siteName: body.siteName },
  });

  return c.redirect('/admin/settings?message=saved');
});

// Save email provider
settingsRouter.post('/email', async (c) => {
  const db = createDb(c.env.DB);
  const tenant = getTenant(c);
  const currentUser = c.get('currentUser' as never) as { id: string; role: string };

  // N8: Email provider config is tenant-global, requires super_admin
  if (currentUser.role !== 'super_admin') {
    return c.html('Access Denied', 403);
  }

  const body = await c.req.parseBody();
  const now = Math.floor(Date.now() / 1000);

  const type = body.type as string;
  const apiKey = body.apiKey as string;
  const rawCloudflareFromEmail = body.cloudflareFromEmail as string | undefined;
  const fromEmail = type === 'cloudflare'
    ? normalizeCloudflareFromEmail(rawCloudflareFromEmail)
    : body.fromEmail as string;
  const fromName = body.fromName as string || null;

  if (!type || !fromEmail) {
    return c.redirect('/admin/settings?message=error');
  }

  if (type === 'cloudflare' && !c.env.EMAIL) {
    return c.redirect('/admin/settings?message=cloudflare_unavailable');
  }

  if (type === 'cloudflare' && !isAllowedCloudflareFromEmail(rawCloudflareFromEmail)) {
    return c.redirect('/admin/settings?message=cloudflare_sender_invalid');
  }

  // Check for existing provider
  const existing = await db.select().from(emailProviders)
    .where(eq(emailProviders.tenantId, tenant.id))
    .orderBy(desc(emailProviders.updatedAt), desc(emailProviders.createdAt));

  // Encrypt API key if provided
  let apiKeyEncrypted = existing[0]?.apiKeyEncrypted ?? null;
  if (type === 'cloudflare') {
    apiKeyEncrypted = null;
  } else if (apiKey && apiKey.trim()) {
    apiKeyEncrypted = await encrypt(apiKey, c.env.ENCRYPTION_KEY || c.env.JWT_SECRET);
  }

  if (existing.length > 0) {
    await db.update(emailProviders).set({
      enabled: 0,
      updatedAt: now,
    }).where(eq(emailProviders.tenantId, tenant.id));

    // Update existing
    await db.update(emailProviders).set({
      type,
      name: providerDisplayName(type),
      apiKeyEncrypted,
      fromEmail,
      fromName,
      enabled: 1,
      updatedAt: now,
    }).where(eq(emailProviders.id, existing[0].id));
  } else {
    // Create new
    await db.insert(emailProviders).values({
      id: generateId(),
      tenantId: tenant.id,
      type,
      name: providerDisplayName(type),
      apiKeyEncrypted,
      fromEmail,
      fromName,
      enabled: 1,
      createdAt: now,
      updatedAt: now,
    });
  }

  const audit = new AuditService(c.env.DB);
  await audit.log({
    userId: currentUser.id,
    action: 'email_provider_saved',
    ipAddress: c.req.header('CF-Connecting-IP') ?? undefined,
    userAgent: c.req.header('User-Agent') ?? undefined,
    metadata: { tenantId: tenant.id, type },
  });

  return c.redirect('/admin/settings?message=email_saved');
});

// Disable email provider
settingsRouter.post('/email/disable', async (c) => {
  const db = createDb(c.env.DB);
  const tenant = getTenant(c);
  const currentUser = c.get('currentUser' as never) as { id: string; role: string };

  // N8: Email provider config is tenant-global, requires super_admin
  if (currentUser.role !== 'super_admin') {
    return c.html('Access Denied', 403);
  }

  await db.update(emailProviders).set({
    enabled: 0,
    updatedAt: Math.floor(Date.now() / 1000),
  }).where(eq(emailProviders.tenantId, tenant.id));

  const audit = new AuditService(c.env.DB);
  await audit.log({
    userId: currentUser.id,
    action: 'email_provider_disabled',
    ipAddress: c.req.header('CF-Connecting-IP') ?? undefined,
    userAgent: c.req.header('User-Agent') ?? undefined,
    metadata: { tenantId: tenant.id },
  });

  return c.redirect('/admin/settings?message=email_disabled');
});

// Send test email
settingsRouter.post('/email/test', async (c) => {
  const db = createDb(c.env.DB);
  const tenant = getTenant(c);

  // A4: Sending test emails requires super_admin
  const currentUser = c.get('currentUser' as never) as { id: string; role: string };
  if (currentUser.role !== 'super_admin') {
    return c.html('Access Denied', 403);
  }

  // Get admin user email from session
  const { getCookie } = await import('hono/cookie');
  const { SessionService } = await import('../../services/session');
  const sessionId = getCookie(c, 'session_id');

  if (!sessionId) {
    return c.redirect('/admin/settings?message=test_failed');
  }

  const sessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);
  const session = await sessionService.validateSession(sessionId);
  if (!session) {
    return c.redirect('/admin/settings?message=test_failed');
  }

  const { users } = await import('../../db/schema');
  const userRows = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
  if (userRows.length === 0) {
    return c.redirect('/admin/settings?message=test_failed');
  }

  const { EmailService } = await import('../../services/email');
  const emailService = new EmailService(db, c.env.ENCRYPTION_KEY || c.env.JWT_SECRET, c.env.EMAIL);

  const sent = await emailService.sendTestEmail(tenant.id, userRows[0].email, tenant.name);

  return c.redirect(`/admin/settings?message=${sent ? 'test_sent' : 'test_failed'}`);
});

export { settingsRouter };
