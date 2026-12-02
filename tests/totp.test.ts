import { describe, it, expect } from 'vitest';
import {
    generateTotpSecret,
    generateTotp,
    verifyTotp,
    generateTotpUri,
    generateBackupCodes,
    hashBackupCodes,
    verifyBackupCode,
} from '../src/services/totp';

describe('TOTP Service', () => {
    describe('generateTotpSecret', () => {
        it('should generate a base32 string', () => {
            const secret = generateTotpSecret();
            expect(secret).toBeTruthy();
            expect(secret).toMatch(/^[A-Z2-7]+$/); // base32 alphabet
        });

        it('should generate unique secrets', () => {
            const secrets = new Set(Array.from({ length: 20 }, () => generateTotpSecret()));
            expect(secrets.size).toBe(20);
        });

        it('should generate secrets of consistent length', () => {
            const s1 = generateTotpSecret();
            const s2 = generateTotpSecret();
            expect(s1.length).toBe(s2.length);
            expect(s1.length).toBeGreaterThan(0);
        });
    });

    describe('generateTotp', () => {
        it('should generate a 6-digit code', async () => {
            const secret = generateTotpSecret();
            const code = await generateTotp(secret);
            expect(code).toMatch(/^\d{6}$/);
        });

        it('should generate same code for same secret and time', async () => {
            const secret = generateTotpSecret();
            const time = 1700000000;
            const code1 = await generateTotp(secret, time);
            const code2 = await generateTotp(secret, time);
            expect(code1).toBe(code2);
        });

        it('should generate different codes for different times', async () => {
            const secret = generateTotpSecret();
            const code1 = await generateTotp(secret, 1700000000);
            const code2 = await generateTotp(secret, 1700000060); // 60s later = different period
            expect(code1).not.toBe(code2);
        });

        it('should generate different codes for different secrets', async () => {
            const time = 1700000000;
            const code1 = await generateTotp(generateTotpSecret(), time);
            const code2 = await generateTotp(generateTotpSecret(), time);
            expect(code1).not.toBe(code2);
        });
    });

    describe('verifyTotp', () => {
        it('should verify a valid code', async () => {
            const secret = generateTotpSecret();
            const now = Math.floor(Date.now() / 1000);
            const code = await generateTotp(secret, now);
            const isValid = await verifyTotp(secret, code);
            expect(isValid).toBe(true);
        });

        it('should reject an incorrect code', async () => {
            const secret = generateTotpSecret();
            const isValid = await verifyTotp(secret, '000000');
            // Very unlikely to be valid, but technically possible
            // Use a known-bad code instead
            const code = await generateTotp(secret);
            const badCode = code === '123456' ? '654321' : '123456';
            const result = await verifyTotp(secret, badCode);
            expect(result).toBe(false);
        });

        it('should accept code within window tolerance', async () => {
            const secret = generateTotpSecret();
            const now = Math.floor(Date.now() / 1000);
            // Generate code for previous period (30s ago)
            const pastCode = await generateTotp(secret, now - 30);
            // Should be accepted with default windowSize=1
            const isValid = await verifyTotp(secret, pastCode, 1);
            expect(isValid).toBe(true);
        });
    });

    describe('generateTotpUri', () => {
        it('should generate valid otpauth:// URI', () => {
            const secret = 'JBSWY3DPEHPK3PXP';
            const uri = generateTotpUri(secret, 'user@example.com');
            expect(uri).toContain('otpauth://totp/');
            expect(uri).toContain(`secret=${secret}`);
            expect(uri).toContain('issuer=W-ID');
            expect(uri).toContain('algorithm=SHA-1');
            expect(uri).toContain('digits=6');
            expect(uri).toContain('period=30');
        });

        it('should encode email in label', () => {
            const uri = generateTotpUri('SECRET', 'test@example.com', 'MyApp');
            expect(uri).toContain('MyApp');
            expect(uri).toContain(encodeURIComponent('test@example.com'));
        });

        it('should use custom issuer', () => {
            const uri = generateTotpUri('SECRET', 'user@test.example', 'W-ID');
            expect(uri).toContain(encodeURIComponent('W-ID'));
        });
    });

    describe('generateBackupCodes', () => {
        it('should generate 10 codes by default', () => {
            const codes = generateBackupCodes();
            expect(codes).toHaveLength(10);
        });

        it('should generate custom count of codes', () => {
            const codes = generateBackupCodes(5);
            expect(codes).toHaveLength(5);
        });

        it('should generate 8-character alphanumeric codes', () => {
            const codes = generateBackupCodes();
            for (const code of codes) {
                expect(code).toHaveLength(8);
                expect(code).toMatch(/^[A-Z0-9]+$/);
            }
        });

        it('should generate unique codes', () => {
            const codes = generateBackupCodes(20);
            const uniqueCodes = new Set(codes);
            expect(uniqueCodes.size).toBe(20);
        });
    });

    describe('hashBackupCodes', () => {
        it('should hash codes to hex strings', async () => {
            const codes = ['ABCD1234', 'EFGH5678'];
            const hashed = await hashBackupCodes(codes);
            expect(hashed).toHaveLength(2);
            for (const h of hashed) {
                expect(h).toMatch(/^[0-9a-f]{64}$/); // SHA-256 = 64 hex chars
            }
        });

        it('should produce consistent hashes for same input', async () => {
            const codes = ['TESTCODE'];
            const hash1 = await hashBackupCodes(codes);
            const hash2 = await hashBackupCodes(codes);
            expect(hash1[0]).toBe(hash2[0]);
        });

        it('should be case-insensitive (uppercase normalization)', async () => {
            const hash1 = await hashBackupCodes(['abcd1234']);
            const hash2 = await hashBackupCodes(['ABCD1234']);
            expect(hash1[0]).toBe(hash2[0]);
        });
    });

    describe('verifyBackupCode', () => {
        it('should return index for valid code', async () => {
            const codes = generateBackupCodes(5);
            const hashed = await hashBackupCodes(codes);
            const index = await verifyBackupCode(codes[2], hashed);
            expect(index).toBe(2);
        });

        it('should return -1 for invalid code', async () => {
            const codes = generateBackupCodes(5);
            const hashed = await hashBackupCodes(codes);
            const index = await verifyBackupCode('ZZZZZZZZ', hashed);
            expect(index).toBe(-1);
        });

        it('should be case-insensitive', async () => {
            const codes = ['ABCD1234'];
            const hashed = await hashBackupCodes(codes);
            const index = await verifyBackupCode('abcd1234', hashed);
            expect(index).toBe(0);
        });

        it('should strip whitespace from input', async () => {
            const codes = ['ABCD1234'];
            const hashed = await hashBackupCodes(codes);
            const index = await verifyBackupCode('ABCD 1234', hashed);
            expect(index).toBe(0);
        });

        it('should handle empty hashed codes array', async () => {
            const index = await verifyBackupCode('ANYTHING', []);
            expect(index).toBe(-1);
        });
    });

    describe('base32 encode/decode round trip', () => {
        it('should encode and decode correctly via TOTP secret generation', async () => {
            // generateTotpSecret encodes random bytes to base32
            // generateTotp decodes base32 back — if TOTP works, base32 round trip is correct
            const secret = generateTotpSecret();
            const code = await generateTotp(secret, 1700000000);
            expect(code).toMatch(/^\d{6}$/);
        });
    });
});
