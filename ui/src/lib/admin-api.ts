export interface AdminActor {
    id: string;
    email: string;
    role: string;
    displayName: string | null;
}

export interface AdminWorkspace {
    id: string;
    name: string;
    slug: string;
    type: 'personal' | 'team' | 'system' | string;
    role: string;
    tier: string;
    avatarUrl?: string | null;
}

export interface AdminRuntimePayload {
    actor: AdminActor;
    currentWorkspace: AdminWorkspace | null;
    workspaces: AdminWorkspace[];
    sidebarWorkspaces?: AdminWorkspace[];
    systemWorkspace: AdminWorkspace | null;
    capabilities?: {
        canManageSystem?: boolean;
    };
    navigation?: {
        currentPath?: string;
        workspaceQueryKey?: string;
    };
}

export interface AdminSessionRecord {
    id: string;
    userId?: string;
    email?: string;
    displayName?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
    createdAt?: number;
    lastActiveAt?: number | null;
    expiresAt?: number | null;
    workspaceId?: string | null;
    workspaceName?: string | null;
}

export interface AdminLogRecord {
    id: string;
    action: string;
    userId?: string | null;
    email?: string | null;
    ipAddress?: string | null;
    metadata?: Record<string, unknown> | string | null;
    createdAt: number;
}

export interface AdminEmailLogRecord {
    id: string;
    recipientEmail?: string | null;
    subject?: string | null;
    provider?: string | null;
    templateKey?: string | null;
    status?: string | null;
    messageId?: string | null;
    workspaceId?: string | null;
    workspaceName?: string | null;
    error?: string | null;
    attempts?: number | null;
    createdAt: number;
}

export interface AdminInboxRecord {
    id: string;
    receivedAt: number;
    fromEmail?: string | null;
    toEmail?: string | null;
    subject?: string | null;
    snippet?: string | null;
    provider?: string | null;
    status?: string | null;
    workspaceId?: string | null;
    workspaceName?: string | null;
    userId?: string | null;
    messageId?: string | null;
    threadId?: string | null;
    direction?: string | null;
    metadata?: Record<string, unknown> | string | null;
}

export interface AdminMailMessageRecord extends AdminInboxRecord {
    references?: string[] | null;
    textBody?: string | null;
    htmlBody?: string | null;
    headers?: Record<string, unknown> | string | null;
    rawStorageKey?: string | null;
}

export interface AdminMailThreadRecord {
    id: string;
    workspaceId?: string | null;
    subjectNormalized?: string | null;
    lastMessageAt: number;
    messageCount: number;
    createdAt: number;
    updatedAt: number;
    latestMessage?: AdminMailMessageRecord | null;
    messages?: AdminMailMessageRecord[];
}

export interface AdminMailDeliveryRecord {
    id: string;
    workspaceId?: string | null;
    addressId?: string | null;
    templateKey?: string | null;
    providerType?: string | null;
    payloadJson?: unknown;
    status?: string | null;
    attempts?: number | null;
    nextAttemptAt?: number | null;
    lockedAt?: number | null;
    sentAt?: number | null;
    failureReason?: string | null;
    providerMessageId?: string | null;
    idempotencyKey?: string | null;
    createdAt: number;
    updatedAt?: number | null;
    address?: AdminMailAddressRecord | null;
}

export interface AdminMailDomainRecord {
    id: string;
    workspaceId?: string | null;
    domain: string;
    status?: string | null;
    verificationStatus?: string | null;
    dnsRecordsJson?: unknown;
    providerType?: string | null;
    verifiedAt?: number | null;
    createdAt: number;
    updatedAt: number;
}

export interface AdminMailAddressRecord {
    id: string;
    domainId?: string | null;
    workspaceId?: string | null;
    localPart?: string | null;
    address: string;
    kind?: string | null;
    routeType?: string | null;
    routeValue?: string | null;
    enabled?: boolean | number | null;
    verified?: boolean | number | null;
    defaultReplyTo?: boolean | number | null;
    createdAt: number;
    updatedAt: number;
    domain?: AdminMailDomainRecord | null;
}

export interface AdminMailOverviewPayload {
    counts?: Record<string, number>;
    inbox?: AdminInboxRecord[];
    threads?: AdminMailThreadRecord[];
    deliveries?: AdminMailDeliveryRecord[];
    domains?: AdminMailDomainRecord[];
    addresses?: AdminMailAddressRecord[];
    recentInbox?: AdminInboxRecord[];
    recentThreads?: AdminMailThreadRecord[];
    recentDeliveries?: AdminMailDeliveryRecord[];
    recentDomains?: AdminMailDomainRecord[];
    recentAddresses?: AdminMailAddressRecord[];
}

