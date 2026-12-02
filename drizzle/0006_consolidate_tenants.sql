-- Phase 1: Consolidate all per-user tenants into the platform default tenant.
-- After this migration, all users share the single 'default' tenant.
-- Workspaces become the primary organizational isolation boundary.

-- Step 1: Update all users to use the default tenant
UPDATE users SET tenant_id = 'default' WHERE tenant_id != 'default';

-- Step 2: Reassign all tenant-scoped resources to the default tenant
UPDATE oauth_providers SET tenant_id = 'default' WHERE tenant_id != 'default';
UPDATE oauth_clients SET tenant_id = 'default' WHERE tenant_id != 'default';
UPDATE email_providers SET tenant_id = 'default' WHERE tenant_id != 'default';
UPDATE api_keys SET tenant_id = 'default' WHERE tenant_id != 'default';
UPDATE webhooks SET tenant_id = 'default' WHERE tenant_id != 'default';
UPDATE magic_links SET tenant_id = 'default' WHERE tenant_id != 'default';
UPDATE audit_logs SET tenant_id = 'default' WHERE tenant_id != 'default';

-- Step 3: Clean up orphaned per-user tenants (keep only 'default')
DELETE FROM tenants WHERE slug != 'default';
