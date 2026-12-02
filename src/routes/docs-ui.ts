import { renderDocsSidebar, renderPublicContentShell } from './ui/public-content';
import { logoBase64 } from './admin/shared';

const docsStyles = `
*, *::before, *::after { margin:0; padding:0; box-sizing:border-box; }
:root {
  --bg:#09090b; --sidebar-bg:#0f0f13; --text:#fafafa; --text-secondary:#a1a1aa; --text-muted:#71717a;
  --border:rgba(255,255,255,0.08); --card-bg:rgba(255,255,255,0.03);
  --accent:#10a37f; --accent-hover:#0d8c6d; --purple:#7c3aed;
  --code-bg:#1a1a2e; --inline-code:#1e1e30;
}
body {
  font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;
  background:var(--bg); color:var(--text); min-height:100vh;
  display:flex; flex-direction:column; -webkit-font-smoothing:antialiased;
}
a { color:var(--accent); text-decoration:none; }
a:hover { text-decoration:underline; }

/* Layout */
.docs-layout { display:flex; flex:1; max-width:1400px; margin:0 auto; width:100%; }

/* Nav */
.docs-nav {
  display:flex; align-items:center; justify-content:space-between;
  padding:0.875rem 1.5rem; border-bottom:1px solid var(--border);
  position:sticky; top:0; z-index:50; background:var(--bg);
  backdrop-filter:blur(12px); -webkit-backdrop-filter:blur(12px);
}
.docs-nav-brand { display:flex; align-items:center; gap:0.5rem; font-weight:600; color:var(--text); }
.docs-nav-brand img { width:22px; height:22px; filter:invert(1); }
.docs-nav-links { display:flex; gap:1.25rem; align-items:center; }
.docs-nav-link { font-size:0.85rem; color:var(--text-muted); transition:color 0.15s; text-decoration:none; }
.docs-nav-link:hover { color:var(--text); text-decoration:none; }

/* Sidebar */
.sidebar {
  width:240px; flex-shrink:0; border-right:1px solid var(--border);
  padding:1.5rem 0; position:sticky; top:52px; height:calc(100vh - 52px);
  overflow-y:auto; background:var(--sidebar-bg);
}
.sidebar-section { padding:0 1rem; margin-bottom:1.5rem; }
.sidebar-label {
  font-size:0.68rem; font-weight:700; text-transform:uppercase; letter-spacing:0.1em;
  color:var(--text-muted); margin-bottom:0.5rem; padding:0 0.5rem;
}
.sidebar-link {
  display:block; padding:0.4rem 0.75rem; border-radius:6px; font-size:0.85rem;
  color:var(--text-secondary); text-decoration:none; transition:all 0.12s;
  margin-bottom:1px;
}
.sidebar-link:hover { background:rgba(255,255,255,0.05); color:var(--text); text-decoration:none; }
.sidebar-link.active { background:rgba(16,163,127,0.12); color:var(--accent); font-weight:500; }

/* Main content */
.docs-content {
  flex:1; padding:2.5rem 3rem; max-width:800px; min-width:0;
}
.docs-content h1 {
  font-size:2rem; font-weight:800; letter-spacing:-0.03em; margin-bottom:0.5rem;
}
.docs-content h2 {
  font-size:1.35rem; font-weight:700; margin:2.5rem 0 1rem;
  padding-bottom:0.5rem; border-bottom:1px solid var(--border);
  color:var(--text);
}
.docs-content h3 { font-size:1.05rem; font-weight:600; margin:1.5rem 0 0.5rem; }
.docs-content p { margin-bottom:1rem; color:var(--text-secondary); line-height:1.7; font-size:0.92rem; }
.docs-content ul, .docs-content ol {
  margin:0 0 1rem 1.5rem; color:var(--text-secondary); font-size:0.92rem; line-height:1.7;
}
.docs-content li { margin-bottom:0.4rem; }
.docs-content code {
  background:var(--inline-code); padding:0.15rem 0.45rem; border-radius:4px;
  font-size:0.85rem; color:#e2e8f0; font-family:'SF Mono',Consolas,monospace;
}
.docs-content pre {
  background:var(--code-bg); border:1px solid var(--border); border-radius:10px;
  padding:1.25rem; overflow-x:auto; margin:1rem 0 1.5rem; position:relative;
}
.docs-content pre code { background:none; padding:0; font-size:0.83rem; line-height:1.65; }
.copy-btn {
  position:absolute; top:0.5rem; right:0.5rem; background:var(--accent); color:#fff;
  border:none; padding:0.25rem 0.6rem; border-radius:5px; cursor:pointer;
  font-size:0.72rem; font-weight:600; opacity:0.8; transition:opacity 0.15s;
}
.copy-btn:hover { opacity:1; }

/* Alert boxes */
.alert {
  padding:1rem 1.25rem; border-radius:10px; margin:1rem 0 1.5rem;
  font-size:0.88rem; line-height:1.6; border-left:3px solid;
}
.alert-info { background:rgba(16,163,127,0.08); border-color:var(--accent); color:var(--text-secondary); }
.alert-warn { background:rgba(245,158,11,0.08); border-color:#f59e0b; color:var(--text-secondary); }
.alert-title { font-weight:600; color:var(--text); margin-bottom:0.25rem; }

/* Endpoint cards */
.endpoint {
  background:var(--card-bg); border:1px solid var(--border); border-radius:10px;
  padding:1.25rem; margin:1rem 0;
}
.method {
  display:inline-block; padding:0.2rem 0.5rem; border-radius:4px;
  font-weight:700; font-size:0.78rem; margin-right:0.5rem;
}
.get { background:rgba(34,211,238,0.12); color:#22d3ee; }
.post { background:rgba(52,211,153,0.12); color:#34d399; }
.delete { background:rgba(248,113,113,0.12); color:#f87171; }

/* Table */
table { width:100%; border-collapse:collapse; margin:0.75rem 0 1.5rem; font-size:0.88rem; }
th { text-align:left; padding:0.6rem 0.75rem; color:var(--text-muted); font-weight:600; border-bottom:2px solid var(--border); }
td { padding:0.6rem 0.75rem; border-bottom:1px solid var(--border); color:var(--text-secondary); }

/* Responsive */
@media(max-width:900px) {
  .sidebar { display:none; }
  .docs-content { padding:1.5rem; }
}
`;

