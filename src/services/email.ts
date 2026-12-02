import type { Database } from '../db/client';
import { emailProviders } from '../db/schema';
import { eq, and, desc, isNull } from 'drizzle-orm';
import { decrypt } from './crypto';
import { EmailTemplateService, type EmailTemplateKey, type TemplateVariables } from './email-template';
import { EmailLogService, type EmailLogStatus } from './email-log';
import { MailAddressService, extractEmailAddress } from './mail-address';
import { MailDeliveryJobService } from './mail-delivery-job';
import { MailThreadService } from './mail-thread';
import { SYSTEM_WORKSPACE_ID } from '../policies/platform';
import { isAllowedCloudflareFromEmail } from '../config/cloudflare-email';

type EmailAddressInput = string | string[];

interface EmailOptions {
    from?: string;
    to: EmailAddressInput;
    cc?: EmailAddressInput;
    bcc?: EmailAddressInput;
    replyTo?: string;
    subject: string;
    html: string;
    text?: string;
    headers?: Record<string, string>;
    tags?: Record<string, string>;
}

interface EmailProvider {
    id: string;
    workspaceId: string | null;
    type: string;
    apiKeyEncrypted: string | null;
    smtpHost: string | null;
    smtpPort: number | null;
    smtpUser: string | null;
    smtpPasswordEncrypted: string | null;
    fromEmail: string;
    fromName: string | null;
}

interface SendContext {
    source: string;
    templateKey?: EmailTemplateKey | null;
}

interface ProviderSendOutcome {
    status: EmailLogStatus;
    success: boolean;
    providerMessageId?: string | null;
    statusCode?: number | null;
    errorMessage?: string | null;
    responseBody?: string | null;
    metadata?: Record<string, unknown> | null;
}

export interface WorkspaceEmailSendResult {
    success: boolean;
    id: string | null;
    deliveryJobId: string | null;
    providerMessageId: string | null;
    from: string | null;
    to: string[];
    cc: string[];
    bcc: string[];
    replyTo: string | null;
    subject: string;
    createdAt: number;
    status: EmailLogStatus;
    errorMessage?: string | null;
}

type EmailBinding = Pick<SendEmail, 'send'>;

function normalizeRecipientList(value: EmailAddressInput | undefined): string[] {
    if (!value) {
        return [];
    }

    const list = Array.isArray(value) ? value : [value];
    return list
        .map((entry) => extractEmailAddress(entry))
        .filter((entry): entry is string => Boolean(entry));
}

function toEmailBindingValue(value: string[]): string | string[] | undefined {
    if (value.length === 0) {
        return undefined;
    }

    return value.length === 1 ? value[0] : value;
}

function safeJsonParse(value: string): Record<string, unknown> | null {
    try {
        const parsed = JSON.parse(value);
        return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : null;
    } catch {
        return null;
    }
}

function extractProviderMessageId(value: unknown): string | null {
    if (!value || typeof value !== 'object') return null;
    const candidate = value as Record<string, unknown>;

    for (const key of ['messageId', 'message_id', 'id']) {
        const id = candidate[key];
        if (typeof id === 'string' && id.length > 0) {
            return id;
        }
    }

    return null;
}

function normalizeMetadata(value: unknown): Record<string, unknown> | null {
    if (!value) return null;
    if (value instanceof Error) {
        return {
            name: value.name,
            message: value.message,
        };
    }
    if (typeof value === 'object') {
        return value as Record<string, unknown>;
    }
    return {
        value: String(value),
    };
}

async function readResponseText(response: { text?: () => Promise<string> } | null | undefined): Promise<string> {
    if (response && typeof response.text === 'function') {
        return response.text();
    }

    return '';
}

function buildSyntheticMessageId(seed: string): string {
    const normalizedSeed = seed.replace(/[^a-zA-Z0-9._-]+/g, '-');
    return `<${normalizedSeed}.${crypto.randomUUID()}@mail.worker.invalid>`;
}

/**
 * Email Service - supports Cloudflare Email Sending, Resend, Mailgun, SendGrid, and SMTP
 */
export class EmailService {
    private templateService: EmailTemplateService;
    private emailLogService: EmailLogService;
    private activeSendContext: SendContext | null = null;

