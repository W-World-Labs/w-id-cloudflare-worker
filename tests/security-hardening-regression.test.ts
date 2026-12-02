import { describe, it, expect } from 'vitest';

describe('Security hardening regressions', () => {
    it('should require super_admin for GET /api/users', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/routes/api.ts', 'utf-8');
        const usersSection = code.slice(code.indexOf("api.get('/users'"));

        expect(usersSection).toContain("const user = c.get('user' as never)");
        expect(usersSection).toContain("user.role !== 'super_admin'");
        expect(usersSection).toContain('Super admin required');
    });

    it('should restrict API key calls to provider/client management endpoints', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/routes/api.ts', 'utf-8');

        expect(code).toContain("authMethod === 'api_key'");
        expect(code).toContain('API_KEY_ALLOWED_PATH_PREFIXES');
        expect(code).toContain("'/api/providers'");
        expect(code).toContain("'/api/clients'");
        expect(code).toContain('Forbidden for API key');
    });

    it('should validate logout redirect with client_id and exact URI match', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/routes/oauth.ts', 'utf-8');
        const logoutSection = code.slice(code.indexOf("oauth.get('/logout'"));

        expect(logoutSection).toContain("const clientId = c.req.query('client_id')");
        expect(logoutSection).toContain('post_logout_redirect_uri requires client_id');
        expect(logoutSection).toContain('registeredUris.includes(postLogoutRedirectUri)');
    });

    it('should not bypass CSRF validation for /admin/cache/flush', async () => {
        const fs = await import('node:fs');
        const code = fs.readFileSync('./src/routes/admin/index.ts', 'utf-8');

        expect(code).not.toContain("if (!c.req.path.endsWith('/cache/flush'))");
        expect(code).not.toContain("const referer = c.req.header('Referer')");
        expect(code).toContain("return c.redirect('/admin?cache_flushed=1')");
    });

    it('should apply workspace-level rate limiting after workspace resolution in api router', async () => {
        const fs = await import('node:fs');
        const apiCode = fs.readFileSync('./src/routes/api.ts', 'utf-8');
        const rateCode = fs.readFileSync('./src/middleware/ratelimit.ts', 'utf-8');

        expect(rateCode).toContain('export function workspaceRateLimit()');
        expect(apiCode).toContain('workspaceRateLimit');
        expect(apiCode).toContain("api.use('/*', workspaceRateLimit())");
    });
});
