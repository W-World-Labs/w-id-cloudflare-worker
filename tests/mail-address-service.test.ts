import { beforeEach, describe, expect, it, vi } from 'vitest';

const generateIdMock = vi.hoisted(() => vi.fn(() => 'mail_address_123'));
const eqMock = vi.hoisted(() => vi.fn((left: unknown, right: unknown) => ({ left, right })));
const andMock = vi.hoisted(() => vi.fn((...parts: unknown[]) => ({ parts })));

vi.mock('../src/services/crypto', () => ({
    generateId: generateIdMock,
}));

vi.mock('drizzle-orm', () => ({
    eq: eqMock,
    and: andMock,
}));

function makeSelectChain(rows: unknown[]) {
    const resolved = Promise.resolve(rows);
    const chain: any = {
        from: vi.fn(() => chain),
        where: vi.fn(() => chain),
        limit: vi.fn(async () => rows),
        then: resolved.then.bind(resolved),
        catch: resolved.catch.bind(resolved),
        finally: resolved.finally.bind(resolved),
    };

    return chain;
}

function createMockDb(selectRows: unknown[][] = [[]]) {
    const insertValuesMock = vi.fn().mockResolvedValue(undefined);
    const updateSetMock = vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
    });

    return {
        select: vi.fn(() => makeSelectChain(selectRows.shift() ?? [])),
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

describe('MailAddressService', () => {
    const now = 1_700_000_000;
    const nowSpy = vi.spyOn(Date, 'now');

    beforeEach(() => {
        vi.clearAllMocks();
        nowSpy.mockReturnValue(now * 1000);
    });

    it('extracts normalized mailbox addresses', async () => {
        const { extractEmailAddress } = await import('../src/services/mail-address');

        expect(extractEmailAddress('W-ID <Hello@platform.example>')).toBe('hello@platform.example');
        expect(extractEmailAddress('support@platform.example')).toBe('support@platform.example');
        expect(extractEmailAddress('')).toBeNull();
    });

    it('creates a domain-backed address record when the address is first seen', async () => {
        const { MailAddressService } = await import('../src/services/mail-address');
        const db = createMockDb([
            [],
            [],
        ]);
        const service = new MailAddressService(db);

        const row = await service.ensureAddress({
            workspaceId: 'ws_system_platform',
            address: 'Hello@platform.example',
            kind: 'inbox',
            routeType: 'worker',
            routeValue: 'cloudflare-email-routing',
            enabled: true,
            verified: true,
            providerType: 'cloudflare',
        });

        expect(row.id).toBe('mail_address_123');
        expect(db.insert).toHaveBeenCalledTimes(2);
        expect(db._insertValues).toHaveBeenNthCalledWith(1, expect.objectContaining({
            workspaceId: 'ws_system_platform',
            domain: 'platform.example',
            verificationStatus: 'verified',
            providerType: 'cloudflare',
        }));
        expect(db._insertValues).toHaveBeenNthCalledWith(2, {
            id: 'mail_address_123',
            domainId: 'mail_address_123',
            workspaceId: 'ws_system_platform',
            localPart: 'hello',
            address: 'hello@platform.example',
            kind: 'inbox',
            routeType: 'worker',
            routeValue: 'cloudflare-email-routing',
            enabled: 1,
            verified: 1,
            defaultReplyTo: 0,
            createdAt: now,
            updatedAt: now,
        });
    });
});