export interface AdminOverviewPayload {
    totalUsers?: number;
    totalSessions?: number;
    totalClients?: number;
    totalTenants?: number;
    totalWorkspaces?: number;
    totalAuditLogs?: number;
    totalWebhooks?: number;
    superAdmins?: number;
    recentUsers?: Array<{
        id: string;
        email: string;
        displayName?: string | null;
        avatarUrl?: string | null;
        role: string;
        createdAt: number;
    }>;
    recentActivity?: Array<{
        id?: string;
        action: string;
        createdAt: number;
    }>;
    roleDistribution?: Array<{
        role: string;
        count: number;
    }>;
    workspaceTypes?: Array<{
        type: string;
        count: number;
    }>;
}

interface AdminOverviewEnvelope {
    overview?: {
        counts?: Record<string, number>;
    } & AdminOverviewPayload;
}

export interface CreateWorkspaceInput {
    name: string;
    slug?: string;
    type?: 'team';
}

export interface AdminEmailTemplateRecord {
    key: string;
    name: string;
    description?: string | null;
    subjectTemplate: string;
    htmlTemplate: string;
    textTemplate: string;
    variables: string[];
    enabled: boolean;
}

export interface AdminEmailTemplateDraft {
    name: string;
    description?: string | null;
    subjectTemplate: string;
    htmlTemplate: string;
    textTemplate: string;
    variables: string[];
    enabled: boolean;
}

export interface AdminEmailTemplatePreviewDraft extends AdminEmailTemplateDraft {
    sampleVariables?: Record<string, unknown>;
}

export interface AdminEmailTemplatePreviewResult {
    subject?: string;
    html?: string;
    text?: string;
}

interface CreateWorkspaceResponse {
    workspace?: AdminWorkspace;
    id?: string;
    name?: string;
    slug?: string;
}

async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await fetch(path, {
        credentials: 'include',
        ...init,
    });

    if (!response.ok) {
        const fallback = `Request failed with status ${response.status}`;
        const text = await response.text().catch(() => '');
        let message = fallback;
        if (text) {
            try {
                const parsed = JSON.parse(text) as { error?: string; message?: string };
                message = parsed.error || parsed.message || text || fallback;
            } catch {
                message = text || fallback;
            }
        }
        throw new Error(message);
    }

    if (response.status === 204) {
        return undefined as T;
    }

    return response.json() as Promise<T>;
}

function withWorkspaceQuery(path: string, workspaceId?: string | null): string {
    if (!workspaceId) return path;
    const search = new URLSearchParams({ ws: workspaceId });
    return `${path}?${search.toString()}`;
}

function extractAdminEmailTemplate(payload: unknown): AdminEmailTemplateRecord {
    if (payload && typeof payload === 'object' && 'template' in payload && (payload as { template?: unknown }).template) {
        return (payload as { template: AdminEmailTemplateRecord }).template;
    }

    return payload as AdminEmailTemplateRecord;
}

function normalizeAdminEmailTemplateList(payload: unknown): AdminEmailTemplateRecord[] {
    if (Array.isArray(payload)) {
        return payload.map((item) => extractAdminEmailTemplate(item));
    }

    if (!payload || typeof payload !== 'object') {
        return [];
    }

    const record = payload as {
        templates?: AdminEmailTemplateRecord[];
        data?: AdminEmailTemplateRecord[];
        template?: AdminEmailTemplateRecord;
    };

    const templates = record.templates ?? record.data ?? (record.template ? [record.template] : []);
    return templates.map((item) => extractAdminEmailTemplate(item));
}

function normalizeAdminEmailTemplatePreview(payload: unknown): AdminEmailTemplatePreviewResult {
    if (payload && typeof payload === 'object' && 'preview' in payload && (payload as { preview?: unknown }).preview) {
        return (payload as { preview: AdminEmailTemplatePreviewResult }).preview;
    }

    return payload as AdminEmailTemplatePreviewResult;
}

function normalizeOverviewPayload(payload: AdminOverviewPayload | AdminOverviewEnvelope): AdminOverviewPayload {
    if (!('overview' in payload)) {
        return payload as AdminOverviewPayload;
    }

    if (payload.overview) {
        const counts = payload.overview.counts ?? {};
        return {
            ...payload.overview,
            ...counts,
        };
    }

    return {};
}

function getCollection(payload: unknown, keys: string[]): unknown[] {
    if (Array.isArray(payload)) return payload;
    if (!payload || typeof payload !== 'object') return [];

    const record = payload as Record<string, unknown>;
    for (const key of keys) {
        const value = record[key];
        if (Array.isArray(value)) {
            return value;
        }
    }

    return [];
}

