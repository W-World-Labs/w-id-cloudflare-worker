/**
 * Hosted Login Page - Unified authentication entry point
 */
import { Hono, type Context } from 'hono';
import { setCookie } from 'hono/cookie';
import type { Env } from '../types';
import { createDb } from '../db/client';
import { users, magicLinks, emailProviders } from '../db/schema';
import { eq, and } from 'drizzle-orm';
import { hashPassword, verifyPassword, checkPasswordStrength } from '../services/password';
import { SessionService } from '../services/session';
import { AuditService } from '../services/audit';
import { generateId, decrypt, hashSecret } from '../services/crypto';
import { getTenant } from '../middleware/domain';
import { WorkspaceService } from '../services/workspace';
import { verifyTotp, verifyBackupCode } from '../services/totp';
import { EmailService } from '../services/email';
import { EmailVerificationService } from '../services/email-verification';
import { sanitizeRedirectUrl } from '../utils/security';
import { escapeHtml, faviconBase64, themeScript } from './admin/shared';

const login = new Hono<{ Bindings: Env }>();

// Shared styles
const loginStyles = `
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    background: linear-gradient(135deg, #0f0f23 0%, #1a1a2e 50%, #16213e 100%);
    min-height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #e2e8f0;
  }
  .container {
    width: 100%;
    max-width: 460px;
    padding: 2rem;
  }
  .card {
    background: rgba(26, 26, 46, 0.95);
    border: 1px solid rgba(124, 58, 237, 0.2);
    border-radius: 16px;
    padding: 2.5rem;
    backdrop-filter: blur(10px);
  }
  .logo {
    text-align: center;
    font-size: 2rem;
    font-weight: 700;
    margin-bottom: 0.5rem;
  }
  .logo span { color: #7c3aed; }
  .subtitle {
    text-align: center;
    color: #94a3b8;
    margin-bottom: 2rem;
  }
  .form-group { margin-bottom: 1.25rem; }
  .form-label {
    display: block;
    margin-bottom: 0.5rem;
    color: #94a3b8;
    font-size: 0.875rem;
  }
  .form-input {
    width: 100%;
    padding: 0.875rem 1rem;
    background: rgba(15, 15, 35, 0.8);
    border: 1px solid rgba(45, 45, 68, 0.8);
    border-radius: 8px;
    color: #e2e8f0;
    font-size: 1rem;
  }
  .form-input:focus {
    outline: none;
    border-color: #7c3aed;
    box-shadow: 0 0 0 3px rgba(124, 58, 237, 0.1);
  }
  .btn {
    width: 100%;
    padding: 0.875rem;
    border-radius: 8px;
    font-size: 1rem;
    font-weight: 500;
    cursor: pointer;
    border: none;
    transition: all 0.2s;
  }
  .btn-primary {
    background: linear-gradient(135deg, #7c3aed, #6d28d9);
    color: white;
  }
  .btn-primary:hover {
    background: linear-gradient(135deg, #8b5cf6, #7c3aed);
    transform: translateY(-1px);
  }
  .btn-oauth {
    background: rgba(45, 45, 68, 0.6);
    color: #e2e8f0;
    border: 1px solid rgba(45, 45, 68, 0.8);
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.75rem;
    margin-bottom: 0.75rem;
  }
  .btn-oauth:hover {
    background: rgba(45, 45, 68, 0.9);
    border-color: #7c3aed;
  }
  .divider {
    display: flex;
    align-items: center;
    margin: 1.5rem 0;
    color: #64748b;
    font-size: 0.875rem;
  }
  .divider::before, .divider::after {
    content: '';
    flex: 1;
    height: 1px;
    background: rgba(45, 45, 68, 0.8);
  }
  .divider span { padding: 0 1rem; }
  .alert {
    padding: 0.875rem 1rem;
    border-radius: 8px;
    margin-bottom: 1rem;
    font-size: 0.875rem;
  }
  .alert-error { background: rgba(239, 68, 68, 0.15); color: #f87171; border: 1px solid rgba(239, 68, 68, 0.2); }
  .alert-success { background: rgba(16, 185, 129, 0.15); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.2); }
  .link {
    color: #7c3aed;
    text-decoration: none;
  }
  .link:hover { text-decoration: underline; }
  .footer {
    text-align: center;
    margin-top: 1.5rem;
    color: #64748b;
    font-size: 0.875rem;
  }
  .toggle-form {
    text-align: center;
    margin-top: 1rem;
    color: #94a3b8;
    font-size: 0.875rem;
  }
  .auth-context-panel, .mfa-context-panel {
    background: rgba(15, 23, 42, 0.52);
    border: 1px solid rgba(148, 163, 184, 0.18);
    border-radius: 10px;
    padding: 1rem;
    margin-bottom: 1.25rem;
  }
  .context-eyebrow {
    color: #a78bfa;
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    margin-bottom: 0.35rem;
  }
  .context-title {
    color: #f8fafc;
    font-size: 1rem;
    font-weight: 700;
    margin-bottom: 0.35rem;
  }
  .context-copy {
    color: #cbd5e1;
    font-size: 0.86rem;
    line-height: 1.55;
  }
  .context-meta {
    display: grid;
    gap: 0.45rem;
    margin-top: 0.85rem;
    padding-top: 0.85rem;
    border-top: 1px solid rgba(148, 163, 184, 0.14);
  }
  .context-row {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    color: #94a3b8;
    font-size: 0.78rem;
  }
  .context-row strong {
    color: #e2e8f0;
    font-weight: 600;
    text-align: right;
    word-break: break-word;
  }
  .btn-icon {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.75rem;
  }
  .method-note {
    border: 1px solid rgba(52, 211, 153, 0.22);
    background: rgba(16, 185, 129, 0.10);
    color: #bbf7d0;
    border-radius: 8px;
    padding: 0.65rem 0.75rem;
    margin: -0.25rem 0 0.75rem;
    font-size: 0.8rem;
    line-height: 1.45;
  }
  .method-note strong {
    display: block;
    color: #34d399;
    margin-bottom: 0.15rem;
  }
  .more-auth-toggle {
    background: none;
    border: none;
    color: #94a3b8;
    cursor: pointer;
    font-size: 0.82rem;
    padding: 0.5rem;
    width: 100%;
    text-align: center;
    margin: 0.5rem 0;
  }
  .more-auth-toggle:hover { color: #e2e8f0; }
  .inline-error {
    display: none;
    padding: 0.7rem 0.85rem;
    border-radius: 8px;
    margin-bottom: 0.85rem;
    font-size: 0.82rem;
    color: #fca5a5;
    background: rgba(239, 68, 68, 0.12);
    border: 1px solid rgba(239, 68, 68, 0.22);
  }
  @media (max-width: 520px) {
    body { align-items: flex-start; }
    .container { padding: 1rem; }
    .card { padding: 1.5rem; }
    .context-row { display: block; }
    .context-row strong { display: block; text-align: left; margin-top: 0.2rem; }
  }
`;