    constructor(
        private db: Database,
        private encryptionKey: string,
        private emailBinding?: EmailBinding
    ) {
        this.templateService = new EmailTemplateService(db);
        this.emailLogService = new EmailLogService(db);
    }

    /**
     * Get the enabled email provider for a tenant
     */
    async getProvider(tenantId: string, workspaceId?: string | null): Promise<EmailProvider | null> {
        if (workspaceId) {
            const workspaceRows = await this.db
                .select()
                .from(emailProviders)
                .where(and(
                    eq(emailProviders.tenantId, tenantId),
                    eq(emailProviders.workspaceId, workspaceId),
                    eq(emailProviders.enabled, 1),
                ))
                .orderBy(desc(emailProviders.updatedAt), desc(emailProviders.createdAt))
                .limit(1);

            if (workspaceRows.length > 0) {
                return workspaceRows[0];
            }
        }

        const tenantRows = await this.db
            .select()
            .from(emailProviders)
            .where(and(
                eq(emailProviders.tenantId, tenantId),
                isNull(emailProviders.workspaceId),
                eq(emailProviders.enabled, 1),
            ))
            .orderBy(desc(emailProviders.updatedAt), desc(emailProviders.createdAt))
            .limit(1);

        if (tenantRows.length > 0) {
            return tenantRows[0];
        }

        const rows = await this.db
            .select()
            .from(emailProviders)
            .where(and(eq(emailProviders.tenantId, tenantId), eq(emailProviders.enabled, 1)))
            .orderBy(desc(emailProviders.updatedAt), desc(emailProviders.createdAt))
            .limit(1);

        return rows.length > 0 ? rows[0] : null;
    }

    /**
     * Send an email using the tenant's configured provider
     */
    async send(tenantId: string, options: EmailOptions): Promise<boolean> {
        const result = await this.sendDetailedWithLogging(tenantId, options, this.activeSendContext ?? { source: 'send' });
        return result.success;
    }

    async sendForWorkspace(
        tenantId: string,
        workspaceId: string,
        options: EmailOptions,
        source: string = 'api.mail.send',
    ): Promise<boolean> {
        const result = await this.sendResultForWorkspace(tenantId, workspaceId, options, source);
        return result.success;
    }

    async sendResultForWorkspace(
        tenantId: string,
        workspaceId: string,
        options: EmailOptions,
        source: string = 'api.mail.send',
        _idempotencyKey?: string,
    ): Promise<WorkspaceEmailSendResult> {
        const previousContext = this.activeSendContext;
        this.activeSendContext = { source };
        try {
            return await this.sendDetailedWithLogging(tenantId, options, this.activeSendContext, workspaceId);
        } finally {
            this.activeSendContext = previousContext;
        }
    }

