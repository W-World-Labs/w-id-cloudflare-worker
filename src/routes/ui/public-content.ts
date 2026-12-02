import { faviconBase64, themeScript } from '../admin/shared';

type PublicContentShellOptions = {
    title: string;
    lang?: string;
    description?: string;
    styles: string;
    nav?: string;
    content: string;
    footer?: string;
    scripts?: string;
    head?: string;
    bodyClass?: string;
};

type PublicFooterOptions = {
    year?: number;
    rightHref?: string;
    rightLabel?: string;
    className?: string;
};

export function renderPublicContentShell({
    title,
    lang = 'en',
    description,
    styles,
    nav = '',
    content,
    footer = '',
    scripts = '',
    head = '',
    bodyClass = '',
}: PublicContentShellOptions): string {
    return `<!DOCTYPE html>
<html lang="${lang}">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${title}</title>
    ${description ? `<meta name="description" content="${description}">` : ''}
    <link rel="icon" type="image/png" href="data:image/png;base64,${faviconBase64}">
    ${themeScript}
    <style>${styles}</style>
    ${head}
</head>
<body${bodyClass ? ` class="${bodyClass}"` : ''}>
    ${nav}
    ${content}
    ${footer}
    ${scripts}
</body>
</html>`;
}

export function renderPublicFooter({
    year = new Date().getFullYear(),
    rightHref = 'https://platform.example',
    rightLabel = 'Obscura Intelligence Lab',
    className = 'footer',
}: PublicFooterOptions = {}): string {
    return `
    <footer class="${className}">
        <div>© ${year} W-ID</div>
        <div><a href="${rightHref}">${rightLabel}</a></div>
    </footer>`;
}

export function renderDocsSidebar(active: string): string {
    const links = [
        { href: '/docs', label: '快速开始', icon: '🚀' },
        { href: '/docs/sdk', label: 'SDK 指南', icon: '📦' },
        { href: '/docs/oauth', label: 'OAuth 流程', icon: '🔑' },
        { href: '/docs/api', label: 'API 参考', icon: '📡' },
        { href: '/docs/auth-methods', label: '认证方式', icon: '🛡️' },
        { href: '/docs/webhooks', label: 'Webhooks', icon: '🔔' },
        { href: '/docs/workspaces', label: 'Workspaces', icon: '🏢' },
    ];

    const sidebar = links.map((link) =>
        `<a href="${link.href}" class="sidebar-link${active === link.href ? ' active' : ''}">${link.icon} ${link.label}</a>`
    ).join('\n');

    return `
            <div class="sidebar-section">
                <div class="sidebar-label">Getting Started</div>
                ${sidebar}
            </div>
            <div class="sidebar-section">
                <div class="sidebar-label">Resources</div>
                <a href="/.well-known/openid-configuration" class="sidebar-link" target="_blank">🌐 OAuth Discovery</a>
                <a href="/sdk/w-id.js" class="sidebar-link" target="_blank">📄 SDK Source</a>
                <a href="/pricing" class="sidebar-link">💰 Pricing</a>
            </div>`;
}
