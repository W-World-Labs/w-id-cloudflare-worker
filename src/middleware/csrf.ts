/**
 * N4: CSRF Protection Middleware for Admin Routes
 *
 * Uses session-bound HMAC tokens (no KV round-trip):
 * - GET: generates token, sets on c.set('csrfToken')
 * - POST: validates _csrf hidden field against session HMAC
 *
 * Token = HMAC-SHA256(sessionId, JWT_SECRET) — deterministic per session,
 * so no storage needed. Changes when session rotates.
 */

/**
 * Generate a CSRF token from session ID using HMAC-SHA256
 */
export async function generateCsrfToken(sessionId: string, secret: string): Promise<string> {
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
        'raw',
        encoder.encode(secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign']
    );
    const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(`csrf:${sessionId}`));
    // Convert to hex string
    return Array.from(new Uint8Array(signature))
        .map(b => b.toString(16).padStart(2, '0'))
        .join('');
}

/**
 * Verify a CSRF token
 */
export async function verifyCsrfToken(sessionId: string, secret: string, token: string): Promise<boolean> {
    const expected = await generateCsrfToken(sessionId, secret);
    // Constant-time comparison
    if (token.length !== expected.length) return false;
    let mismatch = 0;
    for (let i = 0; i < token.length; i++) {
        mismatch |= token.charCodeAt(i) ^ expected.charCodeAt(i);
    }
    return mismatch === 0;
}

/**
 * Returns a hidden input field string for use in admin HTML forms
 */
export function csrfHiddenInput(token: string): string {
    return `<input type="hidden" name="_csrf" value="${token}">`;
}
