import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmailService } from '../src/services/email';
import { UserService } from '../src/services/user';
import {
    getWebAuthnConfig,
    getRegistrationOptions,
    getAuthenticationOptions,
    verifyRegistration,
    verifyAuthentication,
    uint8ArrayToBase64Url,
    base64UrlToUint8Array,
} from '../src/services/webauthn';
import { emailLogs, emailProviders, oauthIdentities, users } from '../src/db/schema';

const mocks = vi.hoisted(() => {
    const fetchMock = vi.fn();
    const decryptMock = vi.fn(async (value: string) => `decrypted:${value}`);
    const encryptMock = vi.fn(async (value: string) => `encrypted:${value}`);
    const generateIdMock = vi.fn(() => 'generated-id');
    const createPersonalWorkspaceMock = vi.fn(async (userId: string, username: string) => ({
        id: `ws_personal_${userId}`,
        name: username,
        slug: `${username}-slug`,
        avatarUrl: null,
        type: 'personal' as const,
        createdAt: 1700000000,
        updatedAt: 1700000000,
    }));
    const generateRegistrationOptionsMock = vi.fn();
    const verifyRegistrationResponseMock = vi.fn();
    const generateAuthenticationOptionsMock = vi.fn();
    const verifyAuthenticationResponseMock = vi.fn();
    const eqMock = vi.fn((left: unknown, right: unknown) => ({ left, right }));
    const andMock = vi.fn((...parts: unknown[]) => ({ parts }));
    const descMock = vi.fn((value: unknown) => ({ desc: value }));
    const isNullMock = vi.fn((value: unknown) => ({ isNull: value }));

    return {
        fetchMock,
        decryptMock,
        encryptMock,
        generateIdMock,
        createPersonalWorkspaceMock,
        generateRegistrationOptionsMock,
        verifyRegistrationResponseMock,
        generateAuthenticationOptionsMock,
        verifyAuthenticationResponseMock,
        eqMock,
        andMock,
        descMock,
        isNullMock,
    };
});

vi.stubGlobal('fetch', mocks.fetchMock);

vi.mock('drizzle-orm', () => ({
    eq: mocks.eqMock,
    and: mocks.andMock,
    desc: mocks.descMock,
    isNull: mocks.isNullMock,
}));

vi.mock('../src/services/crypto', () => ({
    decrypt: mocks.decryptMock,
    encrypt: mocks.encryptMock,
    generateId: mocks.generateIdMock,
}));

const renderTemplateMock = vi.fn(async (_tenantId: string, key: string, variables: Record<string, unknown>) => ({
    key,
    name: key,
    description: `${key} template`,
    subjectTemplate: `subject:${key}`,
    htmlTemplate: `html:${key}`,
    textTemplate: `text:${key}`,
    variables: Object.keys(variables),
    enabled: true,
    subject: `subject:${key}`,
    html: `html:${key}`,
    text: `text:${key}`,
}));

vi.mock('../src/services/email-template', () => ({
    EmailTemplateService: vi.fn(function MockEmailTemplateService() {
        return {
            renderTemplate: renderTemplateMock,
        };
    }),
}));

vi.mock('../src/services/workspace', () => ({
    WorkspaceService: vi.fn(function MockWorkspaceService() {
        return {
            createPersonalWorkspace: mocks.createPersonalWorkspaceMock,
        };
    }),
}));

vi.mock('@simplewebauthn/server', () => ({
    generateRegistrationOptions: mocks.generateRegistrationOptionsMock,
    verifyRegistrationResponse: mocks.verifyRegistrationResponseMock,
    generateAuthenticationOptions: mocks.generateAuthenticationOptionsMock,
    verifyAuthenticationResponse: mocks.verifyAuthenticationResponseMock,
}));

type SelectChain = {
    from: ReturnType<typeof vi.fn>;
    where: ReturnType<typeof vi.fn>;
    orderBy: ReturnType<typeof vi.fn>;
    limit: ReturnType<typeof vi.fn>;
    then: Promise<unknown[]>['then'];
    catch: Promise<unknown[]>['catch'];
    finally: Promise<unknown[]>['finally'];
};

function makeSelectChain(rows: unknown[]) {
    const resolved = Promise.resolve(rows);
    const chain: SelectChain & Record<string, unknown> = {
        from: vi.fn(() => chain),
        where: vi.fn(() => chain),
        orderBy: vi.fn(() => chain),
        limit: vi.fn(async () => rows),
        then: resolved.then.bind(resolved),
        catch: resolved.catch.bind(resolved),
        finally: resolved.finally.bind(resolved),
    };

    return chain;
}

function createMockDb(selectRows: unknown[][] = [[]]) {
    const insertValuesMock = vi.fn().mockResolvedValue(undefined);
    const insertEntries: Array<{ table: unknown; valuesMock: ReturnType<typeof vi.fn> }> = [];
    const updateSetMock = vi.fn(() => ({
        where: vi.fn().mockResolvedValue(undefined),
    }));
    const db = {
        select: vi.fn(() => makeSelectChain(selectRows.shift() ?? [])),
        insert: vi.fn((table: unknown) => {
            const valuesMock = vi.fn(async (value: unknown) => {
                await insertValuesMock(value);
            });
            insertEntries.push({ table, valuesMock });
            return {
                values: valuesMock,
            };
        }),
        update: vi.fn(() => ({
            set: updateSetMock,
        })),
    } as any;

    return { db, insertValuesMock, insertEntries, updateSetMock };
}

