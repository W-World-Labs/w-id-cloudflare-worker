# W-ID API Documentation

> **Version**: 2026.04  
> **Base URL**: `https://auth.platform.example` (Production)

---

## 📚 Overview

W-ID is an OAuth 2.0 Authorization Server running on Cloudflare Workers. It implements the **Authorization Code flow** with PKCE, refresh token rotation, and an OIDC-inspired UserInfo endpoint.

> ⚠️ **Protocol note**: W-ID does NOT issue `id_token`. Access tokens are signed with a server-side `JWT_SECRET` (HS256 symmetric key) — **not** with `client_secret` and **not** via a JWKS endpoint. Clients should call `/oauth/userinfo` to retrieve user claims rather than decoding the access token directly.

---

## 🔐 OAuth 2.0 Authorization Code Flow

### 1. Authorization Endpoint

Redirect users to this endpoint to initiate login.

```http
GET /oauth/authorize
```

| Parameter | Required | Description |
|:----------|:---------|:------------|
| `client_id` | ✅ | Your OAuth Client ID |
| `redirect_uri` | ✅ | Callback URL (must be whitelisted) |
| `response_type` | ✅ | Must be `code` |
| `scope` | ✅ | Space-separated: `openid email profile` |
| `state` | Recommended | CSRF protection token |
| `code_challenge` | Optional | PKCE challenge |
| `code_challenge_method` | Optional | `plain` or `S256` |

**Example:**

```
https://auth.platform.example/oauth/authorize?
  client_id=your_client_id&
  redirect_uri=https://yourapp.com/callback&
  response_type=code&
  scope=openid%20email%20profile&
  state=random_csrf_token
```

---

### 2. Token Endpoint

Exchange authorization code for access tokens, or refresh an access token.

```http
POST /oauth/token
Content-Type: application/x-www-form-urlencoded
```

#### authorization_code grant

| Parameter | Required | Description |
|:----------|:---------|:------------|
| `grant_type` | ✅ | `authorization_code` |
| `code` | ✅ | Authorization code received from `/oauth/authorize` |
| `redirect_uri` | ✅ | Must exactly match the authorize request |
| `client_id` | ✅ | Your OAuth Client ID |
| `client_secret` | Confidential clients only | Required if `tokenEndpointAuthMethod` is `client_secret_post` or `client_secret_basic` |
| `code_verifier` | If PKCE used | PKCE verifier matching `code_challenge` sent to authorize |

> 💡 **HTTP Basic Auth** is also supported for client credentials: encode `client_id:client_secret` as Base64 and set `Authorization: Basic <encoded>`.

> 💡 **Public clients** (SPAs, mobile apps — `tokenEndpointAuthMethod: none`) do NOT send `client_secret`. They MUST use PKCE instead.

#### refresh_token grant

| Parameter | Required | Description |
|:----------|:---------|:------------|
| `grant_type` | ✅ | `refresh_token` |
| `refresh_token` | ✅ | The refresh token |
| `client_id` | ✅ | Your OAuth Client ID |
| `client_secret` | Confidential clients only | Same rule as above |

> ⚠️ **Token Rotation**: Every successful refresh issues a **new** refresh token and immediately invalidates the old one. Always store the latest refresh token from the response.

**Response (both grants):**

```json
{
  "access_token": "<ACCESS_TOKEN>",
  "token_type": "Bearer",
  "expires_in": 3600,
  "refresh_token": "rt_abc123...",
  "scope": "openid email profile"
}
```

---

### 3. UserInfo Endpoint

Retrieve user information with a valid access token.

```http
GET /oauth/userinfo
Authorization: Bearer <access_token>
```

> **Response fields are scope-gated.** Standard third-party clients only receive the claims unlocked by the granted `email` and `profile` scopes. Internal scopes like `workspace`, `quotas`, and `platform_admin` are reserved for platform first-party clients.

**Response (platform first-party client with profile + internal scopes):**

