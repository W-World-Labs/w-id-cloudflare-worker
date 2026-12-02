import { sqliteTable, text, integer, uniqueIndex, index } from 'drizzle-orm/sqlite-core';

// ============================================
// Tenants (Multi-tenant SaaS)
// ============================================
export const tenants = sqliteTable('tenants', {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    customDomain: text('custom_domain'),
    // Branding
    logoUrl: text('logo_url'),
    primaryColor: text('primary_color').default('#7c3aed'),
    // Settings
    emailVerificationRequired: integer('email_verification_required').default(1),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
});

// ============================================
// Workspaces (Team collaboration)
// ============================================
export const workspaces = sqliteTable('workspaces', {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    avatarUrl: text('avatar_url'),
    type: text('type').notNull().default('personal'), // 'personal' | 'team' | 'system'
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
});

// ============================================
// Workspace Members
// ============================================
export const workspaceMembers = sqliteTable('workspace_members', {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').notNull().default('member'), // 'owner' | 'admin' | 'member'
    status: text('status').notNull().default('active'), // 'active' | 'banned'
    tier: text('tier').notNull().default('free'), // 'free' | 'enterprise'
    invitedBy: text('invited_by'),
    joinedAt: integer('joined_at').notNull(),
});

// ============================================
// Workspace Subscriptions
// ============================================
export const workspaceSubscriptions = sqliteTable('workspace_subscriptions', {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
    tier: text('tier').notNull().default('free'), // 'free' | 'enterprise'
    startedAt: integer('started_at').notNull(),
    expiresAt: integer('expires_at'),
    paymentProvider: text('payment_provider'), // 'stripe' | 'alipay' | 'manual'
    paymentId: text('payment_id'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
});

// ============================================
// Workspace Quotas
// ============================================
export const workspaceQuotas = sqliteTable('workspace_quotas', {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
    resource: text('resource').notNull(), // 'events' | 'storage_mb' | 'api_calls' | 'oauth_clients'
    used: integer('used').default(0),
    periodStart: integer('period_start').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
});

// ============================================
// App Quotas (per-application limits within workspace)
// ============================================
export const appQuotas = sqliteTable('app_quotas', {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
    clientId: text('client_id').notNull().references(() => oauthClients.id, { onDelete: 'cascade' }),
    resource: text('resource').notNull(), // 'events' | 'storage_mb' | 'api_calls' | 'oauth_clients'
    allocated: integer('allocated').default(0), // max allowed (0 = tier default, -1 = unlimited)
    used: integer('used').default(0),
    periodStart: integer('period_start').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
});


// ============================================
// Workspace Invitations
// ============================================
export const workspaceInvitations = sqliteTable('workspace_invitations', {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    role: text('role').notNull().default('member'),
    token: text('token').notNull().unique(),
    invitedBy: text('invited_by').notNull(),
    expiresAt: integer('expires_at').notNull(),
    acceptedAt: integer('accepted_at'),
    createdAt: integer('created_at').notNull(),
});

// ============================================
// Users
// ============================================
export const users = sqliteTable('users', {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull().references(() => tenants.id),
    email: text('email').notNull(),
    emailVerified: integer('email_verified').default(0),
    displayName: text('display_name'),
    avatarUrl: text('avatar_url'),
    username: text('username'), // GitHub-style login name
    uid: text('uid'), // Short unique ID (e.g. user-a1b2c3d4), globally unique for all providers
    role: text('role').default('user'), // 'user' | 'admin' | 'super_admin'
    tier: text('tier').default('free'), // 'free' | 'enterprise'
    passwordHash: text('password_hash'),
    totpSecret: text('totp_secret'),
    mfaEnabled: integer('mfa_enabled').default(0),
    mfaBackupCodes: text('mfa_backup_codes'), // JSON array of hashed backup codes
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
});

// ============================================
// Passkey Credentials (WebAuthn)
// ============================================
export const passkeyCredentials = sqliteTable('passkey_credentials', {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    credentialId: text('credential_id').notNull().unique(),  // base64url encoded
    publicKey: text('public_key').notNull(),                 // base64url encoded
    counter: integer('counter').notNull().default(0),        // signature counter
    deviceType: text('device_type'),                         // 'singleDevice' | 'multiDevice'
    backedUp: integer('backed_up').default(0),               // 1 if synced passkey
    transports: text('transports'),                          // JSON array
    name: text('name'),                                      // user-given name
    createdAt: integer('created_at').notNull(),
    lastUsedAt: integer('last_used_at'),
});

// ============================================
// OAuth Identities (linked to users)
// ============================================
export const oauthIdentities = sqliteTable('oauth_identities', {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    providerId: text('provider_id').notNull(), // N4: Logical enum ('github' | 'orcid' | provider UUID), no FK
    providerUserId: text('provider_user_id').notNull(),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    tokenExpiresAt: integer('token_expires_at'),
    rawProfile: text('raw_profile'), // JSON
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
});

// ============================================
// OAuth Providers (configured by admins)
// ============================================
export const oauthProviders = sqliteTable('oauth_providers', {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull().references(() => tenants.id),
    workspaceId: text('workspace_id').references(() => workspaces.id),
    type: text('type').notNull(), // 'github' | 'google' | 'microsoft' | 'oidc'
    name: text('name').notNull(),
    clientId: text('client_id').notNull(),
    clientSecretEncrypted: text('client_secret_encrypted').notNull(),
    authorizationUrl: text('authorization_url'),
    tokenUrl: text('token_url'),
    userinfoUrl: text('userinfo_url'),
    scopes: text('scopes'), // JSON array
    enabled: integer('enabled').default(1),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
});

// ============================================
// OAuth Clients (apps using W-ID as IdP)
// ============================================
export const oauthClients = sqliteTable('oauth_clients', {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull().references(() => tenants.id),
    workspaceId: text('workspace_id').references(() => workspaces.id), // 🆕 Workspace owner
    name: text('name').notNull(),
    clientSecretHash: text('client_secret_hash').notNull(),
    redirectUris: text('redirect_uris').notNull(), // JSON array
    allowedScopes: text('allowed_scopes').notNull(), // JSON array
    isFirstParty: integer('is_first_party').default(0), // 🆕 Our own products
    tokenEndpointAuthMethod: text('token_endpoint_auth_method').default('client_secret_post'), // A1: 'client_secret_basic' | 'client_secret_post' | 'none'
    customProviders: text('custom_providers'), // 🆕 White-label OAuth config (JSON)
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
});

// ============================================
// Authorization Codes (OAuth Server)
// ============================================
export const authorizationCodes = sqliteTable('authorization_codes', {
    code: text('code').primaryKey(),
    clientId: text('client_id').notNull().references(() => oauthClients.id),
    userId: text('user_id').notNull().references(() => users.id),
    redirectUri: text('redirect_uri').notNull(),
    scopes: text('scopes').notNull(), // JSON array
    codeChallenge: text('code_challenge'), // PKCE
    codeChallengeMethod: text('code_challenge_method'),
    expiresAt: integer('expires_at').notNull(),
    createdAt: integer('created_at').notNull(),
});

// ============================================
// Refresh Tokens
// ============================================
export const refreshTokens = sqliteTable('refresh_tokens', {
    id: text('id').primaryKey(),
    clientId: text('client_id').notNull().references(() => oauthClients.id),
    userId: text('user_id').notNull().references(() => users.id),
    scopes: text('scopes').notNull(),
    expiresAt: integer('expires_at').notNull(),
    createdAt: integer('created_at').notNull(),
});

// ============================================
// Sessions
// ============================================
export const sessions = sqliteTable('sessions', {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull().references(() => users.id),
    userAgent: text('user_agent'),
    ipAddress: text('ip_address'),
    expiresAt: integer('expires_at').notNull(),
    createdAt: integer('created_at').notNull(),
});

// ============================================
// Email Providers (tenant configures their own)
// ============================================
export const emailProviders = sqliteTable('email_providers', {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull().references(() => tenants.id),
    workspaceId: text('workspace_id').references(() => workspaces.id),
    type: text('type').notNull(), // 'cloudflare' | 'resend' | 'mailgun' | 'smtp' | 'sendgrid'
    name: text('name').notNull(),
    apiKeyEncrypted: text('api_key_encrypted'), // For Resend/Mailgun/SendGrid
    smtpHost: text('smtp_host'),
    smtpPort: integer('smtp_port'),
    smtpUser: text('smtp_user'),
    smtpPasswordEncrypted: text('smtp_password_encrypted'),
    fromEmail: text('from_email').notNull(),
    fromName: text('from_name'),
    enabled: integer('enabled').default(1),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
});

// ============================================
// Email Templates (tenant-scoped outbound templates)
// ============================================
export const emailTemplates = sqliteTable('email_templates', {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    name: text('name'),
    description: text('description'),
    subjectTemplate: text('subject_template'),
    htmlTemplate: text('html_template'),
    textTemplate: text('text_template'),
    variablesJson: text('variables_json'),
    enabled: integer('enabled').notNull().default(1),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
}, (table) => ({
    tenantKeyUnique: uniqueIndex('email_templates_tenant_key_unique').on(table.tenantId, table.key),
}));

// ============================================
// Email Delivery Logs (tenant-scoped outbound delivery attempts)
// ============================================
export const emailLogs = sqliteTable('email_logs', {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    workspaceId: text('workspace_id').references(() => workspaces.id),
    userId: text('user_id').references(() => users.id),
    recipientEmail: text('recipient_email').notNull(),
    senderEmail: text('sender_email'),
    subject: text('subject').notNull(),
    providerType: text('provider_type'),
    templateKey: text('template_key'),
    source: text('source').notNull(),
    status: text('status').notNull(),
    success: integer('success').notNull().default(0),
    statusCode: integer('status_code'),
    providerMessageId: text('provider_message_id'),
    errorMessage: text('error_message'),
    responseBody: text('response_body'),
    attempts: integer('attempts').notNull().default(1),
    metadata: text('metadata'),
    createdAt: integer('created_at').notNull(),
    completedAt: integer('completed_at'),
}, (table) => ({
    tenantCreatedAtIdx: index('email_logs_tenant_created_at_idx').on(table.tenantId, table.createdAt),
    providerMessageIdIdx: index('email_logs_provider_message_id_idx').on(table.providerMessageId),
}));

// ============================================
// Inbound Email Messages (Cloudflare Email Worker deliveries)
// ============================================
export const inboundEmails = sqliteTable('inbound_emails', {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    routeAddress: text('route_address').notNull(),
    senderEmail: text('sender_email').notNull(),
    subject: text('subject').notNull(),
    messageId: text('message_id'),
    rawSize: integer('raw_size').notNull(),
    headersJson: text('headers_json').notNull().default('{}'),
    rawStorageKey: text('raw_storage_key'),
    textBody: text('text_body'),
    htmlBody: text('html_body'),
    status: text('status').notNull().default('received'),
    rejectionReason: text('rejection_reason'),
    forwardedTo: text('forwarded_to'),
    createdAt: integer('created_at').notNull(),
    processedAt: integer('processed_at'),
}, (table) => ({
    tenantCreatedAtIdx: index('inbound_emails_tenant_created_at_idx').on(table.tenantId, table.createdAt),
    messageIdIdx: index('inbound_emails_message_id_idx').on(table.messageId),
    statusIdx: index('inbound_emails_status_idx').on(table.status),
}));

// ============================================
// Mail Domains (workspace-scoped routing configuration)
// ============================================
export const mailDomains = sqliteTable('mail_domains', {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
    domain: text('domain').notNull(),
    status: text('status').notNull().default('active'),
    verificationStatus: text('verification_status').notNull().default('pending'),
    dnsRecordsJson: text('dns_records_json').notNull().default('[]'),
    providerType: text('provider_type'),
    verifiedAt: integer('verified_at'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
}, (table) => ({
    workspaceDomainUnique: uniqueIndex('mail_domains_workspace_domain_unique').on(table.workspaceId, table.domain),
    workspaceStatusIdx: index('mail_domains_workspace_status_idx').on(table.workspaceId, table.status),
}));

// ============================================
// Mail Addresses (workspace-scoped delivery targets)
// ============================================
export const mailAddresses = sqliteTable('mail_addresses', {
    id: text('id').primaryKey(),
    domainId: text('domain_id').notNull().references(() => mailDomains.id, { onDelete: 'cascade' }),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
    localPart: text('local_part').notNull(),
    address: text('address').notNull(),
    kind: text('kind').notNull().default('inbox'),
    routeType: text('route_type').notNull().default('worker'),
    routeValue: text('route_value'),
    enabled: integer('enabled').notNull().default(1),
    verified: integer('verified').notNull().default(0),
    defaultReplyTo: integer('default_reply_to').notNull().default(0),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
}, (table) => ({
    workspaceAddressUnique: uniqueIndex('mail_addresses_workspace_address_unique').on(table.workspaceId, table.address),
    domainIdx: index('mail_addresses_domain_idx').on(table.domainId),
    workspaceEnabledIdx: index('mail_addresses_workspace_enabled_idx').on(table.workspaceId, table.enabled),
}));

// ============================================
// Mail Threads (normalized inbox conversation groups)
// ============================================
export const mailThreads = sqliteTable('mail_threads', {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
    subjectNormalized: text('subject_normalized').notNull(),
    lastMessageAt: integer('last_message_at').notNull(),
    messageCount: integer('message_count').notNull().default(0),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
}, (table) => ({
    workspaceLastMessageIdx: index('mail_threads_workspace_last_message_idx').on(table.workspaceId, table.lastMessageAt),
}));

// ============================================
// Mail Messages (normalized inbound/outbound message records)
// ============================================
export const mailMessages = sqliteTable('mail_messages', {
    id: text('id').primaryKey(),
    threadId: text('thread_id').notNull().references(() => mailThreads.id, { onDelete: 'cascade' }),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
    direction: text('direction').notNull(),
    messageId: text('message_id').notNull(),
    inReplyTo: text('in_reply_to'),
    referencesJson: text('references_json').notNull().default('[]'),
    fromEmail: text('from_email').notNull(),
    toEmail: text('to_email').notNull(),
    subject: text('subject').notNull(),
    textBody: text('text_body'),
    htmlBody: text('html_body'),
    headersJson: text('headers_json').notNull().default('{}'),
    rawStorageKey: text('raw_storage_key'),
    status: text('status').notNull().default('received'),
    createdAt: integer('created_at').notNull(),
}, (table) => ({
    workspaceMessageUnique: uniqueIndex('mail_messages_workspace_message_unique').on(table.workspaceId, table.messageId),
    threadCreatedAtIdx: index('mail_messages_thread_created_at_idx').on(table.threadId, table.createdAt),
    messageIdIdx: index('mail_messages_message_id_idx').on(table.messageId),
}));

// ============================================
// Mail Delivery Jobs (mutable queue records)
// ============================================
export const mailDeliveryJobs = sqliteTable('mail_delivery_jobs', {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
    addressId: text('address_id').notNull().references(() => mailAddresses.id),
    templateKey: text('template_key').notNull(),
    payloadJson: text('payload_json').notNull().default('{}'),
    providerType: text('provider_type').notNull(),
    status: text('status').notNull().default('queued'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: integer('next_attempt_at'),
    lockedAt: integer('locked_at'),
    sentAt: integer('sent_at'),
    failureReason: text('failure_reason'),
    providerMessageId: text('provider_message_id'),
    idempotencyKey: text('idempotency_key').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
}, (table) => ({
    idempotencyKeyUnique: uniqueIndex('mail_delivery_jobs_idempotency_key_unique').on(table.idempotencyKey),
    workspaceStatusIdx: index('mail_delivery_jobs_workspace_status_idx').on(table.workspaceId, table.status),
    nextAttemptIdx: index('mail_delivery_jobs_next_attempt_idx').on(table.nextAttemptAt),
}));

// ============================================
// Magic Links (passwordless auth)
// ============================================
export const magicLinks = sqliteTable('magic_links', {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull().references(() => tenants.id),
    email: text('email').notNull(),
    token: text('token').notNull().unique(),
    redirectTo: text('redirect_to'),
    used: integer('used').default(0),
    expiresAt: integer('expires_at').notNull(),
    createdAt: integer('created_at').notNull(),
});

// ============================================
// API Keys (for SDK access)
// ============================================
export const apiKeys = sqliteTable('api_keys', {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull().references(() => tenants.id),
    workspaceId: text('workspace_id').references(() => workspaces.id),
    name: text('name').notNull(),
    keyHash: text('key_hash').notNull(), // SHA-256 hash
    keyPrefix: text('key_prefix').notNull(), // First 8 chars for identification
    type: text('type').notNull(), // 'anon' | 'service'
    scopes: text('scopes'), // JSON array of permissions
    lastUsedAt: integer('last_used_at'),
    expiresAt: integer('expires_at'),
    createdAt: integer('created_at').notNull(),
});

// ============================================
// Webhooks
// ============================================
export const webhooks = sqliteTable('webhooks', {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull().references(() => tenants.id),
    workspaceId: text('workspace_id').references(() => workspaces.id),
    url: text('url').notNull(),
    events: text('events').notNull(), // JSON array: ['user.created', 'session.created']
    secretHash: text('secret_hash').notNull(), // For HMAC signature
    enabled: integer('enabled').default(1),
    lastTriggeredAt: integer('last_triggered_at'),
    failureCount: integer('failure_count').default(0),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
});

// ============================================
// Webhook Logs
// ============================================
export const webhookLogs = sqliteTable('webhook_logs', {
    id: text('id').primaryKey(),
    webhookId: text('webhook_id').notNull().references(() => webhooks.id),
    event: text('event').notNull(),
    payload: text('payload').notNull(), // JSON
    statusCode: integer('status_code'),
    responseBody: text('response_body'),
    success: integer('success').default(0),
    attempts: integer('attempts').default(1),
    createdAt: integer('created_at').notNull(),
});

// ============================================
// Audit Logs
// ============================================
export const auditLogs = sqliteTable('audit_logs', {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull().references(() => tenants.id),
    workspaceId: text('workspace_id').references(() => workspaces.id),
    userId: text('user_id').references(() => users.id),
    action: text('action').notNull(), // login, logout, register, password_change, mfa_setup, etc.
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    metadata: text('metadata'), // JSON
    createdAt: integer('created_at').notNull(),
});

// ============================================
// Password Reset Tokens
// ============================================
export const passwordResetTokens = sqliteTable('password_reset_tokens', {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull().references(() => users.id),
    tokenHash: text('token_hash').notNull(),
    expiresAt: integer('expires_at').notNull(),
    used: integer('used').default(0),
    createdAt: integer('created_at').notNull(),
});

// ============================================
// Contact Inquiries (Enterprise leads)
// ============================================
export const contactInquiries = sqliteTable('contact_inquiries', {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull(),
    message: text('message'),
    source: text('source').default('pricing'), // 'pricing' | 'landing'
    ipAddress: text('ip_address'),
    createdAt: integer('created_at').notNull(),
});
