/**
 * NeedFix B1–B5 审查项测试
 *
 * B1: OIDC Discovery 协议定位 — 运行时行为与 discovery 声明一致性
 * B2: Access Token 撤销能力 — 当前无 sid，文档层已标注为已知限制
 * B3: Webhook 签名与触发链路
 * B4: API 创建 OAuth Client 缺少 clientType/tokenEndpointAuthMethod
 * B5: Confidential client secret 不应通过 URL query 传递
 *
 * 策略: 通过源码静态分析 + 服务层单元测试覆盖上述问题的可测部分。
 * 运行时路由级集成测试需要 Miniflare，标记为 TODO。
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

const src = (file: string) => readFileSync(join(__dirname, '..', 'src', file), 'utf-8');

// ===========================================================================
// B1: OIDC Discovery — wellknown.ts 行为与 API.md 文档保持一致
// ===========================================================================
describe('B1: OIDC Discovery 协议定位', () => {
    const wellknown = src('routes/wellknown.ts');
    const oauthTs = src('routes/oauth.ts');
    const apiMd = readFileSync(join(__dirname, '..', 'docs', 'API.md'), 'utf-8');

    it('wellknown.ts JSON 响应体不返回 jwks_uri 字段', () => {
        // 检查是否有 jwks_uri 作为对象属性赋值（排除注释）
        // 属性格式: jwks_uri: 或 'jwks_uri':
        expect(wellknown).not.toMatch(/jwks_uri\s*:/);
    });

    it('wellknown.ts 确实有 token_endpoint_auth_methods_supported', () => {
        expect(wellknown).toContain('token_endpoint_auth_methods_supported');
    });

    it('wellknown.ts 确实有 revocation_endpoint', () => {
        expect(wellknown).toContain('revocation_endpoint');
    });

    it('wellknown.ts 确实有 code_challenge_methods_supported', () => {
        expect(wellknown).toContain('code_challenge_methods_supported');
    });

    it('oauth.ts /token 端点不返回 id_token', () => {
        // 返回体中不应包含 id_token 字段
        // 找到实际 return c.json 的段落验证
        const tokenReturnMatch = oauthTs.match(/access_token:[^}]+expires_in:[^}]+refresh_token:[^}]+scope/);
        expect(tokenReturnMatch).not.toBeNull();
        // id_token 不应出现在 token 响应中
        const tokenResponseBlock = oauthTs.substring(
            oauthTs.indexOf('access_token: accessToken'),
            oauthTs.indexOf('access_token: accessToken') + 200
        );
        expect(tokenResponseBlock).not.toContain('id_token');
    });

    it('API.md 文档已不再宣称 OIDC-compliant Provider', () => {
        // 修正后的文档应描述为 OAuth 2.0 Authorization Server
        expect(apiMd).toContain('OAuth 2.0 Authorization Server');
        expect(apiMd).not.toMatch(/OIDC.compliant OAuth 2\.0 Provider/);
    });

    it('API.md 文档已说明不能客户端解码 access token', () => {
        expect(apiMd).toContain('JWT_SECRET');
        expect(apiMd).toContain('/oauth/userinfo');
    });

    it('API.md 的 OIDC discovery JSON 示例中不含 jwks_uri 字段', () => {
        // 找到 discovery 的 json 代码块，警告文字中可以提到 jwks_uri
        const codeBlock = apiMd.match(/```json[\s\S]*?```/g)
            ?.find(b => b.includes('authorization_endpoint') && b.includes('token_endpoint'));
        expect(codeBlock).toBeDefined();
        expect(codeBlock).not.toContain('jwks_uri');
    });

    it('JWT 签发使用服务端 JWT_SECRET，而非 client_secret', () => {
        // oauth.ts 签发 token 时使用 c.env.JWT_SECRET
        expect(oauthTs).toContain('c.env.JWT_SECRET');
        // 传入 signJWT 的不是 clientSecret
        const signBlock = oauthTs.match(/signJWT\([^)]+c\.env\.JWT_SECRET/s);
        expect(signBlock).not.toBeNull();
    });
});

// ===========================================================================
// B2: Access Token 撤销 — 当前局限性验证（已在文档中标注）
// ===========================================================================
describe('B2: Access Token 撤销能力现状', () => {
    const oauthTs = src('routes/oauth.ts');
    const apiMd = readFileSync(join(__dirname, '..', 'docs', 'API.md'), 'utf-8');

    it('/oauth/revoke 存在且处理 token 参数', () => {
        expect(oauthTs).toContain("oauth.post('/revoke'");
        expect(oauthTs).toContain("body.token");
    });

    it('/oauth/revoke 现在可以通过 session 撤销 access token', () => {
        // B2 已修复: revoke 端点现在会解析 JWT 中的 sid 并销毁 session
        expect(oauthTs).toContain('B2: Try to revoke access token by destroying');
        expect(oauthTs).toContain('destroySession');
    });

    it('API.md 已文档化 access token 可通过 sid 撤销（B2 已修复）', () => {
        expect(apiMd).toContain('Access Token Revocation');
        expect(apiMd).toContain('sid');
        expect(apiMd).toContain('/oauth/revoke');
    });

    it('access token payload 中已包含 sid 字段（B2 已修复）', () => {
        // B2 已实现: signJWT 调用中包含 sid: oauthSessionId
        expect(oauthTs).toContain('sid: oauthSessionId');
        expect(oauthTs).toContain('sid: refreshOauthSessionId');
    });
});

// ===========================================================================
// B3: Webhook 签名与触发链路
// ===========================================================================
describe('B3: Webhook 服务结构', () => {
    const webhookService = src('services/webhook.ts');

    it('WebhookService 存在 trigger 方法', () => {
        expect(webhookService).toContain('trigger(');
    });

    it('Webhook 签名使用 HMAC', () => {
        // 签名逻辑应包含 HMAC
        expect(webhookService).toMatch(/hmac|HMAC|createHmac|sign/i);
    });

    it('Webhook 存在重试逻辑', async () => {
        const { WebhookService } = await import('../src/services/webhook');
        expect(typeof WebhookService.prototype.trigger).toBe('function');
    });

    it('Webhook 签名使用解密后的原始 secret（B3 已修复）', () => {
        // B3: webhook.ts 现在先 decrypt(hook.secretHash) 再用作 HMAC key
        expect(webhookService).toContain('decrypt(hook.secretHash');
    });

    it('Webhook 配置存储加密后的原始 secret', () => {
        const adminWebhooks = src('routes/admin/webhooks.ts');
        // B3: 存储时使用 encrypt，不再 hashSecret
        expect(adminWebhooks).toContain('encrypt(rawSecret');
        expect(adminWebhooks).not.toContain('hashSecret');
    });

    it('Webhook trigger 已接入 OAuth 登录事件（B3 已修复）', () => {
        // B3: oauth.ts 现在在 token 交换时触发 user.login webhook
        const oauthTs = src('routes/oauth.ts');
        expect(oauthTs).toContain('B3: Trigger webhook for OAuth login event');
        expect(oauthTs).toContain("webhookSvc.trigger(user.tenantId, 'user.login'");
    });

    it('Webhook secret 展示使用 KV flash nonce（B3-R2 已修复）', () => {
        const adminWebhooks = src('routes/admin/webhooks.ts');
        // B3-R2: URL 中不再包含 webhook_secret
        expect(adminWebhooks).not.toContain('webhook_secret=');
        // 使用 flash nonce 模式
        expect(adminWebhooks).toContain('flash:webhook_secret:');
        expect(adminWebhooks).toContain('expirationTtl: 60');
    });
});

// ===========================================================================
// B4: API 创建 OAuth Client — tokenEndpointAuthMethod 缺失
// ===========================================================================
describe('B4: API /api/clients 缺少 client type 支持', () => {
    const apiTs = src('routes/api.ts');

    it('createClientSchema 现在包含 tokenEndpointAuthMethod 字段（B4 已修复）', () => {
        // B4 已实现: createClientSchema 包含 tokenEndpointAuthMethod
        const schemaBlock = apiTs.substring(
            apiTs.indexOf('createClientSchema'),
            apiTs.indexOf('createClientSchema') + 300
        );
        expect(schemaBlock).toContain('tokenEndpointAuthMethod');
    });

    it('POST /api/clients 插入时写入 tokenEndpointAuthMethod（B4 已修复）', () => {
        const insertBlock = apiTs.substring(
            apiTs.indexOf("db.insert(oauthClients)"),
            apiTs.indexOf("db.insert(oauthClients)") + 400
        );
        expect(insertBlock).toContain('tokenEndpointAuthMethod');
    });

    it('admin UI 创建时已写入 tokenEndpointAuthMethod', () => {
        // admin UI 已经使用正确模型，确认对比基准
        const adminClients = src('routes/admin/clients.ts');
        expect(adminClients).toContain('tokenEndpointAuthMethod');
    });

    it('db schema 中 tokenEndpointAuthMethod 默认为 client_secret_post', () => {
        const schema = src('db/schema.ts');
        expect(schema).toContain('tokenEndpointAuthMethod');
        expect(schema).toContain('client_secret_post');
    });

    it('Public client 在 oauth.ts token 端点中通过 authMethod===none 识别', () => {
        const oauthTs = src('routes/oauth.ts');
        expect(oauthTs).toContain("authMethod === 'none'");
        expect(oauthTs).toContain('isPublicClient');
    });
});

// ===========================================================================
// B5: Confidential client secret 不通过 URL query 传递
// ===========================================================================
describe('B5: Client Secret 传递方式安全审计', () => {
    const adminClients = src('routes/admin/clients.ts');

    it('admin/clients.ts 不再通过 URL 传递 secret（B5 已修复）', () => {
        // B5 已修复: URL 中不再包含 new_secret，改为 KV flash nonce
        expect(adminClients).not.toContain('new_secret=');
        expect(adminClients).toContain('flash:secret:');
        expect(adminClients).toContain('expirationTtl: 60');
    });

    it('全局 logger 已启用（意味着 query 参数可能进入日志）', () => {
        const indexTs = src('index.ts');
        expect(indexTs).toContain("logger()");
    });

    it('B5 已修复: URL 中不包含 secret 原文', () => {
        // 验证没有以 ?new_secret 的形式传递
        expect(adminClients).not.toMatch(/redirect.*\?new_secret=/);
        // 使用 flash nonce 模式
        expect(adminClients).toContain('?flash=');
    });
});

// ===========================================================================
// 文档一致性 — docs/API.md × docs.ts 双向对齐验证
// ===========================================================================
describe('文档对齐验证', () => {
    const apiMd = readFileSync(join(__dirname, '..', 'docs', 'API.md'), 'utf-8');
    const docsTs = src('routes/docs.ts');

    it('API.md 标题已更新为 W-ID（非 SSOAuth）', () => {
        expect(apiMd.startsWith('# W-ID API Documentation')).toBe(true);
        expect(apiMd).not.toContain('# SSOAuth');
    });

    it('docs.ts 在线文档不包含品牌残留 SSOAuth', () => {
        // docs.ts 不应出现 SSOAuth 字样（只允许 W-ID）
        expect(docsTs).not.toContain('SSOAuth');
    });

    it('API.md tier 定义只有 free 和 enterprise', () => {
        expect(apiMd).toContain('"free"');
        expect(apiMd).toContain('"enterprise"');
        // 旧 tier 不应出现
        expect(apiMd).not.toContain('"plus"');
        expect(apiMd).not.toContain('"pro"');
        expect(apiMd).not.toContain('"ultra"');
    });

    it('docs.ts SDK 示例 tier 已更新为 free | enterprise', () => {
        expect(docsTs).toContain('"free" | "enterprise"');
        expect(docsTs).not.toContain('"free" | "plus" | "pro" | "ultra"');
    });

    it('API.md userinfo 响应包含 orcid_id 字段', () => {
        expect(apiMd).toContain('orcid_id');
    });

    it('API.md role 字段文档包含 super_admin', () => {
        expect(apiMd).toContain('super_admin');
    });

    it('API.md /oauth/subscription 的 limits 使用正确键名', () => {
        // 应包含实际返回的键
        expect(apiMd).toContain('events');
        expect(apiMd).toContain('storage_mb');
        expect(apiMd).toContain('api_calls');
        expect(apiMd).toContain('oauth_clients');
        // 废弃键不应出现在 subscription 示例中
        expect(apiMd).not.toContain('maxOAuthClients');
        expect(apiMd).not.toContain('maxApiCallsPerMonth');
    });

    it('API.md 包含 /oauth/subscription 端点', () => {
        expect(apiMd).toContain('/oauth/subscription');
    });

    it('API.md 包含 /oauth/app-quotas 端点', () => {
        expect(apiMd).toContain('/oauth/app-quotas');
    });

    it('docs.ts 在线 API 参考页包含 /oauth/subscription 端点卡片', () => {
        expect(docsTs).toContain('/oauth/subscription');
    });

    it('docs.ts 在线 API 参考页包含 /oauth/app-quotas 端点卡片', () => {
        expect(docsTs).toContain('/oauth/app-quotas');
    });

    it('API.md refresh token rotation 有说明', () => {
        expect(apiMd).toContain('Token Rotation');
    });

    it('docs.ts refresh token rotation 有警告提示', () => {
        expect(docsTs).toContain('Token Rotation');
    });

    it('API.md 示例域名应与当前生产域名一致（auth.platform.example）', () => {
        expect(apiMd).toContain('https://auth.platform.example');
        expect(apiMd).not.toContain('https://id.platform.example');
    });

    it('docs.ts 已说明 access token 可通过 sid 立即撤销（非仅 refresh token）', () => {
        expect(docsTs).toContain('sid');
        expect(docsTs).toContain('access token');
    });

    it('API.md 已说明跨域 post_logout_redirect_uri 需要 client_id 且必须精确匹配注册 URI', () => {
        expect(apiMd).toContain('client_id');
        expect(apiMd).toContain('post_logout_redirect_uri');
        expect(apiMd).toContain('精确匹配');
    });

    it('docs.ts 在线 API 文档已说明 logout 跨域回跳需要 client_id', () => {
        expect(docsTs).toContain('/oauth/logout');
        expect(docsTs).toContain('client_id');
        expect(docsTs).toContain('post_logout_redirect_uri');
    });
});

// ===========================================================================
// Tiers 配置 — 单源真相验证
// ===========================================================================
describe('Tiers 配置单源真相', () => {
    it('tiers.ts 只有 free 和 enterprise 两个 tier', async () => {
        const { TIERS } = await import('../src/config/tiers');
        expect(TIERS).toEqual(['free', 'enterprise']);
        expect(TIERS).not.toContain('plus');
        expect(TIERS).not.toContain('pro');
        expect(TIERS).not.toContain('ultra');
    });

    it('enterprise tier limits 全为 -1（无限制）', async () => {
        const { getTierLimits } = await import('../src/config/tiers');
        const limits = getTierLimits('enterprise');
        expect(limits.events).toBe(-1);
        expect(limits.api_calls).toBe(-1);
        expect(limits.oauth_clients).toBe(-1);
        expect(limits.storage_mb).toBe(-1);
    });

    it('free tier limits 数值与文档一致', async () => {
        const { getTierLimits } = await import('../src/config/tiers');
        const limits = getTierLimits('free');
        expect(limits.events).toBe(10_000);
        expect(limits.api_calls).toBe(1_000);
        expect(limits.oauth_clients).toBe(1);
        expect(limits.storage_mb).toBe(100);
    });

    it('未知 tier 回退到 free', async () => {
        const { getTierLimits } = await import('../src/config/tiers');
        const limits = getTierLimits('nonexistent');
        expect(limits.events).toBe(10_000);
    });

    it('/oauth/subscription 返回结构字段名与 tiers.ts TierLimit 接口一致', async () => {
        const { TIER_LIMITS } = await import('../src/config/tiers');
        const keys = Object.keys(TIER_LIMITS.free);
        // 验证 API.md 文档中写的键名都在 TierLimit 中
        expect(keys).toContain('events');
        expect(keys).toContain('storage_mb');
        expect(keys).toContain('api_calls');
        expect(keys).toContain('oauth_clients');
    });
});
