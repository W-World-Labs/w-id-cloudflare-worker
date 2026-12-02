import { and, eq } from 'drizzle-orm';
import type { Database } from '../db/client';
import { mailDomains } from '../db/schema';
import { generateId } from './crypto';

export interface MailDomainInput {
    workspaceId: string;
    domain: string;
    status?: string;
    verificationStatus?: string;
    dnsRecordsJson?: unknown[] | null;
    providerType?: string | null;
    verifiedAt?: number | null;
    createdAt?: number;
    updatedAt?: number;
}

export interface MailDomainSaveInput extends Partial<MailDomainInput> {
    id?: string;
}

interface MailDomainRow {
    id: string;
    workspaceId: string;
    domain: string;
    status: string;
    verificationStatus: string;
    dnsRecordsJson: string;
    providerType: string | null;
    verifiedAt: number | null;
    createdAt: number;
    updatedAt: number;
}

function normalizeDomain(domain: string): string {
    return domain.trim().toLowerCase().replace(/^\.+|\.+$/g, '');
}

export class MailDomainService {
    constructor(private db: Database) {}

    async ensureDomain(input: MailDomainInput): Promise<MailDomainRow> {
        const now = Math.floor(Date.now() / 1000);
        const domain = normalizeDomain(input.domain);
        const existing = await this.findByWorkspaceAndDomain(input.workspaceId, domain);

        if (existing) {
            const nextStatus = input.status ?? existing.status;
            const nextVerificationStatus = input.verificationStatus ?? existing.verificationStatus;
            const nextProviderType = input.providerType ?? existing.providerType;
            const nextVerifiedAt = input.verifiedAt !== undefined ? input.verifiedAt : existing.verifiedAt;
            const nextDnsRecordsJson = JSON.stringify(input.dnsRecordsJson ?? JSON.parse(existing.dnsRecordsJson || '[]'));

            await this.db
                .update(mailDomains)
                .set({
                    status: nextStatus,
                    verificationStatus: nextVerificationStatus,
                    dnsRecordsJson: nextDnsRecordsJson,
                    providerType: nextProviderType ?? null,
                    verifiedAt: nextVerifiedAt ?? null,
                    updatedAt: input.updatedAt ?? now,
                })
                .where(eq(mailDomains.id, existing.id));

            return {
                ...existing,
                status: nextStatus,
                verificationStatus: nextVerificationStatus,
                dnsRecordsJson: nextDnsRecordsJson,
                providerType: nextProviderType ?? null,
                verifiedAt: nextVerifiedAt ?? null,
                updatedAt: input.updatedAt ?? now,
            };
        }

        const row: MailDomainRow = {
            id: generateId(),
            workspaceId: input.workspaceId,
            domain,
            status: input.status ?? 'active',
            verificationStatus: input.verificationStatus ?? 'pending',
            dnsRecordsJson: JSON.stringify(input.dnsRecordsJson ?? []),
            providerType: input.providerType ?? null,
            verifiedAt: input.verifiedAt ?? null,
            createdAt: input.createdAt ?? now,
            updatedAt: input.updatedAt ?? now,
        };

        await this.db.insert(mailDomains).values({
            id: row.id,
            workspaceId: row.workspaceId,
            domain: row.domain,
            status: row.status,
            verificationStatus: row.verificationStatus,
            dnsRecordsJson: row.dnsRecordsJson,
            providerType: row.providerType,
            verifiedAt: row.verifiedAt,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
        });

        return row;
    }

    async save(input: MailDomainSaveInput): Promise<string> {
        if (!input.id) {
            if (!input.workspaceId || !input.domain) {
                throw new Error('workspaceId and domain are required');
            }

            const row = await this.ensureDomain({
                workspaceId: input.workspaceId,
                domain: input.domain,
                status: input.status,
                verificationStatus: input.verificationStatus,
                dnsRecordsJson: input.dnsRecordsJson,
                providerType: input.providerType,
                verifiedAt: input.verifiedAt,
                createdAt: input.createdAt,
                updatedAt: input.updatedAt,
            });
            return row.id;
        }

        const existing = await this.findById(input.id);
        if (!existing) {
            throw new Error(`Mail domain ${input.id} not found`);
        }

        const now = Math.floor(Date.now() / 1000);
        const domain = normalizeDomain(input.domain || existing.domain);
        const workspaceId = input.workspaceId || existing.workspaceId;
        const dnsRecordsJson = JSON.stringify(input.dnsRecordsJson ?? JSON.parse(existing.dnsRecordsJson || '[]'));

        await this.db
            .update(mailDomains)
            .set({
                workspaceId,
                domain,
                status: input.status ?? existing.status,
                verificationStatus: input.verificationStatus ?? existing.verificationStatus,
                dnsRecordsJson,
                providerType: input.providerType ?? existing.providerType,
                verifiedAt: input.verifiedAt !== undefined ? input.verifiedAt : existing.verifiedAt,
                updatedAt: input.updatedAt ?? now,
            })
            .where(eq(mailDomains.id, input.id));

        return input.id;
    }

    async findById(id: string): Promise<MailDomainRow | null> {
        const rows = await this.db
            .select()
            .from(mailDomains)
            .where(eq(mailDomains.id, id))
            .limit(1);

        return (rows[0] as MailDomainRow | undefined) ?? null;
    }

    private async findByWorkspaceAndDomain(workspaceId: string, domain: string): Promise<MailDomainRow | null> {
        const rows = await this.db
            .select()
            .from(mailDomains)
            .where(and(eq(mailDomains.workspaceId, workspaceId), eq(mailDomains.domain, domain)))
            .limit(1);

        return (rows[0] as MailDomainRow | undefined) ?? null;
    }
}