```json
{
  "sub": "550e8400-e29b-41d4-a716-446655440000",
  "email": "user@example.com",
  "email_verified": true,
  "name": "John Doe",
  "picture": "https://avatars.example.test/u/12345",
  "login": "johndoe",
  "orcid_id": "0000-0002-1234-5678",
  "role": "user",
  "is_platform_admin": false,
  "workspace": {
    "id": "ws_personal_550e8400",
    "name": "johndoe",
    "type": "personal",
    "role": "owner",
    "tier": "free"
  },
  "tier": "free",
  "quotas": {},
  "workspaces": [
    { "id": "ws_personal_550e8400", "name": "johndoe", "type": "personal", "role": "owner", "tier": "free" }
  ],
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "uid": "user-550e8400",
  "created_at": "2026-01-15T08:30:00.000Z",
  "updated_at": "2026-02-04T10:15:00.000Z"
}
```

#### Response Fields

| Field | Type | Description |
|:------|:-----|:------------|
| `sub` | string | OIDC subject — unique user identifier (UUID) |
| `email` | string | User's email address |
| `email_verified` | boolean | Whether email has been verified |
| `name` | string | User's display name |
| `picture` | string | Avatar URL |
| `login` | string | GitHub username if linked; otherwise falls back to email prefix |
| `orcid_id` | string \| null | ORCID iD if linked (e.g. `0000-0002-1234-5678`), otherwise `null` |
| `role` | string | Platform role: `"user"`, `"admin"`, or `"super_admin"` |
| `is_platform_admin` | boolean | `true` when role is `admin` or `super_admin` |
| `workspace` | object | Primary personal workspace (`id`, `name`, `type`, `role`, `tier`) |
| `tier` | string | Subscription tier: `"free"` or `"enterprise"` |
| `quotas` | object | Workspace resource quota usage |
| `workspaces` | array | All workspaces the user belongs to |
| `id` | string | Same as `sub` |
| `uid` | string | **Short unique ID** (e.g. `user-a1b2c3d4`). Provider-agnostic, globally unique. Recommended for downstream service user identification |
| `created_at` | string | ISO 8601 timestamp |
| `updated_at` | string | ISO 8601 timestamp |

> ⚠️ **Important**: Use `uid` as the stable user identifier for downstream services. The `login` field depends on the authentication provider and may not be unique for non-GitHub users.

> ⚠️ **Token note**: Do not attempt to decode the access token client-side. Tokens are signed with a server-side secret (`JWT_SECRET`), not with `client_secret`. Use `/oauth/userinfo` to retrieve user claims.

#### Field availability by scope

| Scope / client type | Fields unlocked |
|:--------------------|:----------------|
| `openid` | `sub` |
| `email` | `email`, `email_verified` |
| `profile` | `name`, `picture`, `login`, `orcid_id`, `id`, `uid`, `created_at`, `updated_at` |
| Platform first-party + `workspace` (or `profile`) | `workspace`, `tier`, `workspaces` |
| Platform first-party + `quotas` (or `profile`) | `quotas` |
| Platform first-party + `platform_admin` (or `profile`) | `role`, `is_platform_admin` |

---

### 4. Subscription Endpoint

Get just the subscription/tier info (lighter than full userinfo).

```http
GET /oauth/subscription
Authorization: Bearer <access_token>
```

> **Platform first-party client required.** Third-party OAuth clients receive `403 forbidden` from this endpoint.

**Response:**

```json
{
  "user_id": "550e8400-e29b-41d4-a716-446655440000",
  "tier": "free",
  "workspace": {
    "id": "ws_personal_550e8400",
    "name": "johndoe",
    "type": "personal",
    "tier": "free"
  },
  "quotas": {},
  "limits": {
    "events": 10000,
    "storage_mb": 100,
    "api_calls": 1000,
    "oauth_clients": 1
  },
  "all_workspaces": [
    { "id": "ws_personal_550e8400", "name": "johndoe", "type": "personal", "tier": "free" }
  ]
}
```

