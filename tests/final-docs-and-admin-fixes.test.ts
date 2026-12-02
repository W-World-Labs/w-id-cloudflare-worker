import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const rootDir = join(__dirname, '..');
const file = (path: string) => readFileSync(join(rootDir, path), 'utf-8');

describe('scope storage regressions', () => {
    it('normalizes stored scopes through shared helpers', async () => {
        const { parseScopes, formatScopesForInput, serializeAllowedScopes } = await import('../src/utils/oauth-scopes');

        expect(parseScopes('openid   profile email')).toEqual(['openid', 'profile', 'email']);
        expect(parseScopes('["openid","profile","email"]')).toEqual(['openid', 'profile', 'email']);
        expect(formatScopesForInput('["openid","profile","email"]')).toBe('openid profile email');
        expect(serializeAllowedScopes('openid   profile email')).toBe('["openid","profile","email"]');
    });

    it('uses shared scope helpers in admin and api routes', () => {
        const clients = file('src/routes/admin/clients.ts');
        const api = file('src/routes/api.ts');

        expect(clients).toContain('serializeAllowedScopes');
        expect(clients).toContain('formatScopesForInput');
        expect(api).toContain('parseScopes');
    });
});

describe('subscription admin ui regressions', () => {
    it('shows plan changes as a super-admin-only action in the UI', () => {
        const subscription = file('src/routes/admin/subscription.ts');

        expect(subscription).toContain("const canChangeTier = userRole === 'super_admin'");
        expect(subscription).toContain('Contact Support');
    });
});

describe('documentation contract regressions', () => {
    let docsModule: any;

    beforeEach(async () => {
        vi.resetModules();
        docsModule = await import('../src/routes/docs');
    });

    it('documents both the CDN browser sdk and the cookie-session TypeScript client', async () => {
        const { docs } = docsModule;
        const res = await docs.request('/sdk', { method: 'GET' }, {
            BASE_URL: 'https://auth.test.example',
        } as any);

        expect(res.status).toBe(200);
        const html = await res.text();
        expect(html).toContain('CDN Browser SDK');
        expect(html).toContain('@w-id/sdk');
        expect(html).toContain('@ssoauth/js');
        expect(html).toContain('legacy package name');
        expect(html).toContain('/auth/me');
        expect(html).toContain('cookie session');
    });

    it('documents scope-gated userinfo fields and internal-only oauth endpoints', async () => {
        const { docs } = docsModule;
        const res = await docs.request('/api', { method: 'GET' }, {
            BASE_URL: 'https://auth.test.example',
        } as any);

        expect(res.status).toBe(200);
        const html = await res.text();
        expect(html).toContain('scope 决定返回哪些字段');
        expect(html).toContain('workspace / quotas / platform_admin');
        expect(html).toContain('仅平台第一方客户端');
        expect(html).toContain('/api/mail/send');
        expect(html).toContain('mail.settings.write');
        expect(html).toContain('workspace_required');
        expect(html).toContain('reply_to');
        expect(html).toContain('X-Entity-Ref-ID');
        expect(html).toContain('curl --request POST');
        expect(html).toContain('const response = await fetch');
        expect(html).toContain('/api/mail/send?workspace_id=ws_team_xxx');
    });

    it('keeps the markdown api reference aligned with scope gating and first-party boundaries', () => {
        const markdown = file('docs/API.md');

        expect(markdown).toContain('Response fields are scope-gated');
        expect(markdown).toContain('`workspace`, `quotas`, and `platform_admin`');
        expect(markdown).toContain('Platform first-party client required');
        expect(markdown).toContain('/api/mail/send');
        expect(markdown).toContain('mail.reply');
        expect(markdown).toContain('workspace_required');
        expect(markdown).toContain('"reply_to": "support@platform.example"');
        expect(markdown).toContain('X-Entity-Ref-ID');
        expect(markdown).toContain('curl --request POST');
        expect(markdown).toContain('const response = await fetch');
    });

    it('keeps the root README aligned with the current delivery status', () => {
        const readme = file('README.md');

        expect(readme).not.toContain('B1–B5 阻塞项尚未修复');
        expect(readme).not.toContain('509 tests');
        expect(readme).toContain('W-ID');
        expect(readme).toContain('docs/API.md');
    });

    it('removes stale tier and branding drift from active admin and ui surfaces', () => {
        const systemAdmin = file('src/routes/admin/system.ts');
        const uiSubscription = file('ui/src/pages/Subscription.tsx');
        const uiLayout = file('ui/src/components/Layout.tsx');
        const uiDashboard = file('ui/src/pages/Dashboard.tsx');
        const uiIndex = file('ui/index.html');
        const uiMain = file('ui/src/main.tsx');
        const uiApp = file('ui/src/App.tsx');
        const workerIndex = file('src/index.ts');

        expect(systemAdmin).not.toContain('plus:');
        expect(systemAdmin).not.toContain('pro:');
        expect(systemAdmin).not.toContain('ultra:');

        expect(uiSubscription).not.toContain('plus:');
        expect(uiSubscription).not.toContain('pro:');
        expect(uiSubscription).not.toContain('ultra:');

        expect(uiLayout).not.toContain('SSOAuth');
        expect(uiIndex).not.toContain('SSOAuth Dashboard');
        expect(uiDashboard).not.toContain("return { users: 128, providers: 3, clients: 5, sessions: 42 }");
        expect(uiMain).toContain('AdminRuntimeProvider');
        expect(uiApp).toContain('path="workspaces"');
        expect(uiApp).toContain('path="sessions"');
        expect(uiApp).toContain('path="logs"');
        expect(uiApp).toContain('path="system"');
        expect(workerIndex).toContain("app.route('/api/admin', adminApi)");
    });
});