function getNestedObject(payload: unknown, keys: string[]): Record<string, unknown> {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return (payload as Record<string, unknown>) ?? {};
    }

    const record = payload as Record<string, unknown>;
    for (const key of keys) {
        const value = record[key];
        if (value && typeof value === 'object' && !Array.isArray(value)) {
            return value as Record<string, unknown>;
        }
    }

    return record;
}

function getMaybeJson(value: unknown): unknown {
    if (typeof value !== 'string') return value ?? null;
    try {
        return JSON.parse(value) as unknown;
    } catch {
        return value;
    }
}

function getMaybeTextOrObject(value: unknown): string | Record<string, unknown> | null {
    if (typeof value === 'string') return value;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
        return value as Record<string, unknown>;
    }
    return null;
}

function getMaybeNumberOrBoolean(value: unknown): number | boolean | null {
    if (typeof value === 'number' || typeof value === 'boolean') return value;
    if (typeof value === 'string') {
        if (value === 'true') return true;
        if (value === 'false') return false;
        const parsed = Number(value);
        if (!Number.isNaN(parsed)) return parsed;
    }
    return null;
}

function normalizeAdminMailMessageRecord(payload: unknown): AdminMailMessageRecord {
    const record = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
    const receivedAtValue = record.receivedAt ?? record.createdAt ?? record.created_at ?? 0;

    return {
        id: typeof record.id === 'string' ? record.id : '',
        receivedAt: typeof receivedAtValue === 'number' ? receivedAtValue : Number(receivedAtValue) || 0,
        fromEmail: typeof record.fromEmail === 'string' ? record.fromEmail : typeof record.senderEmail === 'string' ? record.senderEmail : null,
        toEmail: typeof record.toEmail === 'string' ? record.toEmail : typeof record.recipientEmail === 'string' ? record.recipientEmail : null,
        subject: typeof record.subject === 'string' ? record.subject : null,
        snippet: typeof record.snippet === 'string' ? record.snippet : typeof record.preview === 'string' ? record.preview : null,
        provider: typeof record.provider === 'string' ? record.provider : typeof record.providerType === 'string' ? record.providerType : null,
        status: typeof record.status === 'string' ? record.status : null,
        workspaceId: typeof record.workspaceId === 'string' ? record.workspaceId : typeof record.workspace_id === 'string' ? record.workspace_id : null,
        workspaceName: typeof record.workspaceName === 'string' ? record.workspaceName : typeof record.workspace_name === 'string' ? record.workspace_name : null,
        userId: typeof record.userId === 'string' ? record.userId : typeof record.user_id === 'string' ? record.user_id : null,
        messageId: typeof record.messageId === 'string' ? record.messageId : typeof record.message_id === 'string' ? record.message_id : null,
        threadId: typeof record.threadId === 'string' ? record.threadId : typeof record.thread_id === 'string' ? record.thread_id : null,
        direction: typeof record.direction === 'string' ? record.direction : null,
        metadata: parseMetadata(record.metadata as AdminLogRecord['metadata']),
        references: Array.isArray(record.references)
            ? record.references.map((value) => String(value))
            : Array.isArray(record.referencesJson)
                ? record.referencesJson.map((value) => String(value))
                : null,
        textBody: typeof record.textBody === 'string' ? record.textBody : typeof record.text_body === 'string' ? record.text_body : null,
        htmlBody: typeof record.htmlBody === 'string' ? record.htmlBody : typeof record.html_body === 'string' ? record.html_body : null,
        headers: getMaybeTextOrObject(record.headersJson ?? record.headers),
        rawStorageKey: typeof record.rawStorageKey === 'string' ? record.rawStorageKey : typeof record.raw_storage_key === 'string' ? record.raw_storage_key : null,
    };
}

function normalizeAdminMailThreadRecord(payload: unknown): AdminMailThreadRecord {
    const record = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
    const lastMessageAtValue = record.lastMessageAt ?? record.last_message_at ?? record.updatedAt ?? record.updated_at ?? 0;
    const createdAtValue = record.createdAt ?? record.created_at ?? 0;
    const updatedAtValue = record.updatedAt ?? record.updated_at ?? createdAtValue;
    const messageCountValue = record.messageCount ?? record.message_count ?? 0;

    return {
        id: typeof record.id === 'string' ? record.id : '',
        workspaceId: typeof record.workspaceId === 'string' ? record.workspaceId : typeof record.workspace_id === 'string' ? record.workspace_id : null,
        subjectNormalized: typeof record.subjectNormalized === 'string' ? record.subjectNormalized : typeof record.subject_normalized === 'string' ? record.subject_normalized : null,
        lastMessageAt: typeof lastMessageAtValue === 'number' ? lastMessageAtValue : Number(lastMessageAtValue) || 0,
        messageCount: typeof messageCountValue === 'number' ? messageCountValue : Number(messageCountValue) || 0,
        createdAt: typeof createdAtValue === 'number' ? createdAtValue : Number(createdAtValue) || 0,
        updatedAt: typeof updatedAtValue === 'number' ? updatedAtValue : Number(updatedAtValue) || 0,
        latestMessage: record.latestMessage ? normalizeAdminMailMessageRecord(record.latestMessage) : null,
        messages: Array.isArray(record.messages) ? record.messages.map((item) => normalizeAdminMailMessageRecord(item)) : undefined,
    };
}

