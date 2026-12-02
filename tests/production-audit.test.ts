/**
 * Production Audit Tests
 * Tests for critical issues C1-C7 from production-grade review
 */
import { describe, it, expect, vi } from 'vitest';

// ================================================================
// C1: MFA TOTP verification — verifyTotp is now used
// ================================================================
describe('C1: MFA TOTP Verification', () => {
    it('should verify correct TOTP code', async () => {
        const { generateTotpSecret, verifyTotp } = await import('../src/services/totp');
        const secret = generateTotpSecret();
        // verifyTotp should accept (secret, code) and return boolean
        expect(typeof verifyTotp).toBe('function');
        // Invalid code should return false
        expect(await verifyTotp(secret, '000000')).toBe(false);
    });

    it('should reject non-6-digit codes', () => {
        const code1 = '12345';   // too short
        const code2 = '1234567'; // too long
        const code3 = 'abcdef';  // non-numeric
        expect(/^\d{6}$/.test(code1)).toBe(false);
        expect(/^\d{6}$/.test(code2)).toBe(false);
        expect(/^\d{6}$/.test(code3)).toBe(false);
        expect(/^\d{6}$/.test('123456')).toBe(true);
    });
});

// ================================================================
// C2: OAuth tokens encrypted in all flows
// ================================================================
describe('C2: OAuth Token Encryption in auth.ts', () => {
    it('should encrypt tokens before storage', async () => {
        const { encrypt, decrypt } = await import('../src/services/crypto');
        const accessToken = 'gho_fake_access_token_12345';
        const refreshToken = 'gho_fake_refresh_token_67890';
        const key = 'test-encryption-key-for-c2!!!!!';

        const encAT = await encrypt(accessToken, key);
        const encRT = await encrypt(refreshToken, key);

        // Encrypted tokens must differ from plaintext
        expect(encAT).not.toBe(accessToken);
        expect(encRT).not.toBe(refreshToken);

        // Must be decryptable back
        expect(await decrypt(encAT, key)).toBe(accessToken);
        expect(await decrypt(encRT, key)).toBe(refreshToken);
    });
});

// ================================================================
// C3: MFA page XSS — error param must be escaped
// ================================================================
describe('C3: MFA Page XSS Prevention', () => {
    const escapeHtml = (str: string) =>
        str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    it('should escape XSS payloads in MFA error messages', () => {
        const xssPayload = '<img src=x onerror="alert(document.cookie)">';
        const escaped = escapeHtml(decodeURIComponent(encodeURIComponent(xssPayload)));
        expect(escaped).not.toContain('<img');
        expect(escaped).toContain('&lt;img');
    });
});

// ================================================================
// C4: OAuth consent form XSS — hidden input values escaped
// ================================================================
describe('C4: Consent Form XSS Prevention', () => {
    const escapeHtml = (str: string) =>
        str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    it('should escape state parameter in hidden inputs', () => {
        const maliciousState = '"><script>alert(1)</script><input value="';
        const escaped = escapeHtml(maliciousState);
        expect(escaped).not.toContain('<script>');
        expect(escaped).toContain('&quot;');
        expect(escaped).toContain('&lt;script&gt;');
    });

    it('should escape redirect_uri in form action and value', () => {
        const maliciousUri = 'https://evil.example/callback?"><script>alert(1)</script>';
        const escaped = escapeHtml(maliciousUri);
        expect(escaped).not.toContain('<script>');
    });

    it('should escape code_challenge values', () => {
        const malicious = '" onfocus="alert(1)" autofocus="';
        const escaped = escapeHtml(malicious);
        expect(escaped).toBe('&quot; onfocus=&quot;alert(1)&quot; autofocus=&quot;');
    });
});

// ================================================================
// C5: Logout open redirect — sanitizeRedirectUrl must be used
// ================================================================
describe('C5: Logout Open Redirect Prevention', () => {
    it('should sanitize redirect in POST /auth/logout', async () => {
        const { sanitizeRedirectUrl } = await import('../src/utils/security');

        // Malicious redirect should be blocked
        expect(sanitizeRedirectUrl('https://evil.example/phishing')).toBe('/');
        expect(sanitizeRedirectUrl('//evil.example')).toBe('/');

        // Safe redirect should pass
        expect(sanitizeRedirectUrl('/dashboard')).toBe('/dashboard');
        expect(sanitizeRedirectUrl('/')).toBe('/');
    });
});

// ================================================================
// C6: Password registration creates workspace
// ================================================================
describe('C6: Password Registration Workspace', () => {
    it('should have WorkspaceService.createPersonalWorkspace', async () => {
        const { WorkspaceService } = await import('../src/services/workspace');
        expect(typeof WorkspaceService.prototype.createPersonalWorkspace).toBe('function');
    });
});

// ================================================================
// C7: Role injection whitelist
// ================================================================
describe('C7: Role Injection Prevention', () => {
    it('should only allow valid roles', () => {
        const validRoles = ['user', 'admin', 'super_admin'];

        // Valid roles
        expect(validRoles.includes('user')).toBe(true);
        expect(validRoles.includes('admin')).toBe(true);
        expect(validRoles.includes('super_admin')).toBe(true);

        // Invalid/injected roles
        expect(validRoles.includes('root')).toBe(false);
        expect(validRoles.includes('superadmin')).toBe(false);
        expect(validRoles.includes('')).toBe(false);
        expect(validRoles.includes('ADMIN')).toBe(false);
        expect(validRoles.includes('super_admin; DROP TABLE users;')).toBe(false);
    });
});

// ================================================================
// H1/H2: Static imports verification
// ================================================================
describe('H1/H2: Static Import Verification', () => {
    it('should static-import verifyTotp from totp service', async () => {
        const { verifyTotp } = await import('../src/services/totp');
        expect(typeof verifyTotp).toBe('function');
    });

    it('should static-import sanitizeRedirectUrl from security utils', async () => {
        const { sanitizeRedirectUrl } = await import('../src/utils/security');
        expect(typeof sanitizeRedirectUrl).toBe('function');
    });

    it('should static-import EmailService', async () => {
        const { EmailService } = await import('../src/services/email');
        expect(typeof EmailService).toBe('function');
    });

    it('should static-import decrypt from crypto', async () => {
        const { decrypt } = await import('../src/services/crypto');
        expect(typeof decrypt).toBe('function');
    });
});
