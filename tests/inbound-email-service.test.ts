import { beforeEach, describe, expect, it, vi } from 'vitest';

const generateIdMock = vi.hoisted(() => vi.fn(() => 'inbound_email_123'));

vi.mock('../src/services/crypto', () => ({
    generateId: generateIdMock,
}));

import { InboundEmailService } from '../src/services/inbound-email';

function createDbMock() {
    const insertValues = vi.fn();
    const updateSet = vi.fn();
    const updateWhere = vi.fn();
    const updateBuilder = {
        where: updateWhere,
    };

    return {
        insert: vi.fn(() => ({
            values: insertValues,
        })),
        update: vi.fn(() => ({
            set: updateSet.mockReturnValue(updateBuilder),
        })),
        _insertValues: insertValues,
        _updateSet: updateSet,
        _updateWhere: updateWhere,
    } as any;
}

describe('InboundEmailService', () => {
    const now = 1_700_000_000;
    const nowSpy = vi.spyOn(Date, 'now');

    beforeEach(() => {
        vi.clearAllMocks();
        generateIdMock.mockClear();
        nowSpy.mockReturnValue(now * 1000);
    });

    it('persists a normalized inbound email record', async () => {
        const db = createDbMock();
        const service = new InboundEmailService(db);

        await service.record({
            tenantId: 'tenant_1',
            routeAddress: 'inbound@example.com',
            senderEmail: 'sender@example.net',
            subject: 'Hello there',
            messageId: '<message-123@example.net>',
            rawSize: 2048,
            headers: {
                'from': 'Sender <sender@example.net>',
                'to': 'inbound@example.com',
                'message-id': '<message-123@example.net>',
            },
            rawStorageKey: 'r2/inbound/message-123.eml',
            textBody: 'Plain text body',
            htmlBody: '<p>Plain text body</p>',
            status: 'received',
            createdAt: 1_700_000_111,
        });

        expect(generateIdMock).toHaveBeenCalledTimes(1);
        expect(db.insert).toHaveBeenCalledTimes(1);
        expect(db._insertValues).toHaveBeenCalledWith({
            id: 'inbound_email_123',
            tenantId: 'tenant_1',
            routeAddress: 'inbound@example.com',
            senderEmail: 'sender@example.net',
            subject: 'Hello there',
            messageId: '<message-123@example.net>',
            rawSize: 2048,
            headersJson: JSON.stringify({
                from: 'Sender <sender@example.net>',
                to: 'inbound@example.com',
                'message-id': '<message-123@example.net>',
            }),
            rawStorageKey: 'r2/inbound/message-123.eml',
            textBody: 'Plain text body',
            htmlBody: '<p>Plain text body</p>',
            status: 'received',
            rejectionReason: null,
            forwardedTo: null,
            createdAt: 1_700_000_111,
            processedAt: null,
        });
    });

    it('updates the processing outcome for an existing inbound email', async () => {
        const db = createDbMock();
        const service = new InboundEmailService(db);

        await service.markProcessed('inbound_email_123', {
            status: 'forwarded',
            forwardedTo: 'helpdesk@example.com',
            processedAt: 1_700_000_222,
        });

        expect(db.update).toHaveBeenCalledTimes(1);
        expect(db._updateSet).toHaveBeenCalledWith({
            status: 'forwarded',
            forwardedTo: 'helpdesk@example.com',
            processedAt: 1_700_000_222,
        });
    });
});
