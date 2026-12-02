import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { and, desc, eq } from 'drizzle-orm';
import type { Env } from '../types';
import { createDb } from '../db/client';
import {
    mailAddresses,
    mailDeliveryJobs,
    mailDomains,
    mailMessages,
    mailThreads,
} from '../db/schema';
import { EmailService } from '../services/email';
import { DEFAULT_TENANT_ID } from '../middleware/domain';
import { WorkspaceService } from '../services/workspace';

const mailApi = new Hono<{ Bindings: Env }>();

function mailError(
    c: any,
    status: number,
    error: string,
    message: string,
    extra: Record<string, unknown> = {},
) {
    return c.json({
        error,
        message,
        ...extra,
    }, status);
}

function parsePagination(rawPage: string | null | undefined, rawLimit: string | null | undefined) {
    const page = Math.max(1, parseInt(rawPage ?? '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(rawLimit ?? '50', 10) || 50));
    return {
        page,
        limit,
        offset: (page - 1) * limit,
    };
}

function escapeHtml(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function getWorkspaceId(c: any): string | null {
    return (c.get('workspaceId' as never) as string | null | undefined) ?? null;
}

function hasAnyScope(c: any, allowedScopes: string[]): boolean {
    const authMethod = c.get('authMethod' as never) as string | undefined;
    if (authMethod !== 'oauth_token') {
        return true;
    }

    const grantedScopes = (c.get('tokenScopes' as never) as string[] | undefined) ?? [];
    return allowedScopes.some((scope) => grantedScopes.includes(scope));
}

function requireMailScope(allowedScopes: string[]) {
    return async (c: any, next: () => Promise<void>) => {
        if (!hasAnyScope(c, allowedScopes)) {
            return mailError(
                c,
                403,
                'invalid_scope',
                'The OAuth token is missing the required mail scope for this operation.',
                { requiredScopes: allowedScopes },
            );
        }

        await next();
    };
}

function requireWorkspaceRole(roles: string[]) {
    return async (c: any, next: () => Promise<void>) => {
        const user = c.get('user' as never) as { id?: string; role?: string } | undefined;
        const workspaceId = getWorkspaceId(c);
        const authMethod = c.get('authMethod' as never) as string | undefined;

        if (!workspaceId || !user?.id || authMethod === 'api_key' || user.role === 'super_admin') {
            await next();
            return;
        }

        const db = createDb(c.env.DB);
        const workspaceService = new WorkspaceService(db);
        const allowed = await workspaceService.hasRole(user.id, workspaceId, roles as Array<'owner' | 'admin' | 'member'>);
        if (!allowed) {
            return mailError(
                c,
                403,
                'forbidden',
                'Your workspace role does not permit this mail operation.',
                { requiredRoles: roles },
            );
        }

        await next();
    };
}

function requireWorkspace(c: any): string | Response {
    const workspaceId = getWorkspaceId(c);
    if (!workspaceId) {
        return mailError(
            c,
            400,
            'workspace_required',
            'A workspace_id query parameter or token workspace context is required for mail API requests.',
        );
    }

    return workspaceId;
}

const emailAddressListSchema = z.union([
    z.string().email(),
    z.array(z.string().email()).min(1),
]);

function normalizeAddressInput(value: string | string[] | undefined): string | string[] | undefined {
    if (value === undefined) {
        return undefined;
    }

    return Array.isArray(value) ? value : value;
}

function normalizeOptionalAddressArray(value: string | string[] | undefined): string[] | undefined {
    if (value === undefined) {
        return undefined;
    }

    return Array.isArray(value) ? value : [value];
}

const sendMailSchema = z.object({
    from: z.string().email().optional(),
    to: emailAddressListSchema,
    cc: emailAddressListSchema.optional(),
    bcc: emailAddressListSchema.optional(),
    replyTo: z.string().email().optional(),
    reply_to: z.string().email().optional(),
    subject: z.string().min(1),
    html: z.string().optional(),
    text: z.string().optional(),
    headers: z.record(z.string(), z.string()).optional(),
    tags: z.record(z.string(), z.string()).optional(),
    source: z.string().min(1).max(120).optional(),
}).refine((value) => Boolean(value.html || value.text), {
    message: 'html or text is required',
    path: ['html'],
});

mailApi.post(
    '/send',
    requireMailScope(['mail.send', 'mail.manage']),
    requireWorkspaceRole(['owner', 'admin', 'member']),
    zValidator('json', sendMailSchema),
    async (c) => {
        const workspaceId = requireWorkspace(c);
        if (workspaceId instanceof Response) {
            return workspaceId;
        }

        const body = c.req.valid('json');
        const db = createDb(c.env.DB);
        const emailService = new EmailService(db, c.env.ENCRYPTION_KEY, c.env.EMAIL);
        const sent = await emailService.sendResultForWorkspace(
            DEFAULT_TENANT_ID,
            workspaceId,
            {
                from: body.from,
                to: normalizeAddressInput(body.to) ?? body.to,
                cc: normalizeOptionalAddressArray(body.cc),
                bcc: normalizeOptionalAddressArray(body.bcc),
                replyTo: body.reply_to ?? body.replyTo,
                subject: body.subject,
                html: body.html ?? `<pre>${escapeHtml(body.text ?? '')}</pre>`,
                text: body.text,
                headers: body.headers,
                tags: body.tags,
            },
            body.source ?? 'api.mail.send',
            c.req.header('Idempotency-Key') ?? undefined,
        );

        if (!sent.success) {
            return mailError(
                c,
                502,
                'mail_send_failed',
                'Mail delivery could not be queued or sent with the current provider configuration.',
                {
                    details: sent.errorMessage ?? null,
                },
            );
        }

        return c.json({
            id: sent.id,
            object: 'email',
            from: sent.from,
            to: sent.to,
            cc: sent.cc,
            bcc: sent.bcc,
            reply_to: sent.replyTo,
            subject: sent.subject,
            created_at: sent.createdAt,
            delivery_id: sent.deliveryJobId,
            provider_message_id: sent.providerMessageId,
            status: sent.status,
        });
    },
);

mailApi.get('/threads', requireMailScope(['mail.read', 'mail.reply', 'mail.manage']), requireWorkspaceRole(['owner', 'admin', 'member']), async (c) => {
    const workspaceId = requireWorkspace(c);
    if (workspaceId instanceof Response) {
        return workspaceId;
    }

    const { limit, offset, page } = parsePagination(c.req.query('page'), c.req.query('limit'));
    const db = createDb(c.env.DB);
    const rows = await db
        .select()
        .from(mailThreads)
        .where(eq(mailThreads.workspaceId, workspaceId))
        .orderBy(desc(mailThreads.lastMessageAt))
        .limit(limit)
        .offset(offset);

    return c.json({ threads: rows, pagination: { page, limit } });
});

mailApi.get('/threads/:id', requireMailScope(['mail.read', 'mail.reply', 'mail.manage']), requireWorkspaceRole(['owner', 'admin', 'member']), async (c) => {
    const workspaceId = requireWorkspace(c);
    if (workspaceId instanceof Response) {
        return workspaceId;
    }

    const db = createDb(c.env.DB);
    const threadRows = await db
        .select()
        .from(mailThreads)
        .where(and(eq(mailThreads.id, c.req.param('id')), eq(mailThreads.workspaceId, workspaceId)))
        .limit(1);

    if (threadRows.length === 0) {
        return mailError(c, 404, 'not_found', 'Mail thread not found in this workspace.', { resource: 'thread' });
    }

    const messageRows = await db
        .select()
        .from(mailMessages)
        .where(and(eq(mailMessages.threadId, c.req.param('id')), eq(mailMessages.workspaceId, workspaceId)))
        .orderBy(desc(mailMessages.createdAt))
        .limit(200);

    return c.json({
        thread: {
            ...threadRows[0],
            messages: messageRows,
        },
    });
});

const replyMailSchema = z.object({
    html: z.string().optional(),
    text: z.string().optional(),
    source: z.string().min(1).max(120).optional(),
}).refine((value) => Boolean(value.html || value.text), {
    message: 'html or text is required',
    path: ['html'],
});

mailApi.post(
    '/threads/:id/reply',
    requireMailScope(['mail.reply', 'mail.manage']),
    requireWorkspaceRole(['owner', 'admin', 'member']),
    zValidator('json', replyMailSchema),
    async (c) => {
        const workspaceId = requireWorkspace(c);
        if (workspaceId instanceof Response) {
            return workspaceId;
        }

        const db = createDb(c.env.DB);
        const body = c.req.valid('json');
        const threadRows = await db
            .select()
            .from(mailThreads)
            .where(and(eq(mailThreads.id, c.req.param('id')), eq(mailThreads.workspaceId, workspaceId)))
            .limit(1);

        if (threadRows.length === 0) {
            return mailError(c, 404, 'not_found', 'Mail thread not found in this workspace.', { resource: 'thread' });
        }

        const latestMessageRows = await db
            .select()
            .from(mailMessages)
            .where(and(eq(mailMessages.threadId, c.req.param('id')), eq(mailMessages.workspaceId, workspaceId)))
            .orderBy(desc(mailMessages.createdAt))
            .limit(1);

        if (latestMessageRows.length === 0) {
            return mailError(
                c,
                400,
                'thread_has_no_messages',
                'This thread has no messages to reply to yet.',
                { resource: 'thread' },
            );
        }

        const latestMessage = latestMessageRows[0];
        const recipient = latestMessage.direction === 'inbound'
            ? latestMessage.fromEmail
            : latestMessage.toEmail;
        const subject = /^re:/i.test(latestMessage.subject) ? latestMessage.subject : `Re: ${latestMessage.subject}`;

        const emailService = new EmailService(db, c.env.ENCRYPTION_KEY, c.env.EMAIL);
        const sent = await emailService.sendForWorkspace(
            DEFAULT_TENANT_ID,
            workspaceId,
            {
                to: recipient,
                subject,
                html: body.html ?? `<pre>${escapeHtml(body.text ?? '')}</pre>`,
                text: body.text,
            },
            body.source ?? 'api.mail.reply',
        );

        if (!sent) {
            return mailError(
                c,
                502,
                'mail_reply_failed',
                'Mail reply could not be queued or sent with the current provider configuration.',
            );
        }

        return c.json({ success: true });
    },
);

mailApi.get('/messages/:id', requireMailScope(['mail.read', 'mail.reply', 'mail.manage']), requireWorkspaceRole(['owner', 'admin', 'member']), async (c) => {
    const workspaceId = requireWorkspace(c);
    if (workspaceId instanceof Response) {
        return workspaceId;
    }

    const db = createDb(c.env.DB);
    const rows = await db
        .select()
        .from(mailMessages)
        .where(and(eq(mailMessages.id, c.req.param('id')), eq(mailMessages.workspaceId, workspaceId)))
        .limit(1);

    if (rows.length === 0) {
        return mailError(c, 404, 'not_found', 'Mail message not found in this workspace.', { resource: 'message' });
    }

    return c.json({ message: rows[0] });
});

mailApi.get('/deliveries', requireMailScope(['mail.delivery.read', 'mail.manage']), requireWorkspaceRole(['owner', 'admin', 'member']), async (c) => {
    const workspaceId = requireWorkspace(c);
    if (workspaceId instanceof Response) {
        return workspaceId;
    }

    const { limit, offset, page } = parsePagination(c.req.query('page'), c.req.query('limit'));
    const db = createDb(c.env.DB);
    const rows = await db
        .select()
        .from(mailDeliveryJobs)
        .where(eq(mailDeliveryJobs.workspaceId, workspaceId))
        .orderBy(desc(mailDeliveryJobs.createdAt))
        .limit(limit)
        .offset(offset);

    return c.json({ deliveries: rows, pagination: { page, limit } });
});

mailApi.get('/deliveries/:id', requireMailScope(['mail.delivery.read', 'mail.manage']), requireWorkspaceRole(['owner', 'admin', 'member']), async (c) => {
    const workspaceId = requireWorkspace(c);
    if (workspaceId instanceof Response) {
        return workspaceId;
    }

    const db = createDb(c.env.DB);
    const rows = await db
        .select()
        .from(mailDeliveryJobs)
        .where(and(eq(mailDeliveryJobs.id, c.req.param('id')), eq(mailDeliveryJobs.workspaceId, workspaceId)))
        .limit(1);

    if (rows.length === 0) {
        return mailError(c, 404, 'not_found', 'Mail delivery job not found in this workspace.', { resource: 'delivery' });
    }

    return c.json({ delivery: rows[0] });
});

mailApi.get('/domains', requireMailScope(['mail.settings.read', 'mail.settings.write', 'mail.manage']), requireWorkspaceRole(['owner', 'admin']), async (c) => {
    const workspaceId = requireWorkspace(c);
    if (workspaceId instanceof Response) {
        return workspaceId;
    }

    const db = createDb(c.env.DB);
    const rows = await db
        .select()
        .from(mailDomains)
        .where(eq(mailDomains.workspaceId, workspaceId))
        .orderBy(desc(mailDomains.updatedAt))
        .limit(100);

    return c.json({ domains: rows });
});

mailApi.get('/addresses', requireMailScope(['mail.settings.read', 'mail.settings.write', 'mail.manage']), requireWorkspaceRole(['owner', 'admin']), async (c) => {
    const workspaceId = requireWorkspace(c);
    if (workspaceId instanceof Response) {
        return workspaceId;
    }

    const db = createDb(c.env.DB);
    const rows = await db
        .select()
        .from(mailAddresses)
        .where(eq(mailAddresses.workspaceId, workspaceId))
        .orderBy(desc(mailAddresses.updatedAt))
        .limit(200);

    return c.json({ addresses: rows });
});

export { mailApi };
