import { and, eq } from 'drizzle-orm';
import { emailTemplates } from '../db/schema';
import type { Database } from '../db/client';
import { generateId } from './crypto';

export const EMAIL_TEMPLATE_KEYS = [
    'auth.magic_link',
    'auth.password_reset',
    'auth.email_verification_link',
    'auth.email_verification_code',
    'workspace.invitation',
    'admin.test_email',
] as const;

export type EmailTemplateKey = (typeof EMAIL_TEMPLATE_KEYS)[number];

export type TemplateVariables = Record<string, unknown>;

export interface EmailTemplateDefinition {
    key: EmailTemplateKey;
    name: string;
    description: string | null;
    subjectTemplate: string;
    htmlTemplate: string;
    textTemplate: string;
    variables: string[];
    enabled: boolean;
}

export interface EmailTemplateRenderResult extends EmailTemplateDefinition {
    subject: string;
    html: string;
    text: string;
}

interface EmailTemplateRow {
    id: string;
    tenantId: string;
    key: string;
    name: string | null;
    description: string | null;
    subjectTemplate: string | null;
    htmlTemplate: string | null;
    textTemplate: string | null;
    variablesJson: string | null;
    enabled: number | null;
    createdAt: number;
    updatedAt: number;
}

interface TemplateSeed extends Omit<EmailTemplateDefinition, 'enabled'> {
    enabled: boolean;
}

const DEFAULT_TEMPLATES: Record<EmailTemplateKey, TemplateSeed> = {
    'auth.magic_link': {
        key: 'auth.magic_link',
        name: 'Magic link',
        description: 'Email sent when a user signs in with a magic link.',
        subjectTemplate: 'Sign in to {{tenantName}}',
        htmlTemplate: '<p>Sign in to {{tenantName}} using <a href="{{magicLinkUrl}}">this link</a>.</p>',
        textTemplate: 'Sign in to {{tenantName}} using this link: {{magicLinkUrl}}',
        variables: ['tenantName', 'magicLinkUrl'],
        enabled: true,
    },
    'auth.password_reset': {
        key: 'auth.password_reset',
        name: 'Password reset',
        description: 'Email sent when a user requests a password reset.',
        subjectTemplate: 'Reset your password for {{tenantName}}',
        htmlTemplate: '<p>Reset your password for {{tenantName}} using <a href="{{resetUrl}}">this link</a>.</p>',
        textTemplate: 'Reset your password for {{tenantName}} using this link: {{resetUrl}}',
        variables: ['tenantName', 'resetUrl'],
        enabled: true,
    },
    'auth.email_verification_link': {
        key: 'auth.email_verification_link',
        name: 'Email verification link',
        description: 'Email sent to verify an email address with a link.',
        subjectTemplate: 'Verify your email for {{tenantName}}',
        htmlTemplate: '<p>Verify your email for {{tenantName}} using <a href="{{verificationUrl}}">this link</a>.</p>',
        textTemplate: 'Verify your email for {{tenantName}} using this link: {{verificationUrl}}',
        variables: ['tenantName', 'verificationUrl'],
        enabled: true,
    },
    'auth.email_verification_code': {
        key: 'auth.email_verification_code',
        name: 'Email verification code',
        description: 'Email sent to verify an email address with a code.',
        subjectTemplate: 'Your verification code for {{tenantName}}',
        htmlTemplate: '<p>Your verification code for {{tenantName}} is <strong>{{verificationCode}}</strong>.</p>',
        textTemplate: 'Your verification code for {{tenantName}} is {{verificationCode}}',
        variables: ['tenantName', 'verificationCode'],
        enabled: true,
    },
    'workspace.invitation': {
        key: 'workspace.invitation',
        name: 'Workspace invitation',
        description: 'Email sent when a user is invited to a workspace.',
        subjectTemplate: 'You are invited to {{workspaceName}}',
        htmlTemplate: '<p>You are invited to {{workspaceName}} by {{inviterName}}. Join here: <a href="{{inviteUrl}}">{{inviteUrl}}</a></p>',
        textTemplate: 'You are invited to {{workspaceName}} by {{inviterName}}. Join here: {{inviteUrl}}',
        variables: ['workspaceName', 'inviterName', 'inviteUrl'],
        enabled: true,
    },
    'admin.test_email': {
        key: 'admin.test_email',
        name: 'Test email',
        description: 'Simple test email for admin delivery checks.',
        subjectTemplate: 'Test email from {{tenantName}}',
        htmlTemplate: '<p>This is a test email from {{tenantName}}.</p>',
        textTemplate: 'This is a test email from {{tenantName}}.',
        variables: ['tenantName'],
        enabled: true,
    },
};