---

### 5. App Quotas Endpoint

Get per-app quota allocation for the authenticated user's personal workspace.

```http
GET /oauth/app-quotas
Authorization: Bearer <access_token>
```

> **Platform first-party client required.** This endpoint is intended for Obscura platform applications, not generic third-party OAuth clients.

| Query Param | Required | Description |
|:------------|:---------|:------------|
| `client_id` | Optional | If provided, returns quotas for that specific app only |

**Response (all apps):**

```json
{
  "workspace_id": "ws_personal_550e8400",
  "tier": "free",
  "app_quotas": { ... }
}
```

**Response (specific app via `?client_id=xxx`):**

```json
{
  "workspace_id": "ws_personal_550e8400",
  "client_id": "your_client_id",
  "tier": "free",
  "quotas": { ... }
}
```

---

### 6. Identities Endpoint

Get all linked OAuth identities for the authenticated user.

```http
GET /oauth/identities
Authorization: Bearer <access_token>
```

**Response:**

```json
{
  "user_id": "550e8400-e29b-41d4-a716-446655440000",
  "email": "user@example.com",
  "primary_username": "johndoe",
  "github_login": "johndoe",
  "orcid_id": "0000-0002-1234-5678",
  "identities": [
    {
      "provider": "github",
      "provider_user_id": "12345678",
      "username": "johndoe",
      "avatar_url": "https://avatars.example.test/u/12345678",
      "connected_at": "2026-01-15T08:30:00.000Z"
    },
    {
      "provider": "orcid",
      "provider_user_id": "0000-0002-1234-5678",
      "username": "0000-0002-1234-5678",
      "avatar_url": null,
      "connected_at": "2026-01-20T14:00:00.000Z"
    }
  ]
}
```

> 💡 Use `provider_user_id` to get the numeric GitHub ID if needed.

---

### 7. Logout Endpoint

End the SSO session and optionally redirect.

```http
GET /oauth/logout?post_logout_redirect_uri=https://yourapp.com/callback&client_id=your_client_id
```

| Parameter | Required | Description |
|:----------|:---------|:------------|
| `post_logout_redirect_uri` | Optional | Redirect target after logout. Same-origin relative path can be used directly; cross-origin URI requires `client_id` and must be registered |
| `client_id` | Conditionally required | Required when `post_logout_redirect_uri` is cross-origin; must reference an existing OAuth client |

> ⚠️ **Strict validation**: For cross-origin logout redirects, `post_logout_redirect_uri` must **精确匹配** one of the selected client's registered redirect URIs. If not, request fails with `invalid_request`.

---

### 8. Token Revocation

Revoke a token. Refresh token is deleted directly; access token can be revoked immediately when it carries a valid `sid`.

```http
POST /oauth/revoke
Content-Type: application/x-www-form-urlencoded
```

| Parameter | Required | Description |
|:----------|:---------|:------------|
| `token` | ✅ | The token to revoke |
| `token_type_hint` | Optional | `refresh_token` or `access_token` |

> **Access Token Revocation (B2):** Access tokens include a `sid` (session ID) claim. When an access token is submitted for revocation, the server decodes the JWT, extracts the `sid`, and destroys the associated session — making the token immediately invalid for `/oauth/userinfo` and any endpoint that validates via `SessionService.validateToken()`. Logout and password reset also invalidate all associated access tokens.

---

## 🔍 OAuth Discovery

```http
GET /.well-known/openid-configuration
```

**Response:**

