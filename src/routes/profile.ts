/**
 * User Profile Page - View and manage linked accounts
 */
import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import type { Env } from '../types';
import { createDb } from '../db/client';
import { users, oauthIdentities } from '../db/schema';
import { eq } from 'drizzle-orm';
import { SessionService } from '../services/session';
import { faviconBase64, themeScript, themeToggle, logoBase64 } from './admin/shared';

const profile = new Hono<{ Bindings: Env }>();

const escapeHtml = (str: string) =>
  str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// SVG icons (inline, no external deps)
const icons = {
  github: `<svg viewBox="0 0 24 24" fill="currentColor" width="22" height="22"><path d="M12 .3a12 12 0 0 0-3.8 23.38c.6.12.82-.26.82-.58L9 21.07c-3.34.72-4.04-1.61-4.04-1.61-.55-1.39-1.34-1.76-1.34-1.76-1.08-.74.08-.73.08-.73 1.2.09 1.84 1.24 1.84 1.24 1.07 1.83 2.8 1.3 3.49 1 .1-.78.42-1.3.76-1.6-2.67-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.39 1.24-3.22-.13-.31-.54-1.52.12-3.18 0 0 1-.32 3.3 1.23a11.5 11.5 0 0 1 6.02 0c2.28-1.55 3.29-1.23 3.29-1.23.66 1.66.24 2.87.12 3.18a4.65 4.65 0 0 1 1.23 3.22c0 4.61-2.8 5.63-5.48 5.92.43.37.82 1.1.82 2.22l-.01 3.29c0 .32.21.7.82.58A12 12 0 0 0 12 .3z"/></svg>`,
  orcid: `<svg viewBox="0 0 24 24" fill="currentColor" width="22" height="22"><path d="M12 0C5.37 0 0 5.37 0 12s5.37 12 12 12 12-5.37 12-12S18.63 0 12 0zM8.09 5.45c.56 0 .94.38.94.94s-.38.93-.94.93-.93-.38-.93-.93.38-.94.93-.94zm-.88 2.83h1.76v9.28H7.21V8.28zm4.49 0h4.74c3.41 0 5.14 2.19 5.14 4.65s-1.73 4.63-5.1 4.63h-4.78V8.28zm1.76 1.5v5.78h2.86c2.57 0 3.49-1.58 3.49-3.04 0-1.33-.9-2.74-3.44-2.74h-2.91z"/></svg>`,
  shield: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="20" height="20"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>`,
  check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" width="16" height="16"><path d="M20 6L9 17l-5-5"/></svg>`,
  link: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><path d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71"/></svg>`,
  arrowLeft: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>`,
  logout: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>`,
  warn: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="20" height="20"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
};

