import { and, eq } from 'drizzle-orm';
import type { Database } from '../db/client';
import { mailAddresses } from '../db/schema';
import { generateId } from './crypto';
import { MailDomainService } from './mail-domain';

export interface MailAddressInput {
    workspaceId: string;
    address: string;
    kind?: string;
    routeType?: string;
    routeValue?: string | null;
    enabled?: boolean;
    verified?: boolean;
    defaultReplyTo?: boolean;
    providerType?: string | null;
    createdAt?: number;
    updatedAt?: number;
}

export interface MailAddressSaveInput extends Partial<MailAddressInput> {
    id?: string;
    localPart?: string;
    domain?: string;
}

interface MailAddressRow {
    id: string;
    domainId: string;
    workspaceId: string;
    localPart: string;
    address: string;
    kind: string;
    routeType: string;
    routeValue: string | null;
    enabled: number;
    verified: number;
    defaultReplyTo: number;
    createdAt: number;
    updatedAt: number;
}

export function extractEmailAddress(value: string | null | undefined): string | null {
    if (!value) {
        return null;
    }

    const trimmed = value.trim();
    if (!trimmed) {
        return null;
    }

    const match = trimmed.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,63}/i);
    if (match?.[0]) {
        return match[0].toLowerCase();
    }

    return trimmed.toLowerCase();
}

function splitAddress(address: string): { localPart: string; domain: string } {
    const normalized = extractEmailAddress(address);
    if (!normalized || !normalized.includes('@')) {
        throw new Error(`Invalid email address: ${address}`);
    }

    const [localPart, domain] = normalized.split('@');
    if (!localPart || !domain) {
        throw new Error(`Invalid email address: ${address}`);
    }

    return {
        localPart,
        domain,
    };
}

export class MailAddressService {
    private domainService: MailDomainService;

    constructor(private db: Database) {
        this.domainService = new MailDomainService(db);
    }

    async ensureAddress(input: MailAddressInput): Promise<MailAddressRow> {
        const now = Math.floor(Date.now() / 1000);
        const normalizedAddress = extractEmailAddress(input.address);
        if (!normalizedAddress) {
            throw new Error('Address is required');
        }

        const { localPart, domain } = splitAddress(normalizedAddress);
        const domainRow = await this.domainService.ensureDomain({
            workspaceId: input.workspaceId,
            domain,
            providerType: input.providerType ?? null,
            verificationStatus: input.verified ? 'verified' : undefined,
            verifiedAt: input.verified ? now : undefined,
        });
        const existing = await this.findByWorkspaceAndAddress(input.workspaceId, normalizedAddress);

        if (existing) {
            const next: Partial<MailAddressRow> = {
                domainId: domainRow.id,
                localPart,
                kind: input.kind ?? existing.kind,
                routeType: input.routeType ?? existing.routeType,
                routeValue: input.routeValue !== undefined ? input.routeValue : existing.routeValue,
                enabled: input.enabled === undefined ? existing.enabled : input.enabled ? 1 : 0,
                verified: input.verified === undefined ? existing.verified : input.verified ? 1 : 0,
                defaultReplyTo: input.defaultReplyTo === undefined ? existing.defaultReplyTo : input.defaultReplyTo ? 1 : 0,
                updatedAt: input.updatedAt ?? now,
            };

            await this.db
                .update(mailAddresses)
                .set(next)
                .where(eq(mailAddresses.id, existing.id));

            return {
                ...existing,
                ...next,
                routeValue: next.routeValue ?? null,
            };
        }

        const row: MailAddressRow = {
            id: generateId(),
            domainId: domainRow.id,
            workspaceId: input.workspaceId,
            localPart,
            address: normalizedAddress,
            kind: input.kind ?? 'inbox',
            routeType: input.routeType ?? 'worker',
            routeValue: input.routeValue ?? null,
            enabled: input.enabled === false ? 0 : 1,
            verified: input.verified ? 1 : 0,
            defaultReplyTo: input.defaultReplyTo ? 1 : 0,
            createdAt: input.createdAt ?? now,
            updatedAt: input.updatedAt ?? now,
        };

        await this.db.insert(mailAddresses).values({
            id: row.id,
            domainId: row.domainId,
            workspaceId: row.workspaceId,
            localPart: row.localPart,
            address: row.address,
            kind: row.kind,
            routeType: row.routeType,
            routeValue: row.routeValue,
            enabled: row.enabled,
            verified: row.verified,
            defaultReplyTo: row.defaultReplyTo,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
        });

        return row;
    }

