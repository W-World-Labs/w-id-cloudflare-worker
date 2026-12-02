-- A1: Add explicit token endpoint auth method to distinguish public/confidential clients
-- 'client_secret_basic' | 'client_secret_post' = confidential (must provide client_secret)
-- 'none' = public client (PKCE-based, no client_secret required)
ALTER TABLE oauth_clients ADD COLUMN token_endpoint_auth_method TEXT DEFAULT 'client_secret_post';

-- NOTE: New clients created via /admin/clients explicitly set tokenEndpointAuthMethod at creation time.
-- Historical clients that need to be changed to public must be migrated individually
-- using a targeted one-time script or manual admin action, NOT a blanket UPDATE.
