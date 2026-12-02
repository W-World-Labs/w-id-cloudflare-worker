CREATE TABLE IF NOT EXISTS inbound_emails (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    route_address TEXT NOT NULL,
    sender_email TEXT NOT NULL,
    subject TEXT NOT NULL,
    message_id TEXT,
    raw_size INTEGER NOT NULL,
    headers_json TEXT NOT NULL DEFAULT '{}',
    raw_storage_key TEXT,
    text_body TEXT,
    html_body TEXT,
    status TEXT NOT NULL DEFAULT 'received',
    rejection_reason TEXT,
    forwarded_to TEXT,
    created_at INTEGER NOT NULL,
    processed_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_inbound_emails_tenant_created
ON inbound_emails(tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_inbound_emails_message_id
ON inbound_emails(message_id);

CREATE INDEX IF NOT EXISTS idx_inbound_emails_status
ON inbound_emails(status);