function renderDocsNav(activePath: string): string {
    return `
    <nav class="docs-nav">
        <a href="/" class="docs-nav-brand"><img src="data:image/png;base64,${logoBase64}" alt="">W-ID</a>
        <div class="docs-nav-links">
            <a href="/docs" class="docs-nav-link"${activePath === '/docs' ? ' style="color:var(--text);"' : ''}>Docs</a>
            <a href="/pricing" class="docs-nav-link"${activePath === '/pricing' ? ' style="color:var(--text);"' : ''}>Pricing</a>
            <a href="/login" class="docs-nav-link">Sign In</a>
        </div>
    </nav>`;
}

function renderCopyScript(): string {
    return `
    <script>
    function copyCode(btn){
        var code=btn.parentElement.querySelector('code').textContent;
        navigator.clipboard.writeText(code);
        btn.textContent='Copied!';
        setTimeout(function(){btn.textContent='Copy';},2000);
    }
    </script>`;
}

export function renderDocsPage(activePath: string, title: string, content: string): string {
    return renderPublicContentShell({
        title: `${title} — W-ID Docs`,
        lang: 'zh-CN',
        styles: docsStyles,
        nav: renderDocsNav(activePath),
        content: `
    <div class="docs-layout">
        <aside class="sidebar">
${renderDocsSidebar(activePath)}
        </aside>
        <main class="docs-content">
            ${content}
        </main>
    </div>`,
        scripts: renderCopyScript(),
    });
}
