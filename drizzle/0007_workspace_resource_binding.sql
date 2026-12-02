-- Phase 2: Add workspace_id to resource tables for workspace-scoped isolation.
-- oauth_clients already has workspace_id (schema.ts:168), so we skip it here.
-- These are nullable initially to allow backfill.

ALTER TABLE oauth_providers ADD COLUMN workspace_id TEXT REFERENCES workspaces(id);
ALTER TABLE email_providers ADD COLUMN workspace_id TEXT REFERENCES workspaces(id);
ALTER TABLE webhooks ADD COLUMN workspace_id TEXT REFERENCES workspaces(id);
ALTER TABLE api_keys ADD COLUMN workspace_id TEXT REFERENCES workspaces(id);
ALTER TABLE audit_logs ADD COLUMN workspace_id TEXT REFERENCES workspaces(id);

-- Backfill workspace_id from user's personal workspace for existing records.
-- For oauth_clients that already have a workspace_id, skip.
-- For records tied to the default tenant, assign to the first admin's personal workspace.
-- This is a best-effort backfill; new records will always have workspace_id set.
