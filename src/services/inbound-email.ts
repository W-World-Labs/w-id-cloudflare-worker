import { eq } from 'drizzle-orm';
import type { Database } from '../db/client';
import { inboundEmails } from '../db/schema';
import { generateId } from './crypto';

export type InboundEmailStatus = 'received' | 'parsed' | 'forwarded' | 'rejected';

export interface InboundEmailHeaders {
    [name: string]: string;
}

export interface InboundEmailRecordInput {
    tenantId: string;
    routeAddress: string;
    senderEmail: string;
    subject: string;
    messageId?: string | null;
    rawSize: number;
    headers?: InboundEmailHeaders | null;
    rawStorageKey?: string | null;
    textBody?: string | null;
    htmlBody?: string | null;
    status?: InboundEmailStatus;
    rejectionReason?: string | null;
    forwardedTo?: string | null;
    createdAt?: number;
    processedAt?: number | null;
}

export interface InboundEmailUpdateInput {
    status?: InboundEmailStatus;
    rejectionReason?: string | null;
    forwardedTo?: string | null;
    textBody?: string | null;
    htmlBody?: string | null;
    processedAt?: number | null;
    rawStorageKey?: string | null;
}

export class InboundEmailService {
    constructor(private db: Database) {}

    async record(entry: InboundEmailRecordInput): Promise<string> {
        const createdAt = entry.createdAt ?? Math.floor(Date.now() / 1000);
        const id = generateId();

        await this.db.insert(inboundEmails).values({
            id,
            tenantId: entry.tenantId,
            routeAddress: entry.routeAddress,
            senderEmail: entry.senderEmail,
            subject: entry.subject,
            messageId: entry.messageId ?? null,
            rawSize: entry.rawSize,
            headersJson: JSON.stringify(entry.headers ?? {}),
            rawStorageKey: entry.rawStorageKey ?? null,
            textBody: entry.textBody ?? null,
            htmlBody: entry.htmlBody ?? null,
            status: entry.status ?? 'received',
            rejectionReason: entry.rejectionReason ?? null,
            forwardedTo: entry.forwardedTo ?? null,
            createdAt,
            processedAt: entry.processedAt ?? null,
        });

        return id;
    }

    async markProcessed(id: string, update: InboundEmailUpdateInput): Promise<void> {
        await this.db
            .update(inboundEmails)
            .set({
                ...(update.status !== undefined ? { status: update.status } : {}),
                ...(update.rejectionReason !== undefined ? { rejectionReason: update.rejectionReason } : {}),
                ...(update.forwardedTo !== undefined ? { forwardedTo: update.forwardedTo } : {}),
                ...(update.textBody !== undefined ? { textBody: update.textBody } : {}),
                ...(update.htmlBody !== undefined ? { htmlBody: update.htmlBody } : {}),
                ...(update.processedAt !== undefined ? { processedAt: update.processedAt } : {}),
                ...(update.rawStorageKey !== undefined ? { rawStorageKey: update.rawStorageKey } : {}),
            })
            .where(eq(inboundEmails.id, id));
    }
}
