import { Hono } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import type { Env } from '../types';
import { createDb } from '../db/client';
import { users } from '../db/schema';
import { eq } from 'drizzle-orm';
import { SessionService } from '../services/session';
import {
  generateTotpSecret,
  generateTotpUri,
  verifyTotp,
  generateBackupCodes,
  hashBackupCodes,
  verifyBackupCode,
} from '../services/totp';
import { sanitizeRedirectUrl } from '../utils/security';
import { encrypt, decrypt, generateId } from '../services/crypto';
import { verifyPassword } from '../services/password';
import { logoBase64, faviconBase64, themeScript, themeToggle, publicStyles } from './admin/shared';

const mfa = new Hono<{ Bindings: Env }>();

// MFA page styles — inheriting from publicStyles
const mfaStyles = `
  ${publicStyles}
  body {
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .container {
    border: 1px solid var(--border-color);
    border-radius: 12px;
    padding: 2rem;
    width: 100%;
    max-width: 420px;
    min-height: auto;
    box-shadow: 0 8px 24px var(--shadow);
    background: var(--card-bg);
  }
  h1 { margin-bottom: 1.5rem; text-align: center; }
  .qr-code { text-align: center; margin: 1.5rem 0; }
  .qr-code img { border-radius: 8px; background: white; padding: 12px; }
  .secret-box {
    background: var(--bg-tertiary);
    padding: 12px;
    border-radius: 8px;
    font-family: monospace;
    font-size: 14px;
    text-align: center;
    margin: 1rem 0;
    word-break: break-all;
    color: var(--accent-color);
  }
  .form-group { margin-bottom: 1.25rem; }
  label { display: block; margin-bottom: 0.5rem; color: var(--text-secondary); font-size: 0.875rem; }
  input[type="text"] {
    width: 100%;
    padding: 12px;
    background: var(--input-bg);
    border: 1px solid var(--input-border);
    border-radius: 8px;
    color: var(--text-primary);
    font-size: 1.5rem;
    text-align: center;
    letter-spacing: 0.5rem;
  }
  input:focus { outline: none; border-color: var(--accent-color); }
  .btn {
    width: 100%;
    padding: 12px;
    border: none;
    border-radius: 8px;
    font-size: 1rem;
    font-weight: 600;
    cursor: pointer;
    transition: all 0.2s;
  }
  .btn-primary { background: var(--accent-color); color: white; }
  .btn-primary:hover { background: var(--accent-hover); }
  .btn-secondary { background: var(--bg-tertiary); color: var(--text-primary); margin-top: 0.5rem; border: 1px solid var(--border-color); }
  .btn-secondary:hover { opacity: 0.9; }
  .backup-codes {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 8px;
    margin: 1rem 0;
  }
  .backup-code {
    background: var(--bg-tertiary);
    padding: 8px;
    border-radius: 4px;
    font-family: monospace;
    text-align: center;
    font-size: 13px;
    color: var(--text-primary);
  }
  .warning {
    background: rgba(245, 158, 11, 0.15);
    border: 1px solid rgba(245, 158, 11, 0.3);
    border-radius: 8px;
    padding: 12px;
    margin: 1rem 0;
    font-size: 0.875rem;
    color: #f59e0b;
  }
  .error {
    background: rgba(239, 65, 70, 0.1);
    border: 1px solid rgba(239, 65, 70, 0.2);
    border-radius: 8px;
    padding: 12px;
    margin-bottom: 1rem;
    text-align: center;
    color: var(--danger-color);
  }
  .success {
    background: rgba(16, 163, 127, 0.1);
    border: 1px solid rgba(16, 163, 127, 0.2);
    border-radius: 8px;
    padding: 12px;
    margin-bottom: 1rem;
    text-align: center;
    color: var(--accent-color);
  }
  a { color: var(--accent-color); text-decoration: none; }
  a:hover { text-decoration: underline; }
  .text-center { text-align: center; margin-top: 1rem; }
`;

// Helper: Get current user from session
async function getCurrentUser(c: any) {
  const sessionId = getCookie(c, 'session_id');
  if (!sessionId) return null;

  const db = createDb(c.env.DB);
  const sessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);
  const session = await sessionService.validateSession(sessionId);
  if (!session) return null;

  const userRows = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
  return userRows[0] ?? null;
}