    private async sendDetailedWithLogging(
        tenantId: string,
        options: EmailOptions,
        context: SendContext,
        workspaceIdOverride?: string | null,
    ): Promise<WorkspaceEmailSendResult> {
        const provider = await this.getProvider(tenantId, workspaceIdOverride);
        const now = Math.floor(Date.now() / 1000);
        const workspaceId = workspaceIdOverride ?? provider?.workspaceId ?? SYSTEM_WORKSPACE_ID;
        const requestedFromAddress = extractEmailAddress(options.from);
        const replyToAddress = extractEmailAddress(options.replyTo);
        const recipientAddresses = normalizeRecipientList(options.to);
        const ccAddresses = normalizeRecipientList(options.cc);
        const bccAddresses = normalizeRecipientList(options.bcc);
        const configuredFromAddress = provider?.fromEmail ? extractEmailAddress(provider.fromEmail) : null;
        const addressService = new MailAddressService(this.db);
        const deliveryJobService = new MailDeliveryJobService(this.db);
        const threadService = new MailThreadService(this.db);

        let deliveryJobId: string | null = null;
        let senderAddressId: string | null = null;
        let resolvedFromAddress = configuredFromAddress ?? requestedFromAddress ?? null;

        let outcome: ProviderSendOutcome = {
            status: 'failed_preflight',
            success: false,
            errorMessage: `No email provider configured for tenant ${tenantId}`,
        };

        if (provider) {
            try {
                let senderMailbox = requestedFromAddress && requestedFromAddress !== configuredFromAddress
                    ? await addressService.findByWorkspaceAndAddress(workspaceId, requestedFromAddress)
                    : null;

                if (requestedFromAddress && requestedFromAddress !== configuredFromAddress) {
                    if (!senderMailbox || senderMailbox.enabled !== 1 || senderMailbox.verified !== 1) {
                        throw new Error('Requested from address must be an enabled, verified workspace mail address');
                    }
                    resolvedFromAddress = senderMailbox.address;
                }

                if (!senderMailbox) {
                    senderMailbox = await addressService.ensureAddress({
                        workspaceId,
                        address: resolvedFromAddress ?? provider.fromEmail,
                        kind: 'from',
                        routeType: 'outbound',
                        routeValue: provider.id,
                        enabled: true,
                        verified: true,
                        defaultReplyTo: true,
                        providerType: provider.type,
                    });
                }

                senderAddressId = senderMailbox.id;
                deliveryJobId = await deliveryJobService.enqueue({
                    workspaceId,
                    addressId: senderMailbox.id,
                    templateKey: context.templateKey ?? 'manual.send',
                    payloadJson: {
                        from: resolvedFromAddress,
                        to: recipientAddresses,
                        cc: ccAddresses,
                        bcc: bccAddresses,
                        replyTo: replyToAddress,
                        subject: options.subject,
                        source: context.source,
                        headers: options.headers ?? {},
                        tags: options.tags ?? {},
                    },
                    providerType: provider.type,
                    idempotencyKey: `${tenantId}:${context.source}:${now}:${crypto.randomUUID()}`,
                });
                await deliveryJobService.markProcessing(deliveryJobId);

                const effectiveProvider = resolvedFromAddress
                    ? { ...provider, fromEmail: resolvedFromAddress }
                    : provider;
                const normalizedOptions: EmailOptions = {
                    ...options,
                    to: recipientAddresses,
                    cc: ccAddresses.length > 0 ? ccAddresses : undefined,
                    bcc: bccAddresses.length > 0 ? bccAddresses : undefined,
                    replyTo: replyToAddress ?? undefined,
                    headers: options.headers,
                };

                switch (provider.type) {
                    case 'cloudflare':
                        outcome = await this.sendWithCloudflare(effectiveProvider, normalizedOptions);
                        break;
                    case 'resend':
                        outcome = await this.sendWithResend(effectiveProvider, normalizedOptions);
                        break;
                    case 'mailgun':
                        outcome = await this.sendWithMailgun(effectiveProvider, normalizedOptions);
                        break;
                    case 'sendgrid':
                        outcome = await this.sendWithSendGrid(effectiveProvider, normalizedOptions);
                        break;
                    case 'smtp':
                        outcome = {
                            status: 'failed_preflight',
                            success: false,
                            errorMessage: 'SMTP is not supported in Cloudflare Workers',
                        };
                        break;
                    default:
                        outcome = {
                            status: 'failed_preflight',
                            success: false,
                            errorMessage: `Unknown email provider type: ${provider.type}`,
                        };
                        break;
                }
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                outcome = {
                    status: 'failed_preflight',
                    success: false,
                    errorMessage: message,
                };
            }
        }

        if (provider && senderAddressId && deliveryJobId) {
            try {
                if (outcome.success) {
                    await deliveryJobService.markSent(deliveryJobId, outcome.providerMessageId ?? buildSyntheticMessageId(deliveryJobId));
                } else {
                    await deliveryJobService.markFailed(deliveryJobId, outcome.errorMessage ?? outcome.status);
                }
            } catch (error) {
                console.error('Mail delivery job update error:', error);
            }
        }

        try {
            await this.emailLogService.record({
                tenantId,
                workspaceId,
                recipientEmail: recipientAddresses.join(', '),
                senderEmail: resolvedFromAddress ?? provider?.fromEmail ?? null,
                subject: options.subject,
                providerType: provider?.type ?? null,
                templateKey: context.templateKey ?? null,
                source: context.source,
                status: outcome.status,
                success: outcome.success,
                statusCode: outcome.statusCode ?? null,
                providerMessageId: outcome.providerMessageId ?? null,
                errorMessage: outcome.errorMessage ?? null,
                responseBody: outcome.responseBody ?? null,
                metadata: outcome.metadata ?? null,
                attempts: 1,
                createdAt: now,
                completedAt: now,
            });
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            console.error('Email log error:', message);
        }

        if (provider && resolvedFromAddress) {
            try {
                await threadService.recordMessage({
                    workspaceId,
                    direction: 'outbound',
                    messageId: outcome.providerMessageId ?? buildSyntheticMessageId(deliveryJobId ?? provider.id),
                    fromEmail: resolvedFromAddress,
                    toEmail: recipientAddresses.join(', '),
                    subject: options.subject,
                    textBody: options.text ?? null,
                    htmlBody: options.html ?? null,
                    headersJson: {
                        source: context.source,
                        templateKey: context.templateKey ?? null,
                        providerType: provider.type,
                        deliveryJobId,
                        cc: ccAddresses,
                        bcc: bccAddresses,
                        replyTo: replyToAddress,
                        headers: options.headers ?? {},
                        tags: options.tags ?? {},
                    },
                    rawStorageKey: null,
                    status: outcome.success ? 'sent' : outcome.status,
                    createdAt: now,
                });
            } catch (error) {
                console.error('Mail thread record error:', error);
            }
        }

        if (!outcome.success && outcome.errorMessage) {
            console.error(outcome.errorMessage);
        }

        return {
            success: outcome.success,
            id: deliveryJobId,
            deliveryJobId,
            providerMessageId: outcome.providerMessageId ?? null,
            from: resolvedFromAddress ?? provider?.fromEmail ?? null,
            to: recipientAddresses,
            cc: ccAddresses,
            bcc: bccAddresses,
            replyTo: replyToAddress ?? null,
            subject: options.subject,
            createdAt: now,
            status: outcome.status,
            errorMessage: outcome.errorMessage ?? null,
        };
    }

