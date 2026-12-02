import type { Database } from '../db/client';
import { webhooks, webhookLogs } from '../db/schema';
import { eq, and } from 'drizzle-orm';
import { generateId, decrypt } from './crypto';

export type WebhookEvent =
    | 'user.created'
    | 'user.updated'
    | 'user.deleted'
    | 'user.login'
    | 'user.logout'
    | 'password.changed'
    | 'session.created'
    | 'session.deleted';

interface WebhookPayload {
    event: WebhookEvent;
    timestamp: number;
    data: Record<string, unknown>;
}

/**
 * Webhook Service - triggers webhooks for auth events
 */
export class WebhookService {
    constructor(private db: Database, private encryptionKey?: string) { }

    /**
     * Trigger webhooks for an event
     */
    async trigger(
        tenantId: string,
        event: WebhookEvent,
        data: Record<string, unknown>
    ): Promise<void> {
        // Find all enabled webhooks that subscribe to this event
        const hooks = await this.db
            .select()
            .from(webhooks)
            .where(
                and(
                    eq(webhooks.tenantId, tenantId),
                    eq(webhooks.enabled, 1)
                )
            );

        // Filter hooks that subscribe to this event
        // N5: Backward-compatible parsing — support both JSON array and legacy CSV
        const relevantHooks = hooks.filter((hook) => {
            let events: string[];
            try {
                events = JSON.parse(hook.events) as string[];
            } catch {
                events = hook.events.split(',').map(e => e.trim());
            }
            return events.includes(event) || events.includes('*');
        });

        // Trigger each webhook in parallel
        await Promise.allSettled(
            relevantHooks.map((hook) => this.sendWebhook(hook, event, data))
        );
    }

    /**
     * Send a webhook request with retry (exponential backoff)
     */
    private async sendWebhook(
        hook: typeof webhooks.$inferSelect,
        event: WebhookEvent,
        data: Record<string, unknown>
    ): Promise<void> {
        const payload: WebhookPayload = {
            event,
            timestamp: Math.floor(Date.now() / 1000),
            data,
        };

        const payloadStr = JSON.stringify(payload);

        // B3: Decrypt the stored secret to use as HMAC key
        // secretHash column now stores the encrypted raw secret
        let signingKey = hook.secretHash;
        if (this.encryptionKey) {
            try {
                signingKey = await decrypt(hook.secretHash, this.encryptionKey);
            } catch {
                // Fallback: if decryption fails (legacy data), use stored value as-is
                signingKey = hook.secretHash;
            }
        }
        const signature = await this.sign(payloadStr, signingKey);
        const logId = generateId();
        const now = Math.floor(Date.now() / 1000);

        // Retry config: 3 attempts with exponential backoff (1s, 5s, 30s)
        const MAX_RETRIES = 3;
        const BACKOFF_MS = [1000, 5000, 30000];

        let statusCode: number | null = null;
        let responseBody: string | null = null;
        let success = false;
        let attempts = 0;
        const previousFailureCount = hook.failureCount ?? 0;

        for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
            attempts = attempt + 1;

            try {
                const response = await fetch(hook.url, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'X-Webhook-Signature': signature,
                        'X-Webhook-Event': event,
                        'X-Webhook-Timestamp': payload.timestamp.toString(),
                        'X-Webhook-Attempt': attempts.toString(),
                    },
                    body: payloadStr,
                });

                statusCode = response.status;
                responseBody = await response.text().catch(() => null);
                success = response.ok;

                if (success) break; // Success — stop retrying

                // 4xx errors (except 429) — don't retry, client error
                if (statusCode >= 400 && statusCode < 500 && statusCode !== 429) break;

            } catch (error) {
                responseBody = error instanceof Error ? error.message : 'Unknown error';
            }

            // Wait before next retry (skip wait on last attempt)
            if (attempt < MAX_RETRIES - 1) {
                await new Promise(resolve => setTimeout(resolve, BACKOFF_MS[attempt]));
            }
        }

        // Update webhook state
        const nextFailureCount = success ? 0 : previousFailureCount + 1;
        await this.db
            .update(webhooks)
            .set({
                lastTriggeredAt: now,
                failureCount: nextFailureCount,
                updatedAt: now,
            })
            .where(eq(webhooks.id, hook.id));

        // Log the webhook attempt
        await this.db.insert(webhookLogs).values({
            id: logId,
            webhookId: hook.id,
            event,
            payload: payloadStr,
            statusCode,
            responseBody,
            success: success ? 1 : 0,
            attempts,
            createdAt: now,
        });

        // Disable webhook after too many consecutive failures
        if (!success && nextFailureCount >= 10) {
            await this.db
                .update(webhooks)
                .set({ enabled: 0, updatedAt: now })
                .where(eq(webhooks.id, hook.id));
        }
    }

    /**
     * Sign payload with HMAC-SHA256
     */
    private async sign(payload: string, secret: string): Promise<string> {
        const encoder = new TextEncoder();
        const key = await crypto.subtle.importKey(
            'raw',
            encoder.encode(secret),
            { name: 'HMAC', hash: 'SHA-256' },
            false,
            ['sign']
        );

        const signature = await crypto.subtle.sign(
            'HMAC',
            key,
            encoder.encode(payload)
        );

        return Array.from(new Uint8Array(signature))
            .map((b) => b.toString(16).padStart(2, '0'))
            .join('');
    }

    /**
     * Verify webhook signature (for clients to use)
     */
    static async verify(
        payload: string,
        signature: string,
        secret: string
    ): Promise<boolean> {
        const encoder = new TextEncoder();
        const key = await crypto.subtle.importKey(
            'raw',
            encoder.encode(secret),
            { name: 'HMAC', hash: 'SHA-256' },
            false,
            ['sign']
        );

        const expectedSig = await crypto.subtle.sign(
            'HMAC',
            key,
            encoder.encode(payload)
        );

        const expectedHex = Array.from(new Uint8Array(expectedSig))
            .map((b) => b.toString(16).padStart(2, '0'))
            .join('');

        const { timingSafeEqual } = await import('../utils/security');
        return timingSafeEqual(signature, expectedHex);
    }
}
