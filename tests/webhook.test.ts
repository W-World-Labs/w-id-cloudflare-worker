import { describe, it, expect, vi } from 'vitest';
import { WebhookService } from '../src/services/webhook';
import type { WebhookEvent } from '../src/services/webhook';

describe('WebhookService', () => {
    describe('WebhookService.verify (static)', () => {
        it('should verify a valid signature', async () => {
            const payload = JSON.stringify({ event: 'user.created', data: { id: '123' } });
            const secret = 'test-webhook-secret';

            // First sign, then verify (using the same HMAC-SHA256 algorithm)
            const encoder = new TextEncoder();
            const key = await crypto.subtle.importKey(
                'raw',
                encoder.encode(secret),
                { name: 'HMAC', hash: 'SHA-256' },
                false,
                ['sign']
            );
            const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(payload));
            const sigHex = Array.from(new Uint8Array(sig))
                .map(b => b.toString(16).padStart(2, '0'))
                .join('');

            const isValid = await WebhookService.verify(payload, sigHex, secret);
            expect(isValid).toBe(true);
        });

        it('should reject invalid signature', async () => {
            const payload = 'test-payload';
            const secret = 'test-secret';
            const isValid = await WebhookService.verify(payload, 'bad-signature', secret);
            expect(isValid).toBe(false);
        });

        it('should reject payload with wrong secret', async () => {
            const payload = 'webhook-payload';
            const correctSecret = 'correct-secret';
            const wrongSecret = 'wrong-secret';

            // Sign with correct secret
            const encoder = new TextEncoder();
            const key = await crypto.subtle.importKey(
                'raw',
                encoder.encode(correctSecret),
                { name: 'HMAC', hash: 'SHA-256' },
                false,
                ['sign']
            );
            const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(payload));
            const sigHex = Array.from(new Uint8Array(sig))
                .map(b => b.toString(16).padStart(2, '0'))
                .join('');

            // Verify with wrong secret
            const isValid = await WebhookService.verify(payload, sigHex, wrongSecret);
            expect(isValid).toBe(false);
        });

        it('should produce consistent signatures for same input', async () => {
            const payload = 'same-payload';
            const secret = 'same-secret';

            // Compute signature twice
            const encoder = new TextEncoder();
            const key = await crypto.subtle.importKey(
                'raw',
                encoder.encode(secret),
                { name: 'HMAC', hash: 'SHA-256' },
                false,
                ['sign']
            );
            const sig1 = await crypto.subtle.sign('HMAC', key, encoder.encode(payload));
            const hex1 = Array.from(new Uint8Array(sig1)).map(b => b.toString(16).padStart(2, '0')).join('');

            const sig2 = await crypto.subtle.sign('HMAC', key, encoder.encode(payload));
            const hex2 = Array.from(new Uint8Array(sig2)).map(b => b.toString(16).padStart(2, '0')).join('');

            expect(hex1).toBe(hex2);
            expect(await WebhookService.verify(payload, hex1, secret)).toBe(true);
        });
    });

    describe('WebhookEvent types', () => {
        it('should allow valid event types', () => {
            const events: WebhookEvent[] = [
                'user.created',
                'user.updated',
                'user.deleted',
                'session.created',
                'session.deleted',
            ];
            expect(events).toHaveLength(5);
        });
    });

    describe('WebhookService constructor', () => {
        it('should accept a database instance', () => {
            // Mock minimal DB
            const mockDb = {} as any;
            const service = new WebhookService(mockDb);
            expect(service).toBeDefined();
        });
    });
});
