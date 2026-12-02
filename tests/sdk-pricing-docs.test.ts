/**
 * 新功能测试 — SDK / Pricing / Docs / P2 基础设施
 *
 * 覆盖最近新增的所有功能:
 * - G1: JavaScript SDK CDN 分发
 * - G2: 定价页
 * - G3: 多页文档站
 * - P0: 品牌统一 (W-ID)
 * - P2: 全局错误处理、Request ID、robots.txt、sitemap.xml、健康检查
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { APP_VERSION } from '../src/version';

// ── SDK Tests ────────────────────────────────────────────

describe('SDK Route (sdk.ts)', () => {
    let sdkModule: any;

    beforeEach(async () => {
        vi.resetModules();
        sdkModule = await import('../src/routes/sdk');
    });

    it('should export sdk Hono instance', () => {
        expect(sdkModule.sdk).toBeDefined();
        expect(sdkModule.sdk.routes).toBeDefined();
    });

    it('GET /w-id.js should return valid JavaScript', async () => {
        const { sdk } = sdkModule;
        const res = await sdk.request('/w-id.js', {
            method: 'GET',
        }, {
            BASE_URL: 'https://auth.test.example',
            SESSIONS: {},
            DB: {},
        } as any);

        expect(res.status).toBe(200);
        expect(res.headers.get('Content-Type')).toContain('application/javascript');
        expect(res.headers.get('Cache-Control')).toContain('public');
        expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
        expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');

        const js = await res.text();
        // Verify SDK structure
        expect(js).toContain('WID');
        expect(js).toContain('function WIDClient(config)');
        expect(js).toContain('login:');
        expect(js).toContain('handleCallback:');
        expect(js).toContain('getUser:');
        expect(js).toContain('getToken:');
        expect(js).toContain('logout:');
        expect(js).toContain('onAuthChange:');
        expect(js).toContain('isAuthenticated:');
        expect(js).toContain('getSubscription:');
        expect(js).toContain('_refreshTokens:');
    });

    it('SDK should include PKCE S256 implementation', async () => {
        const { sdk } = sdkModule;
        const res = await sdk.request('/w-id.js', { method: 'GET' }, {
            BASE_URL: 'https://auth.test.example',
        } as any);
        const js = await res.text();

        expect(js).toContain('generatePKCE');
        expect(js).toContain('sha256');
        expect(js).toContain('base64urlEncode');
        expect(js).toContain('code_challenge_method');
        expect(js).toContain('S256');
        expect(js).toContain('code_verifier');
    });

    it('SDK should embed correct baseUrl', async () => {
        const { sdk } = sdkModule;
        const res = await sdk.request('/w-id.js', { method: 'GET' }, {
            BASE_URL: 'https://custom.domain.com',
        } as any);
        const js = await res.text();

        expect(js).toContain('https://custom.domain.com');
        expect(js).toContain("config.baseUrl || 'https://custom.domain.com'");
    });

    it('SDK should use localStorage with obscura_id_ prefix', async () => {
        const { sdk } = sdkModule;
        const res = await sdk.request('/w-id.js', { method: 'GET' }, {
            BASE_URL: 'https://auth.test.example',
        } as any);
        const js = await res.text();

        expect(js).toContain("var STORAGE_PREFIX = 'obscura_id_'");
        expect(js).toContain('localStorage.setItem');
        expect(js).toContain('localStorage.getItem');
        expect(js).toContain('localStorage.removeItem');
    });

    it('SDK should have correct base64url regex (no double-escape bug)', async () => {
        const { sdk } = sdkModule;
        const res = await sdk.request('/w-id.js', { method: 'GET' }, {
            BASE_URL: 'https://auth.test.example',
        } as any);
        const js = await res.text();

        // Should use character class [+] and [/], NOT \\+ or \\/
        expect(js).toContain("replace(/[+]/g, '-')");
        expect(js).toContain("replace(/[/]/g, '_')");
        // Should NOT contain double-escaped regex
        expect(js).not.toContain('\\\\+');
        expect(js).not.toContain('\\\\/');
    });

    it('SDK should export via module.exports and global', async () => {
        const { sdk } = sdkModule;
        const res = await sdk.request('/w-id.js', { method: 'GET' }, {
            BASE_URL: 'https://auth.test.example',
        } as any);
        const js = await res.text();

        expect(js).toContain('module.exports = WID');
        expect(js).toContain('global.WID = WID');
    });

    it('SDK should have version string', async () => {
        const { sdk } = sdkModule;
        const res = await sdk.request('/w-id.js', { method: 'GET' }, {
            BASE_URL: 'https://auth.test.example',
        } as any);
        const js = await res.text();

        expect(js).toContain(`version: '${APP_VERSION}'`);
    });

    it('GET /w-id.min.js should return minified JS', async () => {
        const { sdk } = sdkModule;
        const res = await sdk.request('/w-id.min.js', { method: 'GET' }, {
            BASE_URL: 'https://auth.test.example',
        } as any);

        expect(res.status).toBe(200);
        expect(res.headers.get('Content-Type')).toContain('application/javascript');
        expect(res.headers.get('Cache-Control')).toContain('max-age=86400');

        const js = await res.text();
        // Minified removes block comments
        expect(js).not.toContain('* W-ID — JavaScript SDK');
        // But keeps functional code
        expect(js).toContain('WID');
        expect(js).toContain("config.baseUrl || 'https://auth.test.example'");
    });

    it('SDK should include token auto-refresh logic', async () => {
        const { sdk } = sdkModule;
        const res = await sdk.request('/w-id.js', { method: 'GET' }, {
            BASE_URL: 'https://auth.test.example',
        } as any);
        const js = await res.text();

        expect(js).toContain('_scheduleRefresh');
        expect(js).toContain('refresh_token');
        expect(js).toContain('grant_type: \'refresh_token\'');
        expect(js).toContain('clearTimeout');
    });

    it('SDK should include state CSRF protection', async () => {
        const { sdk } = sdkModule;
        const res = await sdk.request('/w-id.js', { method: 'GET' }, {
            BASE_URL: 'https://auth.test.example',
        } as any);
        const js = await res.text();

        expect(js).toContain('oauth_state');
        expect(js).toContain('State mismatch');
        expect(js).toContain('CSRF');
    });
});

// ── Pricing Page Tests ──────────────────────────────────

describe('Pricing Page (pricing.ts)', () => {
    let pricingModule: any;

    beforeEach(async () => {
        vi.resetModules();
        pricingModule = await import('../src/routes/pricing');
    });

    it('should export pricing Hono instance', () => {
        expect(pricingModule.pricing).toBeDefined();
    });

    it('GET / should return pricing page HTML', async () => {
        const { pricing } = pricingModule;
        const res = await pricing.request('/', { method: 'GET' }, {
            BASE_URL: 'https://auth.test.example',
        } as any);

        expect(res.status).toBe(200);
        const html = await res.text();
        expect(html).toContain('<!DOCTYPE html>');
        expect(html).toContain('Pricing');
        expect(html).toContain('W-ID');
    });

    it('should display both tiers', async () => {
        const { pricing } = pricingModule;
        const res = await pricing.request('/', { method: 'GET' }, {
            BASE_URL: 'https://auth.test.example',
        } as any);
        const html = await res.text();

        expect(html).toContain('Free');
        expect(html).toContain('Enterprise');
    });

    it('should show correct Free tier features', async () => {
        const { pricing } = pricingModule;
        const res = await pricing.request('/', { method: 'GET' }, {
            BASE_URL: 'https://auth.test.example',
        } as any);
        const html = await res.text();

        expect(html).toContain('10,000 events');
        expect(html).toContain('1,000 API calls');
        expect(html).toContain('All auth methods');
        expect(html).toContain('ORCID integration');
    });

    it('should show Free and Enterprise pricing', async () => {
        const { pricing } = pricingModule;
        const res = await pricing.request('/', { method: 'GET' }, {
            BASE_URL: 'https://auth.test.example',
        } as any);
        const html = await res.text();

        expect(html).toContain('$0');
        expect(html).toContain('Custom');
    });

    it('should have "Free during Beta" badge', async () => {
        const { pricing } = pricingModule;
        const res = await pricing.request('/', { method: 'GET' }, {
            BASE_URL: 'https://auth.test.example',
        } as any);
        const html = await res.text();

        expect(html).toContain('Free during Beta');
    });

    it('should have FAQ section', async () => {
        const { pricing } = pricingModule;
        const res = await pricing.request('/', { method: 'GET' }, {
            BASE_URL: 'https://auth.test.example',
        } as any);
        const html = await res.text();

        expect(html).toContain('Frequently Asked Questions');
        expect(html).toContain('ORCID');
    });

    it('should have CTA links to register and contact', async () => {
        const { pricing } = pricingModule;
        const res = await pricing.request('/', { method: 'GET' }, {
            BASE_URL: 'https://auth.test.example',
        } as any);
        const html = await res.text();

        expect(html).toContain('href="/register"');
        expect(html).toContain('Contact Us');
    });

    it('should include responsive CSS', async () => {
        const { pricing } = pricingModule;
        const res = await pricing.request('/', { method: 'GET' }, {
            BASE_URL: 'https://auth.test.example',
        } as any);
        const html = await res.text();

        expect(html).toContain('@media');
        expect(html).toContain('grid-template-columns');
    });

    it('should have navigation links', async () => {
        const { pricing } = pricingModule;
        const res = await pricing.request('/', { method: 'GET' }, {
            BASE_URL: 'https://auth.test.example',
        } as any);
        const html = await res.text();

        expect(html).toContain('href="/docs"');
        expect(html).toContain('href="/login"');
    });
});

// ── Documentation Site Tests ─────────────────────────────

describe('Documentation Site (docs.ts)', () => {
    let docsModule: any;

    beforeEach(async () => {
        vi.resetModules();
        docsModule = await import('../src/routes/docs');
    });

    it('should export docs Hono instance', () => {
        expect(docsModule.docs).toBeDefined();
    });

    const pages = [
        { path: '/', title: '快速开始', contains: ['SDK', 'PKCE', 'OAuth Discovery'] },
        { path: '/sdk', title: 'SDK 指南', contains: ['WID.init', 'login()', 'handleCallback', 'getUser'] },
        { path: '/oauth', title: 'OAuth 流程', contains: ['authorization_code', 'refresh_token', 'PKCE', 'Token 撤销'] },
        { path: '/api', title: 'API 参考', contains: ['/oauth/authorize', '/oauth/token', '/oauth/userinfo', '/api/workspaces', '/api/mail/send', 'mail.settings.write'] },
        { path: '/auth-methods', title: '认证方式', contains: ['密码', 'Magic Link', 'Passkey', 'MFA', 'API Key'] },
        { path: '/webhooks', title: 'Webhooks', contains: ['X-Webhook-Signature', 'X-Webhook-Attempt', 'user.login'] },
        { path: '/workspaces', title: 'Workspaces', contains: ['Personal Workspace', 'Owner', 'Admin', 'Member'] },
    ];

    for (const page of pages) {
        it(`GET ${page.path} should return ${page.title} page`, async () => {
            const { docs } = docsModule;
            const res = await docs.request(page.path, { method: 'GET' }, {
                BASE_URL: 'https://auth.test.example',
            } as any);

            expect(res.status).toBe(200);
            const html = await res.text();
            expect(html).toContain('<!DOCTYPE html>');
            expect(html).toContain(page.title);
        });

        it(`GET ${page.path} should contain expected content`, async () => {
            const { docs } = docsModule;
            const res = await docs.request(page.path, { method: 'GET' }, {
                BASE_URL: 'https://auth.test.example',
            } as any);
            const html = await res.text();

            for (const content of page.contains) {
                expect(html).toContain(content);
            }
        });
    }

    it('all doc pages should have sidebar navigation', async () => {
        const { docs } = docsModule;
        const res = await docs.request('/', { method: 'GET' }, {
            BASE_URL: 'https://auth.test.example',
        } as any);
        const html = await res.text();

        expect(html).toContain('sidebar');
        expect(html).toContain('🚀 快速开始');
        expect(html).toContain('📦 SDK 指南');
        expect(html).toContain('🔑 OAuth 流程');
        expect(html).toContain('📡 API 参考');
        expect(html).toContain('🛡️ 认证方式');
        expect(html).toContain('🔔 Webhooks');
        expect(html).toContain('🏢 Workspaces');
    });

    it('doc pages should have copy code buttons', async () => {
        const { docs } = docsModule;
        const res = await docs.request('/', { method: 'GET' }, {
            BASE_URL: 'https://auth.test.example',
        } as any);
        const html = await res.text();

        expect(html).toContain('copyCode');
        expect(html).toContain('Copy');
    });

    it('doc pages should have OAuth Discovery link', async () => {
        const { docs } = docsModule;
        const res = await docs.request('/', { method: 'GET' }, {
            BASE_URL: 'https://auth.test.example',
        } as any);
        const html = await res.text();

        expect(html).toContain('.well-known/openid-configuration');
        expect(html).toContain('OAuth Discovery');
    });
});

// ── Branding Unification Tests ──────────────────────────

describe('Branding Unification (W-ID)', () => {
    it('domain middleware should use W-ID as tenant name', async () => {
        const { appMiddleware, getTenant } = await import('../src/middleware/domain');
        const mockSet = vi.fn();
        const mockC = {
            set: mockSet,
            get: vi.fn().mockReturnValue({
                tenant: { id: 'default', name: 'W-ID', slug: 'default' },
            }),
        } as any;
        await appMiddleware(mockC, vi.fn());

        expect(mockSet).toHaveBeenCalledWith('appContext', expect.objectContaining({
            tenant: expect.objectContaining({ name: 'W-ID' }),
        }));
    });

    it('TOTP issuer should be W-ID', async () => {
        const { generateTotpUri } = await import('../src/services/totp');
        const uri = generateTotpUri('ABCDEFGH', 'user@example.com');
        expect(uri).toContain('issuer=W-ID');
        expect(uri).not.toContain('SSOAuth');
    });

    it('GitHub provider should use W-ID user agent', async () => {
        const sourceCode = await import('fs').then(fs =>
            fs.readFileSync('src/providers/github.ts', 'utf-8')
        );
        expect(sourceCode).toContain("'User-Agent': 'W-ID'");
        expect(sourceCode).not.toContain("'User-Agent': 'SSOAuth'");
    });

    it('no SSOAuth references should remain in source (excluding schema comment)', async () => {
        const fs = await import('fs');
        const path = await import('path');
        const srcDir = 'src';

        function scanDir(dir: string): string[] {
            const results: string[] = [];
            const items = fs.readdirSync(dir);
            for (const item of items) {
                const fullPath = path.join(dir, item);
                const stat = fs.statSync(fullPath);
                if (stat.isDirectory()) {
                    results.push(...scanDir(fullPath));
                } else if (item.endsWith('.ts')) {
                    const content = fs.readFileSync(fullPath, 'utf-8');
                    const lines = content.split('\n');
                    for (let i = 0; i < lines.length; i++) {
                        if (lines[i].includes('SSOAuth') && !lines[i].trim().startsWith('//')) {
                            results.push(`${fullPath}:${i + 1}: ${lines[i].trim()}`);
                        }
                    }
                }
            }
            return results;
        }

        const violations = scanDir(srcDir);
        // Should have zero non-comment SSOAuth references
        expect(violations).toHaveLength(0);
    });
});

// ── P2 Infrastructure Tests ─────────────────────────────

describe('P2 Infrastructure', () => {
    describe('Global Error Handler', () => {
        it('app.onError should be configured in index.ts', async () => {
            const fs = await import('fs');
            const source = fs.readFileSync('src/index.ts', 'utf-8');
            expect(source).toContain('app.onError');
            expect(source).toContain('internal_server_error');
        });
    });

    describe('Request ID Middleware', () => {
        it('should add X-Request-Id middleware in index.ts', async () => {
            const fs = await import('fs');
            const source = fs.readFileSync('src/index.ts', 'utf-8');
            expect(source).toContain('X-Request-Id');
            expect(source).toContain('crypto.randomUUID()');
        });
    });

    describe('Health Check', () => {
        it('health check should include version field', async () => {
            const fs = await import('fs');
            const source = fs.readFileSync('src/index.ts', 'utf-8');
            expect(source).toContain("import { APP_VERSION } from './version'");
            expect(source).toContain('version: APP_VERSION');
            expect(source).toContain("status: 'ok'");
        });
    });

    describe('robots.txt', () => {
        it('robots.txt route should be defined', async () => {
            const fs = await import('fs');
            const source = fs.readFileSync('src/index.ts', 'utf-8');
            expect(source).toContain("/robots.txt");
            expect(source).toContain('Disallow: /admin');
            expect(source).toContain('Disallow: /api');
            expect(source).toContain('Disallow: /oauth');
            expect(source).toContain('Sitemap:');
        });
    });

    describe('sitemap.xml', () => {
        it('sitemap.xml route should be defined with all public pages', async () => {
            const fs = await import('fs');
            const source = fs.readFileSync('src/index.ts', 'utf-8');
            expect(source).toContain('/sitemap.xml');
            expect(source).toContain('application/xml');

            // Verify all public pages are in sitemap
            const publicPages = ['/docs', '/docs/sdk', '/docs/oauth', '/docs/api',
                '/docs/auth-methods', '/docs/webhooks', '/docs/workspaces',
                '/pricing', '/register', '/login'];
            for (const page of publicPages) {
                expect(source).toContain(`'${page}'`);
            }
        });
    });

    describe('escapeHtml consolidation', () => {
        it('login.ts should import escapeHtml from shared, not define locally', async () => {
            const fs = await import('fs');
            const source = fs.readFileSync('src/routes/login.ts', 'utf-8');
            expect(source).toContain("from './admin/shared'");
            // Should NOT have local definition
            expect(source).not.toContain('const escapeHtml = (str: string)');
        });
    });

    describe('Landing Page Navigation', () => {
        it('landing page should have nav links', async () => {
            const fs = await import('fs');
            const source = fs.readFileSync('src/index.ts', 'utf-8');
            expect(source).toContain('href="/pricing"');
            expect(source).toContain('href="/docs"');
        });
    });
});

// ── Register Page Tests ──────────────────────────────────

describe('Register Page Updates', () => {
    it('register page should offer email signup option', async () => {
        const fs = await import('fs');
        const source = fs.readFileSync('src/routes/register.ts', 'utf-8');
        expect(source).toContain('/login?mode=register');
        expect(source).toContain('Sign up with Email');
    });

    it('onboarding should reference SDK CDN, not npm package', async () => {
        const fs = await import('fs');
        const source = fs.readFileSync('src/routes/register.ts', 'utf-8');
        expect(source).toContain('/sdk/w-id.js');
        expect(source).not.toContain('@ssoauth/js');
    });
});
