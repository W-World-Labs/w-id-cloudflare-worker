-- Migration: 0005_app_quotas
-- Per-Application Quota Management
-- Allows workspace admins to set per-app usage limits

-- ============================================
-- 1. App Quotas Table
-- ============================================
CREATE TABLE IF NOT EXISTS app_quotas (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    client_id TEXT NOT NULL REFERENCES oauth_clients(id) ON DELETE CASCADE,
    resource TEXT NOT NULL,       -- 'events' | 'storage_mb' | 'api_calls' | 'oauth_clients'
    allocated INTEGER DEFAULT 0,  -- max allowed for this app (0 = use tier default, -1 = unlimited)
    used INTEGER DEFAULT 0,       -- current usage
    period_start INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    
    UNIQUE(workspace_id, client_id, resource)
);

CREATE INDEX IF NOT EXISTS idx_app_quotas_workspace ON app_quotas(workspace_id);
CREATE INDEX IF NOT EXISTS idx_app_quotas_client ON app_quotas(client_id);
CREATE INDEX IF NOT EXISTS idx_app_quotas_workspace_client ON app_quotas(workspace_id, client_id);