```json
{
  "issuer": "https://auth.platform.example",
  "authorization_endpoint": "https://auth.platform.example/oauth/authorize",
  "token_endpoint": "https://auth.platform.example/oauth/token",
  "userinfo_endpoint": "https://auth.platform.example/oauth/userinfo",
  "revocation_endpoint": "https://auth.platform.example/oauth/revoke",
  "service_documentation": "https://auth.platform.example/docs",
  "scopes_supported": ["openid", "profile", "email"],
  "response_types_supported": ["code"],
  "grant_types_supported": ["authorization_code", "refresh_token"],
  "subject_types_supported": ["public"],
  "token_endpoint_auth_methods_supported": ["client_secret_post", "client_secret_basic", "none"],
  "claims_supported": ["sub", "iss", "aud", "exp", "iat", "email", "name", "picture"],
  "code_challenge_methods_supported": ["S256", "plain"]
}
```

> ⚠️ **No `jwks_uri`**: W-ID uses HS256 with a server-side `JWT_SECRET`. This is **not** your `client_secret` — token signatures cannot be verified client-side. Use `/oauth/userinfo` to validate tokens and retrieve claims.

> 💡 **Internal scopes are not advertised here.** `workspace`, `quotas`, and `platform_admin` are platform-internal scopes for first-party clients and are intentionally omitted from discovery metadata.

---

## 🏢 Workspace API

```http
# All requests require: Authorization: Bearer <access_token>

GET    /api/workspaces                              # List all workspaces for the user
POST   /api/workspaces                              # Create a new team workspace
POST   /api/workspaces/:id/invitations              # Invite a user to a workspace
GET    /api/workspaces/:id/invitations              # List pending invitations
DELETE /api/workspaces/:id/invitations/:inviteId    # Cancel an invitation
```

**Invite request body:**

```json
{
  "email": "colleague@example.com",
  "role": "member"
}
```

**Invite response:**

```json
{
  "id": "inv_xxx",
  "email": "colleague@example.com",
  "role": "member",
  "expiresIn": "7 days"
}
```

---

## 📬 Mail API

W-ID Mail is exposed as a **platform mail service**. Products should call it through their W-ID OAuth client or workspace API key, reusing the existing workspace boundary instead of building a separate mailbox account system.

```http
# OAuth access token
Authorization: Bearer <access_token>

# or workspace API key
Authorization: Bearer <WORKSPACE_API_KEY>
```

> **Workspace context required.** For team-scoped mail operations, pass `workspace_id` explicitly in the query string unless the token already carries the intended workspace context.

```http
POST   /api/mail/send
GET    /api/mail/threads
GET    /api/mail/threads/:id
POST   /api/mail/threads/:id/reply
GET    /api/mail/messages/:id
GET    /api/mail/deliveries
GET    /api/mail/deliveries/:id
GET    /api/mail/domains
GET    /api/mail/addresses
```

### Mail Scopes

| Scope | Description |
|:------|:------------|
| `mail.send` | Send a workspace email |
| `mail.read` | Read workspace mail threads and messages |
| `mail.reply` | Reply to existing mail threads |
| `mail.delivery.read` | Read delivery job status |
| `mail.settings.read` | Read workspace mail domains and addresses |
| `mail.settings.write` | Modify workspace mail domains and addresses |
| `mail.manage` | Full mail access for the workspace |

> **Role boundary:** Mail business APIs (`send`, `threads`, `messages`, `deliveries`) allow workspace members. Mail settings APIs (`domains`, `addresses`) require workspace `owner` or `admin`.

### Send Mail

```http
POST /api/mail/send?workspace_id=ws_team_xxx
Authorization: Bearer <access_token>
Content-Type: application/json
Idempotency-Key: email_launch_2026_04_19_001
```

```json
{
  "from": "hello@platform.example",
  "to": ["user@example.com", "ops@example.com"],
  "cc": "lead@example.com",
  "bcc": ["audit@example.com"],
  "reply_to": "support@platform.example",
  "subject": "Workspace alert",
  "html": "<p>Hello from W-ID Mail</p>",
  "headers": {
    "X-Entity-Ref-ID": "launch-2026-04-19"
  },
  "tags": {
    "environment": "production"
  },
  "source": "product.workflow.notice"
}
```

**Response:**

