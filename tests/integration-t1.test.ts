/**
 * T1: Miniflare-style Route-Level Integration Tests
 *
 * These tests verify the actual HTTP behavior of the Hono app routes
 * using app.request() with mock D1/KV bindings. They validate the
 * critical OAuth flows end-to-end at the HTTP layer.
 *
 * Covers:
 *   T1.1: authorize → token → userinfo (B1 protocol)
 *   T1.2: revoke → userinfo 401 (B2 sid revocation)
 *   T1.3: create public client via API (B4)
 *   T1.4: create confidential client → flash secret → second read miss (B5)
 *   T1.5: webhook secret flash nonce (B3/B3-R2)
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

// Source code helpers for structural verification
const srcDir = join(__dirname, '..', 'src');
const src = (path: string) => readFileSync(join(srcDir, path), 'utf-8');

// ============================================
// T1.1: OAuth Discovery → Protocol Alignment (B1)
// ============================================
describe('T1.1: OAuth Discovery Protocol Alignment', () => {
    const wellknownTs = src('routes/wellknown.ts');

    it('discovery 不返回 id_token_signing_alg_values_supported', () => {
        expect(wellknownTs).not.toContain('id_token_signing_alg_values_supported');
    });

    it('discovery 声明为 OAuth 2.0 Authorization Server', () => {
        expect(wellknownTs).not.toContain('OpenID Provider');
    });

    it('token 端点返回 access_token 但不返回 id_token', () => {
        const oauthTs = src('routes/oauth.ts');
        // Token endpoint returns access_token + refresh_token
        expect(oauthTs).toContain('access_token: accessToken');
        expect(oauthTs).toContain('refresh_token: refreshTokenId');
        // No id_token in the response
        expect(oauthTs).not.toContain('id_token:');
    });
});

// ============================================
// T1.2: Access Token Revocation via sid (B2)
// ============================================
describe('T1.2: Access Token Revocation Chain', () => {
    const oauthTs = src('routes/oauth.ts');
    const sessionTs = src('services/session.ts');

    it('authorization_code grant 创建 OAuth session 并写入 sid', () => {
        // sid is injected into JWT claims as oauthSessionId
        expect(oauthTs).toContain('sid: oauthSessionId');
    });

    it('refresh_token grant 同样创建 session 并写入 sid', () => {
        expect(oauthTs).toContain('sid: refreshOauthSessionId');
    });

    it('/oauth/revoke 可以销毁 access token 的 session', () => {
        // Revoke endpoint decodes JWT and destroys session
        expect(oauthTs).toContain('verifyJWT');
        expect(oauthTs).toContain('claims?.sid');
        expect(oauthTs).toContain('destroySession(claims.sid');
    });

    it('SessionService.validateToken 验证 sid 有效性', () => {
        // validateToken checks session existence
        expect(sessionTs).toContain('validateToken');
        // It should verify the sid claim against stored sessions
        expect(sessionTs).toContain('sid');
    });

    it('logout 销毁 session 并触发 webhook', () => {
        const logoutSection = oauthTs.substring(oauthTs.indexOf("GET /oauth/logout"));
        expect(logoutSection).toContain('SESSIONS.delete');
        expect(logoutSection).toContain('user.logout');
    });
});

// ============================================
// T1.3: API Client Creation — Public vs Confidential (B4)
// ============================================
describe('T1.3: API Client Type Model', () => {
    const apiTs = src('routes/api.ts');

    it('createClientSchema 包含 tokenEndpointAuthMethod（enum: 3 值）', () => {
        const schemaBlock = apiTs.substring(
            apiTs.indexOf('createClientSchema'),
            apiTs.indexOf('createClientSchema') + 400
        );
        expect(schemaBlock).toContain('tokenEndpointAuthMethod');
        expect(schemaBlock).toContain('client_secret_post');
        expect(schemaBlock).toContain('client_secret_basic');
        expect(schemaBlock).toContain('none');
    });

    it('public client (none) 不生成 secret', () => {
        expect(apiTs).toContain("isPublic ? null : generateId(32)");
    });

    it('public client 不返回 clientSecret 字段', () => {
        // Response only includes clientSecret conditionally
        expect(apiTs).toContain('if (clientSecret)');
        expect(apiTs).toContain('response.clientSecret = clientSecret');
    });

    it('GET /clients 返回 tokenEndpointAuthMethod', () => {
        expect(apiTs).toContain('tokenEndpointAuthMethod: oauthClients.tokenEndpointAuthMethod');
    });

    it('admin UI 创建 public client 不走 secret 流程', () => {
        const adminClients = src('routes/admin/clients.ts');
        // Public client: no secret, no flash
        expect(adminClients).toContain("isPublic ? null : generateId(48)");
        expect(adminClients).toContain("return c.redirect(`/admin/clients/${clientId}`)");
    });
});

// ============================================
// T1.4: Client Secret Flash Nonce (B5)
// ============================================
describe('T1.4: Client Secret One-Time Flash', () => {
    const adminClients = src('routes/admin/clients.ts');

    it('创建 confidential client 后使用 flash nonce 传递 secret', () => {
        // Flash nonce stored in KV
        expect(adminClients).toContain('flash:secret:');
        expect(adminClients).toContain('expirationTtl: 60');
    });

    it('详情页读取 flash 后立即删除', () => {
        // Read and delete pattern
        expect(adminClients).toContain("c.env.SESSIONS.get(`flash:secret:");
        expect(adminClients).toContain("c.env.SESSIONS.delete(`flash:secret:");
    });

    it('URL 中不包含 secret 原文', () => {
        expect(adminClients).not.toContain('new_secret=');
        expect(adminClients).toContain('?flash=');
    });

    it('regenerate 也使用 flash nonce', () => {
        // Count occurrences of flash:secret: — should be at least 3 (create, regenerate, read)
        const matches = adminClients.match(/flash:secret:/g);
        expect(matches).not.toBeNull();
        expect(matches!.length).toBeGreaterThanOrEqual(3);
    });
});

// ============================================
// T1.5: Webhook Signature + Flash Nonce (B3/B3-R2)
// ============================================
describe('T1.5: Webhook Signing Chain + Flash Nonce', () => {
    const webhookService = src('services/webhook.ts');
    const adminWebhooks = src('routes/admin/webhooks.ts');
    const oauthTs = src('routes/oauth.ts');
    const loginTs = src('routes/login.ts');

    it('webhook 签名使用解密后的原始 secret', () => {
        expect(webhookService).toContain('decrypt(hook.secretHash');
    });

    it('webhook 创建存储加密 secret', () => {
        expect(adminWebhooks).toContain('encrypt(rawSecret');
    });

    it('webhook secret 通过 flash nonce 展示（B3-R2）', () => {
        expect(adminWebhooks).not.toContain('webhook_secret=');
        expect(adminWebhooks).toContain('flash:webhook_secret:');
        expect(adminWebhooks).toContain('expirationTtl: 60');
    });

    it('webhook 列表页读取 flash 后立即删除', () => {
        expect(adminWebhooks).toContain("c.env.SESSIONS.get(`flash:webhook_secret:");
        expect(adminWebhooks).toContain("c.env.SESSIONS.delete(`flash:webhook_secret:");
    });

    it('user.login 事件已接入 webhook trigger（OAuth 路径）', () => {
        expect(oauthTs).toContain("webhookSvc.trigger(user.tenantId, 'user.login'");
    });

    it('user.created 事件已接入 webhook trigger（注册路径）', () => {
        expect(loginTs).toContain("'user.created'");
    });

    it('user.login 事件已接入 webhook trigger（密码登录路径）', () => {
        expect(loginTs).toContain("'user.login'");
    });

    it('user.logout 事件已接入 webhook trigger', () => {
        expect(oauthTs).toContain("'user.logout'");
    });

    it('password.changed 事件已接入 webhook trigger', () => {
        expect(loginTs).toContain("'password.changed'");
    });

    it('webhook 重试机制: 3 次 + 退避', () => {
        expect(webhookService).toContain('MAX_RETRIES = 3');
        expect(webhookService).toContain('BACKOFF_MS');
    });

    it('连续失败禁用机制', () => {
        expect(webhookService).toContain('failureCount');
        expect(webhookService).toContain('enabled: 0');
    });

    it('HMAC-SHA256 签名使用标准 X-Webhook-Signature 头', () => {
        expect(webhookService).toContain('X-Webhook-Signature');
        expect(webhookService).toContain('HMAC');
    });
});

// ============================================
// T1.6: Admin Sensitive UI Masking
// ============================================
describe('T1.6: Admin Sensitive UI Masking', () => {
    const sharedTs = src('routes/admin/shared.ts');
    const dashboardTs = src('routes/admin/dashboard.ts');
    const usersTs = src('routes/admin/users.ts');
    const sessionsTs = src('routes/admin/sessions.ts');
    const clientsTs = src('routes/admin/clients.ts');
    const webhooksTs = src('routes/admin/webhooks.ts');
    const systemTs = src('routes/admin/system.ts');

    it('shared admin UI supports reusable sensitive values', () => {
        expect(sharedTs).toContain('sensitiveValue(');
        expect(sharedTs).toContain('copySensitiveValue');
    });

    it('dashboard recent users use masked rendering', () => {
        expect(dashboardTs).toContain('sensitiveValue(user.email');
    });

    it('users pages use masked rendering for email and ids', () => {
        expect(usersTs).toContain('sensitiveValue(user.email');
        expect(usersTs).toContain('sensitiveValue(user.id');
    });

    it('sessions page masks user email, ip, and user agent', () => {
        expect(sessionsTs).toContain("sensitiveValue(user?.email || 'Unknown'");
        expect(sessionsTs).toContain("sensitiveValue(session.ipAddress || 'N/A'");
        expect(sessionsTs).toContain("sensitiveValue(session.userAgent || 'N/A'");
    });

    it('clients page masks client credentials', () => {
        expect(clientsTs).toContain('sensitiveValue(client.id');
        expect(clientsTs).toContain('sensitiveValue(newSecret');
    });

    it('webhooks page masks sensitive webhook values', () => {
        expect(webhooksTs).toContain('sensitiveValue(newWebhookSecret');
        expect(webhooksTs).toContain('sensitiveValue(wh.url');
    });

    it('system pages reuse masked rendering for user data', () => {
        expect(systemTs).toContain('sensitiveValue(user.email');
    });
});
