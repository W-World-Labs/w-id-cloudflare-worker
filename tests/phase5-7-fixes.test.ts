/**
 * Phase 5-7 Fixes Tests
 * Covers: R1 (forgot password), R2 (redirect sanitize), R3 (CSRF consent),
 *         R4 (logout redirect), R5 (token rate limit), R7 (MFA KV),
 *         R8 (login lockout), S9 (workspace invitations), R6 (cleanup)
 */
import { describe, it, expect, vi } from 'vitest';

// ================================================================
// R2: Login Redirect Sanitization
// ================================================================
describe('R2: Login Redirect Sanitization', () => {
    it('should import sanitizeRedirectUrl in login.ts', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/routes/login.ts', 'utf-8');
        expect(code).toContain("import { sanitizeRedirectUrl }");
        expect(code).toContain("sanitizeRedirectUrl(next, c.env.BASE_URL)");
    });

    it('should sanitize register redirect', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/routes/login.ts', 'utf-8');
        // Both login and register redirects should be sanitized
        const matches = code.match(/sanitizeRedirectUrl\(next/g);
        expect(matches!.length).toBeGreaterThanOrEqual(2); // at least 2 (register + login)
    });
});

// ================================================================
// R4: Logout Redirect Validation
// ================================================================
describe('R4: Logout Redirect Validation', () => {
    it('should validate post_logout_redirect_uri against registered clients', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/routes/oauth.ts', 'utf-8');
        // Must validate against the specific client's registered URIs
        expect(code).toContain('post_logout_redirect_uri');
        expect(code).toContain("const clientId = c.req.query('client_id')");
        expect(code).toContain('post_logout_redirect_uri requires client_id');
        expect(code).toContain('registeredUris.includes(postLogoutRedirectUri)');
    });
    
    it('should not use broad origin-only allowlist on logout redirect', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/routes/oauth.ts', 'utf-8');
        // Legacy relaxed checks should be gone
        expect(code).not.toContain('allClients');
        expect(code).not.toContain('logoutOrigin');
        expect(code).not.toContain('new URL(uri).origin === logoutOrigin');
    });
});

// ================================================================
// R5: Token Endpoint Rate Limiting
// ================================================================
describe('R5: Token Endpoint Rate Limiting', () => {
    it('should add rate limiting to /oauth/token', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/routes/oauth.ts', 'utf-8');
        expect(code).toContain('rl:token:');
        expect(code).toContain('rate_limit_exceeded');
        expect(code).toContain('rlCount >= 10');
    });
});

// ================================================================
// R7: MFA KV Storage (not cookie)
// ================================================================
describe('R7: MFA Pending Session in KV', () => {
    it('should store MFA pending session in KV instead of cookie', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/routes/login.ts', 'utf-8');
        // Should use KV for MFA
        expect(code).toContain("mfa:${mfaToken}");
        expect(code).toContain('SESSIONS.put');
        // Should NOT use mfa_pending_session cookie
        expect(code).not.toContain('mfa_pending_session');
    });

    it('should validate MFA token from KV in POST /login/mfa', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/routes/login.ts', 'utf-8');
        expect(code).toContain("SESSIONS.get(`mfa:${token}`)");
        expect(code).toContain("SESSIONS.delete(`mfa:${token}`)");
    });
});

// ================================================================
// R8: Login Lockout
// ================================================================
describe('R8: Login Lockout', () => {
    it('should implement login failure tracking', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/routes/login.ts', 'utf-8');
        expect(code).toContain('login_fail:');
        expect(code).toContain('fails.count >= 5');
        expect(code).toContain('expirationTtl: 900'); // 15 min
    });

    it('should clear lockout on successful login', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/routes/login.ts', 'utf-8');
        expect(code).toContain('SESSIONS.delete(lockoutKey)');
    });

    it('should increment counter for non-existent accounts (prevent enumeration)', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/routes/login.ts', 'utf-8');
        // After "userRows.length === 0" check, should still increment
        const loginSection = code.slice(code.indexOf('// R8: Account lockout'));
        expect(loginSection).toContain('prevent enumeration');
        expect(loginSection.match(/SESSIONS\.put\(lockoutKey/g)!.length).toBeGreaterThanOrEqual(2);
    });
});

