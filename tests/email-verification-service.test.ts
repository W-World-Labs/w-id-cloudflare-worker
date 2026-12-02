import { beforeEach, describe, expect, it, vi } from 'vitest';

const hashSecretMock = vi.hoisted(() => vi.fn(async (value: string) => `hash:${value}`));

vi.mock('../src/services/crypto', () => ({
    hashSecret: hashSecretMock,
}));

import {
    EmailVerificationService,
    EMAIL_VERIFICATION_CODE_TTL_SECONDS,
    EMAIL_VERIFICATION_MAX_ATTEMPTS,
} from '../src/services/email-verification';

function createKv() {
    const store = new Map<string, string>();

    const put = vi.fn().mockImplementation(async (key: string, value: string) => {
        store.set(key, value);
    });

    return {
        get: vi.fn().mockImplementation(async (key: string) => store.get(key) ?? null),
        put,
        delete: vi.fn().mockImplementation(async (key: string) => {
            store.delete(key);
        }),
        _store: store,
        _put: put,
    } as any;
}

describe('EmailVerificationService', () => {
    const now = 1_700_000_000;
    const nowSpy = vi.spyOn(Date, 'now');

    beforeEach(() => {
        vi.clearAllMocks();
        hashSecretMock.mockClear();
        nowSpy.mockReturnValue(now * 1000);
    });

    it('issues a 6-digit code, stores a hashed record, and returns the TTL', async () => {
        const kv = createKv();
        const service = new EmailVerificationService(kv);

        const result = await service.issueCode({
            userId: 'user-1',
            email: 'user@example.com',
            next: '/dashboard',
        });

        expect(result.code).toMatch(/^\d{6}$/);
        expect(result.expiresIn).toBe(EMAIL_VERIFICATION_CODE_TTL_SECONDS);
        expect(hashSecretMock).toHaveBeenCalledWith(result.code);
        expect(kv._put).toHaveBeenCalledWith(
            'email-verification:user-1',
            expect.any(String),
            { expirationTtl: EMAIL_VERIFICATION_CODE_TTL_SECONDS }
        );

        const stored = JSON.parse(kv._store.get('email-verification:user-1')!);
        expect(stored).toEqual({
            userId: 'user-1',
            email: 'user@example.com',
            next: '/dashboard',
            codeHash: `hash:${result.code}`,
            attempts: 0,
            expiresAt: now + EMAIL_VERIFICATION_CODE_TTL_SECONDS,
        });
    });

    it('stores a safe next path instead of an unsafe redirect', async () => {
        const kv = createKv();
        const service = new EmailVerificationService(kv);

        await service.issueCode({
            userId: 'user-1',
            email: 'user@example.com',
            next: 'https://evil.example.com/phish',
        });

        const stored = JSON.parse(kv._store.get('email-verification:user-1')!);
        expect(stored.next).toBe('/');
    });

    it('returns success with the stored next path and deletes the record', async () => {
        const kv = createKv();
        const service = new EmailVerificationService(kv);

        const { code } = await service.issueCode({
            userId: 'user-1',
            email: 'user@example.com',
            next: '/settings/security',
        });

        const result = await service.verifyCode('user-1', code);

        expect(result).toEqual({
            status: 'success',
            next: '/settings/security',
        });
        expect(kv.delete).toHaveBeenCalledWith('email-verification:user-1');
        expect(await service.readPending('user-1')).toBeNull();
    });

    it('increments attempts for invalid codes and keeps the pending record', async () => {
        const kv = createKv();
        const service = new EmailVerificationService(kv);

        const { code } = await service.issueCode({
            userId: 'user-1',
            email: 'user@example.com',
            next: '/profile',
        });
        const storedBefore = JSON.parse(kv._store.get('email-verification:user-1')!);

        const result = await service.verifyCode('user-1', '000000');

        expect(result).toEqual({
            status: 'invalid',
            attemptsRemaining: EMAIL_VERIFICATION_MAX_ATTEMPTS - 1,
        });

        const stored = JSON.parse(kv._store.get('email-verification:user-1')!);
        expect(stored.attempts).toBe(1);
        expect(stored.codeHash).toBe(storedBefore.codeHash);
        expect(stored.codeHash).toBe(`hash:${code}`);
    });

    it('invalidates the record after too many wrong attempts', async () => {
        const kv = createKv();
        const service = new EmailVerificationService(kv);

        const { code } = await service.issueCode({
            userId: 'user-1',
            email: 'user@example.com',
            next: '/profile',
        });

        for (let i = 0; i < EMAIL_VERIFICATION_MAX_ATTEMPTS - 1; i += 1) {
            const result = await service.verifyCode('user-1', '111111');
            expect(result.status).toBe('invalid');
            expect(result.attemptsRemaining).toBeGreaterThan(0);
        }

        const finalResult = await service.verifyCode('user-1', '111111');
        expect(finalResult).toEqual({
            status: 'invalid',
            attemptsRemaining: 0,
            locked: true,
        });
        expect(kv.delete).toHaveBeenCalledWith('email-verification:user-1');

        const expiredResult = await service.verifyCode('user-1', code);
        expect(expiredResult).toEqual({ status: 'expired' });
    });

    it('returns expired for a stale pending record and clears it', async () => {
        const kv = createKv();
        const service = new EmailVerificationService(kv);

        kv._store.set(
            'email-verification:user-1',
            JSON.stringify({
                userId: 'user-1',
                email: 'user@example.com',
                next: '/profile',
                codeHash: 'hash:123456',
                attempts: 0,
                expiresAt: now - 1,
            })
        );

        const result = await service.verifyCode('user-1', '123456');

        expect(result).toEqual({ status: 'expired' });
        expect(kv.delete).toHaveBeenCalledWith('email-verification:user-1');
    });

    it('reads pending verification state without exposing the code hash', async () => {
        const kv = createKv();
        const service = new EmailVerificationService(kv);

        await service.issueCode({
            userId: 'user-1',
            email: 'user@example.com',
            next: '/profile',
        });

        const pending = await service.readPending('user-1');

        expect(pending).toEqual({
            userId: 'user-1',
            email: 'user@example.com',
            next: '/profile',
            attempts: 0,
            expiresAt: now + EMAIL_VERIFICATION_CODE_TTL_SECONDS,
        });
    });
});
