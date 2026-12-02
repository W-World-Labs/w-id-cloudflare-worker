import type { Database } from '../db/client';
import { emailLogs } from '../db/schema';
import { generateId } from './crypto';

export type EmailLogStatus = 'sent' | 'failed_provider' | 'failed_preflight';

export interface EmailLogEntry {
    tenantId: string;
    workspaceId?: string | null;
    userId?: string | null;
    recipientEmail: string;
    senderEmail?: string | null;
    subject: string;
    providerType?: string | null;
    templateKey?: string | null;
    source: string;
    status: EmailLogStatus;
    success: boolean;
    statusCode?: number | null;
    providerMessageId?: string | null;
    errorMessage?: string | null;
    responseBody?: string | null;
    attempts?: number | null;
    metadata?: Record<string, unknown> | null;
    createdAt?: number;
    completedAt?: number | null;
}

export class EmailLogService {
    constructor(private db: Database) {}

    async record(entry: EmailLogEntry): Promise<void> {
        const createdAt = entry.createdAt ?? Math.floor(Date.now() / 1000);
        await this.db.insert(emailLogs).values({
            id: generateId(),
            tenantId: entry.tenantId,
            workspaceId: entry.workspaceId ?? null,
            userId: entry.userId ?? null,
            recipientEmail: entry.recipientEmail,
            senderEmail: entry.senderEmail ?? null,
            subject: entry.subject,
            providerType: entry.providerType ?? null,
            templateKey: entry.templateKey ?? null,
            source: entry.source,
            status: entry.status,
            success: entry.success ? 1 : 0,
            statusCode: entry.statusCode ?? null,
            providerMessageId: entry.providerMessageId ?? null,
            errorMessage: entry.errorMessage ?? null,
            responseBody: entry.responseBody ?? null,
            attempts: entry.attempts ?? 1,
            metadata: entry.metadata ? JSON.stringify(entry.metadata) : null,
            createdAt,
            completedAt: entry.completedAt ?? createdAt,
        });
    }
}