function normalizeAdminMailDeliveryRecord(payload: unknown): AdminMailDeliveryRecord {
    const record = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
    const createdAtValue = record.createdAt ?? record.created_at ?? 0;
    const updatedAtValue = record.updatedAt ?? record.updated_at ?? createdAtValue;
    const attemptsValue = record.attempts ?? record.attempt_count ?? 0;
    const nextAttemptAtValue = record.nextAttemptAt ?? record.next_attempt_at;
    const lockedAtValue = record.lockedAt ?? record.locked_at;
    const sentAtValue = record.sentAt ?? record.sent_at;

    return {
        id: typeof record.id === 'string' ? record.id : '',
        workspaceId: typeof record.workspaceId === 'string' ? record.workspaceId : typeof record.workspace_id === 'string' ? record.workspace_id : null,
        addressId: typeof record.addressId === 'string' ? record.addressId : typeof record.address_id === 'string' ? record.address_id : null,
        templateKey: typeof record.templateKey === 'string' ? record.templateKey : typeof record.template_key === 'string' ? record.template_key : null,
        providerType: typeof record.providerType === 'string' ? record.providerType : typeof record.provider_type === 'string' ? record.provider_type : null,
        payloadJson: getMaybeJson(record.payloadJson ?? record.payload_json),
        status: typeof record.status === 'string' ? record.status : null,
        attempts: typeof attemptsValue === 'number' ? attemptsValue : Number(attemptsValue) || null,
        nextAttemptAt: typeof nextAttemptAtValue === 'number' ? nextAttemptAtValue : typeof nextAttemptAtValue === 'string' ? Number(nextAttemptAtValue) || null : null,
        lockedAt: typeof lockedAtValue === 'number' ? lockedAtValue : typeof lockedAtValue === 'string' ? Number(lockedAtValue) || null : null,
        sentAt: typeof sentAtValue === 'number' ? sentAtValue : typeof sentAtValue === 'string' ? Number(sentAtValue) || null : null,
        failureReason: typeof record.failureReason === 'string' ? record.failureReason : typeof record.failure_reason === 'string' ? record.failure_reason : null,
        providerMessageId: typeof record.providerMessageId === 'string' ? record.providerMessageId : typeof record.provider_message_id === 'string' ? record.provider_message_id : null,
        idempotencyKey: typeof record.idempotencyKey === 'string' ? record.idempotencyKey : typeof record.idempotency_key === 'string' ? record.idempotency_key : null,
        createdAt: typeof createdAtValue === 'number' ? createdAtValue : Number(createdAtValue) || 0,
        updatedAt: typeof updatedAtValue === 'number' ? updatedAtValue : Number(updatedAtValue) || 0,
        address: record.address ? normalizeAdminMailAddressRecord(record.address) : null,
    };
}

function normalizeAdminMailDomainRecord(payload: unknown): AdminMailDomainRecord {
    const record = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
    const createdAtValue = record.createdAt ?? record.created_at ?? 0;
    const updatedAtValue = record.updatedAt ?? record.updated_at ?? createdAtValue;
    const verifiedAtValue = record.verifiedAt ?? record.verified_at;

    return {
        id: typeof record.id === 'string' ? record.id : '',
        workspaceId: typeof record.workspaceId === 'string' ? record.workspaceId : typeof record.workspace_id === 'string' ? record.workspace_id : null,
        domain: typeof record.domain === 'string' ? record.domain : '',
        status: typeof record.status === 'string' ? record.status : null,
        verificationStatus: typeof record.verificationStatus === 'string' ? record.verificationStatus : typeof record.verification_status === 'string' ? record.verification_status : null,
        dnsRecordsJson: getMaybeJson(record.dnsRecordsJson ?? record.dns_records_json),
        providerType: typeof record.providerType === 'string' ? record.providerType : typeof record.provider_type === 'string' ? record.provider_type : null,
        verifiedAt: typeof verifiedAtValue === 'number' ? verifiedAtValue : typeof verifiedAtValue === 'string' ? Number(verifiedAtValue) || null : null,
        createdAt: typeof createdAtValue === 'number' ? createdAtValue : Number(createdAtValue) || 0,
        updatedAt: typeof updatedAtValue === 'number' ? updatedAtValue : Number(updatedAtValue) || 0,
    };
}

