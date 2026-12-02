-- Platform GitHub login reads its credentials from Worker bindings. Identities
-- still need this parent row to satisfy oauth_identities.provider_id.
INSERT INTO oauth_providers (
    id, tenant_id, type, name, client_id, client_secret_encrypted,
    enabled, created_at, updated_at
) VALUES ('github', 'default', 'github', 'GitHub', '', '', 1, unixepoch(), unixepoch())
ON CONFLICT(id) DO NOTHING;