const profileStyles = `
  *,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
  :root{
    --bg:#0a0a12;--bg-card:rgba(18,18,30,0.85);--bg-item:rgba(255,255,255,0.04);
    --text:#ececf1;--text-dim:#8e8ea0;--text-faint:#5a5a6e;
    --accent:#7c3aed;--accent-glow:rgba(124,58,237,0.15);--accent-hover:#6d28d9;
    --green:#10a37f;--green-bg:rgba(16,163,127,0.12);
    --red:#ef4146;--red-bg:rgba(239,65,70,0.12);
    --amber:#f59e0b;--amber-bg:rgba(245,158,11,0.12);
    --border:rgba(255,255,255,0.08);--border-card:rgba(255,255,255,0.06);
    --radius:14px;--radius-sm:10px;
  }
  [data-theme="light"]{
    --bg:#f4f4f8;--bg-card:rgba(255,255,255,0.92);--bg-item:rgba(0,0,0,0.03);
    --text:#1a1a2e;--text-dim:#6b6b80;--text-faint:#9e9eb0;
    --accent:#7c3aed;--accent-glow:rgba(124,58,237,0.08);--accent-hover:#6d28d9;
    --green:#059669;--green-bg:rgba(5,150,105,0.1);
    --red:#dc2626;--red-bg:rgba(220,38,38,0.08);
    --amber:#d97706;--amber-bg:rgba(217,119,6,0.08);
    --border:rgba(0,0,0,0.08);--border-card:rgba(0,0,0,0.06);
  }
  body{
    background:var(--bg);color:var(--text);
    font-family:-apple-system,BlinkMacSystemFont,'Inter','Segoe UI',Roboto,sans-serif;
    min-height:100vh;display:flex;align-items:center;justify-content:center;
    padding:1.5rem;-webkit-font-smoothing:antialiased;
  }
  .page{width:100%;max-width:520px;}
  /* Logo header */
  .header{display:flex;align-items:center;gap:0.5rem;margin-bottom:1.75rem;}
  .header img{width:28px;height:28px;}
  .header span{font-weight:600;font-size:0.95rem;color:var(--text);}
  /* Card */
  .card{
    background:var(--bg-card);border:1px solid var(--border-card);
    border-radius:var(--radius);padding:1.75rem;margin-bottom:1rem;
    backdrop-filter:blur(20px);-webkit-backdrop-filter:blur(20px);
  }
  .card-title{
    font-size:0.78rem;font-weight:600;text-transform:uppercase;letter-spacing:0.08em;
    color:var(--text-dim);margin-bottom:1.25rem;display:flex;align-items:center;gap:0.5rem;
  }
  .card-title svg{color:var(--accent);opacity:0.8;}
  /* Profile hero */
  .hero{display:flex;align-items:center;gap:1.25rem;}
  .avatar-ring{
    position:relative;width:72px;height:72px;border-radius:50%;flex-shrink:0;
    background:linear-gradient(135deg,var(--accent),#a855f7,#ec4899);padding:3px;
  }
  .avatar-ring img{width:100%;height:100%;border-radius:50%;object-fit:cover;display:block;border:2px solid var(--bg);}
  .avatar-ring .fallback{
    width:100%;height:100%;border-radius:50%;display:flex;align-items:center;justify-content:center;
    background:var(--bg);border:2px solid var(--bg);font-size:1.5rem;font-weight:700;color:var(--accent);
  }
  .bio .name{font-size:1.35rem;font-weight:700;line-height:1.2;color:var(--text);}
  .bio .email{font-size:0.85rem;color:var(--text-dim);margin-top:0.2rem;}
  .bio .badge{
    display:inline-flex;align-items:center;gap:0.3rem;
    margin-top:0.5rem;font-size:0.78rem;font-weight:500;
    background:var(--accent-glow);color:var(--accent);
    padding:0.2rem 0.65rem;border-radius:20px;
  }
  /* Provider rows */
  .row{
    display:flex;align-items:center;justify-content:space-between;gap:1rem;
    padding:0.85rem 1rem;background:var(--bg-item);border-radius:var(--radius-sm);
    margin-bottom:0.5rem;transition:background 0.15s;
  }
  .row:last-child{margin-bottom:0;}
  .row:hover{background:rgba(124,58,237,0.04);}
  .row-left{display:flex;align-items:center;gap:0.75rem;min-width:0;}
  .row-icon{
    width:38px;height:38px;border-radius:10px;display:flex;align-items:center;justify-content:center;
    background:var(--bg);border:1px solid var(--border);color:var(--text);flex-shrink:0;
  }
  .row-text .label{font-size:0.9rem;font-weight:500;color:var(--text);}
  .row-text .sub{font-size:0.78rem;color:var(--text-dim);margin-top:0.1rem;}
  /* Status pills */
  .pill{
    display:inline-flex;align-items:center;gap:0.35rem;padding:0.3rem 0.7rem;
    border-radius:20px;font-size:0.75rem;font-weight:600;white-space:nowrap;flex-shrink:0;
  }
  .pill-green{background:var(--green-bg);color:var(--green);}
  .pill-green svg{color:var(--green);}
  .pill-amber{background:var(--amber-bg);color:var(--amber);}
  .pill-red{background:var(--red-bg);color:var(--red);}
  /* Buttons */
  .btn{
    display:inline-flex;align-items:center;gap:0.4rem;padding:0.45rem 0.85rem;
    border-radius:8px;font-size:0.8rem;font-weight:500;cursor:pointer;
    border:none;text-decoration:none;transition:all 0.15s;white-space:nowrap;
  }
  .btn-accent{background:var(--accent);color:#fff;}
  .btn-accent:hover{background:var(--accent-hover);}
  .btn-danger{background:var(--red-bg);color:var(--red);border:1px solid transparent;}
  .btn-danger:hover{background:var(--red);color:#fff;}
  .btn-ghost{background:transparent;color:var(--text-dim);border:1px solid var(--border);}
  .btn-ghost:hover{border-color:var(--accent);color:var(--accent);}
  /* Footer navigation */
  .footer{
    display:flex;align-items:center;justify-content:space-between;
    margin-top:0.75rem;padding:0 0.25rem;
  }
  .footer a{
    display:inline-flex;align-items:center;gap:0.4rem;
    font-size:0.82rem;color:var(--text-dim);text-decoration:none;transition:color 0.15s;
  }
  .footer a:hover{color:var(--accent);}
  .footer .danger:hover{color:var(--red);}
  /* Helpers */
  .note{font-size:0.78rem;color:var(--text-faint);margin-top:0.85rem;line-height:1.5;}
  .sep{width:100%;height:1px;background:var(--border);margin:0.5rem 0;}
  @media(max-width:480px){
    .hero{flex-direction:column;text-align:center;}
    .bio .badge{margin:0.5rem auto 0;}
  }
`;