function normalizeAdminMailAddressRecord(payload: unknown): AdminMailAddressRecord {
    const record = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
    const createdAtValue = record.createdAt ?? record.created_at ?? 0;
    const updatedAtValue = record.updatedAt ?? record.updated_at ?? createdAtValue;

    return {
        id: typeof record.id === 'string' ? record.id : '',
        domainId: typeof record.domainId === 'string' ? record.domainId : typeof record.domain_id === 'string' ? record.domain_id : null,
        workspaceId: typeof record.workspaceId === 'string' ? record.workspaceId : typeof record.workspace_id === 'string' ? record.workspace_id : null,
        localPart: typeof record.localPart === 'string' ? record.localPart : typeof record.local_part === 'string' ? record.local_part : null,
        address: typeof record.address === 'string' ? record.address : '',
        kind: typeof record.kind === 'string' ? record.kind : null,
        routeType: typeof record.routeType === 'string' ? record.routeType : typeof record.route_type === 'string' ? record.route_type : null,
        routeValue: typeof record.routeValue === 'string' ? record.routeValue : typeof record.route_value === 'string' ? record.route_value : null,
        enabled: getMaybeNumberOrBoolean(record.enabled ?? null),
        verified: getMaybeNumberOrBoolean(record.verified ?? null),
        defaultReplyTo: getMaybeNumberOrBoolean(record.defaultReplyTo ?? record.default_reply_to ?? null),
        createdAt: typeof createdAtValue === 'number' ? createdAtValue : Number(createdAtValue) || 0,
        updatedAt: typeof updatedAtValue === 'number' ? updatedAtValue : Number(updatedAtValue) || 0,
        domain: record.domain ? normalizeAdminMailDomainRecord(record.domain) : null,
    };
}

function parseMetadata(metadata: AdminLogRecord['metadata'] | undefined): AdminLogRecord['metadata'] {
    if (typeof metadata !== 'string') return metadata ?? null;
    try {
        return JSON.parse(metadata) as Record<string, unknown>;
    } catch {
        return metadata;
    }
}

function getLogEmail(log: AdminLogRecord & { userEmail?: string | null }): string | null {
    if (typeof log.email === 'string') return log.email;
    if (typeof log.userEmail === 'string') return log.userEmail;
    return null;
}

function getEmailLogRecipient(log: Record<string, unknown>): string | null {
    const fields = [
        'recipientEmail',
        'recipient',
        'to',
        'email',
        'userEmail',
    ] as const;

    for (const field of fields) {
        const value = log[field];
        if (typeof value === 'string') return value;
        if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
    }

    return null;
}

function normalizeAdminEmailLogList(payload: unknown): AdminEmailLogRecord[] {
    if (Array.isArray(payload)) {
        return payload.map((item) => normalizeAdminEmailLogRecord(item));
    }

    if (!payload || typeof payload !== 'object') {
        return [];
    }

    const record = payload as {
        logs?: unknown[];
        data?: unknown[];
        emailLogs?: unknown[];
        deliveries?: unknown[];
        items?: unknown[];
    };

    const logs = record.logs ?? record.data ?? record.emailLogs ?? record.deliveries ?? record.items ?? [];
    return logs.map((item) => normalizeAdminEmailLogRecord(item));
}

function normalizeAdminInboxList(payload: unknown): AdminInboxRecord[] {
    if (Array.isArray(payload)) {
        return payload.map((item) => normalizeAdminInboxRecord(item));
    }

    if (!payload || typeof payload !== 'object') {
        return [];
    }

    const record = payload as {
        inbox?: unknown[];
        messages?: unknown[];
        data?: unknown[];
        items?: unknown[];
        records?: unknown[];
    };

    const inbox = record.inbox ?? record.messages ?? record.data ?? record.items ?? record.records ?? [];
    return inbox.map((item) => normalizeAdminInboxRecord(item));
}

