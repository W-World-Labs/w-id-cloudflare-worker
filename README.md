# W-ID · Cloudflare Worker

这个仓库提供 W-ID 的 Cloudflare Worker 版本，包含 OAuth / PKCE、工作区、会话、邮件和配套管理界面。W-ID 的现行服务及各语言 SDK 由主线项目维护。Worker 提供浏览器入口 `/sdk/w-id.js`；`sdk/` 是测试和版本同步使用的兼容包 `@ssoauth/js`。主线 JavaScript SDK 名为 `@w-id/sdk`。

## 本地开发

使用 Node.js 22.18 或更新的 22.x 版本，在仓库根目录运行：

```sh
npm ci
(set -C; umask 077; { echo "JWT_SECRET=$(openssl rand -hex 32)"; echo "ENCRYPTION_KEY=$(openssl rand -hex 32)"; } > .dev.vars)
npm run db:migrate
npm run dev -- --local
```

首次初始化时生成上述两个独立密钥，之后复用本地的 `.dev.vars`。打开 http://localhost:8787，接口文档位于 `/docs` 和 [docs/API.md](docs/API.md)。

## 配置

`wrangler.toml` 提供本地绑定。D1 的 `DB` 使用 `drizzle/` 中的迁移，KV 的 `SESSIONS` 保存会话及 OAuth 状态，R2 的 `STORAGE` 保存资产，`EMAIL` 用于发信。D1 和 KV 的全零 ID 仅作示例。使用自己的 Cloudflare 环境时，需要配置自己的资源、公开地址 `BASE_URL` 和已验证的发送域，并更新 `src/config/cloudflare-email.ts` 的发件地址。

如需测试第三方登录，在本地秘密文件中设置对应提供方的 `GITHUB_`、`GOOGLE_`、`MICROSOFT_` 或 `ORCID_` 前缀加 `CLIENT_ID` 和 `CLIENT_SECRET`。使用各提供方的开发应用注册回调地址。`SUPER_ADMIN_GITHUB` 默认为空；启用管理员引导前将它设为你控制的 GitHub 用户名。

## 构建和测试

```sh
npx tsc --noEmit
npm test
npx wrangler deploy --dry-run --outdir dist
(cd ui && npm ci && npm run build)
(cd sdk && npm ci && npm run build)
```

## 许可证

Worker 和 UI 使用 [Apache-2.0](LICENSE)。兼容 SDK 和 Worker 输出的浏览器 SDK 保留 [MIT](sdk/LICENSE)。第三方依赖遵循各自软件包中的许可证和署名。
