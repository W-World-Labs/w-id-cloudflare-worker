CREATE TABLE IF NOT EXISTS email_logs (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    workspace_id TEXT REFERENCES workspaces(id),
    user_id TEXT REFERENCES users(id),
    recipient_email TEXT NOT NULL,
    sender_email TEXT,
    subject TEXT NOT NULL,
    provider_type TEXT,
    template_key TEXT,
    source TEXT NOT NULL,
    status TEXT NOT NULL,
    success INTEGER NOT NULL DEFAULT 0,
    status_code INTEGER,
    provider_message_id TEXT,
    error_message TEXT,
    response_body TEXT,
    attempts INTEGER NOT NULL DEFAULT 1,
    metadata TEXT,
    created_at INTEGER NOT NULL,
    completed_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_email_logs_tenant_created
ON email_logs(tenant_id, created_at DESC);