function normalizeAdminInboxRecord(payload: unknown): AdminInboxRecord {
    const record = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;

    const receivedAtValue = record.receivedAt ?? record.received_at ?? record.createdAt ?? record.created_at;

    return {
        id: typeof record.id === 'string' ? record.id : '',
        receivedAt: typeof receivedAtValue === 'number' ? receivedAtValue : typeof receivedAtValue === 'string' ? Number(receivedAtValue) || 0 : 0,
        fromEmail: typeof record.fromEmail === 'string' ? record.fromEmail : typeof record.senderEmail === 'string' ? record.senderEmail : typeof record.from === 'string' ? record.from : null,
        toEmail: typeof record.toEmail === 'string' ? record.toEmail : typeof record.recipientEmail === 'string' ? record.recipientEmail : typeof record.to === 'string' ? record.to : null,
        subject: typeof record.subject === 'string' ? record.subject : null,
        snippet: typeof record.snippet === 'string' ? record.snippet : typeof record.preview === 'string' ? record.preview : null,
        provider: typeof record.provider === 'string' ? record.provider : typeof record.providerType === 'string' ? record.providerType : null,
        status: typeof record.status === 'string' ? record.status : null,
        workspaceId: typeof record.workspaceId === 'string' ? record.workspaceId : typeof record.workspace_id === 'string' ? record.workspace_id : null,
        workspaceName: typeof record.workspaceName === 'string' ? record.workspaceName : typeof record.workspace_name === 'string' ? record.workspace_name : null,
        userId: typeof record.userId === 'string' ? record.userId : typeof record.user_id === 'string' ? record.user_id : null,
        messageId: typeof record.messageId === 'string' ? record.messageId : typeof record.providerMessageId === 'string' ? record.providerMessageId : null,
        metadata: parseMetadata(record.metadata as AdminLogRecord['metadata']),
    };
}

function normalizeAdminEmailLogRecord(payload: unknown): AdminEmailLogRecord {
    const record = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;

    const createdAtValue = record.createdAt ?? record.created_at;
    const attemptsValue = record.attempts ?? record.attemptCount ?? record.attempt_count;

    return {
        id: typeof record.id === 'string' ? record.id : '',
        recipientEmail: getEmailLogRecipient(record),
        subject: typeof record.subject === 'string' ? record.subject : null,
        provider: typeof record.provider === 'string' ? record.provider : typeof record.transport === 'string' ? record.transport : null,
        templateKey: typeof record.templateKey === 'string' ? record.templateKey : typeof record.template === 'string' ? record.template : null,
        status: typeof record.status === 'string' ? record.status : typeof record.state === 'string' ? record.state : null,
        messageId: typeof record.messageId === 'string' ? record.messageId : typeof record.message_id === 'string' ? record.message_id : null,
        workspaceId: typeof record.workspaceId === 'string' ? record.workspaceId : typeof record.workspace_id === 'string' ? record.workspace_id : null,
        workspaceName: typeof record.workspaceName === 'string' ? record.workspaceName : typeof record.workspace_name === 'string' ? record.workspace_name : null,
        error: typeof record.error === 'string' ? record.error : typeof record.errorMessage === 'string' ? record.errorMessage : null,
        attempts: typeof attemptsValue === 'number' ? attemptsValue : typeof attemptsValue === 'string' ? Number(attemptsValue) || null : null,
        createdAt: typeof createdAtValue === 'number' ? createdAtValue : typeof createdAtValue === 'string' ? Number(createdAtValue) || 0 : 0,
    };
}

export async function fetchAdminRuntime(workspaceId?: string | null, signal?: AbortSignal): Promise<AdminRuntimePayload> {
    return fetchJson<AdminRuntimePayload>(withWorkspaceQuery('/api/admin/runtime', workspaceId), { signal });
}

export async function fetchAdminSessions(signal?: AbortSignal): Promise<AdminSessionRecord[]> {
    const payload = await fetchJson<{ sessions?: AdminSessionRecord[]; data?: AdminSessionRecord[] }>('/api/admin/sessions', {
        signal,
    });
    return payload.sessions ?? payload.data ?? [];
}

export async function revokeAdminSession(sessionId: string): Promise<void> {
    await fetchJson<void>(`/api/admin/sessions/${sessionId}/revoke`, {
        method: 'POST',
    });
}

export async function fetchAdminLogs(workspaceId?: string | null, signal?: AbortSignal): Promise<AdminLogRecord[]> {
    const payload = await fetchJson<{ logs?: Array<AdminLogRecord & { userEmail?: string | null }>; data?: AdminLogRecord[] }>(withWorkspaceQuery('/api/admin/logs', workspaceId), {
        signal,
    });
    return (payload.logs ?? payload.data ?? []).map((log) => ({
        ...log,
        email: getLogEmail(log),
        metadata: parseMetadata(log.metadata),
    }));
}

