/**
 * Audit Log Service - Track user actions for security and compliance
 */
import { auditLogs } from '../db/schema';
import { generateId } from './crypto';
import { createDb } from '../db/client';
import type { D1Database } from '@cloudflare/workers-types';

export type AuditAction =
    | 'login'
    | 'logout'
    | 'register'
    | 'verify_email'
    | 'password_change'
    | 'password_reset_request'
    | 'mfa_setup'
    | 'mfa_disable'
    | 'user_update'
    | 'user_delete'
    | 'user_promote'
    | 'user_demote'
    | 'session_revoke'
    | 'oauth_login'
    | 'oauth_refresh'
    | 'oauth_client_updated'
    | 'oauth_client_deleted'
    | 'oauth_client_secret_regenerated'
    | 'settings_updated'
    | 'email_provider_saved'
    | 'email_provider_disabled'
    | 'webhook_deleted'
    | 'workspace_created'
    | 'workspace_member_added'
    | 'workspace_member_removed'
    | 'workspace_member_banned'
    | 'workspace_member_unbanned';

export interface AuditLogEntry {
    userId?: string;
    workspaceId?: string;
    action: AuditAction;
    ipAddress?: string;
    userAgent?: string;
    metadata?: Record<string, unknown>;
}

export class AuditService {
    private db: ReturnType<typeof createDb>;

    constructor(d1: D1Database) {
        this.db = createDb(d1);
    }

    async log(entry: AuditLogEntry): Promise<void> {
        const now = Math.floor(Date.now() / 1000);

        await this.db.insert(auditLogs).values({
            id: generateId(),
            tenantId: 'default',
            workspaceId: entry.workspaceId ?? null,
            userId: entry.userId ?? null,
            action: entry.action,
            ipAddress: entry.ipAddress ?? null,
            userAgent: entry.userAgent ?? null,
            metadata: entry.metadata ? JSON.stringify(entry.metadata) : null,
            createdAt: now,
        });
    }
}
