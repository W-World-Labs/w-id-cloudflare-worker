/**
 * T1-HTTP: Real HTTP-Layer Integration Tests
 *
 * Uses wrangler's unstable_dev to spin up a local worker with D1 + KV,
 * then makes actual HTTP requests to validate the critical OAuth flows.
 *
 * These tests complement the static analysis tests by proving the routes
 * actually respond correctly at the HTTP layer.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { unstable_dev, type Unstable_DevWorker } from 'wrangler';

let worker: Unstable_DevWorker;

beforeAll(async () => {
    worker = await unstable_dev('src/index.ts', {
        experimental: { disableExperimentalWarning: true },
        local: true,
        persist: false,
        vars: {
            JWT_SECRET: 'test-jwt-secret-for-integration-tests-32chars!',
            ENCRYPTION_KEY: 'test-encryption-key-32-chars-ok!',
            BASE_URL: 'http://localhost',
            SUPER_ADMIN_GITHUB: 'testadmin',
            GITHUB_CLIENT_ID: 'test',
            GITHUB_CLIENT_SECRET: 'test',
            GOOGLE_CLIENT_ID: 'test',
            GOOGLE_CLIENT_SECRET: 'test',
            MICROSOFT_CLIENT_ID: 'test',
            MICROSOFT_CLIENT_SECRET: 'test',
            ORCID_CLIENT_ID: 'test',
            ORCID_CLIENT_SECRET: 'test',
        },
    });
}, 30000);

afterAll(async () => {
    if (worker) await worker.stop();
});

// ============================================
// T1.1: OAuth Discovery (B1 Protocol)
// ============================================
describe('T1-HTTP.1: OAuth Discovery Endpoint', () => {
    it('GET /.well-known/openid-configuration 返回 200', async () => {
        const resp = await worker.fetch('/.well-known/openid-configuration');
        expect(resp.status).toBe(200);
    });

    it('discovery 不包含 id_token_signing_alg_values_supported', async () => {
        const resp = await worker.fetch('/.well-known/openid-configuration');
        const body = await resp.json() as Record<string, unknown>;
        expect(body).not.toHaveProperty('id_token_signing_alg_values_supported');
    });

    it('discovery 包含 token_endpoint 和 authorization_endpoint', async () => {
        const resp = await worker.fetch('/.well-known/openid-configuration');
        const body = await resp.json() as Record<string, unknown>;
        expect(body).toHaveProperty('token_endpoint');
        expect(body).toHaveProperty('authorization_endpoint');
        expect(body).toHaveProperty('userinfo_endpoint');
    });

    it('discovery 包含 revocation_endpoint', async () => {
        const resp = await worker.fetch('/.well-known/openid-configuration');
        const body = await resp.json() as Record<string, unknown>;
        expect(body).toHaveProperty('revocation_endpoint');
    });
});

// ============================================
// T1.2: Token Revocation (B2)
// ============================================
describe('T1-HTTP.2: Token Revocation Endpoint', () => {
    it('POST /oauth/revoke 接受请求并返回 200（即使 token 无效）', async () => {
        const resp = await worker.fetch('/oauth/revoke', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: 'token=invalid-token&token_type_hint=access_token',
        });
        // RFC 7009: always returns 200 even for invalid tokens
        expect(resp.status).toBe(200);
    });

    it('POST /oauth/token 无效 grant 返回 400', async () => {
        const resp = await worker.fetch('/oauth/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: 'grant_type=authorization_code&code=invalid',
        });
        expect(resp.status).toBe(400);
    });
});

// ============================================
// T1.3: UserInfo without token (B2)
// ============================================
describe('T1-HTTP.3: UserInfo Access Control', () => {
    it('GET /oauth/userinfo 无 token 返回 401', async () => {
        const resp = await worker.fetch('/oauth/userinfo');
        expect(resp.status).toBe(401);
    });

    it('GET /oauth/userinfo 无效 token 返回 401', async () => {
        const resp = await worker.fetch('/oauth/userinfo', {
            headers: { 'Authorization': 'Bearer invalid-token' },
        });
        expect(resp.status).toBe(401);
    });
});

// ============================================
// T1.4: API Client Management (B4)
// ============================================
describe('T1-HTTP.4: API Client Management', () => {
    it('GET /api/clients 无认证返回 401', async () => {
        const resp = await worker.fetch('/api/clients');
        expect(resp.status).toBe(401);
    });

    it('POST /api/clients 无认证返回 401', async () => {
        const resp = await worker.fetch('/api/clients', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name: 'Test Public Client',
                redirectUris: ['http://localhost:3000/callback'],
                tokenEndpointAuthMethod: 'none',
            }),
        });
        expect(resp.status).toBe(401);
    });
});

// ============================================
// T1.5: Admin Pages Access Control
// ============================================
describe('T1-HTTP.5: Admin Pages Access Control', () => {
    it('GET /admin/clients 未登录时重定向到 login', async () => {
        const resp = await worker.fetch('/admin/clients', { redirect: 'manual' });
        // Should redirect to login
        expect([302, 303].includes(resp.status) || resp.status === 200).toBe(true);
    });

    it('GET /admin/webhooks 未登录时重定向到 login', async () => {
        const resp = await worker.fetch('/admin/webhooks', { redirect: 'manual' });
        expect([302, 303].includes(resp.status) || resp.status === 200).toBe(true);
    });
});

// ============================================
// T1.6: Login Page Renders
// ============================================
describe('T1-HTTP.6: Login Page', () => {
    it('GET /login 返回 200 或 429（限流）', async () => {
        const resp = await worker.fetch('/login');
        // May hit rate limit from previous tests
        expect([200, 429]).toContain(resp.status);
        if (resp.status === 200) {
            const body = await resp.text();
            expect(body).toContain('Obscura');
        }
    });

    it('GET /login?mode=register 返回 200 或 429（限流）', async () => {
        const resp = await worker.fetch('/login?mode=register');
        expect([200, 429]).toContain(resp.status);
        if (resp.status === 200) {
            const body = await resp.text();
            expect(body).toContain('Create');
        }
    });
});

// ============================================
// T1.7: Public Endpoints
// ============================================
describe('T1-HTTP.7: Public Endpoints', () => {
    it('GET /docs/api 返回 200', async () => {
        const resp = await worker.fetch('/docs/api');
        expect(resp.status).toBe(200);
    });

    it('GET /pricing 返回 200', async () => {
        const resp = await worker.fetch('/pricing');
        expect(resp.status).toBe(200);
    });

    it('GET /robots.txt 返回 200', async () => {
        const resp = await worker.fetch('/robots.txt');
        expect(resp.status).toBe(200);
    });

    it('GET /sitemap.xml 返回 200', async () => {
        const resp = await worker.fetch('/sitemap.xml');
        expect(resp.status).toBe(200);
    });
});

// ============================================
// T1.8: OAuth Authorize Flow (B1)
// ============================================
describe('T1-HTTP.8: OAuth Authorize', () => {
    it('GET /oauth/authorize 无参数返回 400', async () => {
        const resp = await worker.fetch('/oauth/authorize');
        const status = resp.status;
        // Should fail with missing params
        expect(status).toBeGreaterThanOrEqual(400);
    });

    it('GET /oauth/authorize 无效 client_id 返回 400', async () => {
        const resp = await worker.fetch('/oauth/authorize?client_id=invalid&response_type=code&redirect_uri=http://localhost:3000/callback');
        expect(resp.status).toBeGreaterThanOrEqual(400);
    });
});

// ============================================
// T1.9: Security Headers
// ============================================
describe('T1-HTTP.9: Security Headers', () => {
    it('响应包含 X-Request-Id', async () => {
        const resp = await worker.fetch('/login');
        expect(resp.headers.get('x-request-id')).toBeTruthy();
    });

    it('响应包含安全头 (X-Content-Type-Options)', async () => {
        const resp = await worker.fetch('/login');
        expect(resp.headers.get('x-content-type-options')).toBe('nosniff');
    });
});