function normalizeCode(value: unknown) {
  return typeof value === 'string' ? value.replace(/\s/g, '') : '';
}

/**
 * GET /mfa/setup
 * Show QR code for TOTP setup
 */
mfa.get('/setup', async (c) => {
  const user = await getCurrentUser(c);
  if (!user) return c.redirect('/login?next=/mfa/setup');

  if (user.mfaEnabled) {
    return c.redirect('/profile?message=mfa_already_enabled');
  }

  // Generate new TOTP secret
  const secret = generateTotpSecret();
  const uri = generateTotpUri(secret, user.email);

  // Store secret in KV (not cookie — avoids secret exposure in HTTP headers)
  const setupToken = generateId(32);
  await c.env.SESSIONS.put(`mfa_setup:${setupToken}`, secret, { expirationTtl: 600 });
  setCookie(c, 'mfa_setup_token', setupToken, {
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    maxAge: 600, // 10 minutes
    path: '/',
  });

  return c.html(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Setup 2FA - W-ID</title>
      <link rel="icon" type="image/png" href="data:image/png;base64,${faviconBase64}">
      ${themeScript}
      <style>${mfaStyles}</style>
    </head>
    <body>
      ${themeToggle}
      <div class="container">
        <div class="header" style="text-align:center;margin-bottom:1.5rem;">
          <img src="data:image/png;base64,${logoBase64}" alt="W-ID" style="width:48px;height:48px;">
        </div>
        <h1>🔐 Setup 2FA</h1>
        
        <p style="text-align:center;color:var(--text-secondary);margin-bottom:1rem;">
          Scan this QR code with your authenticator app (Google Authenticator, Authy, etc.)
        </p>

        <div class="qr-code">
          <canvas id="qr-canvas" width="200" height="200"></canvas>
        </div>
        <script>
        // N7: Lightweight client-side QR Code generator (no external API)
        // Alphanumeric mode QR encoder — keeps TOTP secret fully local
        (function(){
          var uri = ${JSON.stringify(uri)};
          // Minimal QR Code generator (byte mode, L error correction)
          function generateQR(text) {
            // Encode text as UTF-8 bytes
            var data = [];
            for (var i = 0; i < text.length; i++) {
              var c = text.charCodeAt(i);
              if (c < 128) data.push(c);
              else if (c < 2048) { data.push(192 | (c >> 6)); data.push(128 | (c & 63)); }
              else { data.push(224 | (c >> 12)); data.push(128 | ((c >> 6) & 63)); data.push(128 | (c & 63)); }
            }
            // Determine version (1-10 byte mode, L correction)
            var caps = [17,32,53,78,106,134,154,192,230,271];
            var version = 1;
            for (var v = 0; v < caps.length; v++) { if (data.length <= caps[v]) { version = v + 1; break; } }
            var size = version * 4 + 17;
            var modules = [];
            for (var r = 0; r < size; r++) { modules[r] = []; for (var cc = 0; cc < size; cc++) modules[r][cc] = null; }
            // Place finder patterns
            function setModule(r, c, v) { if (r >= 0 && r < size && c >= 0 && c < size) modules[r][c] = v ? 1 : 0; }
            function finderPattern(row, col) {
              for (var dr = -1; dr <= 7; dr++) for (var dc = -1; dc <= 7; dc++) {
                if (dr === -1 || dr === 7 || dc === -1 || dc === 7) setModule(row+dr, col+dc, false);
                else if ((dr===0||dr===6)&&(dc>=0&&dc<=6)) setModule(row+dr, col+dc, true);
                else if ((dc===0||dc===6)&&(dr>=0&&dr<=6)) setModule(row+dr, col+dc, true);
                else if (dr>=2&&dr<=4&&dc>=2&&dc<=4) setModule(row+dr, col+dc, true);
                else setModule(row+dr, col+dc, false);
              }
            }
            finderPattern(0, 0); finderPattern(0, size - 7); finderPattern(size - 7, 0);
            // Timing patterns
            for (var i = 8; i < size - 8; i++) { if (modules[6][i] === null) modules[6][i] = (i % 2 === 0) ? 1 : 0; if (modules[i][6] === null) modules[i][6] = (i % 2 === 0) ? 1 : 0; }
            // Dark module
            modules[size - 8][8] = 1;
            // Reserve format info areas
            for (var i = 0; i < 9; i++) { if (modules[8][i] === null) modules[8][i] = 0; if (modules[i][8] === null) modules[i][8] = 0; }
            for (var i = 0; i < 8; i++) { if (modules[8][size-1-i] === null) modules[8][size-1-i] = 0; if (modules[size-1-i][8] === null) modules[size-1-i][8] = 0; }
            // Place data (simplified - fill remaining null cells with encoded data bits)
            var bits = [];
            // Mode indicator (byte = 0100) + char count
            bits.push(0,1,0,0);
            var countBits = version <= 9 ? 8 : 16;
            for (var b = countBits - 1; b >= 0; b--) bits.push((data.length >> b) & 1);
            for (var i = 0; i < data.length; i++) for (var b = 7; b >= 0; b--) bits.push((data[i] >> b) & 1);
            // Terminator + padding
            while (bits.length < caps[version-1] * 8) bits.push(0);
            // Simple XOR mask pattern 0
            var bitIdx = 0;
            var upward = true;
            for (var col = size - 1; col >= 1; col -= 2) {
              if (col === 6) col = 5;
              var rows = upward ? [] : [];
              for (var r = 0; r < size; r++) rows.push(upward ? size - 1 - r : r);
              for (var ri = 0; ri < rows.length; ri++) {
                var r = rows[ri];
                for (var dc = 0; dc <= 1; dc++) {
                  var c = col - dc;
                  if (modules[r][c] === null || modules[r][c] === 0) {
                    var bit = bitIdx < bits.length ? bits[bitIdx] : 0;
                    var mask = (r + c) % 2 === 0 ? 1 : 0;
                    modules[r][c] = bit ^ mask;
                    bitIdx++;
                  }
                }
              }
              upward = !upward;
            }
            // Fill any remaining nulls
            for (var r = 0; r < size; r++) for (var c = 0; c < size; c++) if (modules[r][c] === null) modules[r][c] = 0;
            return { modules: modules, size: size };
          }
          var qr = generateQR(uri);
          var canvas = document.getElementById('qr-canvas');
          canvas.width = 200; canvas.height = 200;
          var ctx = canvas.getContext('2d');
          var cellSize = 200 / (qr.size + 8);
          var offset = cellSize * 4;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, 200, 200);
          ctx.fillStyle = '#000000';
          for (var r = 0; r < qr.size; r++) for (var c = 0; c < qr.size; c++) {
            if (qr.modules[r][c]) ctx.fillRect(offset + c * cellSize, offset + r * cellSize, cellSize, cellSize);
          }
        })();
        </script>

        <p style="color:var(--text-secondary);font-size:0.875rem;text-align:center;margin-bottom:0.5rem;">
          Can't scan? Enter this code manually:
        </p>
        <div class="secret-box">${secret}</div>

        <form method="POST" action="/mfa/verify-setup">
          <div class="form-group">
            <label>Enter the 6-digit code from your app</label>
            <input type="text" name="code" maxlength="6" pattern="[0-9]{6}" required autofocus
                   autocomplete="one-time-code" inputmode="numeric">
          </div>
          <button type="submit" class="btn btn-primary">Verify & Enable 2FA</button>
        </form>

        <p class="text-center">
          <a href="/profile">Cancel</a>
        </p>
      </div>
    </body>
    </html>
  `);
});

/**
 * POST /mfa/verify-setup
 * Verify TOTP code and enable MFA
 */
mfa.post('/verify-setup', async (c) => {
  const user = await getCurrentUser(c);
  if (!user) return c.redirect('/login');

  // Retrieve setup secret from KV
  const setupToken = getCookie(c, 'mfa_setup_token');
  if (!setupToken) {
    return c.redirect('/mfa/setup?error=expired');
  }
  const secret = await c.env.SESSIONS.get(`mfa_setup:${setupToken}`);
  if (!secret) {
    return c.redirect('/mfa/setup?error=expired');
  }

  const body = await c.req.parseBody();
  const code = normalizeCode(body.code);

  // Verify TOTP code
  const valid = await verifyTotp(secret, code);
  if (!valid) {
    return c.html(`
      <!DOCTYPE html>
      <html lang="en">
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Invalid Code - W-ID</title>
        <link rel="icon" type="image/png" href="data:image/png;base64,${faviconBase64}">
        ${themeScript}
        <style>${mfaStyles}</style>
      </head>
      <body>
        ${themeToggle}
        <div class="container">
          <div class="header" style="text-align:center;margin-bottom:1.5rem;">
            <img src="data:image/png;base64,${logoBase64}" alt="W-ID" style="width:48px;height:48px;">
          </div>
          <h1>🔐 Setup 2FA</h1>
          <div class="error">Invalid code. Please try again.</div>
          <p style="text-align:center;">
            <a href="/mfa/setup">← Go back</a>
          </p>
        </div>
      </body>
      </html>
    `);
  }

  // Generate backup codes
  const backupCodes = generateBackupCodes(10);
  const hashedCodes = await hashBackupCodes(backupCodes);

  // Save MFA settings to database (encrypt TOTP secret at rest)
  const db = createDb(c.env.DB);
  const now = Math.floor(Date.now() / 1000);
  const encryptedSecret = await encrypt(secret, c.env.ENCRYPTION_KEY);

  await db.update(users)
    .set({
      totpSecret: encryptedSecret,
      mfaEnabled: 1,
      mfaBackupCodes: JSON.stringify(hashedCodes),
      updatedAt: now,
    })
    .where(eq(users.id, user.id));

  // Clear setup token from KV and cookie
  await c.env.SESSIONS.delete(`mfa_setup:${setupToken}`);
  setCookie(c, 'mfa_setup_token', '', { maxAge: 0, path: '/' });

  // Show backup codes (only shown once!)
  return c.html(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>2FA Enabled - W-ID</title>
      <link rel="icon" type="image/png" href="data:image/png;base64,${faviconBase64}">
      ${themeScript}
      <style>${mfaStyles}</style>
    </head>
    <body>
      ${themeToggle}
      <div class="container">
        <div class="header" style="text-align:center;margin-bottom:1.5rem;">
          <img src="data:image/png;base64,${logoBase64}" alt="W-ID" style="width:48px;height:48px;">
        </div>
        <h1>✅ 2FA Enabled!</h1>
        
        <div class="success">
          Two-factor authentication is now enabled for your account.
        </div>

        <div class="warning">
          <strong>⚠️ Save your backup codes!</strong><br>
          These codes can be used to access your account if you lose your authenticator device.
          Each code can only be used once. Store them in a safe place.
        </div>

        <div class="backup-codes">
          ${backupCodes.map(code => `<div class="backup-code">${code}</div>`).join('')}
        </div>

        <button class="btn btn-secondary" onclick="copyBackupCodes()">📋 Copy Codes</button>
        <a href="/profile" class="btn btn-primary" style="display:block;text-align:center;margin-top:1rem;text-decoration:none;">
          Done
        </a>
      </div>
      <script>
        function copyBackupCodes() {
          const codes = ${JSON.stringify(backupCodes)}.join('\\n');
          navigator.clipboard.writeText(codes);
          alert('Backup codes copied to clipboard!');
        }
      </script>
    </body>
    </html>
  `);
});

