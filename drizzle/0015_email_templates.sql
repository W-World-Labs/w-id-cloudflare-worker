CREATE TABLE IF NOT EXISTS email_templates (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    name TEXT,
    description TEXT,
    subject_template TEXT,
    html_template TEXT,
    text_template TEXT,
    variables_json TEXT,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS email_templates_tenant_key_unique
ON email_templates(tenant_id, key);
