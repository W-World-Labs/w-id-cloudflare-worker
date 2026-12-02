import { beforeEach, describe, expect, it, vi } from 'vitest';
import { auditLogs } from '../src/db/schema';

const createDbMock = vi.fn();
const generateIdMock = vi.fn();

vi.mock('../src/db/client', () => ({
    createDb: createDbMock,
}));

vi.mock('../src/services/crypto', () => ({
    generateId: generateIdMock,
}));

function makeDb() {
    const valuesMock = vi.fn(async () => undefined);
    const insertMock = vi.fn(() => ({
        values: valuesMock,
    }));

    return {
        insert: insertMock,
        _valuesMock: valuesMock,
        _insertMock: insertMock,
    } as any;
}

describe('AuditService extra coverage', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2024-05-01T12:34:56.789Z'));
        generateIdMock.mockReturnValue('audit_123');
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('inserts the full payload shape with serialized metadata and epoch seconds', async () => {
        const db = makeDb();
        createDbMock.mockReturnValue(db);
        const { AuditService } = await import('../src/services/audit');
        const service = new AuditService({} as any);

        await service.log({
            userId: 'user_1',
            workspaceId: 'ws_1',
            action: 'oauth_login',
            ipAddress: '203.0.113.9',
            userAgent: 'Mozilla/5.0',
            metadata: { provider: 'orcid', nested: { refresh: true } },
        });

        expect(createDbMock).toHaveBeenCalledWith({});
        expect(db._insertMock).toHaveBeenCalledWith(auditLogs);
        expect(db._valuesMock).toHaveBeenCalledWith({
            id: 'audit_123',
            tenantId: 'default',
            workspaceId: 'ws_1',
            userId: 'user_1',
            action: 'oauth_login',
            ipAddress: '203.0.113.9',
            userAgent: 'Mozilla/5.0',
            metadata: JSON.stringify({ provider: 'orcid', nested: { refresh: true } }),
            createdAt: Math.floor(new Date('2024-05-01T12:34:56.789Z').getTime() / 1000),
        });
    });

    it('stores null metadata when no metadata is provided', async () => {
        const db = makeDb();
        createDbMock.mockReturnValue(db);
        const { AuditService } = await import('../src/services/audit');
        const service = new AuditService({} as any);

        await service.log({
            action: 'login',
        });

        expect(db._valuesMock).toHaveBeenCalledWith(expect.objectContaining({
            metadata: null,
            createdAt: Math.floor(new Date('2024-05-01T12:34:56.789Z').getTime() / 1000),
        }));
    });
});