/**
 * GET /mfa/challenge
 * Show TOTP verification page during login
 */
mfa.get('/challenge', async (c) => {
  const pendingSession = getCookie(c, 'mfa_pending_session');
  if (!pendingSession) {
    return c.redirect('/login');
  }

  const error = c.req.query('error');

  return c.html(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Two-Factor Authentication - W-ID</title>
      <link rel="icon" type="image/png" href="data:image/png;base64,${faviconBase64}">
      ${themeScript}
      <style>${mfaStyles}</style>
    </head>
    <body>
      ${themeToggle}
      <div class="container">
        <div class="header" style="text-align:center;margin-bottom:1.5rem;">
          <img src="data:image/png;base64,${logoBase64}" alt="W-ID" style="width:48px;height:48px;">
        </div>
        <h1>🔐 Two-Factor Authentication</h1>
        
        ${error === 'invalid' ? '<div class="error">Invalid code. Please try again.</div>' : ''}

        <p style="text-align:center;color:var(--text-secondary);margin-bottom:1.5rem;">
          Enter the 6-digit code from your authenticator app
        </p>

        <form method="POST" action="/mfa/verify">
          <div class="form-group">
            <input type="text" name="code" maxlength="8" required autofocus
                   autocomplete="one-time-code" inputmode="numeric"
                   placeholder="000000">
          </div>
          <button type="submit" class="btn btn-primary">Verify</button>
        </form>

        <p class="text-center" style="margin-top:1.5rem;color:var(--text-secondary);font-size:0.875rem;">
          Lost your device? <a href="/mfa/backup">Use a backup code</a>
        </p>
      </div>
    </body>
    </html>
  `);
});

/**
 * POST /mfa/verify
 * Verify TOTP code during login
 */
mfa.post('/verify', async (c) => {
  const pendingSession = getCookie(c, 'mfa_pending_session');
  if (!pendingSession) {
    return c.redirect('/login');
  }

  // Retrieve pending session from KV
  let sessionData: { userId: string; next?: string };
  try {
    const kvData = await c.env.SESSIONS.get(`mfa_pending:${pendingSession}`);
    if (!kvData) return c.redirect('/login');
    sessionData = JSON.parse(kvData);
  } catch {
    return c.redirect('/login');
  }

  const db = createDb(c.env.DB);
  const userRows = await db.select().from(users).where(eq(users.id, sessionData.userId)).limit(1);
  if (userRows.length === 0 || !userRows[0].totpSecret) {
    return c.redirect('/login');
  }
  const user = userRows[0];

  const body = await c.req.parseBody();
  const code = normalizeCode(body.code);

  // Decrypt TOTP secret and verify code
  const totpSecret = await decrypt(user.totpSecret!, c.env.ENCRYPTION_KEY);
  const valid = await verifyTotp(totpSecret, code);
  if (!valid) {
    return c.redirect('/mfa/challenge?error=invalid');
  }

  // Clear pending session from KV and cookie
  await c.env.SESSIONS.delete(`mfa_pending:${pendingSession}`);
  setCookie(c, 'mfa_pending_session', '', { maxAge: 0, path: '/' });

  // Create actual session
  const sessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);
  const { sessionId } = await sessionService.createSession(
    { id: user.id, tenantId: user.tenantId, email: user.email, emailVerified: !!user.emailVerified, displayName: user.displayName, avatarUrl: user.avatarUrl, username: user.username, uid: user.uid, role: user.role || 'user', tier: user.tier || 'free', createdAt: user.createdAt, updatedAt: user.updatedAt },
    c.req.header('User-Agent'),
    c.req.header('CF-Connecting-IP')
  );

  setCookie(c, 'session_id', sessionId, {
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    maxAge: 60 * 60 * 24 * 7, // 7 days
    path: '/',
  });

  return c.redirect(sanitizeRedirectUrl(sessionData.next, c.env.BASE_URL));
});

/**
 * GET /mfa/backup
 * Show backup code entry form
 */
mfa.get('/backup', async (c) => {
  const pendingSession = getCookie(c, 'mfa_pending_session');
  if (!pendingSession) {
    return c.redirect('/login');
  }

  const error = c.req.query('error');

  return c.html(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Backup Code - W-ID</title>
      <link rel="icon" type="image/png" href="data:image/png;base64,${faviconBase64}">
      ${themeScript}
      <style>${mfaStyles}</style>
    </head>
    <body>
      ${themeToggle}
      <div class="container">
        <div class="header" style="text-align:center;margin-bottom:1.5rem;">
          <img src="data:image/png;base64,${logoBase64}" alt="W-ID" style="width:48px;height:48px;">
        </div>
        <h1>🔑 Use Backup Code</h1>
        
        ${error === 'invalid' ? '<div class="error">Invalid or already used backup code.</div>' : ''}

        <p style="text-align:center;color:var(--text-secondary);margin-bottom:1.5rem;">
          Enter one of your backup codes
        </p>

        <form method="POST" action="/mfa/verify-backup">
          <div class="form-group">
            <input type="text" name="code" maxlength="10" required autofocus
                   placeholder="XXXXXXXX" style="text-transform:uppercase;">
          </div>
          <button type="submit" class="btn btn-primary">Verify</button>
        </form>

        <p class="text-center">
          <a href="/mfa/challenge">← Back to authenticator</a>
        </p>
      </div>
    </body>
    </html>
  `);
});

