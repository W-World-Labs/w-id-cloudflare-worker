import { eq } from 'drizzle-orm';
import type { Database } from '../db/client';
import { mailDeliveryJobs } from '../db/schema';
import { generateId } from './crypto';

export interface MailDeliveryJobInput {
    workspaceId: string;
    addressId: string;
    templateKey: string;
    payloadJson: Record<string, unknown>;
    providerType: string;
    idempotencyKey: string;
    nextAttemptAt?: number | null;
    lockedAt?: number | null;
    sentAt?: number | null;
    failureReason?: string | null;
    providerMessageId?: string | null;
    status?: string;
    attempts?: number;
    createdAt?: number;
    updatedAt?: number;
}

export class MailDeliveryJobService {
    constructor(private db: Database) {}

    async enqueue(input: MailDeliveryJobInput): Promise<string> {
        const now = Math.floor(Date.now() / 1000);
        const id = generateId();

        await this.db.insert(mailDeliveryJobs).values({
            id,
            workspaceId: input.workspaceId,
            addressId: input.addressId,
            templateKey: input.templateKey,
            payloadJson: JSON.stringify(input.payloadJson ?? {}),
            providerType: input.providerType,
            status: input.status ?? 'queued',
            attempts: input.attempts ?? 0,
            nextAttemptAt: input.nextAttemptAt ?? null,
            lockedAt: input.lockedAt ?? null,
            sentAt: input.sentAt ?? null,
            failureReason: input.failureReason ?? null,
            providerMessageId: input.providerMessageId ?? null,
            idempotencyKey: input.idempotencyKey,
            createdAt: input.createdAt ?? now,
            updatedAt: input.updatedAt ?? now,
        });

        return id;
    }

    async markProcessing(id: string): Promise<void> {
        const now = Math.floor(Date.now() / 1000);
        await this.db
            .update(mailDeliveryJobs)
            .set({
                status: 'processing',
                attempts: 1,
                lockedAt: now,
                updatedAt: now,
            })
            .where(eq(mailDeliveryJobs.id, id));
    }

    async markSent(id: string, providerMessageId: string): Promise<void> {
        const now = Math.floor(Date.now() / 1000);
        await this.db
            .update(mailDeliveryJobs)
            .set({
                status: 'sent',
                providerMessageId,
                sentAt: now,
                updatedAt: now,
            })
            .where(eq(mailDeliveryJobs.id, id));
    }

    async markFailed(id: string, failureReason: string, nextAttemptAt?: number | null): Promise<void> {
        const now = Math.floor(Date.now() / 1000);
        await this.db
            .update(mailDeliveryJobs)
            .set({
                status: 'failed',
                failureReason,
                nextAttemptAt: nextAttemptAt ?? null,
                updatedAt: now,
            })
            .where(eq(mailDeliveryJobs.id, id));
    }
}