function verificationRedirect(
    email: string,
    next: string,
    options: { sent?: boolean; resent?: boolean; error?: string } = {},
) {
    const params = new URLSearchParams({
        email,
        next,
    });
    if (options.sent) params.set('sent', '1');
    if (options.resent) params.set('resent', '1');
    if (options.error) params.set('error', options.error);
    return `/login/verify-email?${params.toString()}`;
}

async function sendVerificationCode(
    c: Context<{ Bindings: Env }>,
    db: ReturnType<typeof createDb>,
    userId: string,
    email: string,
    next: string,
) {
    const verificationService = new EmailVerificationService(c.env.SESSIONS);
    const { code } = await verificationService.issueCode({
        userId,
        email,
        next,
    });

    const tenant = getTenant(c);
    const emailService = new EmailService(db, c.env.ENCRYPTION_KEY || c.env.JWT_SECRET, c.env.EMAIL);
    return emailService.sendVerificationCode(tenant.id, email, code, tenant.name);
}

function verificationFailureMessage(status: 'invalid' | 'expired', locked?: boolean) {
    if (status === 'expired') {
        return 'Verification code expired. Request a new code.';
    }
    if (locked) {
        return 'Too many invalid attempts. Request a new code.';
    }
    return 'Invalid verification code.';
}

function renderVerifyEmailPage(email: string, next: string, error?: string | null, success?: string | null) {
    return `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Verify Your Email - W-ID</title>
    <link rel="icon" type="image/png" href="data:image/png;base64,${faviconBase64}">
    ${themeScript}
    <style>${loginStyles}
        .code-input {
            text-align: center;
            font-size: 1.5rem;
            letter-spacing: 0.5rem;
            font-family: monospace;
        }
        .help-copy {
            color: #94a3b8;
            font-size: 0.9rem;
            margin-bottom: 1.5rem;
            text-align: center;
            line-height: 1.6;
        }
    </style>
</head>
<body>
    <div class="container">
        <div class="card">
            <div class="logo">Obscura<span>ID</span></div>
            <p class="subtitle">Verify Your Email</p>
            <p class="help-copy">
                Enter the 6-digit verification code we sent to <strong>${escapeHtml(email)}</strong>.
            </p>

            ${error ? `<div class="alert alert-error">${escapeHtml(decodeURIComponent(error))}</div>` : ''}
            ${success ? `<div class="alert alert-success">${escapeHtml(success)}</div>` : ''}

            <form method="POST" action="/login/verify-email">
                <input type="hidden" name="email" value="${escapeHtml(email)}">
                <input type="hidden" name="next" value="${escapeHtml(next)}">
                <div class="form-group">
                    <label class="form-label">Verification Code</label>
                    <input type="text" name="code" class="form-input code-input" placeholder="123456" maxlength="6" pattern="[0-9]{6}" required autofocus>
                </div>
                <button type="submit" class="btn btn-primary">Verify Email</button>
            </form>

            <form method="POST" action="/login/verify-email/resend" style="margin-top:1rem;">
                <input type="hidden" name="email" value="${escapeHtml(email)}">
                <input type="hidden" name="next" value="${escapeHtml(next)}">
                <button type="submit" class="btn btn-oauth">Resend Verification Code</button>
            </form>

            <div class="toggle-form">
                <a href="/login?next=${encodeURIComponent(next)}" class="link">← Back to login</a>
            </div>
        </div>
    </div>
</body>
</html>
    `;
}

type LoginContext = {
    isReauth: boolean;
    clientLabel: string;
    redirectHost: string | null;
    scopeLabel: string | null;
};

function describeLoginContext(next: string, isReauth: boolean): LoginContext | null {
    try {
        const url = new URL(next, 'https://id.local');
        if (url.pathname !== '/oauth/authorize') return null;

        const clientId = (url.searchParams.get('client_id') || '').trim();
        const redirectUri = (url.searchParams.get('redirect_uri') || '').trim();
        const scope = (url.searchParams.get('scope') || '').trim();
        let redirectHost: string | null = null;

        if (redirectUri) {
            try {
                redirectHost = new URL(redirectUri).host;
            } catch {
                redirectHost = redirectUri;
            }
        }

        return {
            isReauth,
            clientLabel: clientId || redirectHost || 'connected application',
            redirectHost,
            scopeLabel: scope ? scope.split(/\s+/).filter(Boolean).join(', ') : null,
        };
    } catch {
        return null;
    }
}

function renderAuthContextPanel(context: LoginContext | null) {
    if (!context) return '';

    return `
            <div class="auth-context-panel">
                <div class="context-eyebrow">${context.isReauth ? 'Security verification' : 'Application sign-in'}</div>
                <div class="context-title">${context.isReauth ? 'Reconfirm your identity' : 'Sign in to continue'}</div>
                <div class="context-copy">
                    ${context.isReauth
        ? 'Complete this verification step before returning to the requesting application. No server action is executed from W-ID.'
        : 'W-ID will return you to the requesting application after sign-in.'}
                </div>
                <div class="context-meta">
                    <div class="context-row"><span>Application</span><strong>${escapeHtml(context.clientLabel)}</strong></div>
                    ${context.redirectHost ? `<div class="context-row"><span>Return host</span><strong>${escapeHtml(context.redirectHost)}</strong></div>` : ''}
                    ${context.scopeLabel ? `<div class="context-row"><span>Requested scope</span><strong>${escapeHtml(context.scopeLabel)}</strong></div>` : ''}
                </div>
            </div>`;
}