function getInsertPayload(
    insertEntries: Array<{ table: unknown; valuesMock: ReturnType<typeof vi.fn> }>,
    table: unknown,
) {
    const entry = insertEntries.find((item) => item.table === table);
    return entry?.valuesMock.mock.calls[0]?.[0];
}

describe('Email / User / WebAuthn service coverage', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.fetchMock.mockReset();
        mocks.decryptMock.mockClear();
        mocks.encryptMock.mockClear();
        mocks.generateIdMock.mockReset().mockReturnValue('generated-id');
        mocks.createPersonalWorkspaceMock.mockClear();
        mocks.generateRegistrationOptionsMock.mockReset();
        mocks.verifyRegistrationResponseMock.mockReset();
        mocks.generateAuthenticationOptionsMock.mockReset();
        mocks.verifyAuthenticationResponseMock.mockReset();
        renderTemplateMock.mockReset().mockImplementation(async (_tenantId: string, key: string, variables: Record<string, unknown>) => ({
            key,
            name: key,
            description: `${key} template`,
            subjectTemplate: `subject:${key}`,
            htmlTemplate: `html:${key}`,
            textTemplate: `text:${key}`,
            variables: Object.keys(variables),
            enabled: true,
            subject: `subject:${key}`,
            html: `html:${key}`,
            text: `text:${key}`,
        }));
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    describe('EmailService', () => {
        it('returns false when no enabled provider exists for the tenant', async () => {
            const { db, insertEntries } = createMockDb([[]]);
            const service = new EmailService(db, 'encryption-key');

            const result = await service.send('tenant-1', {
                to: 'user@example.com',
                subject: 'Hello',
                html: '<p>Hello</p>',
            });

            expect(result).toBe(false);
            expect(db.select).toHaveBeenCalledWith();
            expect(db.insert).toHaveBeenCalledWith(emailLogs);
            expect(getInsertPayload(insertEntries, emailLogs)).toEqual(
                expect.objectContaining({
                    tenantId: 'tenant-1',
                    recipientEmail: 'user@example.com',
                    senderEmail: null,
                    subject: 'Hello',
                    providerType: null,
                    templateKey: null,
                    source: 'send',
                    status: 'failed_preflight',
                    success: 0,
                    attempts: 1,
                }),
            );
        });

        it('builds a Resend request and returns false on HTTP failure', async () => {
            const { db, insertEntries } = createMockDb([[{
                id: 'provider-resend',
                tenantId: 'tenant-1',
                type: 'resend',
                apiKeyEncrypted: 'cipher-resend',
                smtpHost: null,
                smtpPort: null,
                smtpUser: null,
                smtpPasswordEncrypted: null,
                fromEmail: 'no-reply@example.com',
                fromName: 'Acme',
                enabled: 1,
            }]]);
            mocks.fetchMock.mockResolvedValueOnce({
                ok: false,
                text: async () => 'resend failed',
            } as any);
            const service = new EmailService(db, 'encryption-key');

            const result = await service.send('tenant-1', {
                to: 'user@example.com',
                subject: 'Sign in',
                html: '<p>Magic link</p>',
                text: 'Magic link',
            });

            expect(result).toBe(false);
            expect(mocks.fetchMock).toHaveBeenCalledWith(
                'https://api.resend.com/emails',
                expect.objectContaining({
                    method: 'POST',
                    headers: expect.objectContaining({
                        Authorization: 'Bearer decrypted:cipher-resend',
                        'Content-Type': 'application/json',
                    }),
                }),
            );
            const body = JSON.parse(mocks.fetchMock.mock.calls[0][1].body as string);
            expect(body).toEqual({
                from: 'Acme <no-reply@example.com>',
                to: 'user@example.com',
                subject: 'Sign in',
                html: '<p>Magic link</p>',
                text: 'Magic link',
            });
            expect(db.insert).toHaveBeenCalledWith(emailLogs);
            expect(getInsertPayload(insertEntries, emailLogs)).toEqual(
                expect.objectContaining({
                    tenantId: 'tenant-1',
                    recipientEmail: 'user@example.com',
                    senderEmail: 'no-reply@example.com',
                    subject: 'Sign in',
                    providerType: 'resend',
                    templateKey: null,
                    source: 'send',
                    status: 'failed_provider',
                    statusCode: 0,
                    providerMessageId: null,
                    errorMessage: 'resend failed',
                    attempts: 1,
                }),
            );
        });

        it('builds a Mailgun request and returns false on HTTP failure', async () => {
            const { db, insertEntries } = createMockDb([[{
                id: 'provider-mailgun',
                tenantId: 'tenant-1',
                type: 'mailgun',
                apiKeyEncrypted: 'cipher-mailgun',
                smtpHost: null,
                smtpPort: null,
                smtpUser: null,
                smtpPasswordEncrypted: null,
                fromEmail: 'alerts@example.com',
                fromName: null,
                enabled: 1,
            }]]);
            mocks.fetchMock.mockResolvedValueOnce({
                ok: false,
                text: async () => 'mailgun failed',
            } as any);
            const service = new EmailService(db, 'encryption-key');

            const result = await service.send('tenant-1', {
                to: 'user@example.com',
                subject: 'Alert',
                html: '<p>Alert</p>',
                text: 'Alert',
            });

            expect(result).toBe(false);
            expect(mocks.fetchMock).toHaveBeenCalledWith(
                'https://api.mailgun.net/v3/example.com/messages',
                expect.objectContaining({
                    method: 'POST',
                    headers: expect.objectContaining({
                        Authorization: `Basic ${btoa('api:decrypted:cipher-mailgun')}`,
                    }),
                }),
            );
            const formData = mocks.fetchMock.mock.calls[0][1].body as FormData;
            expect(formData.get('from')).toBe('alerts@example.com');
            expect(formData.get('to')).toBe('user@example.com');
            expect(formData.get('subject')).toBe('Alert');
            expect(formData.get('html')).toBe('<p>Alert</p>');
            expect(formData.get('text')).toBe('Alert');
            expect(db.insert).toHaveBeenCalledWith(emailLogs);
            expect(getInsertPayload(insertEntries, emailLogs)).toEqual(
                expect.objectContaining({
                    tenantId: 'tenant-1',
                    recipientEmail: 'user@example.com',
                    senderEmail: 'alerts@example.com',
                    subject: 'Alert',
                    providerType: 'mailgun',
                    status: 'failed_provider',
                    errorMessage: 'mailgun failed',
                }),
            );
        });

        it('builds a SendGrid request and returns true on success', async () => {
            const { db, insertEntries } = createMockDb([[{
                id: 'provider-sendgrid',
                tenantId: 'tenant-1',
                type: 'sendgrid',
                apiKeyEncrypted: 'cipher-sendgrid',
                smtpHost: null,
                smtpPort: null,
                smtpUser: null,
                smtpPasswordEncrypted: null,
                fromEmail: 'noreply@example.com',
                fromName: 'Acme',
                enabled: 1,
            }]]);
            mocks.fetchMock.mockResolvedValueOnce({
                ok: true,
                status: 202,
                headers: {
                    get: (name: string) => name.toLowerCase() === 'x-message-id' ? 'xmsg-123' : null,
                },
            } as any);
            const service = new EmailService(db, 'encryption-key');

            const result = await service.send('tenant-1', {
                to: 'user@example.com',
                subject: 'Welcome',
                html: '<p>Welcome</p>',
                text: 'Welcome',
            });

            expect(result).toBe(true);
            expect(mocks.fetchMock).toHaveBeenCalledWith(
                'https://api.sendgrid.com/v3/mail/send',
                expect.objectContaining({
                    method: 'POST',
                    headers: expect.objectContaining({
                        Authorization: 'Bearer decrypted:cipher-sendgrid',
                        'Content-Type': 'application/json',
                    }),
                }),
            );
            const body = JSON.parse(mocks.fetchMock.mock.calls[0][1].body as string);
            expect(body.from).toEqual({ email: 'noreply@example.com', name: 'Acme' });
            expect(body.content).toEqual([
                { type: 'text/html', value: '<p>Welcome</p>' },
                { type: 'text/plain', value: 'Welcome' },
            ]);
            expect(db.insert).toHaveBeenCalledWith(emailLogs);
            expect(getInsertPayload(insertEntries, emailLogs)).toEqual(
                expect.objectContaining({
                    tenantId: 'tenant-1',
                    recipientEmail: 'user@example.com',
                    senderEmail: 'noreply@example.com',
                    subject: 'Welcome',
                    providerType: 'sendgrid',
                    status: 'sent',
                    providerMessageId: 'xmsg-123',
                    success: 1,
                }),
            );
        });

        it('renders magic link emails through EmailTemplateService before sending', async () => {
            const { db, insertEntries } = createMockDb([[{
                id: 'provider-resend',
                tenantId: 'tenant-1',
                type: 'resend',
                apiKeyEncrypted: 'cipher-resend',
                smtpHost: null,
                smtpPort: null,
                smtpUser: null,
                smtpPasswordEncrypted: null,
                fromEmail: 'no-reply@example.com',
                fromName: 'Acme',
                enabled: 1,
            }]]);
            mocks.fetchMock.mockResolvedValueOnce({ ok: true, status: 200 } as any);
            const service = new EmailService(db, 'encryption-key');
            const sendSpy = vi.spyOn(service, 'send').mockResolvedValue(true);

            await service.sendMagicLink('tenant-1', 'user@example.com', 'https://id.test/magic?token=abc', 'Acme');

            expect(renderTemplateMock).toHaveBeenCalledWith('tenant-1', 'auth.magic_link', {
                tenantName: 'Acme',
                magicLinkUrl: 'https://id.test/magic?token=abc',
            });
            expect(sendSpy).toHaveBeenCalledWith('tenant-1', expect.objectContaining({
                to: 'user@example.com',
                subject: 'subject:auth.magic_link',
                html: 'html:auth.magic_link',
                text: 'text:auth.magic_link',
            }));
            sendSpy.mockRestore();
        });

        it('renders password reset emails through EmailTemplateService before sending', async () => {
            const { db, insertEntries } = createMockDb([[{
                id: 'provider-resend',
                tenantId: 'tenant-1',
                type: 'resend',
                apiKeyEncrypted: 'cipher-resend',
                smtpHost: null,
                smtpPort: null,
                smtpUser: null,
                smtpPasswordEncrypted: null,
                fromEmail: 'no-reply@example.com',
                fromName: 'Acme',
                enabled: 1,
            }]]);
            mocks.fetchMock.mockResolvedValueOnce({ ok: true, status: 200 } as any);
            const service = new EmailService(db, 'encryption-key');
            const sendSpy = vi.spyOn(service, 'send').mockResolvedValue(true);

            await service.sendPasswordReset('tenant-1', 'user@example.com', 'https://id.test/reset?token=abc', 'Acme');

            expect(renderTemplateMock).toHaveBeenCalledWith('tenant-1', 'auth.password_reset', {
                tenantName: 'Acme',
                resetUrl: 'https://id.test/reset?token=abc',
            });
            expect(sendSpy).toHaveBeenCalledWith('tenant-1', expect.objectContaining({
                to: 'user@example.com',
                subject: 'subject:auth.password_reset',
                html: 'html:auth.password_reset',
                text: 'text:auth.password_reset',
            }));
            sendSpy.mockRestore();
        });

        it('uses the Cloudflare email binding when the provider type is cloudflare', async () => {
            const { db, insertEntries } = createMockDb([[{
                id: 'provider-cloudflare',
                tenantId: 'tenant-1',
                type: 'cloudflare',
                apiKeyEncrypted: null,
                smtpHost: null,
                smtpPort: null,
                smtpUser: null,
                smtpPasswordEncrypted: null,
                fromEmail: 'noreply@platform.example',
                fromName: 'Acme',
                enabled: 1,
            }]]);
            const sendMock = vi.fn().mockResolvedValue({ messageId: 'cf-msg-1' });
            const service = new EmailService(db, 'encryption-key', { send: sendMock } as any);

            const result = await service.send('tenant-1', {
                to: 'user@example.com',
                subject: 'Cloudflare path',
                html: '<p>Cloudflare</p>',
                text: 'Cloudflare',
            });

            expect(result).toBe(true);
            expect(sendMock).toHaveBeenCalledWith({
                from: { email: 'noreply@platform.example', name: 'Acme' },
                to: 'user@example.com',
                subject: 'Cloudflare path',
                html: '<p>Cloudflare</p>',
                text: 'Cloudflare',
            });
            expect(mocks.fetchMock).not.toHaveBeenCalled();
            expect(db.insert).toHaveBeenCalledWith(emailLogs);
            expect(getInsertPayload(insertEntries, emailLogs)).toEqual(
                expect.objectContaining({
                    tenantId: 'tenant-1',
                    recipientEmail: 'user@example.com',
                    senderEmail: 'noreply@platform.example',
                    subject: 'Cloudflare path',
                    providerType: 'cloudflare',
                    status: 'sent',
                    providerMessageId: 'cf-msg-1',
                    success: 1,
                }),
            );
        });

        it('rejects Cloudflare sends when the provider sender is outside the approved list', async () => {
            const { db, insertEntries } = createMockDb([[{
                id: 'provider-cloudflare',
                tenantId: 'tenant-1',
                type: 'cloudflare',
                apiKeyEncrypted: null,
                smtpHost: null,
                smtpPort: null,
                smtpUser: null,
                smtpPasswordEncrypted: null,
                fromEmail: 'dev@external.example',
                fromName: 'Acme',
                enabled: 1,
            }]]);
            const sendMock = vi.fn().mockResolvedValue({ messageId: 'cf-msg-1' });
            const service = new EmailService(db, 'encryption-key', { send: sendMock } as any);

            const result = await service.send('tenant-1', {
                to: 'user@example.com',
                subject: 'Cloudflare invalid sender',
                html: '<p>Cloudflare</p>',
                text: 'Cloudflare',
            });

            expect(result).toBe(false);
            expect(sendMock).not.toHaveBeenCalled();
            expect(getInsertPayload(insertEntries, emailLogs)).toEqual(
                expect.objectContaining({
                    tenantId: 'tenant-1',
                    recipientEmail: 'user@example.com',
                    senderEmail: 'dev@external.example',
                    subject: 'Cloudflare invalid sender',
                    providerType: 'cloudflare',
                    status: 'failed_preflight',
                    errorMessage: 'Cloudflare Email sender must be one of the platform-approved sender addresses',
                }),
            );
        });

        it('prefers workspace-scoped providers when sending through workspace mail APIs', async () => {
            const { db, insertEntries } = createMockDb([
                [{
                    id: 'provider-cloudflare-workspace',
                    tenantId: 'tenant-1',
                    workspaceId: 'ws_team_1',
                    type: 'cloudflare',
                    apiKeyEncrypted: null,
                    smtpHost: null,
                    smtpPort: null,
                    smtpUser: null,
                    smtpPasswordEncrypted: null,
                    fromEmail: 'team@platform.example',
                    fromName: 'Team Mail',
                    enabled: 1,
                }],
                [],
                [],
                [],
            ]);
            const sendMock = vi.fn().mockResolvedValue({ messageId: 'cf-msg-team-1' });
            const service = new EmailService(db, 'encryption-key', { send: sendMock } as any);

            const result = await service.sendForWorkspace('tenant-1', 'ws_team_1', {
                to: 'user@example.com',
                subject: 'Workspace mail',
                html: '<p>Workspace</p>',
                text: 'Workspace',
            });

            expect(result).toBe(true);
            expect(sendMock).toHaveBeenCalledWith({
                from: { email: 'team@platform.example', name: 'Team Mail' },
                to: 'user@example.com',
                subject: 'Workspace mail',
                html: '<p>Workspace</p>',
                text: 'Workspace',
            });
            expect(getInsertPayload(insertEntries, emailLogs)).toEqual(
                expect.objectContaining({
                    tenantId: 'tenant-1',
                    workspaceId: 'ws_team_1',
                    senderEmail: 'team@platform.example',
                    recipientEmail: 'user@example.com',
                    subject: 'Workspace mail',
                    source: 'api.mail.send',
                }),
            );
        });

        it('returns a developer-friendly delivery envelope for workspace mail sends', async () => {
            const { db } = createMockDb([
                [{
                    id: 'provider-cloudflare-workspace',
                    tenantId: 'tenant-1',
                    workspaceId: 'ws_team_1',
                    type: 'cloudflare',
                    apiKeyEncrypted: null,
                    smtpHost: null,
                    smtpPort: null,
                    smtpUser: null,
                    smtpPasswordEncrypted: null,
                    fromEmail: 'noreply@platform.example',
                    fromName: 'W-ID',
                    enabled: 1,
                }],
                [],
                [],
                [],
            ]);
            const sendMock = vi.fn().mockResolvedValue({ messageId: 'cf-msg-team-2' });
            const service = new EmailService(db, 'encryption-key', { send: sendMock } as any);

            const result = await service.sendResultForWorkspace(
                'tenant-1',
                'ws_team_1',
                {
                    to: ['user@example.com', 'ops@example.com'],
                    cc: ['lead@example.com'],
                    bcc: ['audit@example.com'],
                    replyTo: 'support@platform.example',
                    subject: 'Launch update',
                    html: '<p>Ready</p>',
                    text: 'Ready',
                    headers: {
                        'X-Campaign': 'spring',
                    },
                    tags: {
                        environment: 'production',
                    },
                },
                'api.mail.send',
            );

            expect(result).toEqual(expect.objectContaining({
                success: true,
                from: 'noreply@platform.example',
                to: ['user@example.com', 'ops@example.com'],
                cc: ['lead@example.com'],
                bcc: ['audit@example.com'],
                replyTo: 'support@platform.example',
                subject: 'Launch update',
                providerMessageId: 'cf-msg-team-2',
                status: 'sent',
            }));
            expect(sendMock).toHaveBeenCalledWith({
                from: { email: 'noreply@platform.example', name: 'W-ID' },
                to: ['user@example.com', 'ops@example.com'],
                cc: 'lead@example.com',
                bcc: 'audit@example.com',
                replyTo: 'support@platform.example',
                subject: 'Launch update',
                html: '<p>Ready</p>',
                text: 'Ready',
                headers: {
                    'X-Campaign': 'spring',
                },
            });
        });

        it('renders verification, invitation, and test emails through EmailTemplateService before sending', async () => {
            const { db, insertEntries } = createMockDb([[{
                id: 'provider-cloudflare',
                tenantId: 'tenant-1',
                type: 'cloudflare',
                apiKeyEncrypted: null,
                smtpHost: null,
                smtpPort: null,
                smtpUser: null,
                smtpPasswordEncrypted: null,
                fromEmail: 'noreply@example.com',
                fromName: 'Acme',
                enabled: 1,
            }]]);
            const service = new EmailService(db, 'encryption-key', { send: vi.fn().mockResolvedValue({ messageId: 'cf-msg-1' }) } as any);
            const sendSpy = vi.spyOn(service, 'send').mockResolvedValue(true);

            await service.sendVerificationEmail('tenant-1', 'user@example.com', 'https://id.test/verify?t=abc', 'Acme');
            await service.sendVerificationCode('tenant-1', 'user@example.com', '123456', 'Acme');
            await service.sendWorkspaceInvitation('tenant-1', 'user@example.com', 'https://id.test/invite?token=abc', 'Engineering', 'Riley');
            await service.sendTestEmail('tenant-1', 'user@example.com', 'Acme');

            expect(renderTemplateMock).toHaveBeenCalledWith('tenant-1', 'auth.email_verification_link', {
                tenantName: 'Acme',
                verificationUrl: 'https://id.test/verify?t=abc',
            });
            expect(renderTemplateMock).toHaveBeenCalledWith('tenant-1', 'auth.email_verification_code', {
                tenantName: 'Acme',
                verificationCode: '123456',
            });
            expect(renderTemplateMock).toHaveBeenCalledWith('tenant-1', 'workspace.invitation', {
                workspaceName: 'Engineering',
                inviterName: 'Riley',
                inviteUrl: 'https://id.test/invite?token=abc',
            });
            expect(renderTemplateMock).toHaveBeenCalledWith('tenant-1', 'admin.test_email', {
                tenantName: 'Acme',
            });
            expect(sendSpy).toHaveBeenCalled();
            sendSpy.mockRestore();
        });

        it('returns false when Cloudflare provider is selected but no EMAIL binding is configured', async () => {
            const { db, insertEntries } = createMockDb([[{
                id: 'provider-cloudflare',
                tenantId: 'tenant-1',
                type: 'cloudflare',
                apiKeyEncrypted: null,
                smtpHost: null,
                smtpPort: null,
                smtpUser: null,
                smtpPasswordEncrypted: null,
                fromEmail: 'noreply@platform.example',
                fromName: null,
                enabled: 1,
            }]]);
            const service = new EmailService(db, 'encryption-key');

            const result = await service.send('tenant-1', {
                to: 'user@example.com',
                subject: 'Cloudflare missing binding',
                html: '<p>Cloudflare</p>',
            });

            expect(result).toBe(false);
            expect(mocks.fetchMock).not.toHaveBeenCalled();
            expect(db.insert).toHaveBeenCalledWith(emailLogs);
            expect(getInsertPayload(insertEntries, emailLogs)).toEqual(
                expect.objectContaining({
                    tenantId: 'tenant-1',
                    recipientEmail: 'user@example.com',
                    senderEmail: 'noreply@platform.example',
                    subject: 'Cloudflare missing binding',
                    providerType: 'cloudflare',
                    status: 'failed_preflight',
                    errorMessage: 'Cloudflare Email binding is not configured',
                }),
            );
        });

        it('orders provider lookups by most recent update before taking the enabled row', async () => {
            const { db } = createMockDb([[{
                id: 'provider-cloudflare',
                tenantId: 'tenant-1',
                type: 'cloudflare',
                apiKeyEncrypted: null,
                smtpHost: null,
                smtpPort: null,
                smtpUser: null,
                smtpPasswordEncrypted: null,
                fromEmail: 'noreply@platform.example',
                fromName: null,
                enabled: 1,
                updatedAt: 1700000000,
                createdAt: 1690000000,
            }]]);
            const service = new EmailService(db, 'encryption-key', { send: vi.fn().mockResolvedValue({ messageId: 'cf-msg-1' }) } as any);

            await service.getProvider('tenant-1');

            const selectChain = db.select.mock.results[0]?.value;
            expect(selectChain.orderBy).toHaveBeenCalled();
        });
    });

    describe('UserService', () => {
        it('updates an existing identity, encrypts tokens, and returns the linked user', async () => {
            const { db, updateSetMock } = createMockDb([
                [{
                    id: 'identity-1',
                    userId: 'user-1',
                    providerId: 'github',
                    providerUserId: 'gh_123',
                }],
                [{
                    id: 'user-1',
                    tenantId: 'tenant-1',
                    email: 'alice@example.com',
                    emailVerified: 1,
                    displayName: 'Alice',
                    avatarUrl: 'https://example.com/a.png',
                    username: 'alice',
                    uid: 'user-alice',
                    role: 'admin',
                    tier: 'pro',
                    createdAt: 1700000000,
                    updatedAt: 1700000000,
                }],
            ]);
            const service = new UserService(db);

            const user = await service.findOrCreateFromOAuth(
                'tenant-1',
                'github',
                {
                    id: 'gh_123',
                    email: 'alice@example.com',
                    name: 'Alice Updated',
                    avatar: 'https://example.com/new.png',
                    accessToken: 'access-token',
                    refreshToken: 'refresh-token',
                    expiresAt: 12345,
                    rawProfile: '{"login":"alice"}',
                },
                'enc-key',
            );

            expect(mocks.encryptMock).toHaveBeenCalledWith('access-token', 'enc-key');
            expect(mocks.encryptMock).toHaveBeenCalledWith('refresh-token', 'enc-key');
            expect(updateSetMock).toHaveBeenCalledWith(expect.objectContaining({
                accessToken: 'encrypted:access-token',
                refreshToken: 'encrypted:refresh-token',
                tokenExpiresAt: 12345,
                rawProfile: '{"login":"alice"}',
            }));
            expect(user.email).toBe('alice@example.com');
            expect(user.role).toBe('admin');
        });

        it('links an existing email-matched user and stores plaintext tokens when no encryption key is provided', async () => {
            const { db, insertValuesMock, updateSetMock } = createMockDb([
                [],
                [{
                    id: 'user-2',
                    tenantId: 'tenant-1',
                    email: 'bob@example.com',
                    emailVerified: 0,
                    displayName: 'Bob',
                    avatarUrl: null,
                    username: 'bob',
                    uid: 'user-bob',
                    role: 'user',
                    tier: 'free',
                    createdAt: 1700000000,
                    updatedAt: 1700000000,
                }],
                [{
                    id: 'user-2',
                    tenantId: 'tenant-1',
                    email: 'bob@example.com',
                    emailVerified: 1,
                    displayName: 'Bob Builder',
                    avatarUrl: 'https://example.com/bob.png',
                    username: 'bob',
                    uid: 'user-bob',
                    role: 'user',
                    tier: 'free',
                    createdAt: 1700000000,
                    updatedAt: 1700000001,
                }],
            ]);
            mocks.generateIdMock.mockReturnValueOnce('identity-2');
            const service = new UserService(db);

            const user = await service.findOrCreateFromOAuth(
                'tenant-1',
                'google',
                {
                    id: 'google-42',
                    email: 'bob@example.com',
                    name: 'Bob Builder',
                    avatar: 'https://example.com/bob.png',
                    accessToken: 'plain-access',
                    refreshToken: 'plain-refresh',
                    rawProfile: '{"sub":"google-42"}',
                },
            );

            expect(mocks.encryptMock).not.toHaveBeenCalled();
            expect(updateSetMock).toHaveBeenCalledWith(expect.objectContaining({
                displayName: 'Bob Builder',
                avatarUrl: 'https://example.com/bob.png',
            }));
            expect(insertValuesMock).toHaveBeenCalledWith(expect.objectContaining({
                id: 'identity-2',
                userId: 'user-2',
                providerId: 'google',
                providerUserId: 'google-42',
                accessToken: 'plain-access',
                refreshToken: 'plain-refresh',
                rawProfile: '{"sub":"google-42"}',
            }));
            expect(mocks.createPersonalWorkspaceMock).not.toHaveBeenCalled();
            expect(user.displayName).toBe('Bob Builder');
        });

        it('creates a new user, workspace, and encrypted identity when no account exists', async () => {
            const { db, insertValuesMock } = createMockDb([
                [],
                [],
                [{
                    id: 'user-12345678abcdef',
                    tenantId: 'tenant-1',
                    email: 'charlie@example.com',
                    emailVerified: 1,
                    displayName: 'Charlie',
                    avatarUrl: null,
                    username: 'charlie',
                    uid: 'user-12345678',
                    role: 'user',
                    tier: 'free',
                    createdAt: 1700000000,
                    updatedAt: 1700000000,
                }],
            ]);
            mocks.generateIdMock
                .mockReturnValueOnce('user-12345678abcdef')
                .mockReturnValueOnce('identity-abcdef123456');
            const service = new UserService(db);

            const user = await service.findOrCreateFromOAuth(
                'tenant-1',
                'github',
                {
                    id: 'gh-new',
                    email: 'charlie@example.com',
                    name: 'Charlie',
                    accessToken: 'access-charlie',
                    refreshToken: 'refresh-charlie',
                    rawProfile: '{"login":"charlie"}',
                },
                'enc-key',
            );

            expect(mocks.createPersonalWorkspaceMock).toHaveBeenCalledWith('user-12345678abcdef', 'charlie');
            expect(mocks.encryptMock).toHaveBeenCalledWith('access-charlie', 'enc-key');
            expect(mocks.encryptMock).toHaveBeenCalledWith('refresh-charlie', 'enc-key');
            expect(insertValuesMock).toHaveBeenCalledWith(expect.objectContaining({
                id: 'user-12345678abcdef',
                tenantId: 'tenant-1',
                email: 'charlie@example.com',
                emailVerified: 1,
                displayName: 'Charlie',
                avatarUrl: null,
                username: 'charlie',
                uid: 'user-user-123',
                role: 'user',
            }));
            expect(user.username).toBe('charlie');
        });

        it('supports lookup helpers and super admin updates', async () => {
            const { db } = createMockDb([
                [{
                    id: 'user-lookup',
                    tenantId: 'tenant-1',
                    email: 'lookup@example.com',
                    emailVerified: 1,
                    displayName: 'Lookup',
                    avatarUrl: null,
                    username: 'lookup',
                    uid: 'user-lookup',
                    role: 'super_admin',
                    tier: 'free',
                    createdAt: 1700000000,
                    updatedAt: 1700000000,
                }],
                [{
                    id: 'user-lookup',
                    tenantId: 'tenant-1',
                    email: 'lookup@example.com',
                    emailVerified: 1,
                    displayName: 'Lookup',
                    avatarUrl: null,
                    username: 'lookup',
                    uid: 'user-lookup',
                    role: 'user',
                    tier: 'free',
                    createdAt: 1700000000,
                    updatedAt: 1700000000,
                }],
                [
                    { id: 'id-1', userId: 'user-lookup', providerId: 'github' },
                ],
                [
                    { role: 'super_admin' },
                ],
            ]);
            const service = new UserService(db);

            await expect(service.findById('user-lookup')).resolves.toMatchObject({
                id: 'user-lookup',
                emailVerified: true,
                role: 'super_admin',
            });
            await expect(service.findByEmail('tenant-1', 'lookup@example.com')).resolves.toMatchObject({
                email: 'lookup@example.com',
                role: 'user',
            });
            await expect(service.getIdentities('user-lookup')).resolves.toEqual([
                { id: 'id-1', userId: 'user-lookup', providerId: 'github' },
            ]);
            await expect(service.isSuperAdmin('user-lookup')).resolves.toBe(true);

            await service.setSuperAdmin('user-lookup');
            expect(db.update).toHaveBeenCalledWith(users);
        });
    });

    describe('WebAuthn helpers', () => {
        it('derives WebAuthn config from the base URL and keeps the origin clean', () => {
            expect(getWebAuthnConfig('https://auth.example.com/sso?ignored=1')).toEqual({
                rpName: 'W-ID',
                rpID: 'auth.example.com',
                origin: 'https://auth.example.com',
            });
        });

        it('builds registration options with exclusion and preferred platform authenticators', async () => {
            mocks.generateRegistrationOptionsMock.mockResolvedValueOnce({ challenge: 'challenge-1' });

            const result = await getRegistrationOptions(
                { id: 'user-1', email: 'alice@example.com' },
                [{ credentialId: 'cred-1', publicKey: 'pk-1', counter: 1, transports: ['usb'] }],
                { rpName: 'W-ID', rpID: 'id.example.com', origin: 'https://id.example.com' },
            );

            expect(mocks.generateRegistrationOptionsMock).toHaveBeenCalledWith(expect.objectContaining({
                rpName: 'W-ID',
                rpID: 'id.example.com',
                userName: 'alice@example.com',
                userDisplayName: 'alice@example.com',
                excludeCredentials: [
                    { id: 'cred-1', type: 'public-key', transports: ['usb'] },
                ],
                authenticatorSelection: {
                    residentKey: 'preferred',
                    userVerification: 'preferred',
                },
                attestationType: 'none',
            }));
            expect(result).toEqual({ challenge: 'challenge-1' });
        });

        it('omits allowCredentials when no passkeys are available', async () => {
            mocks.generateAuthenticationOptionsMock.mockResolvedValueOnce({ challenge: 'auth-challenge' });

            const result = await getAuthenticationOptions([], {
                rpName: 'W-ID',
                rpID: 'id.example.com',
                origin: 'https://id.example.com',
            });

            expect(mocks.generateAuthenticationOptionsMock).toHaveBeenCalledWith(expect.objectContaining({
                rpID: 'id.example.com',
                allowCredentials: undefined,
                userVerification: 'preferred',
            }));
            expect(result).toEqual({ challenge: 'auth-challenge' });
        });

        it('includes allowCredentials when passkeys are available', async () => {
            mocks.generateAuthenticationOptionsMock.mockResolvedValueOnce({ challenge: 'auth-challenge-2' });

            const result = await getAuthenticationOptions([
                { credentialId: 'cred-1', publicKey: 'pk-1', counter: 2, transports: ['internal'] },
            ], {
                rpName: 'W-ID',
                rpID: 'id.example.com',
                origin: 'https://id.example.com',
            });

            expect(mocks.generateAuthenticationOptionsMock).toHaveBeenCalledWith(expect.objectContaining({
                rpID: 'id.example.com',
                allowCredentials: [
                    { id: 'cred-1', type: 'public-key', transports: ['internal'] },
                ],
            }));
            expect(result).toEqual({ challenge: 'auth-challenge-2' });
        });

        it('round-trips base64url bytes without padding', () => {
            const bytes = new Uint8Array([255, 254, 253, 252, 251, 250]);
            const encoded = uint8ArrayToBase64Url(bytes);
            const decoded = base64UrlToUint8Array(encoded);

            expect(encoded).not.toContain('+');
            expect(encoded).not.toContain('/');
            expect(encoded).not.toContain('=');
            expect(decoded).toEqual(bytes);
        });

        it('passes verification options through to the upstream registration verifier', async () => {
            mocks.verifyRegistrationResponseMock.mockResolvedValueOnce({ verified: true, registrationInfo: { fmt: 'none' } });

            const result = await verifyRegistration(
                { id: 'registration-response' } as any,
                'challenge-1',
                { rpName: 'W-ID', rpID: 'id.example.com', origin: 'https://id.example.com' },
            );

            expect(mocks.verifyRegistrationResponseMock).toHaveBeenCalledWith(expect.objectContaining({
                expectedChallenge: 'challenge-1',
                expectedOrigin: 'https://id.example.com',
                expectedRPID: 'id.example.com',
                requireUserVerification: false,
            }));
            expect(result).toEqual({ verified: true, registrationInfo: { fmt: 'none' } });
        });

        it('passes decoded public key bytes through to the upstream authentication verifier', async () => {
            mocks.verifyAuthenticationResponseMock.mockResolvedValueOnce({ verified: false });
            const publicKey = uint8ArrayToBase64Url(new Uint8Array([1, 2, 3, 4]));

            const result = await verifyAuthentication(
                { id: 'authentication-response' } as any,
                {
                    credentialId: 'cred-1',
                    publicKey,
                    counter: 9,
                    transports: ['internal'],
                },
                'challenge-2',
                { rpName: 'W-ID', rpID: 'id.example.com', origin: 'https://id.example.com' },
            );

            expect(mocks.verifyAuthenticationResponseMock).toHaveBeenCalledWith(expect.objectContaining({
                expectedChallenge: 'challenge-2',
                expectedOrigin: 'https://id.example.com',
                expectedRPID: 'id.example.com',
                requireUserVerification: false,
                credential: expect.objectContaining({
                    id: 'cred-1',
                    publicKey: new Uint8Array([1, 2, 3, 4]),
                    counter: 9,
                    transports: ['internal'],
                }),
            }));
            expect(result).toEqual({ verified: false });
        });
    });
});