function interpolate(template: string, variables: TemplateVariables): string {
    return template.replace(/{{\s*([a-zA-Z0-9_.-]+)\s*}}/g, (_match, name: string) => {
        const value = variables[name];
        if (value === null || value === undefined) return '';
        return String(value);
    });
}

function cloneDefaultTemplate(template: TemplateSeed): EmailTemplateDefinition {
    return {
        ...template,
        variables: [...template.variables],
    };
}

function parseVariablesJson(raw: string | null, fallback: string[]): string[] {
    if (!raw) return [...fallback];

    try {
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [...fallback];
        return parsed.map((value) => String(value));
    } catch {
        return [...fallback];
    }
}

function fromRow(row: EmailTemplateRow, fallback: EmailTemplateDefinition): EmailTemplateDefinition {
    return {
        key: fallback.key,
        name: row.name ?? fallback.name,
        description: row.description ?? fallback.description,
        subjectTemplate: row.subjectTemplate ?? fallback.subjectTemplate,
        htmlTemplate: row.htmlTemplate ?? fallback.htmlTemplate,
        textTemplate: row.textTemplate ?? fallback.textTemplate,
        variables: parseVariablesJson(row.variablesJson, fallback.variables),
        enabled: row.enabled === null || row.enabled === undefined ? fallback.enabled : row.enabled !== 0,
    };
}

function renderDefinition(template: EmailTemplateDefinition, variables: TemplateVariables): EmailTemplateRenderResult {
    return {
        ...template,
        variables: [...template.variables],
        subject: interpolate(template.subjectTemplate, variables),
        html: interpolate(template.htmlTemplate, variables),
        text: interpolate(template.textTemplate, variables),
    };
}

export class EmailTemplateService {
    constructor(private db: Database) {}

    listDefaultTemplates(): EmailTemplateDefinition[] {
        return EMAIL_TEMPLATE_KEYS.map((key) => cloneDefaultTemplate(DEFAULT_TEMPLATES[key]));
    }

    getDefaultTemplate(key: EmailTemplateKey): EmailTemplateDefinition | null {
        const template = DEFAULT_TEMPLATES[key];
        return template ? cloneDefaultTemplate(template) : null;
    }

    async resolveTemplate(tenantId: string, key: EmailTemplateKey): Promise<EmailTemplateDefinition | null> {
        const fallback = this.getDefaultTemplate(key);
        if (!fallback) return null;

        const rows = await this.db
            .select()
            .from(emailTemplates)
            .where(and(eq(emailTemplates.tenantId, tenantId), eq(emailTemplates.key, key)))
            .limit(1);

        const row = (rows[0] as EmailTemplateRow | undefined) ?? null;
        return row ? fromRow(row, fallback) : fallback;
    }

    async renderTemplate(
        tenantId: string,
        key: EmailTemplateKey,
        variables: TemplateVariables,
    ): Promise<EmailTemplateRenderResult | null> {
        const template = await this.resolveTemplate(tenantId, key);
        return template ? renderDefinition(template, variables) : null;
    }

    previewTemplate(
        template: EmailTemplateDefinition,
        variables: TemplateVariables,
    ): EmailTemplateRenderResult {
        return renderDefinition({
            ...template,
            variables: [...template.variables],
        }, variables);
    }

    async saveTemplateOverride(
        tenantId: string,
        template: EmailTemplateDefinition,
    ): Promise<void> {
        const now = Math.floor(Date.now() / 1000);
        await this.db
            .delete(emailTemplates)
            .where(and(eq(emailTemplates.tenantId, tenantId), eq(emailTemplates.key, template.key)));

        await this.db.insert(emailTemplates).values({
            id: generateId(),
            tenantId,
            key: template.key,
            name: template.name,
            description: template.description,
            subjectTemplate: template.subjectTemplate,
            htmlTemplate: template.htmlTemplate,
            textTemplate: template.textTemplate,
            variablesJson: JSON.stringify(template.variables),
            enabled: template.enabled ? 1 : 0,
            createdAt: now,
            updatedAt: now,
        });
    }

    async resetTemplateOverride(tenantId: string, key: EmailTemplateKey): Promise<void> {
        await this.db
            .delete(emailTemplates)
            .where(and(eq(emailTemplates.tenantId, tenantId), eq(emailTemplates.key, key)));
    }
}