function renderMfaContextPanel(context: LoginContext | null) {
    return `
            <div class="mfa-context-panel">
                <div class="context-eyebrow">${context?.isReauth ? 'Security verification' : 'Second factor required'}</div>
                <div class="context-title">Authenticator app or backup code</div>
                <div class="context-copy">
                    Enter a current 6-digit authenticator code, or use one of your backup codes if the authenticator is unavailable.
                </div>
                ${context ? `
                <div class="context-meta">
                    <div class="context-row"><span>Application</span><strong>${escapeHtml(context.clientLabel)}</strong></div>
                    ${context.redirectHost ? `<div class="context-row"><span>Return host</span><strong>${escapeHtml(context.redirectHost)}</strong></div>` : ''}
                </div>` : ''}
            </div>`;
}

function githubButton(next: string) {
    return `
            <a href="/auth/github/login?redirect=${encodeURIComponent(next)}" class="btn btn-oauth">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0024 12c0-6.63-5.37-12-12-12z"/>
                </svg>
                Continue with GitHub
            </a>`;
}

function orcidButton(next: string, style = '') {
    return `
                <a href="/auth/orcid/login?redirect=${encodeURIComponent(next)}" class="btn btn-oauth"${style ? ` style="${style}"` : ''}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="#A6CE39">
                        <path d="M12 0C5.372 0 0 5.372 0 12s5.372 12 12 12 12-5.372 12-12S18.628 0 12 0zM7.369 4.378c.525 0 .947.431.947.947s-.422.947-.947.947a.95.95 0 0 1-.947-.947c0-.525.422-.947.947-.947zm-.722 3.038h1.444v10.041H6.647V7.416zm3.562 0h3.9c3.712 0 5.344 2.653 5.344 5.025 0 2.578-2.016 5.025-5.325 5.025h-3.919V7.416zm1.444 1.303v7.444h2.297c3.272 0 4.022-2.484 4.022-3.722 0-1.772-1.116-3.722-3.916-3.722h-2.403z"/>
                    </svg>
                    Continue with ORCID
                </a>`;
}

function passkeyButton(label: string, primary = false) {
    return `
                <button type="button" id="passkey-login-btn" class="btn ${primary ? 'btn-primary' : 'btn-oauth'} btn-icon" data-label="${escapeHtml(label)}" style="margin-bottom:0.5rem;" onclick="loginWithPasskey()">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M2 18v3c0 .6.4 1 1 1h4v-3h3v-3h2l1.4-1.4a6.5 6.5 0 1 0-4-4Z"/>
                        <circle cx="16.5" cy="7.5" r=".5" fill="currentColor"/>
                    </svg>
                    ${escapeHtml(label)}
                </button>`;
}

function magicLinkButton(next: string) {
    return `
                <a href="/login/magic?next=${encodeURIComponent(next)}" class="btn btn-oauth">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/>
                        <polyline points="22,6 12,13 2,6"/>
                    </svg>
                    Sign in with Magic Link
                </a>`;
}

/**
 * GET /login - Hosted login page
 */