```json
{
  "id": "mail_123",
  "object": "email",
  "from": "hello@platform.example",
  "to": ["user@example.com", "ops@example.com"],
  "cc": ["lead@example.com"],
  "bcc": ["audit@example.com"],
  "reply_to": "support@platform.example",
  "subject": "Workspace alert",
  "created_at": 1713513600,
  "delivery_id": "mail_123",
  "provider_message_id": "provider_msg_123",
  "status": "sent"
}
```

> `from` must be a workspace-controlled, enabled, verified address. The configured provider still controls the actual sending backend.

### cURL Example

```bash
curl --request POST 'https://auth.platform.example/api/mail/send?workspace_id=ws_team_xxx' \
  --header "Authorization: Bearer ${ACCESS_TOKEN}" \
  --header 'Content-Type: application/json' \
  --header 'Idempotency-Key: email_launch_2026_04_19_001' \
  --data '{
    "from": "hello@platform.example",
    "to": ["user@example.com", "ops@example.com"],
    "cc": "lead@example.com",
    "bcc": ["audit@example.com"],
    "reply_to": "support@platform.example",
    "subject": "Workspace alert",
    "html": "<p>Hello from W-ID Mail</p>",
    "headers": {
      "X-Entity-Ref-ID": "launch-2026-04-19"
    },
    "tags": {
      "environment": "production"
    }
  }'
```

### TypeScript Example

```ts
const response = await fetch('https://auth.platform.example/api/mail/send?workspace_id=ws_team_xxx', {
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
    html: '<p>Hello from W-ID Mail</p>',
    headers: {
      'X-Entity-Ref-ID': 'launch-2026-04-19',
    },
    tags: {
      environment: 'production',
    },
  }),
});

const email = await response.json();
```

### Reply to a Thread

```http
POST /api/mail/threads/thread_123/reply?workspace_id=ws_team_xxx
Authorization: Bearer <access_token>
Content-Type: application/json
```

```json
{
  "text": "Acknowledged. We are on it.",
  "source": "product.support.reply"
}
```

### Error Contract

All `/api/mail/*` endpoints return a stable error envelope:

```json
{
  "error": "invalid_scope",
  "message": "The OAuth token is missing the required mail scope for this operation.",
  "requiredScopes": ["mail.read", "mail.reply", "mail.manage"]
}
```

Common error codes:

- `workspace_required`
- `invalid_scope`
- `forbidden`
- `not_found`
- `thread_has_no_messages`
- `mail_send_failed`
- `mail_reply_failed`

---

## 📄 Publications API

```http
GET /api/publications/me              # Get current user's ORCID publications (requires Bearer token)
GET /api/publications/:orcid_id       # Publicly query publications by ORCID ID (no auth required)
```

---

## 💻 Integration Examples

### TypeScript / JavaScript

```typescript
const OBSCURA_ID = {
  authorizeUrl: 'https://auth.platform.example/oauth/authorize',
  tokenUrl: 'https://auth.platform.example/oauth/token',
  userinfoUrl: 'https://auth.platform.example/oauth/userinfo',
  clientId: process.env.OBSCURA_CLIENT_ID,
  clientSecret: process.env.OBSCURA_CLIENT_SECRET, // only for confidential clients
  redirectUri: 'https://myapp.com/callback',
};

// 1. Redirect to login
app.get('/login', (c) => {
  const state = crypto.randomUUID();
  const url = `${OBSCURA_ID.authorizeUrl}?client_id=${OBSCURA_ID.clientId}&redirect_uri=${encodeURIComponent(OBSCURA_ID.redirectUri)}&response_type=code&scope=openid%20email%20profile&state=${state}`;
  return c.redirect(url);
});

// 2. Handle callback
app.get('/callback', async (c) => {
  const code = c.req.query('code');
  
  // Exchange code for token (confidential client with client_secret)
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
  
  // Fetch user info — do NOT decode the JWT directly, use /oauth/userinfo
  const userRes = await fetch(OBSCURA_ID.userinfoUrl, {
    headers: { 'Authorization': `Bearer ${access_token}` },
  });
  const user = await userRes.json();
  
  // Check admin status (platform first-party clients only)
  const isAdmin = user.is_platform_admin === true;
  
  // Create your app session...
});
```

