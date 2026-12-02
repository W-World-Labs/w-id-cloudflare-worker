import { faviconBase64, logoBase64 } from './assets';
export { faviconBase64, logoBase64 };

/**
 * Escape HTML special characters to prevent XSS in server-rendered templates.
 * All user-controlled data (emails, names, URLs, user-agents) MUST be passed through this.
 */
export function escapeHtml(str: string | null | undefined): string {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function maskMiddle(value: string, start: number, end: number): string {
  if (!value) return '';
  if (value.length <= start + end) return '*'.repeat(Math.max(3, value.length));
  return `${value.slice(0, start)}${'*'.repeat(Math.max(4, value.length - start - end))}${value.slice(-end)}`;
}

export function maskSensitiveValue(value: string | null | undefined, kind = 'generic'): string {
  const raw = String(value ?? '');
  if (!raw) return '';

  if (kind === 'email') {
    const [local, domain = ''] = raw.split('@');
    const domainParts = domain.split('.');
    const domainName = domainParts[0] || '';
    const tld = domainParts.length > 1 ? `.${domainParts.slice(1).join('.')}` : '';
    return `${maskMiddle(local, 2, 0)}@${maskMiddle(domainName, 1, 0)}${tld}`;
  }

  if (kind === 'ip') {
    const parts = raw.split('.');
    if (parts.length === 4) return `${parts[0]}.${parts[1]}.*.*`;
  }

  if (kind === 'url') {
    try {
      const parsed = new URL(raw);
      return `${parsed.protocol}//${maskMiddle(parsed.host, 4, 3)}${maskMiddle(parsed.pathname || '/', 1, 0)}`;
    } catch {
      return maskMiddle(raw, 4, 4);
    }
  }

  if (kind === 'userAgent') {
    return maskMiddle(raw, 12, 8);
  }

  if (kind === 'id' || kind === 'secret' || kind === 'token') {
    return maskMiddle(raw, 4, 4);
  }

  return maskMiddle(raw, 3, 3);
}

export function sensitiveValue(
  value: string | null | undefined,
  options: {
    kind?: string;
    className?: string;
    code?: boolean;
    revealLabel?: string;
    copyable?: boolean;
  } = {},
): string {
  const raw = String(value ?? '');
  if (!raw) return `<span class="${escapeHtml(options.className || '')}">-</span>`;

  const kind = options.kind || 'generic';
  const masked = maskSensitiveValue(raw, kind);
  const wrapperTag = options.code ? 'div' : 'span';
  const valueClasses = [options.code ? 'code-box' : '', 'sensitive-value', options.className || '']
    .filter(Boolean)
    .join(' ');
  const wrapperClasses = [options.code ? 'copy-row copy-row--sensitive' : 'sensitive-inline', 'sensitive-field']
    .filter(Boolean)
    .join(' ');
  const revealLabel = escapeHtml(options.revealLabel || 'Reveal sensitive value');

  return `
    <${wrapperTag}
      class="${wrapperClasses}"
      data-sensitive
      data-raw="${escapeHtml(raw)}"
      data-masked="${escapeHtml(masked)}"
      data-revealed="false"
      data-reveal-label="${revealLabel}"
      data-hide-label="Hide sensitive value"
    >
      <span class="${valueClasses}" data-sensitive-value>${escapeHtml(masked)}</span>
      <button type="button" class="copy-btn sensitive-toggle" aria-label="${revealLabel}" onclick="toggleSensitiveValue(this)">
        <span aria-hidden="true">👁️</span>
      </button>
      ${options.copyable ? `
        <button type="button" class="copy-btn" onclick="copySensitiveValue(this)">Copy</button>
      ` : ''}
    </${wrapperTag}>
  `;
}

// =============================================================================
// Theme System — Dark / Light Mode
// =============================================================================

/** JS snippet to inject into every page <head>. Handles theme detection + toggle. */
export const themeScript = `
<script>
(function(){
  var saved = localStorage.getItem('obscura-theme');
  var theme = saved || (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  document.documentElement.setAttribute('data-theme', theme);
  window.toggleTheme = function() {
    var current = document.documentElement.getAttribute('data-theme');
    var next = current === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('obscura-theme', next);
    // Update toggle icon
    var btn = document.getElementById('theme-toggle');
    if(btn) btn.textContent = next === 'dark' ? '☀️' : '🌙';
  };
})();
</script>
`;

/** Small toggle button to embed on pages. Uses absolute positioning in top-right corner for standalone pages. */
export const themeToggle = `
<button id="theme-toggle" onclick="toggleTheme()" title="Toggle theme"
  style="position:fixed;top:1rem;right:1rem;z-index:9999;background:var(--bg-tertiary);border:1px solid var(--border-color);
  color:var(--text-primary);width:36px;height:36px;border-radius:50%;cursor:pointer;font-size:1rem;
  display:flex;align-items:center;justify-content:center;transition:all 0.2s;">
</button>
<script>
  (function(){
    var t = document.documentElement.getAttribute('data-theme');
    var btn = document.getElementById('theme-toggle');
    if(btn) btn.textContent = t === 'dark' ? '☀️' : '🌙';
  })();
</script>
`;

/** Inline sidebar theme toggle (not fixed position). */
export const sidebarThemeToggle = `
<button id="theme-toggle" onclick="toggleTheme()" title="Toggle theme"
  style="display:flex;align-items:center;gap:0.75rem;width:100%;padding:0.625rem 0.75rem;
  background:transparent;border:none;color:var(--text-secondary);cursor:pointer;
  border-radius:6px;font-size:0.875rem;transition:all 0.2s;text-align:left;"
  onmouseover="this.style.background='var(--bg-tertiary)';this.style.color='var(--text-primary)'"
  onmouseout="this.style.background='transparent';this.style.color='var(--text-secondary)'">
  <span id="theme-toggle-icon">☀️</span>
  <span id="theme-toggle-label">Light Mode</span>
</button>
<script>
  (function(){
    var t = document.documentElement.getAttribute('data-theme');
    var icon = document.getElementById('theme-toggle-icon');
    var label = document.getElementById('theme-toggle-label');
    if(icon) icon.textContent = t === 'dark' ? '☀️' : '🌙';
    if(label) label.textContent = t === 'dark' ? 'Light Mode' : 'Dark Mode';
    // Override toggleTheme to also update label
    var orig = window.toggleTheme;
    window.toggleTheme = function() {
      orig();
      var nt = document.documentElement.getAttribute('data-theme');
      if(icon) icon.textContent = nt === 'dark' ? '☀️' : '🌙';
      if(label) label.textContent = nt === 'dark' ? 'Light Mode' : 'Dark Mode';
    };
  })();
</script>
`;

// =============================================================================
// Admin Styles — CSS Variable Theme
// =============================================================================

export const adminStyles = `
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap');
  
  :root, [data-theme="dark"] {
    --bg-primary: #000000;
    --bg-secondary: #000000;
    --bg-tertiary: #202123;
    --text-primary: #ececf1;
    --text-secondary: #8e8ea0;
    --border-color: #333333;
    --accent-color: #10a37f;
    --accent-hover: #0d8c6d;
    --danger-color: #ef4146;
    --success-color: #22c55e;
    --warning-color: #f59e0b;
    --purple-accent: #7c3aed;
    --card-bg: transparent;
    --input-bg: transparent;
    --input-border: #565869;
    --shadow: rgba(0,0,0,0.5);
    --logo-filter: invert(1);
  }

  [data-theme="light"] {
    --bg-primary: #ffffff;
    --bg-secondary: #f9fafb;
    --bg-tertiary: #f0f0f0;
    --text-primary: #1a1a1a;
    --text-secondary: #6b7280;
    --border-color: #e5e7eb;
    --accent-color: #10a37f;
    --accent-hover: #0d8c6d;
    --danger-color: #dc2626;
    --success-color: #16a34a;
    --warning-color: #d97706;
    --purple-accent: #7c3aed;
    --card-bg: #ffffff;
    --input-bg: #ffffff;
    --input-border: #d1d5db;
    --shadow: rgba(0,0,0,0.08);
    --logo-filter: none;
  }

  * { margin: 0; padding: 0; box-sizing: border-box; }
  
  body {
    font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
    background: var(--bg-primary);
    color: var(--text-primary);
    min-height: 100vh;
    -webkit-font-smoothing: antialiased;
    transition: background 0.3s, color 0.3s;
  }
  
  .layout { display: flex; min-height: 100vh; }
  
  .sidebar {
    width: 260px;
    background: var(--bg-primary);
    border-right: 1px solid var(--border-color);
    padding: 1rem;
    display: flex;
    flex-direction: column;
    transition: background 0.3s, border-color 0.3s;
  }
  
  .sidebar-logo { 
    display: flex; align-items: center; gap: 0.75rem; 
    font-size: 1rem; font-weight: 600; color: var(--text-primary); 
    margin-bottom: 2rem; padding: 0 0.5rem;
  }
  .sidebar-logo img { width: 24px; height: 24px; filter: var(--logo-filter); }
  
  .nav-item {
    display: flex; align-items: center; gap: 0.75rem;
    padding: 0.625rem 0.75rem;
    color: var(--text-secondary);
    text-decoration: none;
    border-radius: 6px;
    margin-bottom: 0.125rem;
    transition: all 0.2s;
    font-size: 0.875rem;
  }
  .nav-item:hover { background: var(--bg-tertiary); color: var(--text-primary); }
  .nav-item.active { background: var(--bg-tertiary); color: var(--text-primary); font-weight: 500; }
  
  .main { flex: 1; padding: 2.5rem; overflow-y: auto; background: var(--bg-primary); transition: background 0.3s; }
  
  .header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 2.5rem; }
  .header h1 { font-size: 1.5rem; font-weight: 600; letter-spacing: -0.01em; color: var(--text-primary); }
  
  .btn {
    display: inline-flex; align-items: center; gap: 0.5rem;
    padding: 0.5rem 1rem; border-radius: 4px;
    text-decoration: none; font-weight: 500;
    transition: all 0.2s; border: 1px solid transparent;
    cursor: pointer; font-size: 0.875rem;
  }
  .btn-primary { background: var(--accent-color); color: #fff; border-color: var(--accent-color); }
  .btn-primary:hover { background: var(--accent-hover); border-color: var(--accent-hover); }
  
  .btn-secondary { background: transparent; color: var(--text-primary); border: 1px solid var(--input-border); }
  .btn-secondary:hover { background: var(--bg-tertiary); }
  
  .btn-danger { background: var(--danger-color); color: #fff; border-color: var(--danger-color); }
  .btn-danger:hover { opacity: 0.9; }
  
  .btn-sm { padding: 0.25rem 0.6rem; font-size: 0.75rem; }
  
  .card {
    background: var(--card-bg);
    border: 1px solid var(--border-color);
    border-radius: 8px;
    padding: 1.5rem;
    margin-bottom: 1.5rem;
    transition: background 0.3s, border-color 0.3s;
  }
  
  table { width: 100%; border-collapse: collapse; }
  th, td { padding: 0.875rem 1rem; text-align: left; border-bottom: 1px solid var(--border-color); font-size: 0.875rem; }
  th { color: var(--text-secondary); font-weight: 500; font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.05em; padding-top: 0; }
  tr:last-child td { border-bottom: none; }
  
  .form-group { margin-bottom: 1.25rem; }
  .form-group label { display: block; color: var(--text-secondary); font-size: 0.875rem; margin-bottom: 0.5rem; }
  .form-group input, .form-group textarea, .form-group select {
    width: 100%; padding: 0.6rem 0.75rem;
    background: var(--input-bg);
    border: 1px solid var(--input-border);
    border-radius: 4px;
    color: var(--text-primary);
    font-size: 0.875rem;
    transition: border-color 0.2s;
  }
  .form-group input:focus, .form-group textarea:focus, .form-group select:focus {
    outline: none; border-color: var(--accent-color);
  }
  
  .search-box {
    background: var(--input-bg);
    border: 1px solid var(--input-border);
    border-radius: 4px;
    padding: 0.5rem 0.75rem;
    color: var(--text-primary);
    width: 300px;
    font-size: 0.875rem;
  }
  .search-box:focus { outline: none; border-color: var(--accent-color); }
  
  .user-info { display: flex; align-items: center; gap: 0.75rem; }
  .user-email { color: var(--text-secondary); font-size: 0.8rem; margin-top: 0.125rem; }
  
  .avatar {
    width: 32px; height: 32px; border-radius: 50%;
    background: var(--bg-tertiary);
    display: flex; align-items: center; justify-content: center;
    font-weight: 500; font-size: 0.875rem; color: var(--text-primary);
    border: 1px solid var(--border-color);
  }
  
  .role-badge { 
    display: inline-block; padding: 0.125rem 0.5rem; border-radius: 99px;
    font-size: 0.75rem; font-weight: 500;
  }
  .role-admin { background: var(--bg-tertiary); color: var(--text-primary); border: 1px solid var(--input-border); }
  .role-user { border: 1px solid var(--border-color); color: var(--text-secondary); }
  
  .code-box { 
    background: var(--bg-tertiary); padding: 0.5rem 0.75rem; 
    border-radius: 4px; font-family: 'SFMono-Regular', Consolas, monospace; 
    font-size: 0.85rem; color: var(--accent-color);
  }

  .copy-row { display:flex;align-items:center;gap:0.5rem; }
  .copy-row .code-box { flex:1; }
  .copy-btn { 
    background:var(--bg-tertiary); color:var(--text-primary); 
    border:1px solid var(--input-border); padding:0.4rem 0.75rem; 
    border-radius:4px; cursor:pointer; font-size:0.8rem; font-weight:500;
  }
  .copy-btn:hover { background:var(--bg-secondary); }
  .copy-btn.copied { border-color:var(--accent-color); color:var(--accent-color); }
  .copy-row--sensitive { align-items:center; }
  .copy-row--sensitive [data-sensitive-value] { flex:1; min-width:0; }
  .sensitive-inline {
    display:inline-flex;
    align-items:center;
    gap:0.4rem;
    min-width:0;
    max-width:100%;
    vertical-align:middle;
  }
  .sensitive-field {
    min-width:0;
  }
  .sensitive-value {
    min-width:0;
    overflow:hidden;
    text-overflow:ellipsis;
    white-space:nowrap;
  }
  .sensitive-toggle {
    min-width:38px;
    padding:0.4rem 0.55rem;
    line-height:1;
  }
  .sensitive-toggle.is-revealed {
    border-color:var(--accent-color);
    color:var(--accent-color);
  }

  .section-title { margin: 1.5rem 0 1rem; color: var(--text-secondary); font-size: 0.9rem; text-transform: uppercase; letter-spacing: 0.05em; }
  .info-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 1rem; margin-bottom: 1.5rem; }
  .info-item { background: var(--bg-primary); padding: 1rem; border-radius: 8px; }
  .info-label { color: var(--text-secondary); font-size: 0.8rem; margin-bottom: 0.25rem; }
  .info-value { color: var(--text-primary); font-size: 1rem; min-width:0; }
  .identity-item { display: flex; align-items: center; gap: 0.75rem; padding: 0.75rem; background: var(--bg-primary); border-radius: 8px; margin-bottom: 0.5rem; }
  .detail-hero { display:flex; gap:1.5rem; align-items:flex-start; margin-bottom:1.5rem; }
  .detail-summary { flex:1; min-width:0; }
  .danger-zone { border:1px solid rgba(239,65,70,0.3); border-radius:8px; padding:1.25rem; margin-top:2rem; }

  @media (max-width: 700px) {
    .header { flex-direction:column; align-items:flex-start; gap:1rem; }
    .search-box { width:100%; }
    .detail-hero { flex-direction:column; }
  }

  .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 1rem; margin-bottom: 2rem; }
  .stat-card { background: var(--card-bg); border: 1px solid var(--border-color); border-radius: 8px; padding: 1.25rem; transition: background 0.3s, border-color 0.3s; }
  .stat-value { font-size: 1.75rem; font-weight: 700; color: var(--text-primary); }
  .stat-label { font-size: 0.8rem; color: var(--text-secondary); margin-top: 0.25rem; }

  .empty { text-align: center; color: var(--text-secondary); padding: 2rem; }

  .alert { padding: 1rem; border-radius: 8px; margin-bottom: 1rem; font-size: 0.875rem; }
  .alert-success { background: rgba(16, 163, 127, 0.1); color: var(--accent-color); border: 1px solid rgba(16, 163, 127, 0.2); }
  .alert-error { background: rgba(239, 65, 70, 0.1); color: var(--danger-color); border: 1px solid rgba(239, 65, 70, 0.2); }
  .alert-warning { background: rgba(245, 158, 11, 0.1); color: #f59e0b; border: 1px solid rgba(245, 158, 11, 0.2); }
`;

// Workspace switcher component with dropdown
export function workspaceSwitcher(
  activeRoute: string,
  currentWorkspace?: { id?: string; name: string; type: string } | null,
  allWorkspaces?: { id: string; name: string; type: string }[]
) {
  const wsName = currentWorkspace?.name || 'Select Workspace';
  const wsType = currentWorkspace?.type || 'personal';
  const icon = wsType === 'team' ? '🏢' : wsType === 'system' ? '🌐' : '👤';
  const workspaces = allWorkspaces || [];
  const baseRoute = activeRoute.split('?')[0] || '/admin';
  const withWorkspace = (workspaceId: string) => `${baseRoute}${baseRoute.includes('?') ? '&' : '?'}ws=${encodeURIComponent(workspaceId)}`;

  return `
    <div class="ws-switcher" style="background:var(--bg-tertiary);border:1px solid var(--border-color);border-radius:6px;margin-bottom:1.5rem;position:relative;">
      <div class="ws-current" onclick="toggleWsDropdown()" style="display:flex;align-items:center;gap:0.5rem;padding:0.6rem 0.75rem;cursor:pointer;color:var(--text-primary);">
        <span>${icon}</span>
        <div style="flex:1;min-width:0;">
          <div style="font-weight:500;font-size:0.85rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${wsName}</div>
        </div>
        <span class="ws-arrow" style="color:var(--text-secondary);font-size:0.75rem;transition:transform 0.2s;">▼</span>
      </div>
      <div class="ws-dropdown" style="display:none;position:absolute;top:100%;left:0;right:0;background:var(--bg-primary);border:1px solid var(--border-color);border-radius:6px;padding:0.5rem;z-index:100;margin-top:0.25rem;box-shadow:0 4px 12px var(--shadow);">
        ${workspaces.length > 0 ? workspaces.map(ws => `
          <a href="${withWorkspace(ws.id)}" class="ws-item" style="display:flex;align-items:center;gap:0.5rem;padding:0.5rem;border-radius:4px;text-decoration:none;color:var(--text-primary);margin-bottom:0.125rem;">
            <span>${ws.type === 'team' ? '🏢' : ws.type === 'system' ? '🌐' : '👤'}</span>
            <div style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:0.85rem;">${ws.name}</div>
            ${ws.id === currentWorkspace?.id ? '<span style="color:var(--accent-color);">✓</span>' : ''}
          </a>
        `).join('') : '<div style="color:var(--text-secondary);font-size:0.85rem;padding:0.5rem;">No workspaces</div>'}
        <a href="/admin/workspaces/new" style="display:flex;align-items:center;justify-content:center;gap:0.5rem;padding:0.5rem;margin-top:0.5rem;border-top:1px solid var(--border-color);color:var(--text-secondary);text-decoration:none;font-size:0.8rem;transition:all 0.2s;">
          <span>➕</span>
          <span>New Workspace</span>
        </a>
      </div>
    </div>
    <script>
      function toggleWsDropdown() {
        var dropdown = document.querySelector('.ws-dropdown');
        var arrow = document.querySelector('.ws-arrow');
        if (dropdown.style.display === 'none') {
          dropdown.style.display = 'block';
          arrow.style.transform = 'rotate(180deg)';
        } else {
          dropdown.style.display = 'none';
          arrow.style.transform = 'rotate(0deg)';
        }
      }
      document.addEventListener('click', function(e) {
        if (!e.target.closest('.ws-switcher')) {
          document.querySelector('.ws-dropdown').style.display = 'none';
          document.querySelector('.ws-arrow').style.transform = 'rotate(0deg)';
        }
      });
    </script>
  `;
}

export function sidebar(
  active: string,
  currentWorkspace?: { id?: string; name: string; type: string } | null,
  userRole?: string,
  allWorkspaces?: { id: string; name: string; type: string }[]
) {
  const activeWorkspaceId = currentWorkspace?.id && currentWorkspace.type !== 'system' ? currentWorkspace.id : null;
  const withWorkspace = (href: string) => {
    if (!activeWorkspaceId || href.startsWith('/admin/system')) return href;
    return `${href}${href.includes('?') ? '&' : '?'}ws=${encodeURIComponent(activeWorkspaceId)}`;
  };
  const coreItems = [
    { href: '/admin', icon: '📊', label: 'Dashboard' },
    { href: '/admin/clients', icon: '🔗', label: 'OAuth Clients' },
    { href: '/admin/users', icon: '👥', label: 'Users' },
  ];

  const advancedItems = [
    { href: '/admin/members', icon: '👤', label: 'Members' },
    { href: '/admin/subscription', icon: '💳', label: 'Subscription' },
    { href: '/admin/app-quotas', icon: '📦', label: 'App Quotas' },
    { href: '/admin/sessions', icon: '🔑', label: 'Sessions' },
    { href: '/admin/webhooks', icon: '🔔', label: 'Webhooks' },
    { href: '/admin/logs', icon: '📋', label: 'Audit Logs' },
    { href: '/admin/settings', icon: '⚙️', label: 'Settings' },
  ];

  const isAdvancedActive = advancedItems.some(i => active === i.href);
  const isSuperAdmin = userRole === 'super_admin';

  return `
    <aside class="sidebar">
      <div class="sidebar-logo">
        <img src="data:image/png;base64,${logoBase64}" alt="W-ID" />
        W-ID
      </div>
      ${workspaceSwitcher(active, currentWorkspace, allWorkspaces)}
      <nav>
        ${coreItems.map(item => `
          <a href="${withWorkspace(item.href)}" class="nav-item ${active === item.href ? 'active' : ''}">
            <span>${item.icon}</span>
            <span>${item.label}</span>
          </a>
        `).join('')}

        <div style="margin-top:0.75rem;">
          <button onclick="var el=document.getElementById('adv-nav');el.style.display=el.style.display==='none'?'block':'none'; var arrow=document.getElementById('adv-arrow'); arrow.textContent=el.style.display==='none'?'▸':'▾';"
            style="display:flex; align-items:center; gap:0.5rem; width:100%; padding:0.4rem 0.75rem; background:none; border:none; color:var(--text-secondary); cursor:pointer; font-size:0.7rem; text-transform:uppercase; letter-spacing:0.05em;">
            <span id="adv-arrow">${isAdvancedActive ? '▾' : '▸'}</span>
            Advanced
          </button>
          <div id="adv-nav" style="display:${isAdvancedActive ? 'block' : 'none'};">
            ${advancedItems.map(item => `
              <a href="${withWorkspace(item.href)}" class="nav-item ${active === item.href ? 'active' : ''}">
                <span>${item.icon}</span>
                <span>${item.label}</span>
              </a>
            `).join('')}
          </div>
        </div>

        ${isSuperAdmin ? `
            <div style="font-size:0.7rem;color:var(--text-secondary);text-transform:uppercase;letter-spacing:0.05em;padding:0.5rem 0.75rem;margin-top:0.5rem;">Super Admin</div>
            <a href="/admin/system" class="nav-item ${active.startsWith('/admin/system') ? 'active' : ''}">
              <span>🌐</span>
              <span>System Control</span>
            </a>
        ` : ''}
      </nav>
      <div style="margin-top:auto;padding-top:1rem;border-top:1px solid var(--border-color);">
        <form method="POST" action="/admin/cache/flush" style="margin-bottom:0.25rem;">
          <button type="submit" class="nav-item" style="width:100%;background:none;border:none;cursor:pointer;font-size:0.875rem;color:var(--text-secondary);display:flex;align-items:center;gap:0.75rem;padding:0.625rem 0.75rem;"
            onmouseover="this.style.background='var(--bg-tertiary)';this.style.color='var(--text-primary)'"
            onmouseout="this.style.background='transparent';this.style.color='var(--text-secondary)'">
            <span>🔄</span>
            <span>Refresh Cache</span>
          </button>
        </form>
        ${sidebarThemeToggle}
        <a href="/" class="nav-item">← Back to Site</a>
        <a href="/oauth/logout" class="nav-item">🚪 Logout</a>
      </div>
    </aside>
  `;
}

// Unified footer component
export const footer = `
  <footer style="text-align:center;padding:2rem;color:var(--text-secondary);font-size:0.8rem;border-top:1px solid var(--border-color);margin-top:2rem;">
    <div>© ${new Date().getFullYear()} W-ID · <a href="https://platform.example" style="color:var(--text-secondary);text-decoration:none;">Blackbox Intelligence</a></div>
    <div style="margin-top:0.5rem;">
      <a href="/docs" style="color:var(--text-secondary);text-decoration:none;margin:0 0.5rem;">Documentation</a>
    </div>
  </footer>
`;

// Scripts to include in all pages
export const scripts = `

  <script>
    function copySensitiveValue(button) {
      var field = button.closest('[data-sensitive]');
      if (!field) return;
      var raw = field.getAttribute('data-raw') || '';
      navigator.clipboard.writeText(raw).then(function() {
        var prev = button.textContent;
        button.textContent = '✓';
        button.classList.add('copied');
        setTimeout(function() {
          button.textContent = prev || 'Copy';
          button.classList.remove('copied');
        }, 1500);
      });
    }

    function toggleSensitiveValue(button) {
      var field = button.closest('[data-sensitive]');
      if (!field) return;
      var valueEl = field.querySelector('[data-sensitive-value]');
      if (!valueEl) return;
      var raw = field.getAttribute('data-raw') || '';
      var masked = field.getAttribute('data-masked') || '';
      var isRevealed = field.getAttribute('data-revealed') === 'true';
      var revealLabel = field.getAttribute('data-reveal-label') || 'Reveal sensitive value';
      var hideLabel = field.getAttribute('data-hide-label') || 'Hide sensitive value';
      if (isRevealed) {
        valueEl.textContent = masked;
        field.setAttribute('data-revealed', 'false');
        button.classList.remove('is-revealed');
        button.setAttribute('aria-label', revealLabel);
      } else {
        valueEl.textContent = raw;
        field.setAttribute('data-revealed', 'true');
        button.classList.add('is-revealed');
        button.setAttribute('aria-label', hideLabel);
      }
    }

    // N4: Auto-inject CSRF token into all POST forms
    (function(){
      var token = document.body.getAttribute('data-csrf');
      if (!token) return;
      document.querySelectorAll('form[method="POST"], form[method="post"]').forEach(function(form) {
        if (form.querySelector('input[name="_csrf"]')) return; // Already has token
        var input = document.createElement('input');
        input.type = 'hidden';
        input.name = '_csrf';
        input.value = token;
        form.appendChild(input);
      });
    })();
  </script>
`;

// =============================================================================
// Public Page Styles — CSS Variable Theme
// =============================================================================

export const publicStyles = `
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap');

  :root, [data-theme="dark"] {
    --bg-primary: #000000;
    --bg-secondary: #000000;
    --bg-tertiary: #202123;
    --text-primary: #ececf1;
    --text-secondary: #8e8ea0;
    --border-color: #333333;
    --accent-color: #10a37f;
    --accent-hover: #0d8c6d;
    --danger-color: #ef4146;
    --success-color: #22c55e;
    --warning-color: #f59e0b;
    --purple-accent: #7c3aed;
    --card-bg: #000000;
    --input-bg: transparent;
    --input-border: #565869;
    --shadow: rgba(0,0,0,0.2);
    --logo-filter: invert(1);
    --social-btn-bg: #fff;
    --social-btn-color: #000;
    --social-btn-border: #fff;
  }

  [data-theme="light"] {
    --bg-primary: #ffffff;
    --bg-secondary: #f9fafb;
    --bg-tertiary: #f0f0f0;
    --text-primary: #1a1a1a;
    --text-secondary: #6b7280;
    --border-color: #e5e7eb;
    --accent-color: #10a37f;
    --accent-hover: #0d8c6d;
    --danger-color: #dc2626;
    --success-color: #16a34a;
    --warning-color: #d97706;
    --purple-accent: #7c3aed;
    --card-bg: #ffffff;
    --input-bg: #ffffff;
    --input-border: #d1d5db;
    --shadow: rgba(0,0,0,0.06);
    --logo-filter: none;
    --social-btn-bg: #1a1a1a;
    --social-btn-color: #fff;
    --social-btn-border: #1a1a1a;
  }

  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
    background: var(--bg-primary);
    color: var(--text-primary);
    min-height: 100vh;
    transition: background 0.3s, color 0.3s;
  }
  .container { display: flex; justify-content: center; align-items: center; min-height: 100vh; padding: 2rem; }
  .card { 
    background: var(--card-bg); border: 1px solid var(--border-color); 
    border-radius: 8px; padding: 2.5rem; 
    max-width: 400px; width: 100%; 
    box-shadow: 0 4px 12px var(--shadow);
    transition: background 0.3s, border-color 0.3s;
  }
  .logo { 
    display: flex; align-items: center; justify-content: center; gap: 0.75rem;
    font-size: 1.5rem; font-weight: 600; margin-bottom: 2rem; color: var(--text-primary);
  }
  .logo img { width: 32px; height: 32px; filter: var(--logo-filter); }
  .subtitle { text-align: center; color: var(--text-secondary); margin-bottom: 2rem; font-size: 0.875rem; }
  
  .btn { width: 100%; padding: 0.75rem; border-radius: 4px; font-weight: 500; font-size: 0.9rem; cursor: pointer; transition: all 0.2s; border: 1px solid transparent; }
  .btn-primary { background: var(--accent-color); color: #fff; border-color: var(--accent-color); }
  .btn-primary:hover { background: var(--accent-hover); border-color: var(--accent-hover); }
  
  .btn-social { 
    background: var(--social-btn-bg); color: var(--social-btn-color); border: 1px solid var(--social-btn-border);
    display: flex; align-items: center; justify-content: center; gap: 0.75rem; margin-bottom: 0.75rem; 
  }
  .btn-social:hover { opacity: 0.9; }
  
  .divider { display: flex; align-items: center; gap: 1rem; margin: 1.5rem 0; color: var(--text-secondary); font-size: 0.85rem; }
  .divider::before, .divider::after { content: ''; flex: 1; height: 1px; background: var(--border-color); }
  
  .form-group { margin-bottom: 1.25rem; }
  .form-label { display: block; color: var(--text-primary); font-size: 0.875rem; margin-bottom: 0.5rem; font-weight: 500; }
  .form-input { 
    width: 100%; padding: 0.75rem; 
    background: var(--input-bg); border: 1px solid var(--input-border); 
    border-radius: 4px; color: var(--text-primary); font-size: 1rem;
    transition: border-color 0.2s;
  }
  .form-input:focus { outline: none; border-color: var(--accent-color); }
  
  .link { color: var(--accent-color); text-decoration: none; font-size: 0.875rem; }
  .link:hover { text-decoration: underline; }
  
  .footer { text-align: center; margin-top: 2rem; color: var(--text-secondary); font-size: 0.8rem; }
  .toggle-form { text-align: center; margin-top: 1.5rem; color: var(--text-secondary); font-size: 0.875rem; }
  
  .alert { padding: 0.75rem 1rem; border-radius: 4px; margin-bottom: 1.5rem; font-size: 0.875rem; }
  .alert-error { background: rgba(239, 65, 70, 0.1); color: var(--danger-color); border: 1px solid rgba(239, 65, 70, 0.2); }
  .alert-success { background: rgba(16, 163, 127, 0.1); color: var(--accent-color); border: 1px solid rgba(16, 163, 127, 0.2); }
`;

// Helper to wrap page content in HTML layout
export function htmlPage(title: string, content: string, styles = adminStyles) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title} - W-ID</title>
  <link rel="icon" type="image/png" href="data:image/png;base64,${faviconBase64}">
  ${themeScript}
  <style>${styles}</style>
</head>
<body>
  ${content}
  ${scripts}
</body>
</html>`;
}
