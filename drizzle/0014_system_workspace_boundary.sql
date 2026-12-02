-- Materialize the platform itself as a first-class workspace.
INSERT OR IGNORE INTO workspaces (
    id, name, slug, type, created_at, updated_at
) VALUES (
    'ws_system_platform',
    'Obscura Platform',
    'obscura-platform',
    'system',
    strftime('%s', 'now'),
    strftime('%s', 'now')
);

-- Give the system workspace an enterprise subscription so internal platform usage
-- is represented in the same model without artificial quota ceilings.
INSERT OR IGNORE INTO workspace_subscriptions (
    id, workspace_id, tier, started_at, created_at, updated_at
) VALUES (
    'sub_system_platform',
    'ws_system_platform',
    'enterprise',
    strftime('%s', 'now'),
    strftime('%s', 'now'),
    strftime('%s', 'now')
);

INSERT OR IGNORE INTO workspace_quotas (
    id, workspace_id, resource, used, period_start, created_at, updated_at
) VALUES
    ('quota_system_platform_events', 'ws_system_platform', 'events', 0, strftime('%s', 'now'), strftime('%s', 'now'), strftime('%s', 'now')),
    ('quota_system_platform_storage', 'ws_system_platform', 'storage_mb', 0, strftime('%s', 'now'), strftime('%s', 'now'), strftime('%s', 'now')),
    ('quota_system_platform_api', 'ws_system_platform', 'api_calls', 0, strftime('%s', 'now'), strftime('%s', 'now'), strftime('%s', 'now')),
    ('quota_system_platform_clients', 'ws_system_platform', 'oauth_clients', 0, strftime('%s', 'now'), strftime('%s', 'now'), strftime('%s', 'now'));

-- Existing super admins should appear inside the same workspace membership model.
INSERT OR IGNORE INTO workspace_members (
    id, workspace_id, user_id, role, status, tier, joined_at
)
SELECT
    'wm_system_' || users.id,
    'ws_system_platform',
    users.id,
    'owner',
    'active',
    'enterprise',
    strftime('%s', 'now')
FROM users
WHERE users.role = 'super_admin';

-- Move legacy platform first-party clients off the NULL workspace special case.
UPDATE oauth_clients
SET workspace_id = 'ws_system_platform'
WHERE workspace_id IS NULL
  AND is_first_party = 1;