    private async sendTemplated(
        tenantId: string,
        key: EmailTemplateKey,
        to: string,
        variables: TemplateVariables,
        source: string,
        workspaceId?: string | null,
    ): Promise<boolean> {
        const rendered = await this.templateService.renderTemplate(tenantId, key, variables);
        if (!rendered) {
            console.error(`No email template available for ${tenantId}:${key}`);
            return false;
        }

        const previousContext = this.activeSendContext;
        this.activeSendContext = { source, templateKey: key };
        try {
            if (workspaceId) {
                return await this.sendForWorkspace(tenantId, workspaceId, {
                    to,
                    subject: rendered.subject,
                    html: rendered.html,
                    text: rendered.text,
                }, source);
            }

            return await this.send(tenantId, {
                to,
                subject: rendered.subject,
                html: rendered.html,
                text: rendered.text,
            });
        } finally {
            this.activeSendContext = previousContext;
        }
    }

    /**
     * Send with Cloudflare Email Sending binding
     */
    private async sendWithCloudflare(provider: EmailProvider, options: EmailOptions): Promise<ProviderSendOutcome> {
        if (!this.emailBinding) {
            return {
                status: 'failed_preflight',
                success: false,
                errorMessage: 'Cloudflare Email binding is not configured',
            };
        }

        if (!isAllowedCloudflareFromEmail(provider.fromEmail)) {
            return {
                status: 'failed_preflight',
                success: false,
                errorMessage: 'Cloudflare Email sender must be one of the platform-approved sender addresses',
            };
        }

        try {
            const result = await this.emailBinding.send({
                from: provider.fromName
                    ? { email: provider.fromEmail, name: provider.fromName }
                    : provider.fromEmail,
                to: toEmailBindingValue(normalizeRecipientList(options.to)) ?? [],
                cc: toEmailBindingValue(normalizeRecipientList(options.cc)),
                bcc: toEmailBindingValue(normalizeRecipientList(options.bcc)),
                replyTo: options.replyTo,
                subject: options.subject,
                html: options.html,
                text: options.text,
                headers: options.headers,
            });
            return {
                status: 'sent',
                success: true,
                providerMessageId: extractProviderMessageId(result),
                metadata: {
                    providerResponse: normalizeMetadata(result),
                },
            };
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            return {
                status: 'failed_provider',
                success: false,
                errorMessage: message,
                metadata: {
                    providerResponse: normalizeMetadata(error),
                },
            };
        }
    }

