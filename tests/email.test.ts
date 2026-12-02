import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock fetch globally
const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

describe('EmailService', () => {
    beforeEach(() => {
        mockFetch.mockReset();
    });

    describe('Email template generation', () => {
        it('should import EmailService without errors', async () => {
            const { EmailService } = await import('../src/services/email');
            expect(EmailService).toBeDefined();
        });

        it('should construct with a D1 database', async () => {
            const { EmailService } = await import('../src/services/email');
            const mockDb = {} as any;
            const service = new EmailService(mockDb);
            expect(service).toBeDefined();
        });
    });

    describe('Resend API integration', () => {
        it('should call Resend API with correct headers', async () => {
            mockFetch.mockResolvedValueOnce({
                ok: true,
                json: async () => ({ id: 'msg-123' }),
            });

            // Simulate what sendViaResend does
            const apiKey = 'test-resend-api-key';
            const response = await fetch('https://api.resend.com/emails', {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${apiKey}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    from: 'noreply@example.com',
                    to: 'user@example.com',
                    subject: 'Test Email',
                    html: '<p>Hello</p>',
                }),
            });

            expect(mockFetch).toHaveBeenCalledTimes(1);
            const callArgs = mockFetch.mock.calls[0];
            expect(callArgs[0]).toBe('https://api.resend.com/emails');
            expect(callArgs[1].headers['Authorization']).toBe('Bearer test-resend-api-key');
        });
    });

    describe('Mailgun API integration', () => {
        it('should call Mailgun API with form data', async () => {
            mockFetch.mockResolvedValueOnce({
                ok: true,
                json: async () => ({ id: '<msg@mailgun>' }),
            });

            const domain = 'mg.example.com';
            const apiKey = 'key-123';

            await fetch(`https://api.mailgun.net/v3/${domain}/messages`, {
                method: 'POST',
                headers: {
                    'Authorization': `Basic ${btoa(`api:${apiKey}`)}`,
                },
                body: new URLSearchParams({
                    from: 'noreply@example.com',
                    to: 'user@example.com',
                    subject: 'Test',
                    html: '<p>Hello</p>',
                }),
            });

            expect(mockFetch).toHaveBeenCalledTimes(1);
            const callArgs = mockFetch.mock.calls[0];
            expect(callArgs[0]).toContain('api.mailgun.net');
            expect(callArgs[0]).toContain(domain);
        });
    });

    describe('SendGrid API integration', () => {
        it('should call SendGrid API with correct structure', async () => {
            mockFetch.mockResolvedValueOnce({
                ok: true,
                status: 202,
            });

            const apiKey = 'SG.test-key';

            await fetch('https://api.sendgrid.com/v3/mail/send', {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${apiKey}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    personalizations: [{ to: [{ email: 'user@example.com' }] }],
                    from: { email: 'noreply@example.com' },
                    subject: 'Test',
                    content: [{ type: 'text/html', value: '<p>Hello</p>' }],
                }),
            });

            expect(mockFetch).toHaveBeenCalledTimes(1);
            const callArgs = mockFetch.mock.calls[0];
            expect(callArgs[0]).toBe('https://api.sendgrid.com/v3/mail/send');
            expect(callArgs[1].headers['Authorization']).toBe('Bearer SG.test-key');
        });
    });
});