login.get('/', async (c) => {
    const next = c.req.query('next') || '/';
    const error = c.req.query('error');
    const success = c.req.query('success');
    const mode = c.req.query('mode') || 'login'; // login or register
    const loginContext = describeLoginContext(next, c.req.query('reauth') === '1');
    const passkeyPrimary = mode !== 'register' && Boolean(loginContext?.isReauth);

    return c.html(`
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${mode === 'register' ? 'Create Account' : 'Sign In'} - W-ID</title>
    ${themeScript}
    <style>${loginStyles}</style>
</head>
<body>
    <div class="container">
        <div class="card">
            <div class="logo">Obscura<span>ID</span></div>
            <p class="subtitle">${mode === 'register' ? 'Create your account' : (loginContext?.isReauth ? 'Complete security verification' : 'Sign in to continue')}</p>

            ${error ? `<div class="alert alert-error">${escapeHtml(decodeURIComponent(error))}</div>` : ''}
            ${success ? `<div class="alert alert-success">${escapeHtml(decodeURIComponent(success))}</div>` : ''}

            ${renderAuthContextPanel(loginContext)}
            <div id="passkey-error" class="inline-error" aria-live="polite"></div>

            ${passkeyPrimary ? `
            ${passkeyButton('Verify with Passkey', true)}
            <div id="passkey-note" class="method-note"><strong>Passkey recommended</strong>Use your device passkey for the fastest high-confidence verification. You can still choose another sign-in method below.</div>
            ${githubButton(next)}
            ` : githubButton(next)}

            <!-- More options (collapsed) -->
            ${mode !== 'register' ? `
            <button type="button" onclick="document.getElementById('more-auth').style.display=document.getElementById('more-auth').style.display==='none'?'block':'none'; this.style.display='none';"
                class="more-auth-toggle">
                ${passkeyPrimary ? 'Other sign-in options' : 'More sign-in options'} ▾
            </button>
            <div id="more-auth" style="display:none;">
                ${orcidButton(next, 'margin-bottom:0.5rem;')}
                ${passkeyPrimary ? '' : passkeyButton('Sign in with Passkey')}
                ${magicLinkButton(next)}
            </div>
            ` : `
            ${orcidButton(next)}
            `}

            <div class="divider"><span>or use email</span></div>

            <!-- Password Form -->
            <form method="POST" action="/login${mode === 'register' ? '?mode=register' : ''}">
                <input type="hidden" name="next" value="${escapeHtml(next)}">
                
                ${mode === 'register' ? `
                <div class="form-group">
                    <label class="form-label">Full Name</label>
                    <input type="text" name="name" class="form-input" placeholder="John Doe" required>
                </div>
                ` : ''}

                <div class="form-group">
                    <label class="form-label">Email</label>
                    <input type="email" name="email" class="form-input" placeholder="you@example.com" required>
                </div>

                <div class="form-group">
                    <label class="form-label">Password</label>
                    <input type="password" name="password" class="form-input" placeholder="••••••••" required minlength="8">
                </div>

                ${mode === 'register' ? `
                <div class="form-group">
                    <label class="form-label">Confirm Password</label>
                    <input type="password" name="confirmPassword" class="form-input" placeholder="••••••••" required minlength="8">
                </div>
                ` : ''}

                <button type="submit" class="btn btn-primary">
                    ${mode === 'register' ? 'Create Account' : 'Sign In'}
                </button>
            </form>

            ${mode !== 'register' ? `
            <div class="footer" style="display:flex;justify-content:center;flex-wrap:wrap;gap:0.5rem;">
                <a href="/login/forgot" class="link">Forgot password?</a>
            </div>
            ` : ''}

            <div class="toggle-form">
                ${mode === 'register'
            ? `Already have an account? <a href="/login?next=${encodeURIComponent(next)}" class="link">Sign in</a>`
            : `Don't have an account? <a href="/login?mode=register&next=${encodeURIComponent(next)}" class="link">Create one</a>`
        }
            </div>
        </div>
    </div>
<script>
(function(){
  var btn=document.getElementById('passkey-login-btn');
  if(!btn) return;
  if(!window.PublicKeyCredential){
    btn.style.display='none';
    var note = document.getElementById('passkey-note');
    if (note) note.style.display = 'none';
    return;
  }
})();
function setPasskeyError(message) {
    var el = document.getElementById('passkey-error');
    if (!el) return;
    el.textContent = message || '';
    el.style.display = message ? 'block' : 'none';
}
function loginWithPasskey() {
    var btn = document.getElementById('passkey-login-btn');
    if (!btn) return;
    var label = btn.getAttribute('data-label') || 'Sign in with Passkey';
    setPasskeyError('');
    btn.disabled = true;
    btn.textContent = 'Waiting for passkey...';
    var next = new URLSearchParams(window.location.search).get('next') || '';
    var optUrl = '/passkeys/login-options';
    if(next) optUrl += '?redirect=' + encodeURIComponent(next);
    fetch(optUrl).then(function(r){return r.json()}).then(function(opts) {
        opts.challenge = _b2b(opts.challenge);
        if (opts.allowCredentials) opts.allowCredentials = opts.allowCredentials.map(function(c){return {id:_b2b(c.id),type:c.type,transports:c.transports}});
        return navigator.credentials.get({publicKey:opts}).then(function(cred){return{cred:cred,challenge:opts.challenge}});
    }).then(function(d) {
        var c = d.cred;
        return fetch('/passkeys/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
            challenge: _b2s(d.challenge),
            response: {id:_b2s(c.rawId),rawId:_b2s(c.rawId),type:c.type,
                response:{authenticatorData:_b2s(c.response.authenticatorData),clientDataJSON:_b2s(c.response.clientDataJSON),signature:_b2s(c.response.signature),userHandle:c.response.userHandle?_b2s(c.response.userHandle):null},
                clientExtensionResults:c.getClientExtensionResults()}
        })}).then(function(r){return r.json()});
    }).then(function(r) {
        if(r.verified) { window.location.href = r.redirect||'/admin'; return; }
        if(r.error==='email_not_verified' && r.redirect) { window.location.href = r.redirect; return; }
        else throw new Error(r.error||'failed');
    }).catch(function(e) {
        if(e.name!=='NotAllowedError') setPasskeyError('Passkey verification failed: ' + e.message);
        btn.textContent=label; btn.disabled=false;
    });
}
function _b2b(s){s=s.replace(/-/g,'+').replace(/_/g,'/');s+='='.repeat((4-s.length%4)%4);var b=atob(s),a=new Uint8Array(b.length);for(var i=0;i<b.length;i++)a[i]=b.charCodeAt(i);return a.buffer}
function _b2s(b){var a=new Uint8Array(b),s='';for(var i=0;i<a.length;i++)s+=String.fromCharCode(a[i]);return btoa(s).replace(/[+]/g,'-').replace(/[/]/g,'_').replace(/=+$/g,'')}
</script>
</body>
</html>
    `);
});

/**
 * POST /login - Handle password login/register
 */
login.post('/', async (c) => {
    const body = await c.req.parseBody();
    const mode = c.req.query('mode') || 'login';
    const next = (body.next as string) || '/';
    const email = (body.email as string)?.toLowerCase().trim();
    const password = body.password as string;
    const name = body.name as string;
    const confirmPassword = body.confirmPassword as string;

    const db = createDb(c.env.DB);
    const audit = new AuditService(c.env.DB);
    const ipAddress = c.req.header('CF-Connecting-IP');
    const userAgent = c.req.header('User-Agent');
    const redirectTo = (next === '/' || !next) ? '/onboarding' : sanitizeRedirectUrl(next, c.env.BASE_URL);

    if (mode === 'register') {
        if (!email || !email.includes('@')) {
            return c.redirect(`/login?mode=register&next=${encodeURIComponent(next)}&error=${encodeURIComponent('Valid email required')}`);
        }
        if (!name?.trim()) {
            return c.redirect(`/login?mode=register&next=${encodeURIComponent(next)}&error=${encodeURIComponent('Full name required')}`);
        }

        // Registration
        if (password !== confirmPassword) {
            return c.redirect(`/login?mode=register&next=${encodeURIComponent(next)}&error=${encodeURIComponent('Passwords do not match')}`);
        }

        const strength = checkPasswordStrength(password);
        if (!strength.valid) {
            return c.redirect(`/login?mode=register&next=${encodeURIComponent(next)}&error=${encodeURIComponent(strength.message!)}`);
        }

        // Check if user exists
        const existing = await db.select().from(users).where(eq(users.email, email)).limit(1);
        if (existing.length > 0) {
            return c.redirect(`/login?mode=register&next=${encodeURIComponent(next)}&error=${encodeURIComponent('Email already registered')}`);
        }

        // Create user
        const userId = generateId();
        const now = Math.floor(Date.now() / 1000);
        const passwordHash = await hashPassword(password);

        const username = email.split('@')[0];
        await db.insert(users).values({
            id: userId,
            tenantId: 'default',
            email,
            emailVerified: 0,
            displayName: name || null,
            passwordHash,
            username,
            uid: `user-${userId.slice(0, 8)}`,
            role: 'user',
            createdAt: now,
            updatedAt: now,
        });

        // Create personal workspace for new user
        const workspaceService = new WorkspaceService(db);
        await workspaceService.createPersonalWorkspace(userId, username);

        // Log audit event
        await audit.log({
            userId,
            action: 'register',
            ipAddress: ipAddress ?? undefined,
            userAgent: userAgent ?? undefined,
            metadata: { method: 'password' },
        });

        // Webhook: user.created
        try {
            const { WebhookService } = await import('../services/webhook');
            const webhookSvc = new WebhookService(db, c.env.ENCRYPTION_KEY);
            await webhookSvc.trigger('default', 'user.created', { userId, email, method: 'password' });
        } catch { /* webhook failure should not block registration */ }

        const sent = await sendVerificationCode(c, db, userId, email, redirectTo);
        return c.redirect(
            verificationRedirect(email, redirectTo, sent
                ? { sent: true }
                : { error: 'Unable to send verification code. Please try again.' }),
        );
    } else {
        // Login

        // R8: Account lockout — check failed login count
        const lockoutKey = `login_fail:${email}`;
        const failData = await c.env.SESSIONS.get(lockoutKey);
        if (failData) {
            const fails = JSON.parse(failData);
            if (fails.count >= 5) {
                return c.redirect(`/login?next=${encodeURIComponent(next)}&error=${encodeURIComponent('Account temporarily locked. Please try again in 15 minutes.')}`);
            }
        }

        const userRows = await db.select().from(users).where(eq(users.email, email)).limit(1);
        if (userRows.length === 0 || !userRows[0].passwordHash) {
            // Increment fail counter even for non-existent accounts (prevent enumeration)
            const currentFails = failData ? JSON.parse(failData).count : 0;
            await c.env.SESSIONS.put(lockoutKey, JSON.stringify({ count: currentFails + 1 }), { expirationTtl: 900 });
            return c.redirect(`/login?next=${encodeURIComponent(next)}&error=${encodeURIComponent('Invalid email or password')}`);
        }

        const user = userRows[0];
        const validPassword = await verifyPassword(password, user.passwordHash!);
        if (!validPassword) {
            // R8: Increment fail counter
            const currentFails = failData ? JSON.parse(failData).count : 0;
            await c.env.SESSIONS.put(lockoutKey, JSON.stringify({ count: currentFails + 1 }), { expirationTtl: 900 });
            return c.redirect(`/login?next=${encodeURIComponent(next)}&error=${encodeURIComponent('Invalid email or password')}`);
        }

        // R8: Clear lockout on successful login
        await c.env.SESSIONS.delete(lockoutKey);

        if (!user.emailVerified) {
            const safeNext = sanitizeRedirectUrl(next, c.env.BASE_URL);
            const sent = await sendVerificationCode(c, db, user.id, user.email, safeNext);
            return c.redirect(
                verificationRedirect(user.email, safeNext, sent
                    ? { sent: true }
                    : { error: 'Unable to send verification code. Please try again.' }),
            );
        }

        // Check MFA
        if (user.mfaEnabled) {
            // R7: Store pending MFA in KV (not cookie) to prevent tampering
            const mfaToken = generateId(32);
            await c.env.SESSIONS.put(`mfa:${mfaToken}`, JSON.stringify({
                userId: user.id,
                next: sanitizeRedirectUrl(next, c.env.BASE_URL),
            }), { expirationTtl: 300 });
            return c.redirect(`/login/mfa?token=${mfaToken}`);
        }

        // Log audit event
        await audit.log({
            userId: user.id,
            action: 'login',
            ipAddress: ipAddress ?? undefined,
            userAgent: userAgent ?? undefined,
            metadata: { method: 'password' },
        });

        // Webhook: user.login
        try {
            const { WebhookService } = await import('../services/webhook');
            const webhookSvc = new WebhookService(db, c.env.ENCRYPTION_KEY);
            await webhookSvc.trigger(user.tenantId, 'user.login', { userId: user.id, email: user.email, method: 'password' });
        } catch { /* webhook failure should not block login */ }

        // Create session
        const sessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);
        const { sessionId, token } = await sessionService.createSession(
            { id: user.id, tenantId: user.tenantId, email: user.email, emailVerified: !!user.emailVerified, displayName: user.displayName, avatarUrl: user.avatarUrl, username: user.username, uid: user.uid || `user-${user.id.slice(0, 8)}`, role: (user.role || 'user') as 'user', tier: (user.tier || 'free') as 'free', createdAt: user.createdAt, updatedAt: user.updatedAt },
            userAgent,
            ipAddress
        );

        setCookie(c, 'session_id', sessionId, { httpOnly: true, secure: true, sameSite: 'Lax', path: '/', maxAge: 7 * 24 * 60 * 60 });
        setCookie(c, 'token', token, { httpOnly: true, secure: true, sameSite: 'Lax', path: '/', maxAge: 24 * 60 * 60 });

        return c.redirect(sanitizeRedirectUrl(next, c.env.BASE_URL));
    }
});

/**
 * GET /login/verify-email - Email verification page
 */
login.get('/verify-email', async (c) => {
    const email = (c.req.query('email') || '').toLowerCase().trim();
    const next = sanitizeRedirectUrl(c.req.query('next') || '/', c.env.BASE_URL);
    const error = c.req.query('error');
    const success = c.req.query('resent')
        ? 'A fresh verification code has been sent.'
        : c.req.query('sent')
            ? 'We sent a 6-digit verification code to your email.'
            : null;

    if (!email || !email.includes('@')) {
        return c.redirect('/login?error=Valid%20email%20required');
    }

    const db = createDb(c.env.DB);
    const userRows = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (userRows.length === 0) {
        return c.redirect('/login?mode=register&error=Verification%20session%20not%20found');
    }

    if (userRows[0].emailVerified) {
        return c.redirect(`/login?success=${encodeURIComponent('Email already verified. Please sign in.')}`);
    }

    return c.html(renderVerifyEmailPage(email, next, error, success));
});

/**
 * POST /login/verify-email - Verify email code and create session
 */
login.post('/verify-email', async (c) => {
    const body = await c.req.parseBody();
    const email = (body.email as string || '').toLowerCase().trim();
    const code = (body.code as string || '').trim();
    const next = sanitizeRedirectUrl(body.next as string || '/', c.env.BASE_URL);

    if (!email || !email.includes('@')) {
        return c.redirect('/login?error=Valid%20email%20required');
    }

    if (!/^\d{6}$/.test(code)) {
        return c.redirect(verificationRedirect(email, next, { error: 'Enter the 6-digit verification code.' }));
    }

    const db = createDb(c.env.DB);
    const userRows = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (userRows.length === 0) {
        return c.redirect('/login?mode=register&error=Verification%20session%20not%20found');
    }

    const user = userRows[0];
    if (user.emailVerified) {
        return c.redirect(`/login?success=${encodeURIComponent('Email already verified. Please sign in.')}`);
    }

    const verificationService = new EmailVerificationService(c.env.SESSIONS);
    const result = await verificationService.verifyCode(user.id, code);
    if (result.status !== 'success') {
        return c.redirect(verificationRedirect(
            email,
            next,
            { error: verificationFailureMessage(result.status, result.status === 'invalid' ? result.locked : undefined) },
        ));
    }

    const now = Math.floor(Date.now() / 1000);
    await db.update(users)
        .set({ emailVerified: 1, updatedAt: now })
        .where(eq(users.id, user.id));

    const audit = new AuditService(c.env.DB);
    await audit.log({
        userId: user.id,
        action: 'verify_email',
        ipAddress: c.req.header('CF-Connecting-IP') ?? undefined,
        userAgent: c.req.header('User-Agent') ?? undefined,
        metadata: { method: 'email_code' },
    });

    const sessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);
    const { sessionId, token } = await sessionService.createSession(
        {
            id: user.id,
            tenantId: user.tenantId,
            email: user.email,
            emailVerified: true,
            displayName: user.displayName,
            avatarUrl: user.avatarUrl,
            username: user.username,
            uid: user.uid || `user-${user.id.slice(0, 8)}`,
            role: (user.role || 'user') as 'user',
            tier: (user.tier || 'free') as 'free',
            createdAt: user.createdAt,
            updatedAt: now,
        },
        c.req.header('User-Agent'),
        c.req.header('CF-Connecting-IP'),
    );

    setCookie(c, 'session_id', sessionId, { httpOnly: true, secure: true, sameSite: 'Lax', path: '/', maxAge: 7 * 24 * 60 * 60 });
    setCookie(c, 'token', token, { httpOnly: true, secure: true, sameSite: 'Lax', path: '/', maxAge: 24 * 60 * 60 });

    return c.redirect(sanitizeRedirectUrl(result.next, c.env.BASE_URL));
});

/**
 * POST /login/verify-email/resend - Send a fresh verification code
 */
login.post('/verify-email/resend', async (c) => {
    const body = await c.req.parseBody();
    const email = (body.email as string || '').toLowerCase().trim();
    const next = sanitizeRedirectUrl(body.next as string || '/', c.env.BASE_URL);

    if (!email || !email.includes('@')) {
        return c.redirect('/login?error=Valid%20email%20required');
    }

    const db = createDb(c.env.DB);
    const userRows = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (userRows.length === 0) {
        return c.redirect('/login?mode=register&error=Verification%20session%20not%20found');
    }

    const user = userRows[0];
    if (user.emailVerified) {
        return c.redirect(`/login?success=${encodeURIComponent('Email already verified. Please sign in.')}`);
    }

    const sent = await sendVerificationCode(c, db, user.id, user.email, next);
    return c.redirect(
        verificationRedirect(user.email, next, sent
            ? { resent: true }
            : { error: 'Unable to send verification code. Please try again.' }),
    );
});

/**
 * GET /login/forgot - Forgot password page
 */
login.get('/forgot', async (c) => {
    const success = c.req.query('success');

    return c.html(`
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Reset Password - W-ID</title>
    <link rel="icon" type="image/png" href="data:image/png;base64,${faviconBase64}">
    ${themeScript}
    <style>${loginStyles}</style>
