import { Hono } from 'hono';
import type { Env } from '../types';
import { generateState } from '../services/crypto';
import { getProvider } from '../providers';
import { publicStyles, themeScript, themeToggle, faviconBase64, escapeHtml } from './admin/shared';

const register = new Hono<{ Bindings: Env }>();

const registerStyles = `
  ${publicStyles}
  body {
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .card {
    border-radius: 12px;
    padding: 2.5rem;
    width: 400px;
    max-width: 100%;
  }
  .logo { font-size: 2.5rem; text-align: center; margin-bottom: 0.5rem; }
  h1 { text-align: center; margin-bottom: 0.5rem; font-size: 1.5rem; }
  .subtitle { text-align: center; color: var(--text-secondary); margin-bottom: 2rem; font-size: 0.95rem; }
  .github-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.75rem;
    width: 100%;
    padding: 0.875rem 1.25rem;
    background: var(--bg-tertiary);
    border: 1px solid var(--border-color);
    border-radius: 8px;
    color: var(--text-primary);
    text-decoration: none;
    font-weight: 500;
    font-size: 1rem;
    cursor: pointer;
    transition: all 0.2s;
  }
  .github-btn:hover { opacity: 0.9; }
  .github-btn svg { width: 24px; height: 24px; }
  .divider {
    display: flex;
    align-items: center;
    margin: 1.5rem 0;
    color: var(--text-secondary);
    font-size: 0.875rem;
  }
  .divider::before, .divider::after {
    content: '';
    flex: 1;
    height: 1px;
    background: var(--border-color);
  }
  .divider span { padding: 0 1rem; }
  .features {
    display: grid;
    gap: 0.75rem;
  }
  .feature {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.75rem;
    background: var(--bg-tertiary);
    border-radius: 8px;
    font-size: 0.875rem;
    color: var(--text-secondary);
  }
  .feature-icon { font-size: 1.25rem; }
  .login-link {
    text-align: center;
    margin-top: 1.5rem;
    font-size: 0.875rem;
    color: var(--text-secondary);
  }
  .login-link a { color: var(--accent-color); text-decoration: none; }
  .login-link a:hover { text-decoration: underline; }
  .success-icon { font-size: 4rem; margin-bottom: 1rem; text-align: center; }
  .steps { text-align: left; margin-bottom: 2rem; }
  .step {
    display: flex;
    align-items: flex-start;
    gap: 1rem;
    padding: 1rem;
    background: var(--bg-tertiary);
    border-radius: 8px;
    margin-bottom: 0.75rem;
  }
  .step-num {
    background: var(--accent-color);
    color: white;
    width: 28px;
    height: 28px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    font-weight: 600;
    font-size: 0.875rem;
    flex-shrink: 0;
  }
  .step-content h3 { font-size: 0.95rem; margin-bottom: 0.25rem; color: var(--text-primary); }
  .step-content p { font-size: 0.85rem; color: var(--text-secondary); }
  .btn-cta {
    display: inline-block;
    padding: 0.875rem 2rem;
    background: var(--accent-color);
    color: #fff;
    text-decoration: none;
    border-radius: 8px;
    font-weight: 600;
    transition: all 0.2s;
  }
  .btn-cta:hover { background: var(--accent-hover); }
  .error-title { color: var(--danger-color); margin-bottom: 1rem; }
`;

/**
 * GET /register
 * Developer registration page
 */
register.get('/', (c) => {
  return c.html(`
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Create Account - W-ID</title>
  <link rel="icon" type="image/png" href="data:image/png;base64,${faviconBase64}">
  ${themeScript}
  <style>${registerStyles}</style>
</head>
<body>
  ${themeToggle}
  <div class="card">
    <div class="logo">🚀</div>
    <h1>Create Your Account</h1>
    <p class="subtitle">Start building with W-ID today</p>
    
    <a href="/register/github" class="github-btn">
      <svg viewBox="0 0 24 24" fill="currentColor">
        <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0024 12c0-6.63-5.37-12-12-12z"/>
      </svg>
      Continue with GitHub
    </a>
    
    <a href="/auth/orcid/login?redirect=/register/onboarding" class="github-btn" style="margin-bottom:0.75rem;">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="#A6CE39">
        <path d="M12 0C5.372 0 0 5.372 0 12s5.372 12 12 12 12-5.372 12-12S18.628 0 12 0zM7.369 4.378c.525 0 .947.431.947.947s-.422.947-.947.947a.95.95 0 0 1-.947-.947c0-.525.422-.947.947-.947zm-.722 3.038h1.444v10.041H6.647V7.416zm3.562 0h3.9c3.712 0 5.344 2.653 5.344 5.025 0 2.578-2.016 5.025-5.325 5.025h-3.919V7.416zm1.444 1.303v7.444h2.297c3.272 0 4.022-2.484 4.022-3.722 0-1.772-1.116-3.722-3.916-3.722h-2.403z"/>
      </svg>
      Continue with ORCID
    </a>
    
    <div class="divider"><span>or</span></div>
    
    <a href="/login?mode=register" class="github-btn" style="border-color: var(--accent-color);">
      ✉️ Sign up with Email
    </a>
    
    <div class="divider"><span>What you'll get</span></div>
    
    <div class="features">
      <div class="feature">
        <span class="feature-icon">🔐</span>
        Multi-provider OAuth (GitHub, ORCID)
      </div>
      <div class="feature">
        <span class="feature-icon">✨</span>
        Magic Link & Passwordless Auth
      </div>
      <div class="feature">
        <span class="feature-icon">📦</span>
        JavaScript SDK for easy integration
      </div>
      <div class="feature">
        <span class="feature-icon">🌐</span>
        Global edge deployment (Cloudflare)
      </div>
    </div>
    
    <p class="login-link">
      Already have an account? <a href="/login">Sign in</a>
    </p>
  </div>
</body>
</html>
  `);
});

