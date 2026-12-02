import { and, eq } from 'drizzle-orm';
import type { Database } from '../db/client';
import { mailMessages, mailThreads } from '../db/schema';
import { generateId } from './crypto';

export type MailDirection = 'inbound' | 'outbound';

export interface MailThreadMessageInput {
    workspaceId: string;
    direction: MailDirection;
    messageId: string;
    inReplyTo?: string | null;
    references?: string[] | null;
    fromEmail: string;
    toEmail: string;
    subject: string;
    textBody?: string | null;
    htmlBody?: string | null;
    headersJson?: Record<string, unknown> | null;
    rawStorageKey?: string | null;
    status?: string;
    createdAt?: number;
}

interface MailThreadRow {
    id: string;
    messageCount: number | null;
    subjectNormalized?: string | null;
}

function toJson(value: unknown): string {
    return JSON.stringify(value ?? (Array.isArray(value) ? [] : {}));
}

function stripPrefix(subject: string): string {
    return subject.replace(/^(?:(?:re|fw|fwd)\s*:\s*)+/i, '').trim();
}

export class MailThreadService {
    constructor(private db: Database) {}

    normalizeSubject(subject: string): string {
        let normalized = subject.trim().replace(/\s+/g, ' ');
        let previous = '';

        while (normalized !== previous) {
            previous = normalized;
            normalized = stripPrefix(normalized).replace(/\s+/g, ' ');
        }

        return normalized;
    }

    async recordMessage(input: MailThreadMessageInput): Promise<{ threadId: string; id: string }> {
        const createdAt = input.createdAt ?? Math.floor(Date.now() / 1000);
        const subjectNormalized = this.normalizeSubject(input.subject);
        const parentThreadId = await this.findThreadFromRelatedMessages(input.workspaceId, input.inReplyTo, input.references);
        const threadRow = parentThreadId
            ? await this.findThreadById(parentThreadId)
            : await this.findThreadBySubject(input.workspaceId, subjectNormalized);

        const threadId = threadRow?.id ?? generateId();
        const messageCount = (threadRow?.messageCount ?? 0) + 1;

        if (!threadRow) {
            await this.db.insert(mailThreads).values({
                id: threadId,
                workspaceId: input.workspaceId,
                subjectNormalized,
                lastMessageAt: createdAt,
                messageCount,
                createdAt,
                updatedAt: createdAt,
            });
        }

        const id = generateId();
        await this.db.insert(mailMessages).values({
            id,
            threadId,
            workspaceId: input.workspaceId,
            direction: input.direction,
            messageId: input.messageId,
            inReplyTo: input.inReplyTo ?? null,
            referencesJson: toJson(input.references ?? []),
            fromEmail: input.fromEmail,
            toEmail: input.toEmail,
            subject: input.subject,
            textBody: input.textBody ?? null,
            htmlBody: input.htmlBody ?? null,
            headersJson: toJson(input.headersJson ?? {}),
            rawStorageKey: input.rawStorageKey ?? null,
            status: input.status ?? (input.direction === 'outbound' ? 'queued' : 'received'),
            createdAt,
        });

        await this.db
            .update(mailThreads)
            .set({
                lastMessageAt: createdAt,
                messageCount,
                updatedAt: createdAt,
            })
            .where(eq(mailThreads.id, threadId));

        return { threadId, id };
    }

    private async findThreadFromRelatedMessages(
        workspaceId: string,
        inReplyTo?: string | null,
        references?: string[] | null,
    ): Promise<string | null> {
        const candidates = [
            ...(inReplyTo ? [inReplyTo] : []),
            ...(references ?? []),
        ];

        for (const candidate of candidates) {
            const rows = await this.db
                .select()
                .from(mailMessages)
                .where(and(eq(mailMessages.workspaceId, workspaceId), eq(mailMessages.messageId, candidate)))
                .limit(1);

            const row = rows[0] as { threadId?: string } | undefined;
            if (row?.threadId) {
                return row.threadId;
            }
        }

        return null;
    }

    private async findThreadById(threadId: string): Promise<MailThreadRow | null> {
        const rows = await this.db
            .select()
            .from(mailThreads)
            .where(eq(mailThreads.id, threadId))
            .limit(1);

        return (rows[0] as MailThreadRow | undefined) ?? null;
    }

    private async findThreadBySubject(workspaceId: string, subjectNormalized: string): Promise<MailThreadRow | null> {
        const rows = await this.db
            .select()
            .from(mailThreads)
            .where(and(eq(mailThreads.workspaceId, workspaceId), eq(mailThreads.subjectNormalized, subjectNormalized)))
            .limit(1);

        return (rows[0] as MailThreadRow | undefined) ?? null;
    }
}