</head>
<body>
    <div class="container">
        <div class="card">
            <div class="logo">Obscura<span>ID</span></div>
            <p class="subtitle">Reset your password</p>

            ${success ? `<div class="alert alert-success">If an account exists, a reset link has been sent.</div>` : ''}

            <form method="POST" action="/login/forgot">
                <div class="form-group">
                    <label class="form-label">Email</label>
                    <input type="email" name="email" class="form-input" placeholder="you@example.com" required>
                </div>
                <button type="submit" class="btn btn-primary">Send Reset Link</button>
            </form>

            <div class="toggle-form">
                <a href="/login" class="link">← Back to login</a>
            </div>
        </div>
    </div>
</body>
</html>
    `);
});

/**
 * POST /login/forgot - Send password reset email
 */
login.post('/forgot', async (c) => {
    const body = await c.req.parseBody();
    const email = (body.email as string)?.toLowerCase().trim();

    if (!email || !email.includes('@')) {
        return c.redirect('/login/forgot?success=1'); // Don't reveal validity
    }

    const db = createDb(c.env.DB);
    const tenant = getTenant(c);

    // Find user (but always show success regardless)
    const userRows = await db.select().from(users).where(eq(users.email, email)).limit(1);

    if (userRows.length > 0) {
        const user = userRows[0];

        // Generate reset token
        const { hashSecret } = await import('../services/crypto');
        const { passwordResetTokens } = await import('../db/schema');
        const token = generateId(64);
        const tokenHash = await hashSecret(token);
        const now = Math.floor(Date.now() / 1000);

        await db.insert(passwordResetTokens).values({
            id: generateId(),
            userId: user.id,
            tokenHash,
            expiresAt: now + 3600, // 1 hour
            used: 0,
            createdAt: now,
        });

        // Send reset email
        const resetUrl = `${c.env.BASE_URL}/login/reset?token=${token}`;
        const emailService = new EmailService(db, c.env.ENCRYPTION_KEY || c.env.JWT_SECRET, c.env.EMAIL);
        await emailService.sendPasswordReset(tenant.id, email, resetUrl, tenant.name);
    }

    // Always show success (prevent account enumeration)
    return c.redirect('/login/forgot?success=1');
});

/**
 * GET /login/reset - Password reset page
 */
login.get('/reset', async (c) => {
    const token = c.req.query('token');
    const error = c.req.query('error');
    const success = c.req.query('success');

    if (!token && !success) {
        return c.redirect('/login/forgot');
    }

    return c.html(`
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Reset Password - W-ID</title>
    <link rel="icon" type="image/png" href="data:image/png;base64,${faviconBase64}">
    ${themeScript}
    <style>${loginStyles}</style>
