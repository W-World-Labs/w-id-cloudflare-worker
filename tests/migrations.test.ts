import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';

function getColumnNames(db: DatabaseSync, table: string): string[] {
    const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    return rows.map((row) => row.name);
}

describe('database migrations', () => {
    it('applies every drizzle migration cleanly on a fresh database', () => {
        const db = new DatabaseSync(':memory:');
        const migrationFiles = fs
            .readdirSync(path.resolve('drizzle'))
            .filter((file) => file.endsWith('.sql'))
            .sort();

        expect(() => {
            for (const file of migrationFiles) {
                const sql = fs.readFileSync(path.resolve('drizzle', file), 'utf8');
                db.exec(sql);
            }
        }).not.toThrow();

        expect(getColumnNames(db, 'users')).toEqual(
            expect.arrayContaining(['uid', 'tier', 'mfa_backup_codes']),
        );
        expect(getColumnNames(db, 'workspace_members')).toEqual(
            expect.arrayContaining(['status', 'tier']),
        );
        expect(getColumnNames(db, 'oauth_clients')).toContain('token_endpoint_auth_method');
        expect(getColumnNames(db, 'email_templates')).toEqual(
            expect.arrayContaining(['key', 'subject_template', 'html_template', 'text_template', 'variables_json']),
        );
        expect(getColumnNames(db, 'email_logs')).toEqual(
            expect.arrayContaining([
                'tenant_id',
                'recipient_email',
                'sender_email',
                'subject',
                'provider_type',
                'source',
                'status',
                'provider_message_id',
                'attempts',
                'created_at',
                'completed_at',
            ]),
        );
        expect(getColumnNames(db, 'inbound_emails')).toEqual(
            expect.arrayContaining([
                'tenant_id',
                'route_address',
                'sender_email',
                'subject',
                'message_id',
                'raw_size',
                'headers_json',
                'raw_storage_key',
                'text_body',
                'html_body',
                'status',
                'rejection_reason',
                'forwarded_to',
                'created_at',
                'processed_at',
            ]),
        );
        expect(getColumnNames(db, 'mail_threads')).toEqual(
            expect.arrayContaining([
                'workspace_id',
                'subject_normalized',
                'last_message_at',
                'message_count',
                'created_at',
                'updated_at',
            ]),
        );
        expect(getColumnNames(db, 'mail_messages')).toEqual(
            expect.arrayContaining([
                'thread_id',
                'workspace_id',
                'direction',
                'message_id',
                'in_reply_to',
                'references_json',
                'from_email',
                'to_email',
                'subject',
                'text_body',
                'html_body',
                'headers_json',
                'raw_storage_key',
                'status',
                'created_at',
            ]),
        );
        expect(getColumnNames(db, 'mail_delivery_jobs')).toEqual(
            expect.arrayContaining([
                'workspace_id',
                'address_id',
                'template_key',
                'payload_json',
                'provider_type',
                'status',
                'attempts',
                'next_attempt_at',
                'locked_at',
                'sent_at',
                'failure_reason',
                'provider_message_id',
                'idempotency_key',
                'created_at',
                'updated_at',
            ]),
        );
        expect(getColumnNames(db, 'mail_domains')).toEqual(
            expect.arrayContaining([
                'workspace_id',
                'domain',
                'status',
                'verification_status',
                'dns_records_json',
                'provider_type',
                'verified_at',
                'created_at',
                'updated_at',
            ]),
        );
        expect(getColumnNames(db, 'mail_addresses')).toEqual(
            expect.arrayContaining([
                'domain_id',
                'workspace_id',
                'local_part',
                'address',
                'kind',
                'route_type',
                'route_value',
                'enabled',
                'verified',
                'default_reply_to',
                'created_at',
                'updated_at',
            ]),
        );
    });

    it('moves legacy platform first-party clients onto the reserved system workspace', () => {
        const db = new DatabaseSync(':memory:');
        const migrationFiles = fs
            .readdirSync(path.resolve('drizzle'))
            .filter((file) => file.endsWith('.sql'))
            .sort();

        for (const file of migrationFiles) {
            const sql = fs.readFileSync(path.resolve('drizzle', file), 'utf8');
            db.exec(sql);

            if (file === '0006_consolidate_tenants.sql') {
                db.exec(`
                    INSERT INTO oauth_clients (
                        id, tenant_id, workspace_id, name, client_secret_hash, redirect_uris,
                        allowed_scopes, is_first_party, created_at, updated_at
                    ) VALUES (
                        'client_platform_legacy', 'default', NULL, 'Platform Legacy', 'hash', '[]',
                        '["openid"]', 1, 1, 1
                    );
                `);
            }
        }

        const row = db.prepare(`
            SELECT workspace_id, is_first_party
            FROM oauth_clients
            WHERE id = 'client_platform_legacy'
        `).get() as { workspace_id: string | null; is_first_party: number };

        expect(row.workspace_id).toBe('ws_system_platform');
        expect(row.is_first_party).toBe(1);
    });
});
