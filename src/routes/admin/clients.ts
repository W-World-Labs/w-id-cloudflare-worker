import { Hono } from 'hono';
import type { Env } from '../../types';
import { createDb } from '../../db/client';
import { oauthClients } from '../../db/schema';
import { desc, eq } from 'drizzle-orm';
import { adminStyles, themeScript, sidebar, footer, scripts, escapeHtml, sensitiveValue } from './shared';
import { generateId, hashSecret } from '../../services/crypto';
import { AuditService } from '../../services/audit';
import { getTenant } from '../../middleware/domain';
import { WorkspaceService } from '../../services/workspace';
import { SYSTEM_WORKSPACE_ID, canManageClient, isPlatformFirstPartyClient, normalizeClientCreation } from '../../policies/platform';
import { formatScopesForInput, serializeAllowedScopes } from '../../utils/oauth-scopes';

const clientsRouter = new Hono<{ Bindings: Env }>();

function manageableWorkspaceIds(workspaces: Array<{ id: string; role?: string }>): string[] {
  return workspaces
    .filter((ws) => (ws.role === 'owner' || ws.role === 'admin') && ws.id !== SYSTEM_WORKSPACE_ID)
    .map((ws) => ws.id);
}

// OAuth Clients list page
clientsRouter.get('/', async (c) => {
  const db = createDb(c.env.DB);
  const currentUser = c.get('currentUser' as never) as { id: string; role: string } | undefined;
  const userRole = currentUser?.role;

  const userWorkspaces = (c.get('adminWorkspaces' as never) as Array<{ id: string; name: string; type: string; role?: string }> | undefined) || [];
  const currentWs = (c.get('currentWorkspace' as never) as { id?: string; name: string; type: string } | null | undefined) || null;

  const clientList = currentUser?.role === 'super_admin'
    ? await db.select().from(oauthClients).orderBy(desc(oauthClients.createdAt))
    : await db.select().from(oauthClients)
        .where(eq(oauthClients.workspaceId, currentWs?.id ?? '__none__'))
        .orderBy(desc(oauthClients.createdAt));

  return c.html(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>OAuth Clients - W-ID</title>
      ${themeScript}
      <style>${adminStyles}
        .alert { padding: 1rem; border-radius: 8px; margin-bottom: 1rem; }
        .alert-warning { background: rgba(245,148,0,0.2); color: #fbbf24; }
      </style>
    </head>
    <body>
      <div class="layout">
        ${sidebar('/admin/clients', currentWs, userRole, userWorkspaces)}
        <main class="main">
          <div class="header">
            <h1>OAuth Clients</h1>
            <a href="/admin/clients/new" class="btn btn-primary">+ New Client</a>
          </div>

          <div class="card">
            <p style="color:var(--text-secondary);margin-bottom:1rem;">
              OAuth clients allow external applications to authenticate users via this SSO platform.
            </p>
            
            <h3 style="margin-bottom:0.5rem;">OIDC Endpoints</h3>
            <div style="display:grid;gap:0.5rem;margin-bottom:1.5rem;">
              <div><strong>Discovery:</strong> <code class="code-box">${c.env.BASE_URL}/.well-known/openid-configuration</code></div>
              <div><strong>Authorize:</strong> <code class="code-box">${c.env.BASE_URL}/oauth/authorize</code></div>
              <div><strong>Token:</strong> <code class="code-box">${c.env.BASE_URL}/oauth/token</code></div>
              <div><strong>UserInfo:</strong> <code class="code-box">${c.env.BASE_URL}/oauth/userinfo</code></div>
            </div>

            ${clientList.length > 0 ? `
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Client ID</th>
                    <th>Redirect URIs</th>
                    <th>Created</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${clientList.map(client => `
                    <tr>
                      <td><a href="/admin/clients/${client.id}" style="color:var(--purple-accent);text-decoration:none;font-weight:600;">${escapeHtml(client.name)}</a></td>
                      <td>${sensitiveValue(client.id, { kind: 'id', code: true, revealLabel: 'Reveal client ID' })}</td>
                      <td style="max-width:200px;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(JSON.parse(client.redirectUris).join(', '))}</td>
                      <td>${new Date(client.createdAt * 1000).toLocaleDateString()}</td>
                      <td>
                        <form method="POST" action="/admin/clients/${client.id}/delete" style="display:inline;" onsubmit="return confirm('Delete this client?')"><button type="submit" class="btn btn-danger btn-sm">Delete</button></form>
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            ` : `
              <div style="text-align:center; padding:3rem 1rem;">
                <div style="font-size:3rem; margin-bottom:1rem;">🔐</div>
                <h2 style="font-size:1.4rem; font-weight:700; margin-bottom:0.5rem;">Create Your First OAuth Client</h2>
                <p style="color:var(--text-secondary); margin-bottom:2rem; max-width:440px; margin-left:auto; margin-right:auto; line-height:1.6;">
                  OAuth clients let your apps authenticate users via W-ID.
                  Create one to get your Client ID, then integrate with the SDK or use manual OAuth.
                  Public clients use PKCE for security. Confidential clients additionally receive a client_secret.
                </p>
                <div style="display:flex; gap:1rem; justify-content:center; margin-bottom:2rem; flex-wrap:wrap;">
                  <div style="text-align:center; padding:1rem; border:1px solid var(--border-color); border-radius:8px; width:140px;">
                    <div style="font-size:1.5rem; margin-bottom:0.5rem;">1️⃣</div>
                    <div style="font-size:0.8rem; color:var(--text-secondary);">Create Client</div>
                  </div>
                  <div style="text-align:center; padding:1rem; border:1px solid var(--border-color); border-radius:8px; width:140px;">
                    <div style="font-size:1.5rem; margin-bottom:0.5rem;">2️⃣</div>
                    <div style="font-size:0.8rem; color:var(--text-secondary);">Copy Credentials</div>
                  </div>
                  <div style="text-align:center; padding:1rem; border:1px solid var(--border-color); border-radius:8px; width:140px;">
                    <div style="font-size:1.5rem; margin-bottom:0.5rem;">3️⃣</div>
                    <div style="font-size:0.8rem; color:var(--text-secondary);">Add SDK to App</div>
                  </div>
                </div>
                <a href="/admin/clients/new" class="btn btn-primary" style="padding:0.75rem 2rem; font-size:1rem;">+ Create OAuth Client</a>
                <div style="margin-top:1rem;">
                  <a href="/docs/sdk" style="font-size:0.85rem; color:var(--purple-accent);">📖 Read the Integration Guide →</a>
                </div>
              </div>
            `}
          </div>
        ${footer}</main>
      </div>
    ${scripts}</body>
    </html>
  `);
});

// OAuth Client detail page
clientsRouter.get('/:id', async (c) => {
  const db = createDb(c.env.DB);
  const currentUser = c.get('currentUser' as never) as { id: string; role: string } | undefined;
  const userRole = currentUser?.role;
  const clientId = c.req.param('id');

  const userWorkspaces = (c.get('adminWorkspaces' as never) as Array<{ id: string; name: string; type: string; role?: string }> | undefined) || [];
  const currentWs = (c.get('currentWorkspace' as never) as { id?: string; name: string; type: string } | null | undefined) || null;

  // Handle 'new' route inline to avoid redirect loop
  if (clientId === 'new') {
    return c.html(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>New OAuth Client - W-ID Admin</title>
      ${themeScript}
      <style>${adminStyles}
        .form-textarea { min-height: 100px; resize: vertical; }
      </style>
    </head>
    <body>
      <div class="layout">
        ${sidebar('/admin/clients', currentWs, userRole, userWorkspaces)}
        <main class="main">
          <div class="header">
            <h1>New OAuth Client</h1>
            <a href="/admin/clients" class="btn btn-secondary">← Back</a>
          </div>

          <div class="card">
            <form method="POST" action="/admin/clients">
              <div class="form-group">
                <label>Application Name *</label>
                <input type="text" name="name" placeholder="My App" required>
              </div>

              <div class="form-group">
                <label>Redirect URIs * (one per line)</label>
                <textarea name="redirectUris" class="form-textarea" placeholder="https://myapp.com/callback&#10;http://localhost:3000/callback" required></textarea>
                <small style="color:var(--text-secondary);">The URLs where users will be redirected after authentication.</small>
              </div>

              <div class="form-group">
                <label>Allowed Scopes</label>
                <input type="text" name="scopes" value="openid profile email" placeholder="openid profile email">
              </div>

              <div class="form-group">
                <label>Client Type *</label>
                <select name="clientType" style="width:100%;padding:0.6rem;background:var(--card-bg);color:var(--text);border:1px solid var(--border);border-radius:6px;">
                  <option value="public" selected>🌐 Public (Browser / SPA / SDK — no client_secret needed)</option>
                  <option value="confidential">🔒 Confidential (Server-side — requires client_secret)</option>
                </select>
                <small style="color:var(--text-secondary);">Public clients use PKCE for security. Confidential clients must present client_secret for token requests.</small>
              </div>

              ${userRole === 'super_admin' ? `
                <div class="form-group" style="margin-top:0.5rem;">
                  <label style="display:flex;align-items:center;gap:0.5rem;cursor:pointer;">
                    <input type="checkbox" name="isFirstParty" style="width:16px;height:16px;accent-color:var(--accent-color);">
                    <span>First-Party Application</span>
                  </label>
                  <small style="color:var(--text-secondary);margin-top:0.25rem;display:block;">First-party apps are reserved for platform-owned internal products and skip the user consent page.</small>
                </div>
              ` : ''}

              <button type="submit" class="btn btn-primary">Create Client</button>
            </form>
          </div>
        ${footer}</main>
      </div>
    ${scripts}</body>
    </html>
  `);
  }

  const clients = await db.select().from(oauthClients).where(eq(oauthClients.id, clientId)).limit(1);
  if (clients.length === 0) {
    return c.redirect('/admin/clients');
  }
  const client = clients[0];

  // A6: Verify client belongs to user's workspace (read path matches write path)
  if (!currentUser || currentUser.role !== 'super_admin') {
    if (!canManageClient({
      actorRole: currentUser?.role ?? 'user',
      manageableWorkspaceIds: manageableWorkspaceIds(userWorkspaces),
      client,
    })) {
      return c.html('<html><body style="background:#000;color:#ececf1;display:flex;align-items:center;justify-content:center;min-height:100vh;font-family:sans-serif;"><div style="text-align:center;"><h1 style="color:#ef4146;">Access Denied</h1><p style="color:#8e8ea0;">This client does not belong to your workspace.</p><a href="/admin/clients" style="color:#7c3aed;">← Back to Clients</a></div></body></html>', 403);
    }
  }
  const redirectUris = JSON.parse(client.redirectUris || '[]');
  const allowedScopesText = formatScopesForInput(client.allowedScopes);
  // B5: Read secret from KV flash nonce (not URL query)
  const flashNonce = c.req.query('flash');
  let newSecret: string | null = null;
  if (flashNonce) {
    newSecret = await c.env.SESSIONS.get(`flash:secret:${flashNonce}`);
    if (newSecret) {
      // One-time read: delete immediately
      await c.env.SESSIONS.delete(`flash:secret:${flashNonce}`);
    }
  }

  const isPublicClient = (client.tokenEndpointAuthMethod || 'client_secret_post') === 'none';

  const isFirstPartyClient = isPlatformFirstPartyClient(client);

  const allCredentials = isPublicClient
    ? `# ${client.name} - W-ID Integration Guide (Public Client)

## \uD83D\uDD11 Credentials
Client ID: ${client.id}
Client Type: Public (PKCE — no client_secret required)
First-Party: ${isFirstPartyClient ? 'Yes (auto-consent enabled)' : 'No (user consent required)'}
Redirect URIs: ${redirectUris.join(', ')}
Allowed Scopes: ${allowedScopesText}

## \uD83D\uDCCD API Endpoints
OIDC Discovery: ${c.env.BASE_URL}/.well-known/openid-configuration
Authorization URL: ${c.env.BASE_URL}/oauth/authorize
Token URL: ${c.env.BASE_URL}/oauth/token
UserInfo URL: ${c.env.BASE_URL}/oauth/userinfo
Logout URL: ${c.env.BASE_URL}/oauth/logout

## \uD83D\uDE80 Quick Start (SDK)

### 1. 引入 SDK
\`\`\`html
<script src="${c.env.BASE_URL}/sdk/w-id.js"><\/script>
\`\`\`

### 2. 初始化
\`\`\`javascript
const auth = WID.init({
  clientId: '${client.id}',
  redirectUri: window.location.origin + '/callback'
});

// 跳转登录 (自动 PKCE)
auth.login();

// 在回调页处理
auth.handleCallback().then(tokens => {
  console.log('Logged in!', tokens);
});
\`\`\`

### 3. Token 自动刷新
SDK 自动在 access_token 过期前 60 秒使用 refresh_token 续期。
公开客户端刷新只需 client_id + refresh_token，无需 client_secret。

## \u26A0\uFE0F 注意
- Public client 不使用 client_secret，所有认证通过 PKCE 完成
- ${isFirstPartyClient ? '此应用标记为 First-Party，用户授权时将自动跳过 consent 页面' : '用户首次授权时将看到 consent 确认页面'}
`
    : `# ${client.name} - W-ID Integration Guide (Confidential Client)

## \uD83D\uDD11 Credentials
Client ID: ${client.id}
Client Type: Confidential (requires client_secret)
Client Secret: ${newSecret || '(run regenerate to view)'}
First-Party: ${isFirstPartyClient ? 'Yes (auto-consent enabled)' : 'No (user consent required)'}
Redirect URIs: ${redirectUris.join(', ')}
Allowed Scopes: ${allowedScopesText}

## \uD83D\uDCCD API Endpoints
OIDC Discovery: ${c.env.BASE_URL}/.well-known/openid-configuration
Authorization URL: ${c.env.BASE_URL}/oauth/authorize
Token URL: ${c.env.BASE_URL}/oauth/token
UserInfo URL: ${c.env.BASE_URL}/oauth/userinfo
Logout URL: ${c.env.BASE_URL}/oauth/logout

## \uD83D\uDE80 Quick Start

### 1. 环境变量配置
\`\`\`bash
# .env
W_ID_CLIENT_ID=${client.id}
W_ID_CLIENT_SECRET=YOUR_CLIENT_SECRET
W_ID_BASE_URL=${c.env.BASE_URL}
\`\`\`

### 2. OAuth 授权流程

**Step 1: 跳转授权**
\`\`\`
GET ${c.env.BASE_URL}/oauth/authorize
  ?client_id=${client.id}
  &redirect_uri=${redirectUris[0] || 'YOUR_REDIRECT_URI'}
  &response_type=code
  &scope=${allowedScopesText}
  &state=RANDOM_STATE
\`\`\`

**Step 2: 换取 Token**
\`\`\`bash
POST ${c.env.BASE_URL}/oauth/token
Content-Type: application/x-www-form-urlencoded

grant_type=authorization_code
&code=AUTH_CODE
&redirect_uri=${redirectUris[0] || 'YOUR_REDIRECT_URI'}
&client_id=${client.id}
&client_secret=YOUR_CLIENT_SECRET
\`\`\`

**Step 3: 获取用户信息**
\`\`\`bash
GET ${c.env.BASE_URL}/oauth/userinfo
Authorization: Bearer ACCESS_TOKEN
\`\`\`

## \uD83D\uDD27 TypeScript 代码示例
\`\`\`typescript
const OBSCURA_ID = {
  authorizeUrl: '${c.env.BASE_URL}/oauth/authorize',
  tokenUrl: '${c.env.BASE_URL}/oauth/token',
  userinfoUrl: '${c.env.BASE_URL}/oauth/userinfo',
  clientId: '${client.id}',
  clientSecret: process.env.W_ID_CLIENT_SECRET,
  redirectUri: '${redirectUris[0] || 'YOUR_REDIRECT_URI'}',
};

app.get('/callback', async (c) => {
  const code = c.req.query('code');
  const tokenRes = await fetch(OBSCURA_ID.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: OBSCURA_ID.redirectUri,
      client_id: OBSCURA_ID.clientId,
      client_secret: OBSCURA_ID.clientSecret,
    }),
  });
  const { access_token } = await tokenRes.json();
  const userRes = await fetch(OBSCURA_ID.userinfoUrl, {
    headers: { 'Authorization': \`Bearer \${access_token}\` },
  });
  const user = await userRes.json();
});
\`\`\`

## \u26A0\uFE0F 安全提示
- client_secret 只能在服务端安全存储，绝不可暴露到前端代码中。
- ${isFirstPartyClient ? '此应用标记为 First-Party，用户授权时将自动跳过 consent 页面。' : '用户首次授权时将看到 consent 确认页面。'}
`;

  return c.html(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>${escapeHtml(client.name)} - OAuth Client</title>
      <style>
        ${adminStyles}
        .copy-btn { background:var(--purple-accent);color:white;border:none;padding:0.5rem 0.75rem;border-radius:6px;cursor:pointer;font-size:0.85rem; }
        .copy-btn:hover { background:#6d28d9; }
        .copy-btn.copied { background:#22c55e; }
        .copy-all { background:#22c55e;font-size:1rem;padding:0.75rem 1.5rem; }
        textarea { width:100%;padding:0.75rem;background:var(--bg-primary);border:1px solid var(--border-color);border-radius:8px;color:var(--text-primary);font-size:0.9rem;resize:vertical;min-height:80px; }
        input[type="text"] { width:100%;padding:0.75rem;background:var(--bg-primary);border:1px solid var(--border-color);border-radius:8px;color:var(--text-primary);font-size:0.9rem; }
      </style>
    </head>
    <body>
      <div class="layout">
        ${sidebar('/admin/clients', currentWs, userRole, userWorkspaces)}
        <main class="main">
          <div class="header">
            <h1>${escapeHtml(client.name)}</h1>
            <div style="display:flex;gap:0.5rem;">
              <button class="copy-btn copy-all" onclick="copyAll()">📋 Copy All</button>
              <a href="/admin/clients" class="btn btn-secondary">← Back</a>
            </div>
          </div>
          
          <div class="card" style="margin-bottom:1rem;">
            <h2 style="margin-bottom:1rem;color:var(--purple-accent);">🔑 Credentials</h2>
            <div style="margin-bottom:0.75rem;display:flex;gap:0.5rem;flex-wrap:wrap;">
              <span style="display:inline-block;padding:0.25rem 0.75rem;border-radius:20px;font-size:0.8rem;font-weight:600;${isPublicClient ? 'background:rgba(34,211,238,0.12);color:#22d3ee;' : 'background:rgba(245,158,11,0.12);color:#f59e0b;'}">${isPublicClient ? '🌐 Public (PKCE)' : '🔒 Confidential'}</span>
              <span style="display:inline-block;padding:0.25rem 0.75rem;border-radius:20px;font-size:0.8rem;font-weight:600;${isFirstPartyClient ? 'background:rgba(16,163,127,0.12);color:#10a37f;' : 'background:rgba(142,142,160,0.12);color:#8e8ea0;'}">${isFirstPartyClient ? '🏠 First-Party (auto-consent)' : '🌍 Third-Party (consent required)'}</span>
            </div>
            <div style="margin-bottom:1rem;">
              <label style="color:var(--text-secondary);font-size:0.85rem;display:block;margin-bottom:0.25rem;">Client ID</label>
              ${sensitiveValue(client.id, { kind: 'id', code: true, revealLabel: 'Reveal client ID', copyable: true })}
            </div>
            ${!isPublicClient ? `<div style="margin-bottom:1rem;">
              <label style="color:var(--text-secondary);font-size:0.85rem;display:block;margin-bottom:0.25rem;">Client Secret</label>
              ${newSecret
      ? sensitiveValue(newSecret, { kind: 'secret', code: true, revealLabel: 'Reveal client secret', copyable: true })
      : `<div class="code-box" style="color:var(--text-secondary);">••••••••（已加密存储，如需查看请重新生成）</div>`
    }
              ${newSecret ? `<div style="color:#f59e0b;font-size:0.8rem;margin-top:0.5rem;">⚠️ 请立即复制此密钥！刷新页面后将无法再次查看。</div>` : ''}
            </div>` : `<div style="margin-bottom:1rem;">
              <div style="padding:0.75rem;background:rgba(34,211,238,0.06);border:1px solid rgba(34,211,238,0.15);border-radius:8px;font-size:0.85rem;color:var(--text-secondary);">
                ℹ️ Public client 使用 PKCE 进行安全认证，无需 client_secret。使用 SDK 即可自动处理 token 刷新。
              </div>
            </div>`}
          </div>
          
          <div class="card" style="margin-bottom:1rem;">
            <h2 style="margin-bottom:1rem;">📋 Configuration</h2>
            <form action="/admin/clients/${client.id}/update" method="POST">
              <div style="margin-bottom:1rem;">
                <label style="color:var(--text-secondary);font-size:0.85rem;display:block;margin-bottom:0.25rem;">Redirect URIs (one per line)</label>
                <textarea name="redirectUris">${escapeHtml(redirectUris.join('\n'))}</textarea>
              </div>
              <div style="margin-bottom:1rem;">
                <label style="color:var(--text-secondary);font-size:0.85rem;display:block;margin-bottom:0.25rem;">Allowed Scopes</label>
                <input type="text" name="scopes" value="${escapeHtml(allowedScopesText)}">
              </div>
              <button type="submit" class="btn btn-primary">💾 Save Changes</button>
            </form>
          </div>
          
          <div class="card">
            <h2 style="margin-bottom:1rem;">📖 Integration</h2>
            <div style="margin-bottom:1rem;">
              <label style="color:var(--text-secondary);font-size:0.85rem;display:block;margin-bottom:0.25rem;">Authorization URL</label>
              <div class="copy-row">
                <div class="code-box">${c.env.BASE_URL}/oauth/authorize</div>
                <button class="copy-btn" onclick="copyText('${c.env.BASE_URL}/oauth/authorize', this)">Copy</button>
              </div>
            </div>
            <div style="margin-bottom:1rem;">
              <label style="color:var(--text-secondary);font-size:0.85rem;display:block;margin-bottom:0.25rem;">Token URL</label>
              <div class="copy-row">
                <div class="code-box">${c.env.BASE_URL}/oauth/token</div>
                <button class="copy-btn" onclick="copyText('${c.env.BASE_URL}/oauth/token', this)">Copy</button>
              </div>
            </div>
            <div>
              <label style="color:var(--text-secondary);font-size:0.85rem;display:block;margin-bottom:0.25rem;">User Info URL</label>
              <div class="copy-row">
                <div class="code-box">${c.env.BASE_URL}/oauth/userinfo</div>
                <button class="copy-btn" onclick="copyText('${c.env.BASE_URL}/oauth/userinfo', this)">Copy</button>
              </div>
            </div>
          </div>
          
          <div style="margin-top:1rem;display:flex;gap:1rem;">
            ${!isPublicClient ? `<form method="POST" action="/admin/clients/${client.id}/regenerate" style="display:inline;" onsubmit="return confirm('⚠️ 重新生成密钥会导致使用旧密钥的所有应用在1小时内失效。确定继续？')"><button type="submit" class="btn btn-primary">🔄 Regenerate Secret</button></form>` : ''}
            <form method="POST" action="/admin/clients/${client.id}/delete" style="display:inline;" onsubmit="return confirm('Delete this client?')"><button type="submit" class="btn btn-danger">🗑️ Delete Client</button></form>
          </div>
        ${footer}</main>
      </div>
      <script>
        const allDocsContent = ${JSON.stringify(allCredentials)};
        function copyText(text, btn) {
          navigator.clipboard.writeText(text).then(() => {
            btn.textContent = '✓';
            btn.classList.add('copied');
            setTimeout(() => {
              btn.textContent = 'Copy';
              btn.classList.remove('copied');
            }, 1500);
          });
        }
        function copyAll() {
          navigator.clipboard.writeText(allDocsContent).then(() => {
            alert('Complete documentation copied to clipboard!');
          });
        }
      </script>
    ${scripts}</body>
    </html>
  `);
});

// New OAuth Client form
clientsRouter.get('/new', async (c) => {
  const currentUser = c.get('currentUser' as never) as { id: string; role: string } | undefined;
  const userRole = currentUser?.role;

  // Get workspaces for sidebar
  const userWorkspaces = (c.get('adminWorkspaces' as never) as Array<{ id: string; name: string; type: string; role?: string }> | undefined) || [];
  const currentWs = (c.get('currentWorkspace' as never) as { id?: string; name: string; type: string } | null | undefined) || null;

  return c.html(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>New OAuth Client - W-ID Admin</title>
      ${themeScript}
      <style>${adminStyles}
        .form-textarea { min-height: 100px; resize: vertical; }
      </style>
    </head>
    <body>
      <div class="layout">
        ${sidebar('/admin/clients', currentWs, userRole, userWorkspaces)}
        <main class="main">
          <div class="header">
            <h1>New OAuth Client</h1>
            <a href="/admin/clients" class="btn btn-secondary">← Back</a>
          </div>

          <div class="card">
            <form method="POST" action="/admin/clients">
              <div class="form-group">
                <label>Application Name *</label>
                <input type="text" name="name" placeholder="My App" required>
              </div>

              <div class="form-group">
                <label>Redirect URIs * (one per line)</label>
                <textarea name="redirectUris" class="form-textarea" placeholder="https://myapp.com/callback&#10;http://localhost:3000/callback" required></textarea>
                <small style="color:var(--text-secondary);">The URLs where users will be redirected after authentication.</small>
              </div>

              <div class="form-group">
                <label>Allowed Scopes</label>
                <input type="text" name="scopes" value="openid profile email" placeholder="openid profile email">
              </div>

              <button type="submit" class="btn btn-primary">Create Client</button>
            </form>
          </div>
        ${footer}</main>
      </div>
    ${scripts}</body>
    </html>
  `);
});

// Create OAuth Client
clientsRouter.post('/', async (c) => {
  const db = createDb(c.env.DB);
  const tenant = getTenant(c);
  const body = await c.req.parseBody();

  const clientId = generateId(24);
  const isPublic = (body.clientType as string) === 'public' || (body.clientType as string) !== 'confidential';
  const clientSecret = isPublic ? null : generateId(48);
  const secretHash = isPublic ? '' : await hashSecret(clientSecret!);
  const now = Math.floor(Date.now() / 1000);

  const redirectUris = (body.redirectUris as string).split('\n').map(u => u.trim()).filter(Boolean);

  // Normalize ownership so only super_admin can create platform first-party clients.
  const currentUser = c.get('currentUser' as never) as { id: string; role: string } | undefined;
  let fallbackWorkspaceId: string | null = null;
  if (currentUser) {
    const userWorkspaces = (c.get('adminWorkspaces' as never) as Array<{ id: string; role?: string }> | undefined)
      ?? await WorkspaceService.cachedGetWorkspacesForUser(db, currentUser.id, c.env.SESSIONS);
    fallbackWorkspaceId = manageableWorkspaceIds(userWorkspaces)[0] ?? null;
  }

  const normalizedClient = normalizeClientCreation({
    actorRole: currentUser?.role ?? 'user',
    requestedWorkspaceId: null,
    requestedIsFirstParty: body.isFirstParty === 'on',
    fallbackWorkspaceId,
  });

  await db.insert(oauthClients).values({
    id: clientId,
    tenantId: tenant.id,
    workspaceId: normalizedClient.workspaceId,
    name: body.name as string,
    clientSecretHash: secretHash,
    redirectUris: JSON.stringify(redirectUris),
    allowedScopes: serializeAllowedScopes(body.scopes as string || 'openid profile email'),
    isFirstParty: normalizedClient.isFirstParty,
    tokenEndpointAuthMethod: isPublic ? 'none' : 'client_secret_post',
    createdAt: now,
    updatedAt: now,
  });

  if (isPublic) {
    return c.redirect(`/admin/clients/${clientId}`);
  }
  // B5: Store secret in KV flash nonce, redirect with nonce ID (not secret in URL)
  const flashNonce = generateId(16);
  await c.env.SESSIONS.put(`flash:secret:${flashNonce}`, clientSecret!, { expirationTtl: 60 });
  return c.redirect(`/admin/clients/${clientId}?flash=${flashNonce}`);
});

// Update OAuth Client configuration
clientsRouter.post('/:id/update', async (c) => {
  const db = createDb(c.env.DB);
  const clientId = c.req.param('id');
  const body = await c.req.parseBody();
  const now = Math.floor(Date.now() / 1000);

  const redirectUris = (body.redirectUris as string).split('\n').map(u => u.trim()).filter(Boolean);

  // N8: Verify client belongs to user's workspace
  const currentUser = c.get('currentUser' as never) as { id: string; role: string };
  if (currentUser.role !== 'super_admin') {
    const clients = await db.select().from(oauthClients).where(eq(oauthClients.id, clientId)).limit(1);
    if (clients.length === 0) return c.redirect('/admin/clients');
    const userWs = await WorkspaceService.cachedGetWorkspacesForUser(db, currentUser.id, c.env.SESSIONS);
    if (!canManageClient({
      actorRole: currentUser.role,
      manageableWorkspaceIds: manageableWorkspaceIds(userWs),
      client: clients[0],
    })) return c.html('Access Denied', 403);
  }

  await db.update(oauthClients)
    .set({
      redirectUris: JSON.stringify(redirectUris),
      allowedScopes: serializeAllowedScopes(body.scopes as string),
      updatedAt: now
    })
    .where(eq(oauthClients.id, clientId));

  const audit = new AuditService(c.env.DB);
  await audit.log({
    userId: currentUser.id,
    action: 'oauth_client_updated',
    ipAddress: c.req.header('CF-Connecting-IP') ?? undefined,
    userAgent: c.req.header('User-Agent') ?? undefined,
    metadata: { clientId },
  });

  return c.redirect(`/admin/clients/${clientId}`);
});

// Regenerate OAuth Client Secret (POST to prevent CSRF)
clientsRouter.post('/:id/regenerate', async (c) => {
  const db = createDb(c.env.DB);
  const clientId = c.req.param('id');

  // Fetch client first to check type
  const clients = await db.select().from(oauthClients).where(eq(oauthClients.id, clientId)).limit(1);
  if (clients.length === 0) return c.redirect('/admin/clients');
  const client = clients[0];

  // Reject public clients — they don't use secrets
  if (client.tokenEndpointAuthMethod === 'none') {
    return c.html(`<html><body><h1>Bad Request</h1><p>Public clients do not use client secrets. Cannot regenerate.</p><a href="/admin/clients/${clientId}">← Back</a></body></html>`, 400);
  }

  // N8: Verify client belongs to user's workspace
  const currentUser = c.get('currentUser' as never) as { id: string; role: string };
  if (currentUser.role !== 'super_admin') {
    const userWs = await WorkspaceService.cachedGetWorkspacesForUser(db, currentUser.id, c.env.SESSIONS);
    if (!canManageClient({
      actorRole: currentUser.role,
      manageableWorkspaceIds: manageableWorkspaceIds(userWs),
      client,
    })) return c.html('Access Denied', 403);
  }

  const newSecret = generateId(48);
  const newSecretHash = await hashSecret(newSecret);
  const now = Math.floor(Date.now() / 1000);

  await db.update(oauthClients)
    .set({
      clientSecretHash: newSecretHash,
      updatedAt: now
    })
    .where(eq(oauthClients.id, clientId));

  const audit = new AuditService(c.env.DB);
  await audit.log({
    userId: currentUser.id,
    action: 'oauth_client_secret_regenerated',
    ipAddress: c.req.header('CF-Connecting-IP') ?? undefined,
    userAgent: c.req.header('User-Agent') ?? undefined,
    metadata: { clientId },
  });

  // B5: Store secret in KV flash nonce, redirect with nonce ID (not secret in URL)
  const flashNonce = generateId(16);
  await c.env.SESSIONS.put(`flash:secret:${flashNonce}`, newSecret, { expirationTtl: 60 });
  return c.redirect(`/admin/clients/${clientId}?flash=${flashNonce}`);
});

// Delete OAuth Client
clientsRouter.post('/:id/delete', async (c) => {
  const db = createDb(c.env.DB);
  const clientId = c.req.param('id');

  // N8: Verify client belongs to user's workspace before deleting
  const currentUser = c.get('currentUser' as never) as { id: string; role: string };
  if (currentUser.role !== 'super_admin') {
    const clients = await db.select().from(oauthClients).where(eq(oauthClients.id, clientId)).limit(1);
    if (clients.length === 0) return c.redirect('/admin/clients');
    const userWs = await WorkspaceService.cachedGetWorkspacesForUser(db, currentUser.id, c.env.SESSIONS);
    if (!canManageClient({
      actorRole: currentUser.role,
      manageableWorkspaceIds: manageableWorkspaceIds(userWs),
      client: clients[0],
    })) return c.html('Access Denied', 403);
  }

  await db.delete(oauthClients).where(eq(oauthClients.id, clientId));

  const audit = new AuditService(c.env.DB);
  await audit.log({
    userId: currentUser.id,
    action: 'oauth_client_deleted',
    ipAddress: c.req.header('CF-Connecting-IP') ?? undefined,
    userAgent: c.req.header('User-Agent') ?? undefined,
    metadata: { clientId },
  });

  return c.redirect('/admin/clients');
});

export { clientsRouter };