</head>
<body>
    <div class="container">
        <div class="card">
            <div class="logo">Obscura<span>ID</span></div>
            <p class="subtitle">Set a new password</p>

            ${error ? `<div class="alert alert-error">${escapeHtml(decodeURIComponent(error))}</div>` : ''}
            ${success ? `<div class="alert alert-success">Password reset successfully! <a href="/login" class="link">Sign in</a></div>` : ''}

            ${!success && token ? `
            <form method="POST" action="/login/reset">
                <input type="hidden" name="token" value="${escapeHtml(token)}">
                <div class="form-group">
                    <label class="form-label">New Password</label>
                    <input type="password" name="password" class="form-input" placeholder="••••••••" required minlength="8">
                </div>
                <div class="form-group">
                    <label class="form-label">Confirm Password</label>
                    <input type="password" name="confirmPassword" class="form-input" placeholder="••••••••" required minlength="8">
                </div>
                <button type="submit" class="btn btn-primary">Reset Password</button>
            </form>
            ` : ''}

            <div class="toggle-form">
                <a href="/login" class="link">← Back to login</a>
            </div>
        </div>
    </div>
</body>
</html>
    `);
});

/**
 * POST /login/reset - Handle password reset
 */
login.post('/reset', async (c) => {
    const body = await c.req.parseBody();
    const token = body.token as string;
    const password = body.password as string;
    const confirmPassword = body.confirmPassword as string;

    if (!token || !password) {
        return c.redirect('/login/forgot');
    }

    if (password !== confirmPassword) {
        return c.redirect(`/login/reset?token=${encodeURIComponent(token)}&error=${encodeURIComponent('Passwords do not match')}`);
    }

    const strength = checkPasswordStrength(password);
    if (!strength.valid) {
        return c.redirect(`/login/reset?token=${encodeURIComponent(token)}&error=${encodeURIComponent(strength.message!)}`);
    }

    const db = createDb(c.env.DB);
    const { hashSecret } = await import('../services/crypto');
    const { passwordResetTokens } = await import('../db/schema');

    // Hash the token and look up
    const tokenHash = await hashSecret(token);
    const tokenRows = await db.select().from(passwordResetTokens)
        .where(eq(passwordResetTokens.tokenHash, tokenHash))
        .limit(1);

    if (tokenRows.length === 0) {
        return c.redirect('/login/forgot?error=invalid');
    }

    const resetToken = tokenRows[0];
    const now = Math.floor(Date.now() / 1000);

    // Check expiry and used
    if (resetToken.expiresAt < now || resetToken.used) {
        return c.redirect(`/login/reset?token=${encodeURIComponent(token)}&error=${encodeURIComponent('Reset link expired. Please request a new one.')}`);
    }

    // Mark as used
    await db.update(passwordResetTokens)
        .set({ used: 1 })
        .where(eq(passwordResetTokens.id, resetToken.id));

    // Update password
    const newHash = await hashPassword(password);
    await db.update(users)
        .set({ passwordHash: newHash, updatedAt: now })
        .where(eq(users.id, resetToken.userId));

    // N10: Destroy all existing sessions after password reset
    const sessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);
    await sessionService.destroyAllUserSessions(resetToken.userId);

    // Audit log
    const audit = new AuditService(c.env.DB);
    await audit.log({
        userId: resetToken.userId,
        action: 'password_change',
        metadata: { method: 'reset_email' },
    });

    // Webhook: password.changed — N1: use real tenant, not 'default'
    try {
        const { WebhookService } = await import('../services/webhook');
        const webhookSvc = new WebhookService(db, c.env.ENCRYPTION_KEY);
        // Look up user to get real tenantId
        const resetUser = await db.select().from(users).where(eq(users.id, resetToken.userId)).limit(1);
        const tenantId = resetUser[0]?.tenantId || 'default';
        await webhookSvc.trigger(tenantId, 'password.changed', { userId: resetToken.userId, method: 'reset_email' });
    } catch { /* webhook failure should not block reset */ }

    return c.redirect('/login/reset?success=1');
});

/**
 * GET /login/mfa - MFA verification page
 */
login.get('/mfa', async (c) => {
    const token = c.req.query('token');
    const error = c.req.query('error');

    if (!token) {
        return c.redirect('/login');
    }

    let loginContext: LoginContext | null = null;
    const mfaData = await c.env.SESSIONS.get(`mfa:${token}`);
    if (mfaData) {
        try {
            const pending = JSON.parse(mfaData) as { next?: string };
            loginContext = describeLoginContext(pending.next || '/', true);
        } catch {
            loginContext = null;
        }
    }

    return c.html(`
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Two-Factor Authentication - W-ID</title>
    ${themeScript}
    <style>${loginStyles}
        .code-input {
            text-align: center;
            font-size: 1.5rem;
            letter-spacing: 0.5rem;
            font-family: monospace;
        }
    </style>