### Rust (with oauth2 crate)

```rust
use oauth2::{AuthorizationCode, AuthUrl, ClientId, ClientSecret, RedirectUrl, TokenUrl};
use oauth2::basic::BasicClient;

let client = BasicClient::new(
    ClientId::new(env::var("OBSCURA_CLIENT_ID").unwrap()),
    Some(ClientSecret::new(env::var("OBSCURA_CLIENT_SECRET").unwrap())),
    AuthUrl::new("https://auth.platform.example/oauth/authorize".to_string()).unwrap(),
    Some(TokenUrl::new("https://auth.platform.example/oauth/token".to_string()).unwrap()),
)
.set_auth_type(oauth2::AuthType::RequestBody)
.set_redirect_uri(RedirectUrl::new("https://myapp.com/callback".to_string()).unwrap());
```

---

## ❓ FAQ

### Q: How do I check if a user is an admin?

For platform first-party clients, use either `role` or `is_platform_admin`:

```javascript
// Option 1: Check role (also catches super_admin)
if (user.role === 'admin' || user.role === 'super_admin') {
  // Is platform admin
}

// Option 2: Use boolean flag
if (user.is_platform_admin) {
  // Is platform admin
}
```

### Q: Why is there no `github_id` field?

W-ID returns `login` (GitHub username string) instead of `github_id` (numeric ID) because:

1. **Readability**: Usernames are human-readable and easier to debug
2. **Compatibility**: Matches GitHub API's `login` field
3. **Abstraction**: W-ID is a unified identity layer; users may not have GitHub linked

If you need the numeric GitHub ID, call `/oauth/identities` and use `provider_user_id`.

### Q: What identifier should I use for users?

Use `uid` — it is a short, globally unique identifier (e.g. `user-a1b2c3d4`) that works across all authentication providers:

```javascript
// ✅ Recommended: Use uid — stable, unique, provider-agnostic
const userId = user.uid;  // "user-550e8400"

// ⚠️ Avoid: login may be empty or non-unique for non-GitHub users
const login = user.login;  // GitHub users: "johndoe", ORCID users: email prefix
```

| Field | When to use |
|:------|:------------|
| `uid` | **Primary identifier** — stable, unique for all providers |
| `sub` / `id` | Full UUID — use for database foreign keys |
| `login` | Display-only GitHub username — not guaranteed unique |

### Q: What if my database has a NOT NULL `github_id` column?

Run this migration to make it nullable:

```sql
-- PostgreSQL
ALTER TABLE users ALTER COLUMN github_id DROP NOT NULL;
```

### Q: What tiers are available?

| Tier | Description |
|:-----|:------------|
| `free` | Default tier. Limits: 10K events, 1K API calls/month, 100MB storage, 1 OAuth client |
| `enterprise` | Unlimited on all resources (`-1`) |

### Q: Which login methods are supported?

- GitHub OAuth
- ORCID OAuth  
- Email + Password
- Magic Link (passwordless)
- Passkey / WebAuthn (Touch ID, Face ID)
- TOTP (2FA)

### Q: Do I need `client_secret` for SPAs and mobile apps?

No. Public clients (SPAs, mobile apps) should set `tokenEndpointAuthMethod: none` and use **PKCE** instead of a client secret. The W-ID SDK handles PKCE automatically.

### Q: Can I verify the access token client-side?

No. Access tokens are signed with the server's `JWT_SECRET` — a secret your client never receives. Always call `/oauth/userinfo` with the Bearer token to validate it and retrieve user claims.

---

## 📞 Support

- **Documentation**: `/docs` endpoint on your W-ID instance
- **Issues**: GitHub repository
- **Email**: support@platform.example

---

*Last updated: 2026-04-16*
