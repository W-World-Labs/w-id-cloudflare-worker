import { beforeEach, describe, expect, it, vi } from 'vitest';

const generateIdMock = vi.hoisted(() => vi.fn(() => 'mail_domain_123'));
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

describe('MailDomainService', () => {
    const now = 1_700_000_000;
    const nowSpy = vi.spyOn(Date, 'now');

    beforeEach(() => {
        vi.clearAllMocks();
        nowSpy.mockReturnValue(now * 1000);
    });

    it('creates a normalized domain when none exists', async () => {
        const { MailDomainService } = await import('../src/services/mail-domain');
        const db = createMockDb([[]]);
        const service = new MailDomainService(db);

        const row = await service.ensureDomain({
            workspaceId: 'ws_system_platform',
            domain: ' platform.example ',
            providerType: 'cloudflare',
            verificationStatus: 'verified',
            verifiedAt: now,
        });

        expect(row.id).toBe('mail_domain_123');
        expect(db._insertValues).toHaveBeenCalledWith({
            id: 'mail_domain_123',
            workspaceId: 'ws_system_platform',
            domain: 'platform.example',
            status: 'active',
            verificationStatus: 'verified',
            dnsRecordsJson: '[]',
            providerType: 'cloudflare',
            verifiedAt: now,
            createdAt: now,
            updatedAt: now,
        });
    });

    it('updates an existing domain instead of inserting again', async () => {
        const { MailDomainService } = await import('../src/services/mail-domain');
        const db = createMockDb([[
            {
                id: 'mail_domain_existing',
                workspaceId: 'ws_system_platform',
                domain: 'platform.example',
                status: 'active',
                verificationStatus: 'pending',
                dnsRecordsJson: '[]',
                providerType: 'cloudflare',
                verifiedAt: null,
                createdAt: now - 100,
                updatedAt: now - 100,
            },
        ]]);
        const service = new MailDomainService(db);

        const row = await service.ensureDomain({
            workspaceId: 'ws_system_platform',
            domain: 'platform.example',
            verificationStatus: 'verified',
            verifiedAt: now,
        });

        expect(row.id).toBe('mail_domain_existing');
        expect(db.insert).not.toHaveBeenCalled();
        expect(db._updateSet).toHaveBeenCalledWith({
            status: 'active',
            verificationStatus: 'verified',
            dnsRecordsJson: '[]',
            providerType: 'cloudflare',
            verifiedAt: now,
            updatedAt: now,
        });
    });
});