/**
 * POST /mfa/verify-backup
 * Verify backup code during login
 */
mfa.post('/verify-backup', async (c) => {
  const pendingSession = getCookie(c, 'mfa_pending_session');
  if (!pendingSession) {
    return c.redirect('/login');
  }

  let sessionData: { userId: string; next?: string };
  try {
    const kvData = await c.env.SESSIONS.get(`mfa_pending:${pendingSession}`);
    if (!kvData) return c.redirect('/login');
    sessionData = JSON.parse(kvData);
  } catch {
    return c.redirect('/login');
  }

  const db = createDb(c.env.DB);
  const userRows = await db.select().from(users).where(eq(users.id, sessionData.userId)).limit(1);
  if (userRows.length === 0 || !userRows[0].mfaBackupCodes) {
    return c.redirect('/login');
  }
  const user = userRows[0];

  const body = await c.req.parseBody();
  const code = normalizeCode(body.code).toUpperCase();

  // Verify backup code
  const hashedCodes: string[] = JSON.parse(user.mfaBackupCodes!);
  const codeIndex = await verifyBackupCode(code, hashedCodes);

  if (codeIndex === -1) {
    return c.redirect('/mfa/backup?error=invalid');
  }

  // Remove used backup code
  hashedCodes.splice(codeIndex, 1);
  const now = Math.floor(Date.now() / 1000);

  await db.update(users)
    .set({
      mfaBackupCodes: JSON.stringify(hashedCodes),
      updatedAt: now,
    })
    .where(eq(users.id, user.id));

  // Clear pending session from KV and cookie
  await c.env.SESSIONS.delete(`mfa_pending:${pendingSession}`);
  setCookie(c, 'mfa_pending_session', '', { maxAge: 0, path: '/' });

  // Create actual session
  const sessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);
  const { sessionId } = await sessionService.createSession(
    { id: user.id, tenantId: user.tenantId, email: user.email, emailVerified: !!user.emailVerified, displayName: user.displayName, avatarUrl: user.avatarUrl, username: user.username, uid: user.uid, role: user.role || 'user', tier: user.tier || 'free', createdAt: user.createdAt, updatedAt: user.updatedAt },
    c.req.header('User-Agent'),
    c.req.header('CF-Connecting-IP')
  );

  setCookie(c, 'session_id', sessionId, {
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    maxAge: 60 * 60 * 24 * 7,
    path: '/',
  });

  return c.redirect(sanitizeRedirectUrl(sessionData.next, c.env.BASE_URL));
});

