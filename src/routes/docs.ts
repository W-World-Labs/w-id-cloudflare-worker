/**
 * Multi-Page Documentation Site
 * Routes: /docs, /docs/sdk, /docs/oauth, /docs/api, /docs/auth-methods, /docs/webhooks, /docs/workspaces
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { renderDocsPage } from './docs-ui';

const docs = new Hono<{ Bindings: Env }>();

// ── Page: Quick Start ───────────────────────────────────
// D1 cost opt: All docs pages are static, cache for 1 hour
docs.use('*', async (c, next) => {
    await next();
    c.header('Cache-Control', 'public, max-age=3600, s-maxage=3600');
});

docs.get('/', (c) => {
    const baseUrl = c.env.BASE_URL;
    return c.html(renderDocsPage('/docs', '快速开始', `
<h1>快速开始</h1>
<p>5 分钟内将 W-ID 集成到你的应用中。</p>

<h2>方式 A: 使用 SDK (推荐)</h2>

<h3>1. 引入 SDK</h3>
<pre><button class="copy-btn" onclick="copyCode(this)">Copy</button><code>&lt;script src="${baseUrl}/sdk/w-id.js"&gt;&lt;/script&gt;</code></pre>

<h3>2. 初始化</h3>
<pre><button class="copy-btn" onclick="copyCode(this)">Copy</button><code>const auth = WID.init({
  clientId: 'YOUR_CLIENT_ID',
  redirectUri: window.location.origin + '/callback'
});

// 跳转登录 (自动 PKCE)
auth.login();

// 在回调页处理
auth.handleCallback().then(tokens => {
  console.log('Logged in!', tokens);
});</code></pre>

<h3>3. 获取用户信息</h3>
<pre><button class="copy-btn" onclick="copyCode(this)">Copy</button><code>const user = await auth.getUser();
console.log(user.email, user.name, user.tier);</code></pre>

<div class="alert alert-info">
  <div class="alert-title">💡 PKCE 自动生成</div>
  SDK 内置 S256 PKCE 支持，无需手动处理 code_verifier，安全且简单。
</div>

<h2>方式 B: 手动 OAuth</h2>
<p>如不使用 SDK，可直接调用 OAuth 端点：</p>

<pre><button class="copy-btn" onclick="copyCode(this)">Copy</button><code># 1. 跳转授权
${baseUrl}/oauth/authorize?
  client_id=YOUR_ID&
  redirect_uri=YOUR_CALLBACK&
  response_type=code&
  scope=openid%20email%20profile&
  state=RANDOM_STATE

# 2. 用 code 换 token
# Confidential Client (服务端):
POST ${baseUrl}/oauth/token
Content-Type: application/x-www-form-urlencoded

grant_type=authorization_code&
code=AUTH_CODE&
redirect_uri=YOUR_CALLBACK&
client_id=YOUR_ID&
client_secret=YOUR_SECRET

# Public Client (SPA/SDK — 使用 PKCE):
POST ${baseUrl}/oauth/token
Content-Type: application/x-www-form-urlencoded

grant_type=authorization_code&
code=AUTH_CODE&
redirect_uri=YOUR_CALLBACK&
client_id=YOUR_ID&
code_verifier=YOUR_PKCE_VERIFIER

# 3. 获取用户信息
GET ${baseUrl}/oauth/userinfo
Authorization: Bearer ACCESS_TOKEN</code></pre>

<h2>完整 Quick Start 模板</h2>
<p>复制下面的 HTML 文件，替换 <code>YOUR_CLIENT_ID</code>，用浏览器打开即可测试登录：</p>
<pre><button class="copy-btn" onclick="copyCode(this)">Copy</button><code>&lt;!DOCTYPE html&gt;
&lt;html&gt;
&lt;head&gt;
  &lt;title&gt;My App — W-ID Demo&lt;/title&gt;
  &lt;script src="${baseUrl}/sdk/w-id.js"&gt;&lt;/script&gt;
  &lt;style&gt;
    body { font-family: system-ui; max-width: 480px; margin: 4rem auto; text-align: center; }
    button { padding: 0.75rem 2rem; font-size: 1rem; border-radius: 8px; border: none; cursor: pointer; }
    .login-btn { background: #10a37f; color: white; }
    .logout-btn { background: #ef4444; color: white; display: none; }
    .profile { display: none; margin: 2rem 0; }
  &lt;/style&gt;
&lt;/head&gt;
&lt;body&gt;
  &lt;h1&gt;My App&lt;/h1&gt;

  &lt;button class="login-btn" onclick="auth.login()"&gt;Sign in with W-ID&lt;/button&gt;
  &lt;button class="logout-btn" onclick="auth.logout()"&gt;Sign Out&lt;/button&gt;

  &lt;div class="profile"&gt;
    &lt;p&gt;Welcome, &lt;strong id="user-name"&gt;&lt;/strong&gt;!&lt;/p&gt;
    &lt;p&gt;Email: &lt;span id="user-email"&gt;&lt;/span&gt;&lt;/p&gt;
  &lt;/div&gt;

  &lt;script&gt;
    var auth = WID.init({
      clientId: 'YOUR_CLIENT_ID',
      redirectUri: window.location.href.split('?')[0]
    });

    // Handle callback if returning from login
    if (window.location.search.includes('code=')) {
      auth.handleCallback().then(showUser);
    } else if (auth.isAuthenticated()) {
      auth.getUser().then(showUser);
    }

    function showUser(user) {
      document.querySelector('.login-btn').style.display = 'none';
      document.querySelector('.logout-btn').style.display = 'inline-block';
      document.querySelector('.profile').style.display = 'block';
      document.getElementById('user-name').textContent = user.name || user.email;
      document.getElementById('user-email').textContent = user.email;
    }
  &lt;/script&gt;
&lt;/body&gt;
&lt;/html&gt;</code></pre>

<div class="alert alert-info">
  <div class="alert-title">💡 测试提示</div>
  在 Admin → Clients 创建 Client 时，将 Redirect URI 设为 <code>http://localhost:8080/</code>，然后使用 <code>python3 -m http.server 8080</code> 或任意本地服务器来测试。
</div>

<h2>OAuth Discovery</h2>
<p>服务端元数据自动发现端点（RFC 8414）：</p>
<pre><button class="copy-btn" onclick="copyCode(this)">Copy</button><code>${baseUrl}/.well-known/openid-configuration</code></pre>

<div class="alert alert-warn">
  <div class="alert-title">⚠️ 协议说明</div>
  W-ID 是 OAuth 2.0 Authorization Server，不是完整 OIDC Provider。不发行 <code>id_token</code>，无 JWKS 端点。请通过 <code>/oauth/userinfo</code> 获取用户信息。
</div>
    `));
});


// ── Page: SDK Guide ─────────────────────────────────────
docs.get('/sdk', (c) => {
    const baseUrl = c.env.BASE_URL;
    return c.html(renderDocsPage('/docs/sdk', 'SDK 指南', `
<h1>SDK 指南</h1>
<p>完整的 JavaScript / TypeScript SDK 使用指南。</p>

<div class="alert alert-info">
  <div class="alert-title">💡 两个接入面</div>
  本页同时覆盖两个 SDK 面：<strong>CDN Browser SDK</strong>（直接走 OAuth token + PKCE）和 <strong>TypeScript Client</strong>（通过 <code>/auth/me</code> 读取 cookie session snapshot）。
</div>

<h2>CDN Browser SDK</h2>
<p>适合直接在浏览器页面里接入 OAuth 流程。它会自行处理 PKCE、token 交换、token 刷新，并把 token 保存在浏览器端。</p>

<h3>安装</h3>
<h3>通过 CDN (推荐)</h3>
<pre><button class="copy-btn" onclick="copyCode(this)">Copy</button><code>&lt;script src="${baseUrl}/sdk/w-id.js"&gt;&lt;/script&gt;</code></pre>

<h3>通过 ES Module</h3>
<pre><button class="copy-btn" onclick="copyCode(this)">Copy</button><code>import WID from '${baseUrl}/sdk/w-id.js';</code></pre>

<h3>初始化</h3>
<pre><button class="copy-btn" onclick="copyCode(this)">Copy</button><code>const auth = WID.init({
  clientId: 'your_client_id',         // 必填 — 从 /admin/clients 获取
  baseUrl: '${baseUrl}',              // 可选 — 默认自动检测
  redirectUri: '/callback',            // 可选 — OAuth 回调 URL
  scope: 'openid email profile'        // 可选 — 默认权限
});</code></pre>

<h2>API 参考</h2>

<h3><code>auth.login(options?)</code></h3>
<p>跳转到 W-ID 登录页面。自动生成 PKCE S256 challenge。</p>
<pre><button class="copy-btn" onclick="copyCode(this)">Copy</button><code>// 默认登录
auth.login();

// 自定义 scope
auth.login({ scope: 'openid email profile' });</code></pre>

<h3><code>auth.handleCallback()</code> → <code>Promise&lt;Tokens&gt;</code></h3>
<p>在回调页调用，自动用 code 换取 token 并存储。</p>
<pre><button class="copy-btn" onclick="copyCode(this)">Copy</button><code>// callback.html
const tokens = await auth.handleCallback();
// tokens = { access_token, refresh_token, expires_in, token_type }</code></pre>

<h3><code>auth.getUser(forceRefresh?)</code> → <code>Promise&lt;User | null&gt;</code></h3>
<p>获取当前登录用户信息。首次调用后自动缓存。</p>
<pre><button class="copy-btn" onclick="copyCode(this)">Copy</button><code>const user = await auth.getUser();
if (user) {
  console.log(user.email);     // "user@example.com"
  console.log(user.name);      // "User Name"
  console.log(user.tier);      // "free" | "enterprise"
  console.log(user.role);      // "user" | "admin" | "super_admin"
  console.log(user.uid);       // "user-a1b2c3d4" — use this as stable downstream ID
  console.log(user.orcid_id);  // "0000-0002-xxxx" or null
}</code></pre>

<div class="alert alert-warn">
  <div class="alert-title">⚠️ 不要直接解码 Access Token</div>
  Token 使用服务端 <code>JWT_SECRET</code> 签发，客户端无法验证签名。请始终通过 <code>auth.getUser()</code> 或直接调用 <code>/oauth/userinfo</code> 获取用户信息。
</div>

<h3><code>auth.getToken()</code> → <code>string | null</code></h3>
<p>同步返回当前 access_token。</p>

<h3><code>auth.getSubscription()</code> → <code>Promise&lt;Subscription&gt;</code></h3>
<p>获取用户套餐和配额使用情况。</p>

<h3><code>auth.isAuthenticated()</code> → <code>boolean</code></h3>
<p>快速检查是否已登录。</p>

<h3><code>auth.logout(options?)</code></h3>
<p>清除本地 token 并跳转到 SSO 登出。</p>
<pre><button class="copy-btn" onclick="copyCode(this)">Copy</button><code>// 登出后跳转回首页
auth.logout({ returnTo: window.location.origin });

// 仅清除本地状态，不跳转
auth.logout({ redirect: false });</code></pre>

<h3><code>auth.onAuthChange(callback)</code> → <code>unsubscribe()</code></h3>
<p>监听登录/登出状态变化。</p>
<pre><button class="copy-btn" onclick="copyCode(this)">Copy</button><code>const unsubscribe = auth.onAuthChange(event => {
  if (event.type === 'login') {
    console.log('User logged in:', event.user);
  } else if (event.type === 'logout') {
    console.log('User logged out');
  }
});</code></pre>

<h2>Token 自动刷新</h2>
<p>SDK 自动在 access_token 过期前 60 秒使用 refresh_token 续期，无需手动处理。</p>

<div class="alert alert-info">
  <div class="alert-title">🔒 安全说明</div>
  Token 存储在 localStorage。对于高安全场景，建议在服务端验证 token。
</div>

<h2>TypeScript Client (@w-id/sdk)</h2>
<p>适合第一方 Web 应用。这个 client 走 <strong>cookie session</strong> 模型，不直接暴露 OAuth access token，而是通过 <code>/auth/me</code> 读取当前登录态快照。</p>
<p>新接入请优先使用 <code>@w-id/sdk</code>；<code>@ssoauth/js</code> 会在兼容迁移期继续发布，作为 legacy package name。</p>

<pre><button class="copy-btn" onclick="copyCode(this)">Copy</button><code>import { createClient, createWIDClient } from '@w-id/sdk';

const client = createClient('${baseUrl}', 'your-anon-key');
const sameClient = createWIDClient('${baseUrl}', 'your-anon-key');

const session = await client.auth.getSession();
// GET ${baseUrl}/auth/me with credentials: 'include'

if (session?.authenticated) {
  console.log(session.user.email);
}</code></pre>

<div class="alert alert-info">
  <div class="alert-title">💡 适用边界</div>
  CDN Browser SDK 适合通用 OAuth Client 集成；<code>@w-id/sdk</code> 更像第一方应用封装，读取同域 cookie session，并把结果缓存为 session snapshot。
</div>

<div class="alert alert-warn">
  <div class="alert-title">🔁 兼容迁移</div>
  现有项目如果仍在使用 <code>@ssoauth/js</code>，短期内可以继续保留。新项目请直接切换到 <code>@w-id/sdk</code>，避免后续再经历一次包名迁移。
</div>
    `));
});

// ── Page: OAuth Flow ────────────────────────────────────
docs.get('/oauth', (c) => {
    const baseUrl = c.env.BASE_URL;
    return c.html(renderDocsPage('/docs/oauth', 'OAuth 流程', `
<h1>OAuth 2.0 授权流程</h1>
<p>W-ID 实现了 OAuth 2.0 Authorization Code 流程（支持 PKCE）+ UserInfo 端点。不发行 <code>id_token</code>。</p>

<h2>流程概览</h2>
<pre><button class="copy-btn" onclick="copyCode(this)">Copy</button><code>┌──────────┐     ┌──────────────┐     ┌──────────┐
│  你的应用  │────▶│  W-ID  │────▶│  用户浏览器  │
│          │◀────│  (authorize) │◀────│  (登录)   │
│          │     └──────────────┘     └──────────┘
│          │            │
│  POST    │◀───────────┘ code
│ /token   │────────────▶ access_token + refresh_token
│          │
│  GET     │────────────▶ /oauth/userinfo
│ userinfo │◀────────────  user profile
└──────────┘</code></pre>

<h2>支持的 Grant Types</h2>
<table>
  <tr><th>类型</th><th>说明</th></tr>
  <tr><td><code>authorization_code</code></td><td>标准授权码流程 (推荐)</td></tr>
  <tr><td><code>refresh_token</code></td><td>刷新 access_token</td></tr>
</table>

<h2>PKCE 支持</h2>
<p>强烈建议使用 PKCE (Proof Key for Code Exchange) 防止授权码拦截攻击：</p>
<table>
  <tr><th>参数</th><th>值</th></tr>
  <tr><td><code>code_challenge_method</code></td><td><code>S256</code> (推荐) 或 <code>plain</code></td></tr>
  <tr><td><code>code_challenge</code></td><td>SHA256(code_verifier) 的 base64url 编码</td></tr>
  <tr><td><code>code_verifier</code></td><td>在 /token 请求中发送原始 verifier</td></tr>
</table>

<div class="alert alert-info">
  <div class="alert-title">💡 SDK 自动处理</div>
  使用 W-ID SDK 时，PKCE 完全自动生成和验证，无需手写。
</div>

<h2>Token 刷新</h2>

<div class="alert alert-warn">
  <div class="alert-title">⚠️ Token Rotation</div>
  每次刷新都会返回一个<strong>新的</strong> refresh_token，旧 token 立即失效。请务必保存最新的 refresh_token。
</div>

<h3>Public Client (浏览器 / SDK)</h3>
<p>使用 <code>tokenEndpointAuthMethod: none</code> 的客户端，刷新时只需 <code>client_id</code>，无需 <code>client_secret</code>：</p>
<pre><button class="copy-btn" onclick="copyCode(this)">Copy</button><code>POST ${baseUrl}/oauth/token
Content-Type: application/x-www-form-urlencoded

grant_type=refresh_token
&client_id=YOUR_CLIENT_ID
&refresh_token=REFRESH_TOKEN</code></pre>

<h3>Confidential Client (服务端)</h3>
<p>使用 <code>tokenEndpointAuthMethod: client_secret_post</code> 或 <code>client_secret_basic</code> 的客户端，必须额外携带 <code>client_secret</code>：</p>
<pre><button class="copy-btn" onclick="copyCode(this)">Copy</button><code>POST ${baseUrl}/oauth/token
Content-Type: application/x-www-form-urlencoded

grant_type=refresh_token
&client_id=YOUR_CLIENT_ID
&client_secret=YOUR_CLIENT_SECRET
&refresh_token=REFRESH_TOKEN</code></pre>

<div class="alert alert-info">
  <div class="alert-title">💡 SDK 自动处理</div>
  W-ID SDK 创建的 Client 默认为 Public 类型，Token 刷新完全自动，无需手动处理。
</div>

<h2>Token 撤销</h2>
<p>只需 <code>token</code> 参数即可撤销 token：refresh_token 会被直接删除；包含 <code>sid</code> 的 access token 也会通过销毁对应 session 立即失效。</p>
<pre><button class="copy-btn" onclick="copyCode(this)">Copy</button><code>POST ${baseUrl}/oauth/revoke
Content-Type: application/x-www-form-urlencoded

token=REFRESH_TOKEN
&token_type_hint=refresh_token

# 或撤销 access token（若包含 sid）
token=ACCESS_TOKEN
&token_type_hint=access_token</code></pre>
    `));
});

// ── Page: API Reference ─────────────────────────────────
docs.get('/api', (c) => {
    const baseUrl = c.env.BASE_URL;
    return c.html(renderDocsPage('/docs/api', 'API 参考', `
<h1>API 参考</h1>
<p>所有 API 端点的完整参考文档。</p>

<h2>OAuth 端点</h2>

<div class="endpoint">
  <span class="method get">GET</span> <code>/oauth/authorize</code>
  <p style="margin:0.5rem 0 0;color:var(--text-secondary);font-size:0.88rem;">OAuth 授权页面 — 跳转用户到登录/授权</p>
</div>
<div class="endpoint">
  <span class="method post">POST</span> <code>/oauth/token</code>
  <p style="margin:0.5rem 0 0;color:var(--text-secondary);font-size:0.88rem;">用授权码换取 Token（支持 PKCE）；刷新 Token 时旧 Token 立即失效（Rotation）</p>
</div>
<div class="endpoint">
  <span class="method get">GET</span> <code>/oauth/userinfo</code>
  <p style="margin:0.5rem 0 0;color:var(--text-secondary);font-size:0.88rem;">获取当前用户信息（Bearer Token）</p>
</div>
<div class="endpoint">
  <span class="method get">GET</span> <code>/oauth/subscription</code>
  <p style="margin:0.5rem 0 0;color:var(--text-secondary);font-size:0.88rem;">获取用户套餐和配额（比 userinfo 更轻量，仅平台第一方客户端）</p>
</div>
<div class="endpoint">
  <span class="method get">GET</span> <code>/oauth/app-quotas</code>
  <p style="margin:0.5rem 0 0;color:var(--text-secondary);font-size:0.88rem;">获取用户 workspace 的 per-app 配额（支持 ?client_id= 过滤，仅平台第一方客户端）</p>
</div>
<div class="endpoint">
  <span class="method get">GET</span> <code>/oauth/identities</code>
  <p style="margin:0.5rem 0 0;color:var(--text-secondary);font-size:0.88rem;">获取用户所有关联的 OAuth 身份</p>
</div>
<div class="endpoint">
  <span class="method post">POST</span> <code>/oauth/revoke</code>
  <p style="margin:0.5rem 0 0;color:var(--text-secondary);font-size:0.88rem;">撤销 refresh token；access token 若带 sid 会立即失效（销毁对应 session）</p>
</div>
<div class="endpoint">
  <span class="method get">GET</span> <code>/oauth/logout</code>
  <p style="margin:0.5rem 0 0;color:var(--text-secondary);font-size:0.88rem;">SSO 联合退出，清除 session。跨域回跳需同时提供 <code>post_logout_redirect_uri</code> + <code>client_id</code> 且 URI 必须精确匹配注册值</p>
</div>

<h2>UserInfo 响应格式</h2>
<pre><button class="copy-btn" onclick="copyCode(this)">Copy</button><code>{
  "sub": "user_id",
  "email": "user@example.com",
  "email_verified": true,
  "name": "User Name",
  "picture": "https://...",
  "login": "github_username",
  "orcid_id": "0000-0002-xxxx",
  "role": "user",
  "is_platform_admin": false,
  "tier": "free",
  "workspace": {
    "id": "ws_personal_xxx",
    "name": "My Workspace",
    "type": "personal",
    "role": "owner",
    "tier": "free"
  },
  "quotas": {},
  "workspaces": [
    { "id": "ws_personal_xxx", "name": "My Workspace", "type": "personal", "role": "owner", "tier": "free" }
  ],
  "id": "user_id",
  "uid": "user-a1b2c3d4",
  "created_at": "2026-01-15T08:30:00.000Z",
  "updated_at": "2026-02-04T10:15:00.000Z"
}</code></pre>

<div class="alert alert-info">
  <div class="alert-title">💡 orcid_id 字段</div>
  仅当用户绑定了 ORCID 账号时返回 ORCID iD，否则为 <code>null</code>。
</div>

<div class="alert alert-warn">
  <div class="alert-title">⚠️ scope 决定返回哪些字段</div>
  <code>email</code> scope 控制邮箱字段，<code>profile</code> scope 控制基础资料字段。<code>workspace / quotas / platform_admin</code> 这组内部字段仅平台第一方客户端可见，普通第三方客户端不会拿到这些 claims。
</div>

<div class="alert alert-info">
  <div class="alert-title">💡 内部端点边界</div>
  <code>/oauth/subscription</code> 与 <code>/oauth/app-quotas</code> 仅平台第一方客户端可访问；第三方客户端应使用标准 <code>/oauth/userinfo</code> + 自己的应用会话模型。
</div>

<h2>Workspace API</h2>

<div class="endpoint">
  <span class="method get">GET</span> <code>/api/workspaces</code>
  <p style="margin:0.5rem 0 0;color:var(--text-secondary);font-size:0.88rem;">列出用户所有 workspace</p>
</div>
<div class="endpoint">
  <span class="method post">POST</span> <code>/api/workspaces</code>
  <p style="margin:0.5rem 0 0;color:var(--text-secondary);font-size:0.88rem;">创建新 workspace</p>
</div>
<div class="endpoint">
  <span class="method post">POST</span> <code>/api/workspaces/:id/invitations</code>
  <p style="margin:0.5rem 0 0;color:var(--text-secondary);font-size:0.88rem;">邀请用户加入 workspace</p>
</div>
<div class="endpoint">
  <span class="method get">GET</span> <code>/api/workspaces/:id/invitations</code>
  <p style="margin:0.5rem 0 0;color:var(--text-secondary);font-size:0.88rem;">列出 workspace 的待处理邀请</p>
</div>
<div class="endpoint">
  <span class="method delete">DELETE</span> <code>/api/workspaces/:id/invitations/:inviteId</code>
  <p style="margin:0.5rem 0 0;color:var(--text-secondary);font-size:0.88rem;">取消邀请</p>
</div>

<h2>Mail API</h2>

<div class="alert alert-info">
  <div class="alert-title">💡 平台基础服务</div>
  W-ID Mail 通过 <code>/api/mail/*</code> 暴露给平台产品使用。业务产品应复用 W-ID 的 OAuth client、workspace 和 scope，不要自行实现独立邮箱账号体系。
</div>

<pre><button class="copy-btn" onclick="copyCode(this)">Copy</button><code># OAuth access token
Authorization: Bearer ACCESS_TOKEN

# 或 workspace API key
Authorization: Bearer <WORKSPACE_API_KEY>

# Team workspace 建议显式带 workspace_id
GET /api/mail/threads?workspace_id=ws_team_xxx</code></pre>

<div class="endpoint">
  <span class="method post">POST</span> <code>/api/mail/send</code>
  <p style="margin:0.5rem 0 0;color:var(--text-secondary);font-size:0.88rem;">发送 workspace 邮件。需要 <code>mail.send</code> 或 <code>mail.manage</code>。</p>
</div>
<div class="endpoint">
  <span class="method get">GET</span> <code>/api/mail/threads</code>
  <p style="margin:0.5rem 0 0;color:var(--text-secondary);font-size:0.88rem;">列出 workspace 线程。需要 <code>mail.read</code> / <code>mail.reply</code> / <code>mail.manage</code>。</p>
</div>
<div class="endpoint">
  <span class="method get">GET</span> <code>/api/mail/threads/:id</code>
  <p style="margin:0.5rem 0 0;color:var(--text-secondary);font-size:0.88rem;">读取单个线程及消息。</p>
</div>
<div class="endpoint">
  <span class="method post">POST</span> <code>/api/mail/threads/:id/reply</code>
  <p style="margin:0.5rem 0 0;color:var(--text-secondary);font-size:0.88rem;">回复线程。需要 <code>mail.reply</code> 或 <code>mail.manage</code>。</p>
</div>
<div class="endpoint">
  <span class="method get">GET</span> <code>/api/mail/messages/:id</code>
  <p style="margin:0.5rem 0 0;color:var(--text-secondary);font-size:0.88rem;">读取单条邮件消息。</p>
</div>
<div class="endpoint">
  <span class="method get">GET</span> <code>/api/mail/deliveries</code>
  <p style="margin:0.5rem 0 0;color:var(--text-secondary);font-size:0.88rem;">读取投递任务。需要 <code>mail.delivery.read</code> 或 <code>mail.manage</code>。</p>
</div>
<div class="endpoint">
  <span class="method get">GET</span> <code>/api/mail/deliveries/:id</code>
  <p style="margin:0.5rem 0 0;color:var(--text-secondary);font-size:0.88rem;">读取单个投递任务。</p>
</div>
<div class="endpoint">
  <span class="method get">GET</span> <code>/api/mail/domains</code>
  <p style="margin:0.5rem 0 0;color:var(--text-secondary);font-size:0.88rem;">读取 workspace 邮件域名。需要 owner/admin + <code>mail.settings.read</code> / <code>mail.settings.write</code> / <code>mail.manage</code>。</p>
</div>
<div class="endpoint">
  <span class="method get">GET</span> <code>/api/mail/addresses</code>
  <p style="margin:0.5rem 0 0;color:var(--text-secondary);font-size:0.88rem;">读取 workspace 邮件地址。需要 owner/admin + 邮件设置 scope。</p>
</div>

<h3>Mail Scopes</h3>
<pre><button class="copy-btn" onclick="copyCode(this)">Copy</button><code>mail.send
mail.read
mail.reply
mail.delivery.read
mail.settings.read
mail.settings.write
mail.manage</code></pre>

<h3>Send Mail Example</h3>
<pre><button class="copy-btn" onclick="copyCode(this)">Copy</button><code>POST /api/mail/send?workspace_id=ws_team_xxx
Authorization: Bearer ACCESS_TOKEN
Idempotency-Key: email_launch_2026_04_19_001
Content-Type: application/json

{
  "from": "hello@platform.example",
  "to": ["user@example.com", "ops@example.com"],
  "cc": "lead@example.com",
  "bcc": ["audit@example.com"],
  "reply_to": "support@platform.example",
  "subject": "Workspace alert",
  "html": "&lt;p&gt;Hello from W-ID Mail&lt;/p&gt;",
  "headers": {
    "X-Entity-Ref-ID": "launch-2026-04-19"
  },
  "tags": {
    "environment": "production"
  }
}</code></pre>

<p><code>from</code> 必须是当前 workspace 已接管、启用且已验证的邮件地址。返回体会直接给出 <code>delivery_id</code> 和 provider message id，方便继续查询 <code>/api/mail/deliveries/:id</code>。</p>

<h3>cURL Example</h3>
<pre><button class="copy-btn" onclick="copyCode(this)">Copy</button><code>curl --request POST '${baseUrl}/api/mail/send?workspace_id=ws_team_xxx' \
  --header "Authorization: Bearer $ACCESS_TOKEN" \
  --header 'Content-Type: application/json' \
  --header 'Idempotency-Key: email_launch_2026_04_19_001' \
  --data '{
    "from": "hello@platform.example",
    "to": ["user@example.com", "ops@example.com"],
    "cc": "lead@example.com",
    "bcc": ["audit@example.com"],
    "reply_to": "support@platform.example",
    "subject": "Workspace alert",
    "html": "&lt;p&gt;Hello from W-ID Mail&lt;/p&gt;",
    "headers": {
      "X-Entity-Ref-ID": "launch-2026-04-19"
    },
    "tags": {
      "environment": "production"
    }
  }'</code></pre>

<h3>TypeScript Example</h3>
<pre><button class="copy-btn" onclick="copyCode(this)">Copy</button><code>const response = await fetch('${baseUrl}/api/mail/send?workspace_id=ws_team_xxx', {
  method: 'POST',
  headers: {
    Authorization: 'Bearer ACCESS_TOKEN',
    'Content-Type': 'application/json',
    'Idempotency-Key': 'email_launch_2026_04_19_001',
  },
  body: JSON.stringify({
    from: 'hello@platform.example',
    to: ['user@example.com', 'ops@example.com'],
    cc: 'lead@example.com',
    bcc: ['audit@example.com'],
    reply_to: 'support@platform.example',
    subject: 'Workspace alert',
    html: '&lt;p&gt;Hello from W-ID Mail&lt;/p&gt;',
    headers: {
      'X-Entity-Ref-ID': 'launch-2026-04-19',
    },
    tags: {
      environment: 'production',
    },
  }),
});

const email = await response.json();</code></pre>

<h3>Mail 错误格式</h3>
<pre><button class="copy-btn" onclick="copyCode(this)">Copy</button><code>{
  "error": "invalid_scope",
  "message": "The OAuth token is missing the required mail scope for this operation.",
  "requiredScopes": ["mail.read", "mail.reply", "mail.manage"]
}</code></pre>
<p>常见错误码：<code>workspace_required</code>、<code>invalid_scope</code>、<code>forbidden</code>、<code>not_found</code>、<code>mail_send_failed</code>、<code>mail_reply_failed</code>。</p>

<h2>Publications API</h2>

<div class="endpoint">
  <span class="method get">GET</span> <code>/api/publications/me</code>
  <p style="margin:0.5rem 0 0;color:var(--text-secondary);font-size:0.88rem;">获取当前用户的 ORCID 论文列表</p>
</div>
<div class="endpoint">
  <span class="method get">GET</span> <code>/api/publications/:orcid_id</code>
  <p style="margin:0.5rem 0 0;color:var(--text-secondary);font-size:0.88rem;">按 ORCID ID 公开查询论文（无需 Token）</p>
</div>
    `));
});

// ── Page: Auth Methods ──────────────────────────────────
docs.get('/auth-methods', (c) => {
    return c.html(renderDocsPage('/docs/auth-methods', '认证方式', `
<h1>认证方式</h1>
<p>W-ID 支持 6 种认证方式，全部开箱即用。</p>

<h2>1. 密码登录</h2>
<p>传统邮箱 + 密码认证。密码使用 PBKDF2 (100K iterations) 安全哈希。</p>
<ul>
  <li>密码强度校验: 8+ 字符、大小写、数字、特殊字符</li>
  <li>5 次失败后锁定 15 分钟</li>
  <li>忘记密码: 邮件重置链接 (1 小时过期)</li>
</ul>

<h2>2. OAuth 社交登录</h2>
<p>支持的 Provider:</p>
<table>
  <tr><th>Provider</th><th>用途</th></tr>
  <tr><td>GitHub</td><td>开发者登录 (获取 username + avatar)</td></tr>
  <tr><td>ORCID</td><td>学术身份 (获取 ORCID ID + 论文)</td></tr>
</table>
<p>用户可在 <code>/profile</code> 页面关联多个 Provider。</p>

<h2>3. Magic Link</h2>
<p>无密码邮件登录 — 用户输入邮箱即收到一次性登录链接。</p>
<ul>
  <li>链接 15 分钟后过期</li>
  <li>一次性使用</li>
  <li>适合低频登录场景</li>
</ul>

<h2>4. Passkey / WebAuthn</h2>
<p>最安全的方式 — 使用 Touch ID、Face ID 或安全密钥登录。</p>
<ul>
  <li>基于 WebAuthn 标准</li>
  <li>抗钓鱼</li>
  <li>支持多设备多 passkey</li>
</ul>

<h2>5. MFA (TOTP)</h2>
<p>二步验证 — 登录后需输入 Authenticator App 生成的 6 位码。</p>
<ul>
  <li>支持任何 TOTP 应用 (Google Authenticator, 1Password 等)</li>
  <li>30 秒一次性码</li>
  <li>支持 ±1 时间窗口容错</li>
</ul>

<h2>6. API Key</h2>
<p>用于服务器间通信 — 无需用户交互的认证方式。</p>
<pre><button class="copy-btn" onclick="copyCode(this)">Copy</button><code>GET /api/...
Authorization: Bearer <WORKSPACE_API_KEY></code></pre>
    `));
});

// ── Page: Webhooks ──────────────────────────────────────
docs.get('/webhooks', (c) => {
    return c.html(renderDocsPage('/docs/webhooks', 'Webhooks', `
<h1>Webhooks</h1>
<p>当用户认证事件发生时，W-ID 会向你配置的 URL 发送 HTTP POST 请求。</p>

<h2>配置</h2>
<p>在 <a href="/admin/webhooks">/admin/webhooks</a> 页面添加 Webhook URL。</p>

<h2>事件类型</h2>
<table>
  <tr><th>事件</th><th>触发时机</th></tr>
  <tr><td><code>user.created</code></td><td>新用户注册</td></tr>
  <tr><td><code>user.updated</code></td><td>用户信息更新</td></tr>
  <tr><td><code>user.deleted</code></td><td>用户被删除</td></tr>
  <tr><td><code>user.login</code></td><td>用户成功登录</td></tr>
  <tr><td><code>user.logout</code></td><td>用户登出</td></tr>
  <tr><td><code>password.changed</code></td><td>密码被修改</td></tr>
  <tr><td><code>session.created</code></td><td>新会话创建</td></tr>
  <tr><td><code>session.deleted</code></td><td>会话被销毁</td></tr>
</table>

<h2>请求格式</h2>
<pre><button class="copy-btn" onclick="copyCode(this)">Copy</button><code>POST your-webhook-url
Content-Type: application/json
X-Webhook-Signature: sha256=xxxxxxxx
X-Webhook-Attempt: 1

{
  "event": "user.login",
  "timestamp": "2026-03-20T12:00:00Z",
  "data": {
    "user_id": "xxx",
    "email": "user@example.com",
    "provider": "github"
  }
}</code></pre>

<h2>签名验证</h2>
<p>使用 HMAC SHA-256 验证 Webhook 签名，密钥为你的 Webhook Secret：</p>
<pre><button class="copy-btn" onclick="copyCode(this)">Copy</button><code>const crypto = require('crypto');
const signature = req.headers['x-webhook-signature'];
const expected = 'sha256=' + crypto
  .createHmac('sha256', WEBHOOK_SECRET)
  .update(JSON.stringify(req.body))
  .digest('hex');

if (signature !== expected) {
  return res.status(401).send('Invalid signature');
}</code></pre>

<h2>重试策略</h2>
<ul>
  <li>最多 3 次重试，指数退避 (1s → 5s → 30s)</li>
  <li>4xx 错误 (非 429) 不重试</li>
  <li>每次重试 <code>X-Webhook-Attempt</code> 递增</li>
</ul>
    `));
});

// ── Page: Workspaces ────────────────────────────────────
docs.get('/workspaces', (c) => {
    return c.html(renderDocsPage('/docs/workspaces', 'Workspaces', `
<h1>Workspaces & 团队</h1>
<p>Workspace 是 W-ID 的多租户隔离单元。每个开发者自动获得一个 Personal Workspace。</p>

<h2>概念</h2>
<table>
  <tr><th>概念</th><th>说明</th></tr>
  <tr><td>Personal Workspace</td><td>注册后自动创建，不可删除</td></tr>
  <tr><td>Team Workspace</td><td>手动创建，可邀请成员</td></tr>
  <tr><td>Owner</td><td>创建者，拥有所有权限</td></tr>
  <tr><td>Admin</td><td>可管理成员和设置</td></tr>
  <tr><td>Member</td><td>可使用 workspace 资源</td></tr>
</table>

<h2>角色层级</h2>
<pre><button class="copy-btn" onclick="copyCode(this)">Copy</button><code>Super Admin (平台)
  └── Owner (workspace)
       └── Admin (workspace)
            └── Member (workspace)</code></pre>

<h2>邀请成员</h2>
<pre><button class="copy-btn" onclick="copyCode(this)">Copy</button><code>POST /api/workspaces/:id/invitations
Content-Type: application/json
Authorization: Bearer ACCESS_TOKEN

{
  "email": "colleague@example.com",
  "role": "member"
}

// 响应
{
  "id": "inv_xxx",
  "email": "colleague@example.com",
  "role": "member",
  "expiresIn": "7 days"
}</code></pre>

<h2>配额管理</h2>
<p>每个 Workspace 根据套餐享有配额限制：</p>
<table>
  <tr><th>资源</th><th>Free</th><th>Enterprise</th></tr>
  <tr><td>Events</td><td>10K</td><td>∞</td></tr>
  <tr><td>OAuth Clients</td><td>1</td><td>∞</td></tr>
  <tr><td>API Calls</td><td>1K</td><td>∞</td></tr>
  <tr><td>Storage</td><td>100MB</td><td>∞</td></tr>
</table>
    `));
});

export { docs };
