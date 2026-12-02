-- Add indexes for high-frequency query columns
-- This dramatically improves D1/SQLite query performance by preventing full table scans

-- Users: email lookups (login, registration, OAuth linking)
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
-- Users: tenant-scoped listing
CREATE INDEX IF NOT EXISTS idx_users_tenant_id ON users(tenant_id);

-- OAuth Identities: provider+user lookup (core OAuth flow)
CREATE INDEX IF NOT EXISTS idx_oauth_identities_provider_user ON oauth_identities(provider_id, provider_user_id);
-- OAuth Identities: user-based lookup (profile page, identity management)
CREATE INDEX IF NOT EXISTS idx_oauth_identities_user_id ON oauth_identities(user_id);

-- Sessions: user-based cleanup (destroyAllUserSessions)
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
-- Sessions: expiry-based cleanup
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

-- Audit Logs: user activity lookup
CREATE INDEX IF NOT EXISTS idx_audit_logs_user_id ON audit_logs(user_id);
-- Audit Logs: time-based query (admin dashboard, log viewer)
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at);
-- Audit Logs: action type filtering
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action);

-- Authorization Codes: client-scoped lookup
CREATE INDEX IF NOT EXISTS idx_auth_codes_client_id ON authorization_codes(client_id);

-- Refresh Tokens: client+user lookup
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_client_user ON refresh_tokens(client_id, user_id);

-- OAuth Clients: workspace-scoped listing
CREATE INDEX IF NOT EXISTS idx_oauth_clients_workspace_id ON oauth_clients(workspace_id);
-- OAuth Clients: tenant-scoped listing
CREATE INDEX IF NOT EXISTS idx_oauth_clients_tenant_id ON oauth_clients(tenant_id);

-- OAuth Providers: workspace-scoped listing
CREATE INDEX IF NOT EXISTS idx_oauth_providers_workspace_id ON oauth_providers(workspace_id);

-- Webhooks: tenant-scoped event trigger
CREATE INDEX IF NOT EXISTS idx_webhooks_tenant_id ON webhooks(tenant_id);

-- Webhook Logs: webhook-based lookup
CREATE INDEX IF NOT EXISTS idx_webhook_logs_webhook_id ON webhook_logs(webhook_id);

-- Workspace Members: workspace-scoped member listing
CREATE INDEX IF NOT EXISTS idx_workspace_members_workspace_id ON workspace_members(workspace_id);
-- Workspace Members: user-based workspace lookup
CREATE INDEX IF NOT EXISTS idx_workspace_members_user_id ON workspace_members(user_id);

-- Password Reset Tokens: user-based lookup
CREATE INDEX IF NOT EXISTS idx_password_reset_user_id ON password_reset_tokens(user_id);