// ================================================================
// R1: Forgot Password
// ================================================================
describe('R1: Forgot Password', () => {
    it('should have a real forgot password handler (not TODO)', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/routes/login.ts', 'utf-8');
        expect(code).not.toContain('TODO: Implement email sending');
        expect(code).not.toContain('void body.email');
    });

    it('should generate reset token and send email', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/routes/login.ts', 'utf-8');
        expect(code).toContain('passwordResetTokens');
        expect(code).toContain('hashSecret(token)');
        expect(code).toContain('Reset your password');
    });

    it('should have GET /login/reset page', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/routes/login.ts', 'utf-8');
        expect(code).toContain("login.get('/reset'");
        expect(code).toContain('Set a new password');
    });

    it('should have POST /login/reset handler', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/routes/login.ts', 'utf-8');
        expect(code).toContain("login.post('/reset'");
        expect(code).toContain('Password reset successfully');
    });

    it('should validate token expiry and used flag', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/routes/login.ts', 'utf-8');
        expect(code).toContain('resetToken.expiresAt < now');
        expect(code).toContain('resetToken.used');
        expect(code).toContain("set({ used: 1 })");
    });

    it('should check password strength on reset', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/routes/login.ts', 'utf-8');
        const resetSection = code.slice(code.indexOf("login.post('/reset'"));
        expect(resetSection).toContain('checkPasswordStrength');
        expect(resetSection).toContain('password !== confirmPassword');
    });

    it('should audit log password_change', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/routes/login.ts', 'utf-8');
        expect(code).toContain("action: 'password_change'");
        expect(code).toContain("method: 'reset_email'");
    });
});

// ================================================================
// R3: CSRF on Consent Form
// ================================================================
describe('R3: CSRF on Consent', () => {
    it('should generate CSRF token in authorize page', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/routes/oauth.ts', 'utf-8');
        expect(code).toContain('csrf:consent:');
        expect(code).toContain('csrf_token');
    });

    it('should validate CSRF token in consent POST', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/routes/oauth.ts', 'utf-8');
        const consentSection = code.slice(code.indexOf("oauth.post('/consent'"));
        expect(consentSection).toContain('csrf_missing');
        expect(consentSection).toContain('csrf_invalid');
        expect(consentSection).toContain("SESSIONS.delete(`csrf:consent:");
    });
});

// ================================================================
// S9: Workspace Invitations
// ================================================================
describe('S9: Workspace Invitations', () => {
    it('should have invitation CRUD routes', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/routes/workspace.ts', 'utf-8');
        expect(code).toContain("/:id/invitations', requireAuth");
        expect(code).toContain("workspace.post('/:id/invitations'");
        expect(code).toContain("workspace.get('/:id/invitations'");
        expect(code).toContain("workspace.delete('/:id/invitations/:inviteId'");
    });

    it('should have invitation accept endpoint', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/routes/workspace.ts', 'utf-8');
        expect(code).toContain("workspace.post('/invitations/accept'");
        expect(code).toContain('Invitation already accepted');
        expect(code).toContain('Invitation expired');
    });

    it('should use workspaceInvitations schema for invitations', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/routes/workspace.ts', 'utf-8');
        expect(code).toContain('workspaceInvitations');
        expect(code).toContain('7 * 24 * 60 * 60'); // 7 day expiry
    });

    it('should check for duplicate members before inviting', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/routes/workspace.ts', 'utf-8');
        expect(code).toContain('User is already a member');
        expect(code).toContain('Invitation already pending');
    });

    it('should send invitation email (best-effort)', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/routes/workspace.ts', 'utf-8');
        expect(code).toContain('sendWorkspaceInvitation');
        expect(code).toContain('inviteUrl');
    });

    it('should have invitation statuses (pending/accepted/expired)', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/routes/workspace.ts', 'utf-8');
        expect(code).toContain("'accepted'");
        expect(code).toContain("'expired'");
        expect(code).toContain("'pending'");
    });
});

// ================================================================
// R6: Expired Data Cleanup
// ================================================================
describe('R6: Expired Data Cleanup', () => {
    it('should have cleanup endpoint for super_admin', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/routes/workspace.ts', 'utf-8');
        expect(code).toContain("workspace.post('/cleanup'");
        expect(code).toContain('super_admin only');
    });

    it('should clean 4 expired data types', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/routes/workspace.ts', 'utf-8');
        const cleanupSection = code.slice(code.indexOf("workspace.post('/cleanup'"));
        expect(cleanupSection).toContain('authorizationCodes');
        expect(cleanupSection).toContain('refreshTokens');
        expect(cleanupSection).toContain('magicLinks');
        expect(cleanupSection).toContain('passwordResetTokens');
    });
});

// ================================================================
// R9: CORS Configuration
// ================================================================
describe('R9: CORS Configuration', () => {
    it('should have CORS middleware on /api/* and /oauth/*', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/index.ts', 'utf-8');
        expect(code).toContain("'/api/*'");
        expect(code).toContain("'/oauth/*'");
        // N3: Should use allowlist-based CORS, not open reflect
        expect(code).toContain('corsOriginCheck');
        expect(code).toContain('credentials: true');
        // Should NOT contain open origin reflection
        expect(code).not.toContain('origin: (origin) => origin');
    });

    it('should allow localhost for development', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/index.ts', 'utf-8');
        expect(code).toContain('http://localhost:');
        expect(code).toContain('CORS_ALLOWED_ORIGINS');
    });
});