/**
 * GET /register/github
 * Start GitHub OAuth for registration
 */
register.get('/github', async (c) => {
  const state = generateState();

  // Store state in KV (same pattern as auth.ts for strong CSRF protection)
  await c.env.SESSIONS.put(`oauth_state:${state}`, JSON.stringify({
    redirectAfter: '/onboarding',
  }), { expirationTtl: 600 });

  const provider = getProvider('github');
  if (!provider) {
    return c.html(errorPage('GitHub provider not available'));
  }

  const config = {
    clientId: c.env.GITHUB_CLIENT_ID,
    clientSecret: c.env.GITHUB_CLIENT_SECRET,
    redirectUri: `${c.env.BASE_URL}/auth/github/callback`,
    scopes: ['user:email'],
  };
  const authUrl = provider.getAuthorizationUrl(config, state);

  return c.redirect(authUrl);
});

// Note: OAuth callback is handled by /auth/github/callback via domain mode detection

/**
 * GET /onboarding
 * Post-registration onboarding page
 */
register.get('/onboarding', (c) => {
  return c.html(`
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Welcome - W-ID</title>
  <link rel="icon" type="image/png" href="data:image/png;base64,${faviconBase64}">
  ${themeScript}
  <style>${registerStyles}</style>
</head>
<body>
  ${themeToggle}
  <div class="card" style="width:500px;text-align:center;">
    <div class="success-icon">🎉</div>
    <h1>Welcome to W-ID!</h1>
    <p class="subtitle">Your account has been created successfully</p>
    
    <div class="steps">
      <a href="/admin/settings" style="text-decoration:none; color:inherit;">
        <div class="step" style="cursor:pointer; transition:transform 0.2s; border:1px solid transparent; border-radius:8px;" onmouseover="this.style.borderColor='var(--border-color)'; this.style.transform='translateY(-2px)'" onmouseout="this.style.borderColor='transparent'; this.style.transform='none'">
          <span class="step-num">1</span>
          <div class="step-content">
            <h3>Configure OAuth Provider</h3>
            <p>Configure your OAuth provider settings</p>
          </div>
        </div>
      </a>
      <a href="/admin/clients/new" style="text-decoration:none; color:inherit;">
        <div class="step" style="cursor:pointer; transition:transform 0.2s; border:1px solid transparent; border-radius:8px;" onmouseover="this.style.borderColor='var(--border-color)'; this.style.transform='translateY(-2px)'" onmouseout="this.style.borderColor='transparent'; this.style.transform='none'">
          <span class="step-num">2</span>
          <div class="step-content">
            <h3>Create OAuth Client</h3>
            <p>Register your first app to use W-ID</p>
          </div>
        </div>
      </a>
      <a href="/docs/sdk" style="text-decoration:none; color:inherit;">
        <div class="step" style="cursor:pointer; transition:transform 0.2s; border:1px solid transparent; border-radius:8px;" onmouseover="this.style.borderColor='var(--border-color)'; this.style.transform='translateY(-2px)'" onmouseout="this.style.borderColor='transparent'; this.style.transform='none'">
          <span class="step-num">3</span>
          <div class="step-content">
            <h3>Integrate SDK</h3>
            <p>Add <code>&lt;script src="/sdk/w-id.js"&gt;</code> and start authenticating</p>
          </div>
        </div>
      </a>
    </div>
    
    <a href="/admin" class="btn-cta" style="margin-top:1rem;">Go to Dashboard →</a>
  </div>
</body>
</html>
  `);
});

function errorPage(message: string): string {
  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Error - W-ID</title>
  <link rel="icon" type="image/png" href="data:image/png;base64,${faviconBase64}">
  ${themeScript}
  <style>${registerStyles}</style>
</head>
<body>
  ${themeToggle}
  <div class="card" style="text-align:center;">
    <h1 class="error-title">⚠️ Error</h1>
    <p>${escapeHtml(message)}</p>
    <p style="margin-top: 1rem;"><a href="/register" class="link">Try again</a></p>
  </div>
</body>
</html>
  `;
}

export { register };
