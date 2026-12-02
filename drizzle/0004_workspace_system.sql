-- Migration: 0004_workspace_system
-- Super SaaS Workspace Architecture Upgrade
-- NOTE: This migration is backward compatible and does NOT affect existing login endpoints

-- ============================================
-- 1. Workspaces Table
-- ============================================
CREATE TABLE IF NOT EXISTS workspaces (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    avatar_url TEXT,
    type TEXT NOT NULL DEFAULT 'personal',  -- 'personal' | 'team'
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_workspaces_slug ON workspaces(slug);

-- ============================================
-- 2. Workspace Members Table
-- ============================================
CREATE TABLE IF NOT EXISTS workspace_members (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'member',  -- 'owner' | 'admin' | 'member'
    status TEXT DEFAULT 'active',         -- 'active' | 'banned'
    tier TEXT NOT NULL DEFAULT 'free',    -- 'free' | 'enterprise'
    invited_by TEXT REFERENCES users(id),
    joined_at INTEGER NOT NULL,
    
    UNIQUE(workspace_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_workspace_members_user ON workspace_members(user_id);
CREATE INDEX IF NOT EXISTS idx_workspace_members_workspace ON workspace_members(workspace_id);

-- ============================================
-- 3. Workspace Subscriptions Table
-- ============================================
CREATE TABLE IF NOT EXISTS workspace_subscriptions (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    tier TEXT NOT NULL DEFAULT 'free',  -- 'free' | 'plus' | 'pro' | 'ultra'
    started_at INTEGER NOT NULL,
    expires_at INTEGER,
    payment_provider TEXT,  -- 'stripe' | 'alipay' | 'manual'
    payment_id TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    
    UNIQUE(workspace_id)
);

CREATE INDEX IF NOT EXISTS idx_workspace_subscriptions_workspace ON workspace_subscriptions(workspace_id);

-- ============================================
-- 4. Workspace Quotas Table
-- ============================================
CREATE TABLE IF NOT EXISTS workspace_quotas (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    resource TEXT NOT NULL,  -- 'events' | 'storage_mb' | 'api_calls' | 'oauth_clients'
    used INTEGER DEFAULT 0,
    period_start INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    
    UNIQUE(workspace_id, resource)
);

CREATE INDEX IF NOT EXISTS idx_workspace_quotas_workspace ON workspace_quotas(workspace_id);

-- ============================================
-- 5. Workspace Invitations Table
-- ============================================
CREATE TABLE IF NOT EXISTS workspace_invitations (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'member',
    token TEXT NOT NULL UNIQUE,
    invited_by TEXT NOT NULL REFERENCES users(id),
    expires_at INTEGER NOT NULL,
    accepted_at INTEGER,
    created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_workspace_invitations_token ON workspace_invitations(token);
CREATE INDEX IF NOT EXISTS idx_workspace_invitations_email ON workspace_invitations(email);

-- ============================================
-- 6. Modify oauth_clients Table
-- ============================================
-- Add workspace_id (nullable for backward compatibility)
ALTER TABLE oauth_clients ADD COLUMN workspace_id TEXT REFERENCES workspaces(id);

-- Add is_first_party flag for our own products
ALTER TABLE oauth_clients ADD COLUMN is_first_party INTEGER DEFAULT 0;

-- Add custom_providers for white-label OAuth (JSON)
ALTER TABLE oauth_clients ADD COLUMN custom_providers TEXT;

-- Create index
CREATE INDEX IF NOT EXISTS idx_oauth_clients_workspace ON oauth_clients(workspace_id);
