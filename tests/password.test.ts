import { describe, it, expect } from 'vitest';
import { checkPasswordStrength } from '../src/services/password';

describe('checkPasswordStrength', () => {
    it('should accept a valid strong password', () => {
        const result = checkPasswordStrength('StrongP@ss1');
        expect(result.valid).toBe(true);
    });

    it('should reject password shorter than 8 characters', () => {
        const result = checkPasswordStrength('Sh0rt!');
        expect(result.valid).toBe(false);
        expect(result.message).toContain('at least 8');
    });

    it('should reject password longer than 128 characters', () => {
        const long = 'Aa1!' + 'x'.repeat(125);
        const result = checkPasswordStrength(long);
        expect(result.valid).toBe(false);
        expect(result.message).toContain('128');
    });

    it('should reject password without uppercase', () => {
        const result = checkPasswordStrength('lowercase1!');
        expect(result.valid).toBe(false);
        expect(result.message).toContain('uppercase');
    });

    it('should reject password without lowercase', () => {
        const result = checkPasswordStrength('UPPERCASE1!');
        expect(result.valid).toBe(false);
        expect(result.message).toContain('lowercase');
    });

    it('should reject password without number', () => {
        const result = checkPasswordStrength('NoNumber!abc');
        expect(result.valid).toBe(false);
        expect(result.message).toContain('number');
    });

    it('should reject password without special character', () => {
        const result = checkPasswordStrength('NoSpecial1abc');
        expect(result.valid).toBe(false);
        expect(result.message).toContain('special');
    });

    it('should accept password at exactly 8 characters', () => {
        const result = checkPasswordStrength('Valid1!a');
        expect(result.valid).toBe(true);
    });

    it('should accept password at exactly 128 characters', () => {
        const pw = 'Aa1!' + 'x'.repeat(124);
        const result = checkPasswordStrength(pw);
        expect(result.valid).toBe(true);
    });
});

describe('hashPassword / verifyPassword', () => {
    it('should hash a password to $pbkdf2$ format', async () => {
        const { hashPassword } = await import('../src/services/password');
        const hash = await hashPassword('MyStr0ng!Pass');
        expect(hash).toMatch(/^\$pbkdf2\$/);
        // Format: $pbkdf2$iterations$salt$hash
        expect(hash.split('$')).toHaveLength(5);
    });

    it('should verify correct password', async () => {
        const { hashPassword, verifyPassword } = await import('../src/services/password');
        const password = 'Correct#Horse1Battery';
        const hash = await hashPassword(password);
        const isValid = await verifyPassword(password, hash);
        expect(isValid).toBe(true);
    });

    it('should reject wrong password', async () => {
        const { hashPassword, verifyPassword } = await import('../src/services/password');
        const hash = await hashPassword('RealPassword!1');
        const isValid = await verifyPassword('WrongPassword!1', hash);
        expect(isValid).toBe(false);
    });

    it('should reject malformed hash string', async () => {
        const { verifyPassword } = await import('../src/services/password');
        const isValid = await verifyPassword('anypass', 'not-a-valid-hash');
        expect(isValid).toBe(false);
    });

    it('should produce different hashes for same password (random salt)', async () => {
        const { hashPassword } = await import('../src/services/password');
        const hash1 = await hashPassword('Same!Pass1');
        const hash2 = await hashPassword('Same!Pass1');
        expect(hash1).not.toBe(hash2);
    });

    it('should handle unicode passwords', async () => {
        const { hashPassword, verifyPassword } = await import('../src/services/password');
        const password = '密码Mìmǎ1!';
        const hash = await hashPassword(password);
        const isValid = await verifyPassword(password, hash);
        expect(isValid).toBe(true);
    });
});
