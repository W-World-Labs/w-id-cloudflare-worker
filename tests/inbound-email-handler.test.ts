import { describe, it, expect, vi } from 'vitest';
import worker from '../src/index';

const textEncoder = new TextEncoder();

function makeRawEmailStream(raw: string): ReadableStream<Uint8Array> {
    return new ReadableStream({
        start(controller) {
            controller.enqueue(textEncoder.encode(raw));
            controller.close();
        },
    });
}

function makeMessage(overrides: Partial<Record<string, unknown>> = {}) {
    const forward = vi.fn().mockResolvedValue(undefined);
    const setReject = vi.fn();

    return {
        from: 'sender@example.com',
        to: 'inbound@example.com',
        headers: new Headers({
            Subject: 'Hello from inbound mail',
            'Message-ID': '<msg-123@example.com>',
        }),
        raw: makeRawEmailStream(
            [
                'From: sender@example.com',
                'To: inbound@example.com',
                'Subject: Hello from inbound mail',
                'Message-ID: <msg-123@example.com>',
                '',
                'This is the raw MIME body.',
            ].join('\r\n')
        ),
        rawSize: 123,
        canBeForwarded: true,
        forward,
        setReject,
        ...overrides,
    };
}

describe('inbound email handler', () => {
    it('exports an email handler alongside fetch', () => {
        expect(typeof worker.fetch).toBe('function');
        expect(typeof worker.email).toBe('function');
    });

    it('stores inbound metadata and raw MIME without forwarding when no destination is configured', async () => {
        const put = vi.fn().mockResolvedValue(undefined);
        const message = makeMessage();
        const env = {
            STORAGE: { put },
        } as any;
        const ctx = { waitUntil: vi.fn() };

        await worker.email(message as any, env, ctx as any);

        expect(put).toHaveBeenCalledTimes(1);
        const [key, value, options] = put.mock.calls[0];
        expect(typeof key).toBe('string');
        expect(value).toBeInstanceOf(ArrayBuffer);
        expect(options).toMatchObject({
            httpMetadata: { contentType: 'message/rfc822' },
        });
        expect(options.customMetadata).toMatchObject({
            from: 'sender@example.com',
            to: 'inbound@example.com',
            subject: 'Hello from inbound mail',
            messageId: '<msg-123@example.com>',
            rawSize: '123',
        });
        expect(message.forward).not.toHaveBeenCalled();
        expect(message.setReject).not.toHaveBeenCalled();
    });

    it('stores first and then forwards when a destination is configured', async () => {
        const events: string[] = [];
        const put = vi.fn().mockImplementation(async () => {
            events.push('store');
        });
        const forward = vi.fn().mockImplementation(async () => {
            events.push('forward');
        });
        const message = makeMessage({ forward });
        const env = {
            STORAGE: { put },
            INBOUND_EMAIL_FORWARD_TO: 'archive@example.com',
        } as any;
        const ctx = { waitUntil: vi.fn() };

        await worker.email(message as any, env, ctx as any);

        expect(put).toHaveBeenCalledTimes(1);
        expect(forward).toHaveBeenCalledTimes(1);
        expect(forward).toHaveBeenCalledWith('archive@example.com');
        expect(events).toEqual(['store', 'forward']);
        expect(message.setReject).not.toHaveBeenCalled();
    });

    it('rejects when raw storage fails and processing cannot continue safely', async () => {
        const put = vi.fn().mockRejectedValue(new Error('storage unavailable'));
        const message = makeMessage({
            canBeForwarded: false,
            forward: vi.fn(),
        });
        const env = {
            STORAGE: { put },
        } as any;
        const ctx = { waitUntil: vi.fn() };

        await worker.email(message as any, env, ctx as any);

        expect(put).toHaveBeenCalledTimes(1);
        expect(message.setReject).toHaveBeenCalledTimes(1);
        expect(message.setReject).toHaveBeenCalledWith(expect.stringContaining('storage unavailable'));
        expect(message.forward).not.toHaveBeenCalled();
    });
});