</head>
<body>
    <div class="container">
        <div class="card">
            <div class="logo">Obscura<span>ID</span></div>
            <p class="subtitle">${loginContext?.isReauth ? 'Complete security verification' : 'Enter your 2FA code'}</p>

            ${error ? `<div class="alert alert-error">${escapeHtml(decodeURIComponent(error))}</div>` : ''}
            ${renderMfaContextPanel(loginContext)}

            <form method="POST" action="/login/mfa">
                <input type="hidden" name="token" value="${escapeHtml(token)}">
                <div class="form-group">
                    <label class="form-label">Authentication Code</label>
                    <input type="text" name="code" class="form-input code-input" placeholder="000000 or backup code" maxlength="32" autocomplete="one-time-code" inputmode="text" required autofocus>
                </div>
                <button type="submit" class="btn btn-primary">Verify</button>
            </form>

            <div class="toggle-form">
                <a href="/login" class="link">← Use different method</a>
            </div>
        </div>
    </div>
</body>
</html>
    `);
});

/**
 * POST /login/mfa - Verify MFA code
 */
login.post('/mfa', async (c) => {
    const body = await c.req.parseBody();
    const token = body.token as string;
    const code = body.code as string;

    // Get pending MFA session
    const mfaData = await c.env.SESSIONS.get(`mfa:${token}`);
    if (!mfaData) {
        return c.redirect('/login?error=Session%20expired');
    }

    const { userId, next } = JSON.parse(mfaData);
    const db = createDb(c.env.DB);

    // Get user and verify TOTP
    const userRows = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (userRows.length === 0 || !userRows[0].totpSecret) {
        return c.redirect('/login?error=Invalid%20session');
    }

    const user = userRows[0];

    const normalizedCode = (code || '').replace(/\s/g, '').toUpperCase();
    const now = Math.floor(Date.now() / 1000);
    let backupCodes: string[] | null = null;

    // Verify TOTP code against user's encrypted secret first.
    // If the code is not a 6-digit TOTP, fall back to backup codes.
    if (/^\d{6}$/.test(normalizedCode)) {
        const totpSecret = await decrypt(user.totpSecret!, c.env.ENCRYPTION_KEY);
        const isValidTotp = await verifyTotp(totpSecret, normalizedCode);
        if (!isValidTotp) {
            return c.redirect(`/login/mfa?token=${token}&error=${encodeURIComponent('Invalid or expired code')}`);
        }
    } else if (user.mfaBackupCodes) {
        try {
            backupCodes = JSON.parse(user.mfaBackupCodes) as string[];
        } catch {
            return c.redirect(`/login/mfa?token=${token}&error=${encodeURIComponent('Invalid or expired code')}`);
        }

        const codeIndex = await verifyBackupCode(normalizedCode, backupCodes);
        if (codeIndex === -1) {
            return c.redirect(`/login/mfa?token=${token}&error=${encodeURIComponent('Invalid or expired code')}`);
        }

        backupCodes.splice(codeIndex, 1);
        await db.update(users)
            .set({
                mfaBackupCodes: JSON.stringify(backupCodes),
                updatedAt: now,
            })
            .where(eq(users.id, user.id));
    } else {
        return c.redirect(`/login/mfa?token=${token}&error=${encodeURIComponent('Invalid code format')}`);
    }

    // Delete MFA session
    await c.env.SESSIONS.delete(`mfa:${token}`);

    // Log audit
    const audit = new AuditService(c.env.DB);
    await audit.log({
        userId: user.id,
        action: 'login',
        ipAddress: c.req.header('CF-Connecting-IP') ?? undefined,
        userAgent: c.req.header('User-Agent') ?? undefined,
        metadata: { method: 'password', mfa: true },
    });

    // Create session
    const sessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);
    const { sessionId, token: sessionToken } = await sessionService.createSession(
        { id: user.id, tenantId: user.tenantId, email: user.email, emailVerified: !!user.emailVerified, displayName: user.displayName, avatarUrl: user.avatarUrl, username: user.username, uid: user.uid || `user-${user.id.slice(0, 8)}`, role: (user.role || 'user') as 'user', tier: (user.tier || 'free') as 'free', createdAt: user.createdAt, updatedAt: user.updatedAt },
        c.req.header('User-Agent'),
        c.req.header('CF-Connecting-IP')
    );

    setCookie(c, 'session_id', sessionId, { httpOnly: true, secure: true, sameSite: 'Lax', path: '/', maxAge: 7 * 24 * 60 * 60 });
    setCookie(c, 'token', sessionToken, { httpOnly: true, secure: true, sameSite: 'Lax', path: '/', maxAge: 24 * 60 * 60 });

    return c.redirect(sanitizeRedirectUrl(next, c.env.BASE_URL));
});

/**
 * GET /login/magic - Magic Link request page
 */
login.get('/magic', async (c) => {
    const next = c.req.query('next') || '/';
    const sent = c.req.query('sent');
    const error = c.req.query('error');

    return c.html(`
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Magic Link Login - W-ID</title>
    <link rel="icon" type="image/png" href="data:image/png;base64,${faviconBase64}">
    ${themeScript}
    <style>${loginStyles}</style>
