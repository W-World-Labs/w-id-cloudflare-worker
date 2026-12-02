# W-ID · Cloudflare Worker

这个仓库提供 W-ID 的 Cloudflare Worker 版本，包含 OAuth / PKCE、工作区、会话、邮件和配套管理界面。W-ID 的现行服务及各语言 SDK 由主线项目维护。Worker 提供浏览器入口 `/sdk/w-id.js`；`sdk/` 是测试和版本同步使用的兼容包 `@ssoauth/js`。主线 JavaScript SDK 名为 `@w-id/sdk`。

## 一键部署到 Cloudflare

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/W-World-Labs/w-id-cloudflare-worker)

1. 登录自己的 Cloudflare 和 GitHub 或 GitLab 账号。在 Cloudflare 启用 R2，并确认自己的 workers.dev 子域名。
2. 点击上方按钮，选择目标账号、新代码仓库和 Worker 名称。为 `DB`、`SESSIONS` 和 `STORAGE` 选择新建的专用资源。
3. 将 `BASE_URL` 填为 `https://<Worker 名称>.<你的子域名>.workers.dev`，末尾不加斜杠。分别运行两次 `openssl rand -hex 32`，将两个独立结果分别填入 `JWT_SECRET` 和 `ENCRYPTION_KEY`，并妥善保存。
4. 确认部署命令为 `npm run deploy` 后提交。它会先为选定的 D1 执行迁移，再发布 Worker。打开 `<BASE_URL>/health` 应看到 `status: ok` 和版本 `0.1.2`，打开 `<BASE_URL>/.well-known/openid-configuration` 核对 issuer 与公开地址一致。

**配置首位管理员。** 将 `SUPER_ADMIN_GITHUB` 设为自己的 GitHub 用户名。在 GitHub 创建 OAuth App，回调地址填 `<BASE_URL>/auth/github/callback`。在该 Worker 的设置中添加 `GITHUB_CLIENT_ID` 和 `GITHUB_CLIENT_SECRET` 并保存部署，然后从 `/login` 使用该账号登录，进入 `/admin`。请同步维护自己仓库里的普通变量，并在后续发布中复用原有密钥。

**启用邮件。** 首次部署可直接跳过邮件。使用 Cloudflare 邮件服务时，先在自己的账号验证发件域，在 `src/config/cloudflare-email.ts` 中设置允许的发件地址，然后启用 `wrangler.toml` 中的 `EMAIL` 绑定并重新部署。

[Cloudflare 一键部署文档](https://developers.cloudflare.com/workers/platform/deploy-buttons/)

## 本地开发

使用 Node.js 22.18 或更新的 22.x 版本，在仓库根目录运行：

```sh
npm ci
(set -C; umask 077; { echo "BASE_URL=http://localhost:8787"; echo "JWT_SECRET=$(openssl rand -hex 32)"; echo "ENCRYPTION_KEY=$(openssl rand -hex 32)"; } > .dev.vars)
npm run db:migrate
npm run dev -- --local
```

首次初始化时生成上述两个独立密钥，之后复用本地的 `.dev.vars`。打开 http://localhost:8787，接口文档位于 `/docs` 和 [docs/API.md](docs/API.md)。

## 配置

`wrangler.toml` 提供本地绑定。D1 的 `DB` 使用 `drizzle/` 中的迁移，KV 的 `SESSIONS` 保存会话及 OAuth 状态，R2 的 `STORAGE` 保存资产，`EMAIL` 用于发信。D1 和 KV 的全零 ID 仅作示例。部署向导会为你的账号配置实际资源。

本地测试平台登录时，在 `.dev.vars` 中填写 `GITHUB_CLIENT_ID` 和 `GITHUB_CLIENT_SECRET`，或填写对应的 `ORCID_` 密钥。回调路径分别为 `/auth/github/callback` 和 `/auth/orcid/callback`。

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