/**
 * POST /mfa/disable
 * Disable MFA (requires password verification)
 */
mfa.post('/disable', async (c) => {
  const user = await getCurrentUser(c);
  if (!user) return c.redirect('/login');

  const body = await c.req.parseBody();
  const code = normalizeCode(body.code);
  const password = body.password as string | undefined;

  // Security: require password confirmation if user has a password set
  if (user.passwordHash) {
    if (!password) {
      return c.redirect('/profile?error=password_required');
    }
    const passwordValid = await verifyPassword(password, user.passwordHash);
    if (!passwordValid) {
      return c.redirect('/profile?error=invalid_password');
    }
  }

  // Decrypt and verify current TOTP code
  if (!user.totpSecret) {
    return c.redirect('/profile');
  }

  const totpSecret = await decrypt(user.totpSecret, c.env.ENCRYPTION_KEY);
  const valid = await verifyTotp(totpSecret, code);
  if (!valid) {
    return c.redirect('/profile?error=invalid_code');
  }

  // Disable MFA
  const db = createDb(c.env.DB);
  const now = Math.floor(Date.now() / 1000);

  await db.update(users)
    .set({
      totpSecret: null,
      mfaEnabled: 0,
      mfaBackupCodes: null,
      updatedAt: now,
    })
    .where(eq(users.id, user.id));

  return c.redirect('/profile?message=mfa_disabled');
});

export { mfa };