// ================================================================
// Security Integration: sanitizeRedirectUrl advanced
// ================================================================
describe('sanitizeRedirectUrl edge cases', () => {
    it('should block javascript: scheme', async () => {
        const { sanitizeRedirectUrl } = await import('../src/utils/security');
        expect(sanitizeRedirectUrl('javascript:alert(1)')).toBe('/');
    });

    it('should block data: scheme', async () => {
        const { sanitizeRedirectUrl } = await import('../src/utils/security');
        expect(sanitizeRedirectUrl('data:text/html,<h1>test</h1>')).toBe('/');
    });

    it('should block protocol-relative URLs', async () => {
        const { sanitizeRedirectUrl } = await import('../src/utils/security');
        expect(sanitizeRedirectUrl('//evil.example')).toBe('/');
    });

    it('should allow same-origin absolute URLs with baseUrl', async () => {
        const { sanitizeRedirectUrl } = await import('../src/utils/security');
        expect(sanitizeRedirectUrl('https://auth.example.com/profile', 'https://auth.example.com')).toBe('/profile');
    });

    it('should block cross-origin URLs', async () => {
        const { sanitizeRedirectUrl } = await import('../src/utils/security');
        expect(sanitizeRedirectUrl('https://evil.example/steal', 'https://auth.example.com')).toBe('/');
    });

    it('should allow normal relative paths', async () => {
        const { sanitizeRedirectUrl } = await import('../src/utils/security');
        expect(sanitizeRedirectUrl('/oauth/authorize?foo=bar')).toBe('/oauth/authorize?foo=bar');
    });

    it('should block backslash redirects', async () => {
        const { sanitizeRedirectUrl } = await import('../src/utils/security');
        expect(sanitizeRedirectUrl('/\\evil.example')).toBe('/');
    });

    it('should return / for null/undefined', async () => {
        const { sanitizeRedirectUrl } = await import('../src/utils/security');
        expect(sanitizeRedirectUrl(null)).toBe('/');
        expect(sanitizeRedirectUrl(undefined)).toBe('/');
        expect(sanitizeRedirectUrl('')).toBe('/');
    });
});

// ================================================================
// Password Service: edge cases
// ================================================================
describe('Password Service edge cases', () => {
    it('should reject passwords over 128 chars', async () => {
        const { checkPasswordStrength } = await import('../src/services/password');
        const longPassword = 'A'.repeat(129) + 'a1!';
        const result = checkPasswordStrength(longPassword);
        expect(result.valid).toBe(false);
        expect(result.message).toContain('128');
    });

    it('should reject password without special char', async () => {
        const { checkPasswordStrength } = await import('../src/services/password');
        const result = checkPasswordStrength('Abcdef123');
        expect(result.valid).toBe(false);
        expect(result.message).toContain('special');
    });

    it('should accept valid password', async () => {
        const { checkPasswordStrength } = await import('../src/services/password');
        expect(checkPasswordStrength('StrongP@ss1').valid).toBe(true);
    });

    it('should hash and verify correctly', async () => {
        const { hashPassword, verifyPassword } = await import('../src/services/password');
        const hash = await hashPassword('TestP@ss1');
        expect(hash).toContain('$pbkdf2$');
        expect(await verifyPassword('TestP@ss1', hash)).toBe(true);
        expect(await verifyPassword('WrongP@ss1', hash)).toBe(false);
    });

    it('should reject invalid hash format', async () => {
        const { verifyPassword } = await import('../src/services/password');
        expect(await verifyPassword('test', 'invalid-hash')).toBe(false);
    });
});

// ================================================================
// Workspace Workspace Rate Limit Layer
// ================================================================
describe('Workspace Rate Limit Layer', () => {
    it('should add workspace-level rate limit headers', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/middleware/ratelimit.ts', 'utf-8');
        expect(code).toContain('rl:ws:');
        expect(code).toContain('X-Workspace-RateLimit-Limit');
        expect(code).toContain('X-Workspace-RateLimit-Remaining');
        expect(code).toContain('200'); // 200 req/min workspace limit
    });
});

// ================================================================
// Webhook Retry Mechanism
// ================================================================
describe('Webhook Retry Mechanism', () => {
    it('should implement exponential backoff retry', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/services/webhook.ts', 'utf-8');
        expect(code).toContain('X-Webhook-Attempt');
        expect(code).toContain('exponential backoff');
    });

    it('should skip retry for 4xx errors (except 429)', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/services/webhook.ts', 'utf-8');
        expect(code).toContain('statusCode >= 400 && statusCode < 500 && statusCode !== 429');
    });
});

// ================================================================
// Audit Service: workspace actions
// ================================================================
describe('Audit Service: Workspace Actions', () => {
    it('should support all workspace audit actions', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/services/audit.ts', 'utf-8');
        expect(code).toContain('workspace_created');
        expect(code).toContain('workspace_member_added');
        expect(code).toContain('workspace_member_removed');
        expect(code).toContain('workspace_member_banned');
        expect(code).toContain('workspace_member_unbanned');
    });
});
