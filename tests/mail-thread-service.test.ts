import { beforeEach, describe, expect, it, vi } from 'vitest';

const generateIdMock = vi.hoisted(() => vi.fn(() => 'mail_thread_123'));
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

describe('MailThreadService', () => {
    const now = 1_700_000_000;
    const nowSpy = vi.spyOn(Date, 'now');

    beforeEach(() => {
        vi.clearAllMocks();
        nowSpy.mockReturnValue(now * 1000);
    });

    it('normalizes reply and forward prefixes from subjects', async () => {
        const { MailThreadService } = await import('../src/services/mail-thread');
        const service = new MailThreadService({} as any);

        expect(service.normalizeSubject('Re: Fwd:  Project update  ')).toBe('Project update');
        expect(service.normalizeSubject('FW: re: Weekly sync')).toBe('Weekly sync');
    });

    it('creates a new thread and stores the message when no parent thread exists', async () => {
        const { MailThreadService } = await import('../src/services/mail-thread');
        const db = createMockDb([[], []]);
        const service = new MailThreadService(db);

        const result = await service.recordMessage({
            workspaceId: 'ws_1',
            direction: 'inbound',
            messageId: '<message-1@example.com>',
            fromEmail: 'alice@example.com',
            toEmail: 'team@example.com',
            subject: 'Re: Project Update',
            textBody: 'hello',
            htmlBody: null,
            headersJson: { from: 'Alice <alice@example.com>' },
            references: ['<root@example.com>'],
            rawStorageKey: 'r2/mail/message-1.eml',
        });

        expect(result.threadId).toBe('mail_thread_123');
        expect(db.insert).toHaveBeenCalledTimes(2);
        expect(db._insertValues).toHaveBeenNthCalledWith(
            1,
            expect.objectContaining({
                id: 'mail_thread_123',
                workspaceId: 'ws_1',
                subjectNormalized: 'Project Update',
                lastMessageAt: now,
                messageCount: 1,
                createdAt: now,
                updatedAt: now,
            }),
        );
        expect(db._insertValues).toHaveBeenNthCalledWith(
            2,
            expect.objectContaining({
                threadId: 'mail_thread_123',
                workspaceId: 'ws_1',
                direction: 'inbound',
                messageId: '<message-1@example.com>',
                inReplyTo: null,
                referencesJson: JSON.stringify(['<root@example.com>']),
                fromEmail: 'alice@example.com',
                toEmail: 'team@example.com',
                subject: 'Re: Project Update',
                textBody: 'hello',
                htmlBody: null,
                headersJson: JSON.stringify({ from: 'Alice <alice@example.com>' }),
                rawStorageKey: 'r2/mail/message-1.eml',
                status: 'received',
                createdAt: now,
            }),
        );
        expect(db._updateSet).toHaveBeenCalledWith({
            lastMessageAt: now,
            messageCount: 1,
            updatedAt: now,
        });
    });

    it('attaches a reply to the existing thread found by In-Reply-To', async () => {
        const { MailThreadService } = await import('../src/services/mail-thread');
        const db = createMockDb([
            [
                {
                    id: 'mail_message_parent',
                    threadId: 'mail_thread_existing',
                },
            ],
            [
                {
                    id: 'mail_thread_existing',
                    messageCount: 1,
                },
            ],
        ]);
        const service = new MailThreadService(db);

        const result = await service.recordMessage({
            workspaceId: 'ws_1',
            direction: 'outbound',
            messageId: '<message-2@example.com>',
            inReplyTo: '<message-parent@example.com>',
            fromEmail: 'team@example.com',
            toEmail: 'alice@example.com',
            subject: 'Re: Project Update',
            textBody: 'thanks',
            htmlBody: '<p>thanks</p>',
            headersJson: {},
        });

        expect(result.threadId).toBe('mail_thread_existing');
        expect(db.insert).toHaveBeenCalledTimes(1);
        expect(db._insertValues).toHaveBeenCalledWith(
            expect.objectContaining({
                threadId: 'mail_thread_existing',
                inReplyTo: '<message-parent@example.com>',
                status: 'queued',
            }),
        );
        expect(db._updateSet).toHaveBeenCalledWith({
            lastMessageAt: now,
            messageCount: 2,
            updatedAt: now,
        });
    });
});