export async function fetchAdminEmailLogs(signal?: AbortSignal): Promise<AdminEmailLogRecord[]> {
    const payload = await fetchJson<unknown>('/api/admin/email/logs', { signal });
    return normalizeAdminEmailLogList(payload);
}

export async function fetchAdminInbox(signal?: AbortSignal): Promise<AdminInboxRecord[]> {
    const payload = await fetchJson<unknown>('/api/admin/email/inbox', { signal });
    return normalizeAdminInboxList(payload);
}

export async function fetchAdminOverview(signal?: AbortSignal): Promise<AdminOverviewPayload> {
    const payload = await fetchJson<AdminOverviewPayload | AdminOverviewEnvelope>('/api/admin/system/overview', { signal });
    return normalizeOverviewPayload(payload);
}

export async function fetchAdminEmailTemplates(signal?: AbortSignal): Promise<AdminEmailTemplateRecord[]> {
    const payload = await fetchJson<unknown>('/api/admin/email/templates', { signal });
    return normalizeAdminEmailTemplateList(payload);
}

export async function fetchAdminEmailTemplate(templateKey: string, signal?: AbortSignal): Promise<AdminEmailTemplateRecord> {
    const payload = await fetchJson<unknown>(`/api/admin/email/templates/${templateKey}`, { signal });
    return extractAdminEmailTemplate(payload);
}

export async function fetchAdminMailOverview(signal?: AbortSignal): Promise<AdminMailOverviewPayload> {
    const payload = await fetchJson<unknown>('/api/admin/email/overview', { signal });
    const record = getNestedObject(payload, ['overview', 'data', 'result']);
    const counts = (record.counts as Record<string, number> | undefined) ?? (record.stats as Record<string, number> | undefined);
    return {
        counts,
        inbox: normalizeAdminInboxList(getCollection(record, ['inbox', 'messages', 'recentInbox', 'recent_messages', 'recentInboxMessages'])),
        threads: getCollection(record, ['threads', 'recentThreads']).map((item) => normalizeAdminMailThreadRecord(item)),
        deliveries: getCollection(record, ['deliveries', 'recentDeliveries']).map((item) => normalizeAdminMailDeliveryRecord(item)),
        domains: getCollection(record, ['domains', 'recentDomains']).map((item) => normalizeAdminMailDomainRecord(item)),
        addresses: getCollection(record, ['addresses', 'recentAddresses']).map((item) => normalizeAdminMailAddressRecord(item)),
        recentInbox: normalizeAdminInboxList(getCollection(record, ['recentInbox', 'inbox', 'messages'])),
        recentThreads: getCollection(record, ['recentThreads', 'threads']).map((item) => normalizeAdminMailThreadRecord(item)),
        recentDeliveries: getCollection(record, ['recentDeliveries', 'deliveries']).map((item) => normalizeAdminMailDeliveryRecord(item)),
        recentDomains: getCollection(record, ['recentDomains', 'domains']).map((item) => normalizeAdminMailDomainRecord(item)),
        recentAddresses: getCollection(record, ['recentAddresses', 'addresses']).map((item) => normalizeAdminMailAddressRecord(item)),
    };
}

export async function fetchAdminInboxMessage(id: string, signal?: AbortSignal): Promise<AdminMailMessageRecord> {
    const payload = await fetchJson<unknown>(`/api/admin/email/inbox/${id}`, { signal });
    return normalizeAdminMailMessageRecord(getNestedObject(payload, ['message', 'inbox', 'data', 'record']));
}

export async function fetchAdminEmailThreads(signal?: AbortSignal): Promise<AdminMailThreadRecord[]> {
    const payload = await fetchJson<unknown>('/api/admin/email/threads', { signal });
    return getCollection(payload, ['threads', 'data', 'items', 'records']).map((item) => normalizeAdminMailThreadRecord(item));
}

export async function fetchAdminEmailThread(id: string, signal?: AbortSignal): Promise<AdminMailThreadRecord> {
    const payload = await fetchJson<unknown>(`/api/admin/email/threads/${id}`, { signal });
    return normalizeAdminMailThreadRecord(getNestedObject(payload, ['thread', 'data', 'record']));
}

export async function fetchAdminEmailDeliveries(signal?: AbortSignal): Promise<AdminMailDeliveryRecord[]> {
    const payload = await fetchJson<unknown>('/api/admin/email/deliveries', { signal });
    return getCollection(payload, ['deliveries', 'data', 'items', 'records']).map((item) => normalizeAdminMailDeliveryRecord(item));
}

export async function fetchAdminEmailDelivery(id: string, signal?: AbortSignal): Promise<AdminMailDeliveryRecord> {
    const payload = await fetchJson<unknown>(`/api/admin/email/deliveries/${id}`, { signal });
    return normalizeAdminMailDeliveryRecord(getNestedObject(payload, ['delivery', 'data', 'record']));
}

