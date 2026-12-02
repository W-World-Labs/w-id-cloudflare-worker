import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const rootDir = join(__dirname, '..');
const src = (path: string) => readFileSync(join(rootDir, 'src', path), 'utf-8');
const sdk = () => readFileSync(join(rootDir, 'sdk', 'src', 'index.ts'), 'utf-8');

describe('high-priority security and contract fixes', () => {
    it('binds provider linking callbacks to the active browser session', () => {
        const code = src('routes/auth.ts');
        expect(code).toContain('linkUserId');
        expect(code).toContain("getCookie(c, 'session_id')");
        expect(code).toContain('session.userId !== linkUserId');
    });

    it('validates requested oauth scopes against the client allow-list', () => {
        const code = src('routes/oauth.ts');
        expect(code).toContain('invalid_scope');
        expect(code).toContain('client.allowedScopes');
        expect(code).toContain('requestedScopes');
    });

    it('gates standard userinfo claims on granted scopes', () => {
        const code = src('routes/oauth.ts');
        expect(code).toContain("grantedScopes.has('email')");
        expect(code).toContain("grantedScopes.has('profile')");
    });

    it('sanitizes passkey redirects with the shared redirect helper', () => {
        const code = src('routes/passkeys.ts');
        expect(code).toContain('sanitizeRedirectUrl');
        expect(code).not.toContain("redirect.startsWith('/')");
        expect(code).not.toContain("parsed.redirect.startsWith('/')");
    });

    it('stores and verifies magic links by hashed token value', () => {
        const code = src('routes/magiclink.ts');
        expect(code).toContain('hashSecret');
        expect(code).toContain('tokenHash');
        expect(code).not.toContain('eq(magicLinks.token, token)');
    });

    it('aligns the browser sdk with the cookie-based /auth/me contract', () => {
        const code = sdk();
        expect(code).toContain('authenticated');
        expect(code).not.toContain("this.fetch<Session>('/auth/me')");
        expect(code).not.toContain("this.fetch<Session>('/oauth/token'");
        expect(code).not.toContain('expires_at');
    });
});
