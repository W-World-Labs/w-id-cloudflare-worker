import type { KVNamespace } from '@cloudflare/workers-types';
import { hashSecret } from './crypto';
import { timingSafeEqual, sanitizeRedirectUrl } from '../utils/security';

export const EMAIL_VERIFICATION_CODE_TTL_SECONDS = 15 * 60;
export const EMAIL_VERIFICATION_MAX_ATTEMPTS = 5;
const KEY_PREFIX = 'email-verification';

export interface EmailVerificationIssueInput {
    userId: string;
    email: string;
    next?: string | null;
}

export interface EmailVerificationRecord {
    userId: string;
    email: string;
    next: string;
    codeHash: string;
    attempts: number;
    expiresAt: number;
}

export type EmailVerificationPending = Omit<EmailVerificationRecord, 'codeHash'>;

export type EmailVerificationIssueResult = {
    code: string;
    expiresIn: number;
};

export type EmailVerificationSuccessResult = {
    status: 'success';
    next: string;
};

export type EmailVerificationInvalidResult = {
    status: 'invalid';
    attemptsRemaining: number;
    locked?: true;
};

export type EmailVerificationExpiredResult = {
    status: 'expired';
};

export type EmailVerificationVerifyResult =
    | EmailVerificationSuccessResult
    | EmailVerificationInvalidResult
    | EmailVerificationExpiredResult;

/**
 * KV-backed email verification code lifecycle.
 */
export class EmailVerificationService {
    constructor(private kv: KVNamespace) {}

    private key(userId: string): string {
        return `${KEY_PREFIX}:${userId}`;
    }

    private generateCode(): string {
        const bytes = new Uint32Array(1);
        crypto.getRandomValues(bytes);
        return String(bytes[0] % 1_000_000).padStart(6, '0');
    }

    private sanitizeNext(next?: string | null): string {
        return sanitizeRedirectUrl(next);
    }

    private async loadRecord(userId: string): Promise<EmailVerificationRecord | null> {
        const raw = await this.kv.get(this.key(userId));
        if (!raw) return null;

        try {
            return JSON.parse(raw) as EmailVerificationRecord;
        } catch {
            await this.kv.delete(this.key(userId));
            return null;
        }
    }

    /**
     * Issue a fresh 6-digit code, overwriting any existing pending code for the user.
     */
    async issueCode(input: EmailVerificationIssueInput): Promise<EmailVerificationIssueResult> {
        const code = this.generateCode();
        const expiresAt = Math.floor(Date.now() / 1000) + EMAIL_VERIFICATION_CODE_TTL_SECONDS;
        const record: EmailVerificationRecord = {
            userId: input.userId,
            email: input.email,
            next: this.sanitizeNext(input.next),
            codeHash: await hashSecret(code),
            attempts: 0,
            expiresAt,
        };

        await this.kv.put(this.key(input.userId), JSON.stringify(record), {
            expirationTtl: EMAIL_VERIFICATION_CODE_TTL_SECONDS,
        });

        return {
            code,
            expiresIn: EMAIL_VERIFICATION_CODE_TTL_SECONDS,
        };
    }

    /**
     * Verify a code against the user's pending record.
     */
    async verifyCode(userId: string, code: string): Promise<EmailVerificationVerifyResult> {
        const record = await this.loadRecord(userId);
        if (!record) {
            return { status: 'expired' };
        }

        const now = Math.floor(Date.now() / 1000);
        if (record.expiresAt <= now) {
            await this.kv.delete(this.key(userId));
            return { status: 'expired' };
        }

        const codeHash = await hashSecret(code);
        if (await timingSafeEqual(codeHash, record.codeHash)) {
            await this.kv.delete(this.key(userId));
            return {
                status: 'success',
                next: record.next,
            };
        }

        const attempts = record.attempts + 1;
        if (attempts >= EMAIL_VERIFICATION_MAX_ATTEMPTS) {
            await this.kv.delete(this.key(userId));
            return {
                status: 'invalid',
                attemptsRemaining: 0,
                locked: true,
            };
        }

        const updated: EmailVerificationRecord = {
            ...record,
            attempts,
        };

        await this.kv.put(this.key(userId), JSON.stringify(updated), {
            expirationTtl: Math.max(1, record.expiresAt - now),
        });

        return {
            status: 'invalid',
            attemptsRemaining: EMAIL_VERIFICATION_MAX_ATTEMPTS - attempts,
        };
    }

    /**
     * Read the pending verification state without exposing the stored hash.
     */
    async readPending(userId: string): Promise<EmailVerificationPending | null> {
        const record = await this.loadRecord(userId);
        if (!record) return null;

        if (record.expiresAt <= Math.floor(Date.now() / 1000)) {
            await this.kv.delete(this.key(userId));
            return null;
        }

        const { codeHash: _codeHash, ...pending } = record;
        return pending;
    }
}