// Available OAuth providers
const providerMeta = [
  { id: 'github', name: 'GitHub', iconKey: 'github' as const },
  { id: 'orcid', name: 'ORCID', iconKey: 'orcid' as const },
];

profile.get('/', async (c) => {
  const sessionId = getCookie(c, 'session_id');
  if (!sessionId) return c.redirect('/login?redirect=/profile');

  const db = createDb(c.env.DB);
  const sessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);
  const session = await sessionService.validateSession(sessionId);
  if (!session) return c.redirect('/login?redirect=/profile');

  const userRows = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
  if (userRows.length === 0) return c.redirect('/login');
  const user = userRows[0];

  const identities = await db.select().from(oauthIdentities).where(eq(oauthIdentities.userId, user.id));

  const linkedProviders = new Map<string, typeof identities[0]>();
  for (const identity of identities) {
    const providerType = identity.providerId.includes('github') ? 'github' :
      identity.providerId.includes('orcid') ? 'orcid' : identity.providerId;
    linkedProviders.set(providerType, identity);
  }

  // Only use oauthIdentities for link status — don't infer GitHub from users.username
  const hasGitHubViaUsername = false;

  const providerRows = providerMeta.map(provider => {
    const linked = linkedProviders.get(provider.id);
    const isGitHubLinkedViaUsername = provider.id === 'github' && hasGitHubViaUsername;
    const isLinked = linked || isGitHubLinkedViaUsername;

    let providerUsername = '';
    if (isGitHubLinkedViaUsername) {
      providerUsername = user.username || '';
    } else if (linked?.rawProfile) {
      try {
        const raw = JSON.parse(linked.rawProfile);
        providerUsername = raw.login || raw.email || linked.providerUserId;
      } catch {
        providerUsername = linked.providerUserId;
      }
    }

    return `
      <div class="row">
        <div class="row-left">
          <div class="row-icon">${icons[provider.iconKey]}</div>
          <div class="row-text">
            <div class="label">${provider.name}</div>
            <div class="sub">${isLinked ? escapeHtml(providerUsername) : 'Not connected'}</div>
          </div>
        </div>
        ${isLinked
        ? `<span class="pill pill-green">${icons.check} Linked</span>`
        : `<a href="/auth/${provider.id}/login?redirect=/profile&link=true" class="btn btn-ghost">${icons.link} Link</a>`}
      </div>
    `;
  }).join('');

  const displayName = user.displayName || 'User';
  const initial = (displayName[0] || 'U').toUpperCase();

  const mfaBlock = user.mfaEnabled ? `
    <div class="row">
      <div class="row-left">
        <div class="row-icon" style="color:var(--green)">${icons.shield}</div>
        <div class="row-text">
          <div class="label">Authenticator App</div>
          <div class="sub">Two-factor authentication is enabled</div>
        </div>
      </div>
      <span class="pill pill-green">${icons.check} Active</span>
    </div>
    <form method="POST" action="/mfa/disable" style="display:none" id="mfa-form">
      <input type="hidden" name="code" id="disable-code">
    </form>
    <div style="margin-top:0.75rem;text-align:right;">
      <button type="button" class="btn btn-danger" onclick="promptDisable()">Disable 2FA</button>
    </div>
    <script>
      function promptDisable(){
        var code=prompt('Enter your current 6-digit TOTP code to disable 2FA:');
        if(code){document.getElementById('disable-code').value=code;document.getElementById('mfa-form').submit();}
      }
    </script>
  ` : `
    <div class="row">
      <div class="row-left">
        <div class="row-icon" style="color:var(--amber)">${icons.warn}</div>
        <div class="row-text">
          <div class="label">Not Enabled</div>
          <div class="sub">Your account is less secure without 2FA</div>
        </div>
      </div>
      <a href="/mfa/setup" class="btn btn-accent">${icons.shield} Enable</a>
    </div>
  `;

  return c.html(`
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>My Profile — W-ID</title>
  <link rel="icon" type="image/png" href="data:image/png;base64,${faviconBase64}">
  ${themeScript}
  <style>${profileStyles}</style>
</head>
<body>
  ${themeToggle}
  <div class="page">
    <div class="header">
      <img src="data:image/png;base64,${logoBase64}" alt="W-ID">
      <span>W-ID</span>
    </div>

    <!-- Profile Card -->
    <div class="card">
      <div class="hero">
        <div class="avatar-ring">
          ${user.avatarUrl
      ? `<img src="${escapeHtml(user.avatarUrl)}" alt="Avatar">`
      : `<div class="fallback">${initial}</div>`
    }
        </div>
        <div class="bio">
          <div class="name">${escapeHtml(displayName)}</div>
          <div class="email">${escapeHtml(user.email)}</div>
          ${user.username ? `<div class="badge">@${escapeHtml(user.username)}</div>` : ''}
        </div>
      </div>
    </div>

    <!-- Linked Accounts -->
    <div class="card">
      <div class="card-title">${icons.link} Linked Accounts</div>
      ${providerRows}
      <div class="note">Link multiple accounts to sign in with any of them.</div>
    </div>

    <!-- Two-Factor Authentication -->
    <div class="card">
      <div class="card-title">${icons.shield} Two-Factor Authentication</div>
      ${mfaBlock}
      <div class="note">Protect your account with an authenticator app (TOTP).</div>
    </div>

    <!-- Passkeys / WebAuthn -->
    <div class="card">
      <div class="card-title">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><path d="M2 18v3c0 .6.4 1 1 1h4v-3h3v-3h2l1.4-1.4a6.5 6.5 0 1 0-4-4Z"/><circle cx="16.5" cy="7.5" r=".5" fill="currentColor"/></svg>
        Passkeys
        <span id="passkey-count" class="pill pill-green" style="display:none;margin-left:auto;"></span>
      </div>
      <div id="passkey-list"></div>
      <div style="margin-top:0.75rem;display:flex;align-items:center;justify-content:space-between;">
        <button type="button" class="btn btn-accent" id="add-passkey-btn" onclick="addPasskey()">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          Add Passkey
        </button>
        <span id="passkey-status" style="font-size:0.78rem;color:var(--text-faint);"></span>
      </div>
      <div class="note">Sign in without a password using Touch ID, Face ID, or a security key.</div>
    </div>

    ${linkedProviders.has('orcid') || hasGitHubViaUsername ? '' : ''}
    <!-- Publications -->
    <div class="card" id="pub-card" ${!linkedProviders.has('orcid') ? 'style="display:none"' : ''}>
      <div class="card-title">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><path d="M4 19.5A2.5 2.5 0 016.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 014 19.5v-15A2.5 2.5 0 016.5 2z"/></svg>
        Publications
        <span id="pub-count" class="pill pill-green" style="display:none;margin-left:auto;"></span>
      </div>
      <div id="pub-loading" style="text-align:center;padding:1.5rem 0;color:var(--text-faint);">
        <div class="spinner"></div>
        <div style="margin-top:0.5rem;font-size:0.82rem;">Loading publications from ORCID...</div>
      </div>
      <div id="pub-list" style="display:none;"></div>
      <div id="pub-error" style="display:none;color:var(--amber);font-size:0.85rem;padding:0.75rem;"></div>
      <div class="note" id="pub-note" style="display:none">
        Data sourced from <a href="https://orcid.org" target="_blank" style="color:var(--accent);text-decoration:none;">ORCID</a> · Cached for 1 hour ·
        <a href="#" id="pub-refresh" style="color:var(--accent);text-decoration:none;">Refresh</a>
      </div>
    </div>

    <!-- Footer -->
    <div class="footer">
      <a href="/">${icons.arrowLeft} Back to Home</a>
      <a href="/oauth/logout" class="danger">${icons.logout} Sign Out</a>
    </div>
  </div>

  <style>
    .spinner{width:24px;height:24px;border:2.5px solid var(--border);border-top-color:var(--accent);border-radius:50%;animation:sp .6s linear infinite;margin:0 auto;}
    @keyframes sp{to{transform:rotate(360deg)}}
    .pub-item{padding:0.75rem 0;border-bottom:1px solid var(--border);}
    .pub-item:last-child{border-bottom:none;}
    .pub-title{font-size:0.88rem;font-weight:500;color:var(--text);line-height:1.4;}
    .pub-title a{color:var(--text);text-decoration:none;}
    .pub-title a:hover{color:var(--accent);}
    .pub-meta{display:flex;flex-wrap:wrap;gap:0.5rem;margin-top:0.35rem;font-size:0.76rem;color:var(--text-dim);}
    .pub-meta .tag{background:var(--bg-item);border:1px solid var(--border);padding:0.15rem 0.45rem;border-radius:4px;font-size:0.72rem;}
  </style>

  ${linkedProviders.has('orcid') ? `
  <script>
    (function(){
      var listEl=document.getElementById('pub-list');
      var loadEl=document.getElementById('pub-loading');
      var errEl=document.getElementById('pub-error');
      var countEl=document.getElementById('pub-count');
      var noteEl=document.getElementById('pub-note');

      function loadPubs(refresh){
        loadEl.style.display='block';
        listEl.style.display='none';
        errEl.style.display='none';
        noteEl.style.display='none';
        fetch('/api/publications/me'+(refresh?'?refresh=1':''),{credentials:'include'})
          .then(function(r){return r.json()})
          .then(function(d){
            loadEl.style.display='none';
            if(d.error){errEl.textContent=d.message||d.error;errEl.style.display='block';return;}
            countEl.textContent=d.total+' works';countEl.style.display='inline-flex';
            noteEl.style.display='block';
            if(!d.publications.length){listEl.innerHTML='<div style="padding:1rem 0;color:var(--text-faint);font-size:0.85rem;">No publications found on ORCID.</div>';listEl.style.display='block';return;}
            var html=d.publications.map(function(p){
              var title=p.doiUrl?'<a href="'+p.doiUrl+'" target="_blank" rel="noopener">'+esc(p.title)+'</a>':esc(p.title);
              var meta=[];
              if(p.year)meta.push(p.year);
              if(p.journal)meta.push(esc(p.journal));
              if(p.type)meta.push('<span class="tag">'+esc(p.type.replace(/-/g,' '))+'</span>');
              if(p.doi)meta.push('DOI: '+esc(p.doi));
              return '<div class="pub-item"><div class="pub-title">'+title+'</div><div class="pub-meta">'+meta.join(' · ')+'</div></div>';
            }).join('');
            listEl.innerHTML=html;listEl.style.display='block';
          })
          .catch(function(e){loadEl.style.display='none';errEl.textContent='Failed to load: '+e.message;errEl.style.display='block';});
      }
      function esc(s){var d=document.createElement('div');d.textContent=s;return d.innerHTML;}
      document.getElementById('pub-refresh').addEventListener('click',function(e){e.preventDefault();loadPubs(true);});
      loadPubs(false);
    })();
  </script>
  ` : ''}
  <script src="/passkeys/client.js"></script>
</body>
</html>
  `);
});

export { profile };