    /**
     * Send with Resend API
     */
    private async sendWithResend(provider: EmailProvider, options: EmailOptions): Promise<ProviderSendOutcome> {
        if (!provider.apiKeyEncrypted) {
            return {
                status: 'failed_preflight',
                success: false,
                errorMessage: 'Resend provider is missing an API key',
            };
        }

        const apiKey = await decrypt(provider.apiKeyEncrypted, this.encryptionKey);

        try {
            const response = await fetch('https://api.resend.com/emails', {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${apiKey}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    from: provider.fromName
                        ? `${provider.fromName} <${provider.fromEmail}>`
                        : provider.fromEmail,
                    to: toEmailBindingValue(normalizeRecipientList(options.to)),
                    cc: toEmailBindingValue(normalizeRecipientList(options.cc)),
                    bcc: toEmailBindingValue(normalizeRecipientList(options.bcc)),
                    reply_to: options.replyTo,
                    subject: options.subject,
                    html: options.html,
                    text: options.text,
                    headers: options.headers,
                }),
            });

            const responseBody = await readResponseText(response);
            if (!response.ok) {
                return {
                    status: 'failed_provider',
                    success: false,
                    statusCode: response.status ?? 0,
                    errorMessage: responseBody || `Resend request failed with status ${response.status}`,
                    responseBody,
                };
            }