</head>
<body>
    <div class="container">
        <div class="card">
            <div class="logo">Obscura<span>ID</span></div>
            <p class="subtitle">✉️ Sign in with Magic Link</p>

            ${sent ? `
            <div class="alert alert-success">
                ✓ Magic link sent! Check your inbox.
            </div>
            ` : ''}

            ${error === 'not_configured' ? `
            <div class="alert alert-error">
                Email is not configured. Please use password login.
            </div>
            ` : ''}

            ${!sent ? `
            <form method="POST" action="/login/magic">
                <input type="hidden" name="next" value="${next}">
                <div class="form-group">
                    <label class="form-label">Email</label>
                    <input type="email" name="email" class="form-input" placeholder="you@example.com" required autofocus>
                </div>
                <button type="submit" class="btn btn-primary">Send Magic Link</button>
            </form>
            ` : `
            <p style="color:#94a3b8;text-align:center;margin-top:1rem;">
                Didn't receive the email? <a href="/login/magic?next=${encodeURIComponent(next)}" class="link">Try again</a>
            </p>
            `}

            <div class="footer">
                <a href="/login?next=${encodeURIComponent(next)}" class="link">← Back to password login</a>
            </div>
        </div>
    </div>
</body>
</html>
    `);
});

/**
 * POST /login/magic - Send Magic Link email
 */
login.post('/magic', async (c) => {
    const body = await c.req.parseBody();
    const email = (body.email as string)?.toLowerCase().trim();
    const next = (body.next as string) || '/';

    if (!email || !email.includes('@')) {
        return c.redirect(`/login/magic?next=${encodeURIComponent(next)}&error=invalid`);
    }

    const db = createDb(c.env.DB);
    const tenant = getTenant(c);

    // Check if email provider is configured
    const providerRows = await db.select().from(emailProviders)
        .where(and(eq(emailProviders.tenantId, tenant.id), eq(emailProviders.enabled, 1)))
        .limit(1);

    if (providerRows.length === 0) {
        return c.redirect(`/login/magic?next=${encodeURIComponent(next)}&error=not_configured`);
    }

    // Generate magic link token
    const token = generateId(64);
    const tokenHash = await hashSecret(token);
    const now = Math.floor(Date.now() / 1000);

    await db.insert(magicLinks).values({
        id: generateId(),
        tenantId: tenant.id,
        email,
        token: tokenHash,
        redirectTo: next,
        expiresAt: now + 15 * 60, // 15 minutes
        createdAt: now,
    });

    // Build magic link URL
    const magicLinkUrl = `${c.env.BASE_URL}/magic/verify?token=${token}`;

    // Send email
    const emailService = new EmailService(db, c.env.ENCRYPTION_KEY || c.env.JWT_SECRET, c.env.EMAIL);
    await emailService.sendMagicLink(tenant.id, email, magicLinkUrl, tenant.name);

    return c.redirect(`/login/magic?next=${encodeURIComponent(next)}&sent=1`);
});

export { login };
