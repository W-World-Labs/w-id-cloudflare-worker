CREATE TABLE IF NOT EXISTS mail_domains (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    domain TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    verification_status TEXT NOT NULL DEFAULT 'pending',
    dns_records_json TEXT NOT NULL DEFAULT '[]',
    provider_type TEXT,
    verified_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS mail_domains_workspace_domain_unique
ON mail_domains(workspace_id, domain);

CREATE INDEX IF NOT EXISTS mail_domains_workspace_status_idx
ON mail_domains(workspace_id, status);

CREATE TABLE IF NOT EXISTS mail_addresses (
    id TEXT PRIMARY KEY,
    domain_id TEXT NOT NULL REFERENCES mail_domains(id) ON DELETE CASCADE,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    local_part TEXT NOT NULL,
    address TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'inbox',
    route_type TEXT NOT NULL DEFAULT 'worker',
    route_value TEXT,
    enabled INTEGER NOT NULL DEFAULT 1,
    verified INTEGER NOT NULL DEFAULT 0,
    default_reply_to INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS mail_addresses_workspace_address_unique
ON mail_addresses(workspace_id, address);

CREATE INDEX IF NOT EXISTS mail_addresses_domain_idx
ON mail_addresses(domain_id);

CREATE INDEX IF NOT EXISTS mail_addresses_workspace_enabled_idx
ON mail_addresses(workspace_id, enabled);

CREATE TABLE IF NOT EXISTS mail_threads (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    subject_normalized TEXT NOT NULL,
    last_message_at INTEGER NOT NULL,
    message_count INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS mail_threads_workspace_last_message_idx
ON mail_threads(workspace_id, last_message_at DESC);

CREATE TABLE IF NOT EXISTS mail_messages (
    id TEXT PRIMARY KEY,
    thread_id TEXT NOT NULL REFERENCES mail_threads(id) ON DELETE CASCADE,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    direction TEXT NOT NULL,
    message_id TEXT NOT NULL,
    in_reply_to TEXT,
    references_json TEXT NOT NULL DEFAULT '[]',
    from_email TEXT NOT NULL,
    to_email TEXT NOT NULL,
    subject TEXT NOT NULL,
    text_body TEXT,
    html_body TEXT,
    headers_json TEXT NOT NULL DEFAULT '{}',
    raw_storage_key TEXT,
    status TEXT NOT NULL DEFAULT 'received',
    created_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS mail_messages_workspace_message_unique
ON mail_messages(workspace_id, message_id);

CREATE INDEX IF NOT EXISTS mail_messages_thread_created_at_idx
ON mail_messages(thread_id, created_at DESC);

CREATE INDEX IF NOT EXISTS mail_messages_message_id_idx
ON mail_messages(message_id);

CREATE TABLE IF NOT EXISTS mail_delivery_jobs (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    address_id TEXT NOT NULL REFERENCES mail_addresses(id),
    template_key TEXT NOT NULL,
    payload_json TEXT NOT NULL DEFAULT '{}',
    provider_type TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued',
    attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt_at INTEGER,
    locked_at INTEGER,
    sent_at INTEGER,
    failure_reason TEXT,
    provider_message_id TEXT,
    idempotency_key TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS mail_delivery_jobs_idempotency_key_unique
ON mail_delivery_jobs(idempotency_key);

CREATE INDEX IF NOT EXISTS mail_delivery_jobs_workspace_status_idx
ON mail_delivery_jobs(workspace_id, status);

CREATE INDEX IF NOT EXISTS mail_delivery_jobs_next_attempt_idx
ON mail_delivery_jobs(next_attempt_at);