            const parsed = safeJsonParse(responseBody);
            return {
                status: 'sent',
                success: true,
                providerMessageId: typeof parsed?.id === 'string' ? parsed.id : null,
                statusCode: response.status,
                responseBody,
                metadata: {
                    providerResponse: parsed ?? responseBody,
                },
            };
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            return {
                status: 'failed_provider',
                success: false,
                errorMessage: message,
            };
        }
    }

    /**
     * Send with Mailgun API
     */
    private async sendWithMailgun(provider: EmailProvider, options: EmailOptions): Promise<ProviderSendOutcome> {
        if (!provider.apiKeyEncrypted) {
            return {
                status: 'failed_preflight',
                success: false,
                errorMessage: 'Mailgun provider is missing an API key',
            };
        }

        const apiKey = await decrypt(provider.apiKeyEncrypted, this.encryptionKey);

        // Extract domain from fromEmail
        const domain = provider.fromEmail.split('@')[1];

        const formData = new FormData();
        formData.append('from', provider.fromName
            ? `${provider.fromName} <${provider.fromEmail}>`
            : provider.fromEmail);
        formData.append('to', normalizeRecipientList(options.to).join(','));
        if (normalizeRecipientList(options.cc).length > 0) formData.append('cc', normalizeRecipientList(options.cc).join(','));
        if (normalizeRecipientList(options.bcc).length > 0) formData.append('bcc', normalizeRecipientList(options.bcc).join(','));
        if (options.replyTo) formData.append('h:Reply-To', options.replyTo);
        Object.entries(options.headers ?? {}).forEach(([key, value]) => formData.append(`h:${key}`, value));
        formData.append('subject', options.subject);
        formData.append('html', options.html);
        if (options.text) formData.append('text', options.text);

        try {
            const response = await fetch(`https://api.mailgun.net/v3/${domain}/messages`, {
                method: 'POST',
                headers: {
                    'Authorization': `Basic ${btoa(`api:${apiKey}`)}`,
                },
                body: formData,
            });

            const responseBody = await readResponseText(response);
            if (!response.ok) {
                return {
                    status: 'failed_provider',
                    success: false,
                    statusCode: response.status ?? 0,
                    errorMessage: responseBody || `Mailgun request failed with status ${response.status}`,
                    responseBody,
                };
            }

            const parsed = safeJsonParse(responseBody);
            return {
                status: 'sent',
                success: true,
                providerMessageId: typeof parsed?.id === 'string' ? parsed.id : null,
                statusCode: response.status,
                responseBody,
                metadata: {
                    providerResponse: parsed ?? responseBody,
                },
            };
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            return {
                status: 'failed_provider',
                success: false,
                errorMessage: message,
            };
        }
    }

    /**
     * Send with SendGrid API
     */
    private async sendWithSendGrid(provider: EmailProvider, options: EmailOptions): Promise<ProviderSendOutcome> {
        if (!provider.apiKeyEncrypted) {
            return {
                status: 'failed_preflight',
                success: false,
                errorMessage: 'SendGrid provider is missing an API key',
            };
        }

        const apiKey = await decrypt(provider.apiKeyEncrypted, this.encryptionKey);

        try {
            const response = await fetch('https://api.sendgrid.com/v3/mail/send', {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${apiKey}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    personalizations: [{
                        to: normalizeRecipientList(options.to).map((email) => ({ email })),
                        ...(normalizeRecipientList(options.cc).length > 0
                            ? { cc: normalizeRecipientList(options.cc).map((email) => ({ email })) }
                            : {}),
                        ...(normalizeRecipientList(options.bcc).length > 0
                            ? { bcc: normalizeRecipientList(options.bcc).map((email) => ({ email })) }
                            : {}),
                    }],
                    from: {
                        email: provider.fromEmail,
                        name: provider.fromName ?? undefined,
                    },
                    reply_to: options.replyTo ? { email: options.replyTo } : undefined,
                    headers: options.headers,
                    subject: options.subject,
                    content: [
                        { type: 'text/html', value: options.html },
                        ...(options.text ? [{ type: 'text/plain', value: options.text }] : []),
                    ],
                }),
            });

            const responseBody = await readResponseText(response);
            if (!response.ok) {
                return {
                    status: 'failed_provider',
                    success: false,
                    statusCode: response.status ?? 0,
                    errorMessage: responseBody || `SendGrid request failed with status ${response.status}`,
                    responseBody,
                };
            }

            return {
                status: 'sent',
                success: true,
                providerMessageId: response.headers.get('x-message-id'),
                statusCode: response.status,
                responseBody,
                metadata: {
                    providerResponse: responseBody || null,
                    responseHeaders: {
                        'x-message-id': response.headers.get('x-message-id'),
                    },
                },
            };
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            return {
                status: 'failed_provider',
                success: false,
                errorMessage: message,
            };
        }
    }

    /**
     * Send magic link email
     */
    async sendMagicLink(
        tenantId: string,
        email: string,
        magicLinkUrl: string,
        tenantName: string,
        workspaceId?: string | null,
    ): Promise<boolean> {
        return this.sendTemplated(tenantId, 'auth.magic_link', email, {
            tenantName,
            magicLinkUrl,
        }, 'sendMagicLink', workspaceId);
    }

    /**
     * Send email verification
     */
    async sendVerificationEmail(
        tenantId: string,
        email: string,
        verifyUrl: string,
        tenantName: string,
        workspaceId?: string | null,
    ): Promise<boolean> {
        return this.sendTemplated(tenantId, 'auth.email_verification_link', email, {
            tenantName,
            verificationUrl: verifyUrl,
        }, 'sendVerificationEmail', workspaceId);
    }

    /**
     * Send a 6-digit verification code email
     */
    async sendVerificationCode(
        tenantId: string,
        email: string,
        code: string,
        tenantName: string,
        workspaceId?: string | null,
    ): Promise<boolean> {
        return this.sendTemplated(tenantId, 'auth.email_verification_code', email, {
            tenantName,
            verificationCode: code,
        }, 'sendVerificationCode', workspaceId);
    }

    async sendPasswordReset(
        tenantId: string,
        email: string,
        resetUrl: string,
        tenantName: string,
        workspaceId?: string | null,
    ): Promise<boolean> {
        return this.sendTemplated(tenantId, 'auth.password_reset', email, {
            tenantName,
            resetUrl,
        }, 'sendPasswordReset', workspaceId);
    }

    async sendWorkspaceInvitation(
        tenantId: string,
        email: string,
        inviteUrl: string,
        workspaceName: string,
        inviterName: string,
        workspaceId?: string | null,
    ): Promise<boolean> {
        return this.sendTemplated(tenantId, 'workspace.invitation', email, {
            workspaceName,
            inviterName,
            inviteUrl,
        }, 'sendWorkspaceInvitation', workspaceId);
    }

    async sendTestEmail(
        tenantId: string,
        email: string,
        tenantName: string,
        workspaceId?: string | null,
    ): Promise<boolean> {
        return this.sendTemplated(tenantId, 'admin.test_email', email, {
            tenantName,
        }, 'sendTestEmail', workspaceId);
    }
}