export async function fetchAdminMailDomains(signal?: AbortSignal): Promise<AdminMailDomainRecord[]> {
    const payload = await fetchJson<unknown>('/api/admin/email/domains', { signal });
    return getCollection(payload, ['domains', 'data', 'items', 'records']).map((item) => normalizeAdminMailDomainRecord(item));
}

export async function createAdminMailDomain(input: Partial<AdminMailDomainRecord>): Promise<AdminMailDomainRecord> {
    const payload = await fetchJson<unknown>('/api/admin/email/domains', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(input),
    });
    return normalizeAdminMailDomainRecord(getNestedObject(payload, ['domain', 'data', 'record']));
}

export async function updateAdminMailDomain(id: string, input: Partial<AdminMailDomainRecord>): Promise<AdminMailDomainRecord> {
    const payload = await fetchJson<unknown>(`/api/admin/email/domains/${id}`, {
        method: 'PUT',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(input),
    });
    return normalizeAdminMailDomainRecord(getNestedObject(payload, ['domain', 'data', 'record']));
}

export async function fetchAdminMailAddresses(signal?: AbortSignal): Promise<AdminMailAddressRecord[]> {
    const payload = await fetchJson<unknown>('/api/admin/email/addresses', { signal });
    return getCollection(payload, ['addresses', 'data', 'items', 'records']).map((item) => normalizeAdminMailAddressRecord(item));
}

export async function createAdminMailAddress(input: Partial<AdminMailAddressRecord>): Promise<AdminMailAddressRecord> {
    const payload = await fetchJson<unknown>('/api/admin/email/addresses', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(input),
    });
    return normalizeAdminMailAddressRecord(getNestedObject(payload, ['address', 'data', 'record']));
}

export async function updateAdminMailAddress(id: string, input: Partial<AdminMailAddressRecord>): Promise<AdminMailAddressRecord> {
    const payload = await fetchJson<unknown>(`/api/admin/email/addresses/${id}`, {
        method: 'PUT',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(input),
    });
    return normalizeAdminMailAddressRecord(getNestedObject(payload, ['address', 'data', 'record']));
}

export async function previewAdminEmailTemplate(
    templateKey: string,
    draft: AdminEmailTemplatePreviewDraft,
    signal?: AbortSignal,
): Promise<AdminEmailTemplatePreviewResult> {
    const payload = await fetchJson<unknown>(`/api/admin/email/templates/${templateKey}/preview`, {
        method: 'POST',
        signal,
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            variables: draft.sampleVariables ?? {},
            template: {
                name: draft.name,
                description: draft.description,
                subjectTemplate: draft.subjectTemplate,
                htmlTemplate: draft.htmlTemplate,
                textTemplate: draft.textTemplate,
                variables: draft.variables,
                enabled: draft.enabled,
            },
        }),
    });
    return normalizeAdminEmailTemplatePreview(payload);
}

export async function saveAdminEmailTemplate(templateKey: string, draft: AdminEmailTemplateDraft): Promise<void> {
    await fetchJson<void>(`/api/admin/email/templates/${templateKey}`, {
        method: 'PUT',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(draft),
    });
}

export async function resetAdminEmailTemplate(templateKey: string): Promise<void> {
    await fetchJson<void>(`/api/admin/email/templates/${templateKey}/reset`, {
        method: 'POST',
    });
}

export async function createTeamWorkspace(input: CreateWorkspaceInput): Promise<AdminWorkspace> {
    const payload = await fetchJson<CreateWorkspaceResponse>('/api/workspaces', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            name: input.name,
            slug: input.slug,
            type: 'team',
        }),
    });

    if ('workspace' in payload && payload.workspace) {
        return payload.workspace;
    }

    return {
        id: payload.id ?? '',
        name: payload.name ?? input.name,
        slug: payload.slug ?? input.slug ?? '',
        type: 'team',
        role: 'owner',
        tier: 'free',
    };
}

export function formatAdminDate(epochSeconds?: number | null): string {
    if (epochSeconds == null) return 'Unknown';
    return new Date(epochSeconds * 1000).toLocaleString();
}

export function formatAdminDateOnly(epochSeconds?: number | null): string {
    if (epochSeconds == null) return 'Unknown';
    return new Date(epochSeconds * 1000).toLocaleDateString();
}

export function normalizeRuntimeWorkspaces(payload: AdminRuntimePayload): AdminWorkspace[] {
    return payload.workspaces?.length ? payload.workspaces : payload.sidebarWorkspaces ?? [];
}
