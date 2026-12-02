import { beforeEach, describe, expect, it, vi } from 'vitest';

const generateIdMock = vi.hoisted(() => vi.fn(() => 'mail_delivery_job_123'));

vi.mock('../src/services/crypto', () => ({
    generateId: generateIdMock,
}));

function createMockDb() {
    const insertValuesMock = vi.fn().mockResolvedValue(undefined);
    const updateSetMock = vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
    });

    return {
        insert: vi.fn(() => ({
            values: insertValuesMock,
        })),
        update: vi.fn(() => ({
            set: updateSetMock,
        })),
        _insertValues: insertValuesMock,
        _updateSet: updateSetMock,
    } as any;
}

describe('MailDeliveryJobService', () => {
    const now = 1_700_000_000;
    const nowSpy = vi.spyOn(Date, 'now');

    beforeEach(() => {
        vi.clearAllMocks();
        nowSpy.mockReturnValue(now * 1000);
    });

    it('enqueues a delivery job in the queued state', async () => {
        const { MailDeliveryJobService } = await import('../src/services/mail-delivery-job');
        const db = createMockDb();
        const service = new MailDeliveryJobService(db);

        const id = await service.enqueue({
            workspaceId: 'ws_1',
            addressId: 'mail_address_1',
            templateKey: 'workspace.invitation',
            payloadJson: { workspaceName: 'Docs' },
            providerType: 'cloudflare',
            idempotencyKey: 'invite-123',
            nextAttemptAt: now + 60,
        });

        expect(id).toBe('mail_delivery_job_123');
        expect(db._insertValues).toHaveBeenCalledWith({
            id: 'mail_delivery_job_123',
            workspaceId: 'ws_1',
            addressId: 'mail_address_1',
            templateKey: 'workspace.invitation',
            payloadJson: JSON.stringify({ workspaceName: 'Docs' }),
            providerType: 'cloudflare',
            status: 'queued',
            attempts: 0,
            nextAttemptAt: now + 60,
            lockedAt: null,
            sentAt: null,
            failureReason: null,
            providerMessageId: null,
            idempotencyKey: 'invite-123',
            createdAt: now,
            updatedAt: now,
        });
    });

    it('marks a delivery job as processing, sent, and failed', async () => {
        const { MailDeliveryJobService } = await import('../src/services/mail-delivery-job');
        const db = createMockDb();
        const service = new MailDeliveryJobService(db);

        await service.markProcessing('job_1');
        await service.markSent('job_1', 'provider-msg-1');
        await service.markFailed('job_1', 'smtp timeout', now + 120);

        expect(db.update).toHaveBeenCalledTimes(3);
        expect(db._updateSet).toHaveBeenNthCalledWith(1, {
            status: 'processing',
            attempts: 1,
            lockedAt: now,
            updatedAt: now,
        });
        expect(db._updateSet).toHaveBeenNthCalledWith(2, {
            status: 'sent',
            providerMessageId: 'provider-msg-1',
            sentAt: now,
            updatedAt: now,
        });
        expect(db._updateSet).toHaveBeenNthCalledWith(3, {
            status: 'failed',
            failureReason: 'smtp timeout',
            nextAttemptAt: now + 120,
            updatedAt: now,
        });
    });
});