    async save(input: MailAddressSaveInput): Promise<string> {
        const existing = input.id ? await this.findById(input.id) : null;
        const workspaceId = input.workspaceId ?? existing?.workspaceId;

        if (!workspaceId) {
            throw new Error('workspaceId is required');
        }

        const normalizedAddress = extractEmailAddress(
            input.address ?? (input.localPart && input.domain ? `${input.localPart}@${input.domain}` : existing?.address ?? null),
        );
        if (!normalizedAddress) {
            throw new Error('address is required');
        }

        if (!existing) {
            const row = await this.ensureAddress({
                workspaceId,
                address: normalizedAddress,
                kind: input.kind,
                routeType: input.routeType,
                routeValue: input.routeValue,
                enabled: input.enabled,
                verified: input.verified,
                defaultReplyTo: input.defaultReplyTo,
                providerType: input.providerType ?? null,
                createdAt: input.createdAt,
                updatedAt: input.updatedAt,
            });
            return row.id;
        }

        const now = Math.floor(Date.now() / 1000);
        const { localPart, domain } = splitAddress(normalizedAddress);
        const domainRow = await this.domainService.ensureDomain({
            workspaceId,
            domain,
            providerType: input.providerType ?? null,
            verificationStatus: input.verified ? 'verified' : undefined,
            verifiedAt: input.verified ? now : undefined,
        });

        await this.db
            .update(mailAddresses)
            .set({
                workspaceId,
                domainId: domainRow.id,
                localPart,
                address: normalizedAddress,
                kind: input.kind ?? existing.kind,
                routeType: input.routeType ?? existing.routeType,
                routeValue: input.routeValue !== undefined ? input.routeValue : existing.routeValue,
                enabled: input.enabled === undefined ? existing.enabled : input.enabled ? 1 : 0,
                verified: input.verified === undefined ? existing.verified : input.verified ? 1 : 0,
                defaultReplyTo: input.defaultReplyTo === undefined ? existing.defaultReplyTo : input.defaultReplyTo ? 1 : 0,
                updatedAt: input.updatedAt ?? now,
            })
            .where(eq(mailAddresses.id, existing.id));

        return existing.id;
    }

    async findById(id: string): Promise<MailAddressRow | null> {
        const rows = await this.db
            .select()
            .from(mailAddresses)
            .where(eq(mailAddresses.id, id))
            .limit(1);

        return (rows[0] as MailAddressRow | undefined) ?? null;
    }

    async findByAddress(address: string): Promise<MailAddressRow | null> {
        const normalizedAddress = extractEmailAddress(address);
        if (!normalizedAddress) {
            return null;
        }

        const rows = await this.db
            .select()
            .from(mailAddresses)
            .where(eq(mailAddresses.address, normalizedAddress))
            .limit(1);

        return (rows[0] as MailAddressRow | undefined) ?? null;
    }

    async findByWorkspaceAndAddress(workspaceId: string, address: string): Promise<MailAddressRow | null> {
        const normalizedAddress = extractEmailAddress(address);
        if (!normalizedAddress) {
            return null;
        }

        const rows = await this.db
            .select()
            .from(mailAddresses)
            .where(and(eq(mailAddresses.workspaceId, workspaceId), eq(mailAddresses.address, normalizedAddress)))
            .limit(1);

        return (rows[0] as MailAddressRow | undefined) ?? null;
    }

}
