/**
 * Security utility functions
 */

/**
 * Sanitize a redirect URL to prevent open redirect attacks.
 * Allows relative paths (starting with /) and same-origin absolute URLs.
 * When baseUrl is provided, absolute URLs matching that origin are converted to relative paths.
 * Returns '/' if the URL is invalid or potentially dangerous.
 */
export function sanitizeRedirectUrl(url: string | undefined | null, baseUrl?: string): string {
    if (!url || typeof url !== 'string') return '/';

    const trimmed = url.trim();

    // Block empty or whitespace-only
    if (!trimmed) return '/';

    // If it looks like an absolute URL with a scheme, check if it's same-origin
    if (/^[a-zA-Z][a-zA-Z0-9+\-.]*:/.test(trimmed)) {
        // Only allow http/https, and only if baseUrl is provided for origin check
        if (baseUrl && /^https?:\/\//i.test(trimmed)) {
            try {
                const redirectParsed = new URL(trimmed);
                const baseParsed = new URL(baseUrl);
                // Same origin: extract relative path
                if (redirectParsed.origin === baseParsed.origin) {
                    return redirectParsed.pathname + redirectParsed.search + redirectParsed.hash || '/';
                }
            } catch {
                // Invalid URL, fall through to block
            }
        }
        // Block all other schemes (javascript:, data:, etc.) and cross-origin URLs
        return '/';
    }

    // Block protocol-relative URLs (//evil.com)
    if (trimmed.startsWith('//')) return '/';

    // Block backslash-based redirects (IE compat: \\ → //)
    if (trimmed.includes('\\')) return '/';

    // Must start with /
    if (!trimmed.startsWith('/')) return '/';

    // Block //@host patterns after normalization
    try {
        const parsed = new URL(trimmed, 'https://self.invalid');
        if (parsed.hostname !== 'self.invalid') return '/';
    } catch {
        return '/';
    }

    return trimmed;
}

/**
 * Timing-safe string comparison using constant-time algorithm.
 * Prevents timing attacks when comparing secrets, hashes, or tokens.
 */
export async function timingSafeEqual(a: string, b: string): Promise<boolean> {
    const encoder = new TextEncoder();
    const aBuf = encoder.encode(a);
    const bBuf = encoder.encode(b);

    if (aBuf.byteLength !== bBuf.byteLength) return false;

    // Use Web Crypto API for constant-time comparison via HMAC
    const key = await crypto.subtle.importKey(
        'raw',
        crypto.getRandomValues(new Uint8Array(32)),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign']
    );

    const [macA, macB] = await Promise.all([
        crypto.subtle.sign('HMAC', key, aBuf),
        crypto.subtle.sign('HMAC', key, bBuf),
    ]);

    // Compare HMAC outputs — same input → same MAC, timing-safe
    const viewA = new Uint8Array(macA);
    const viewB = new Uint8Array(macB);

    let result = 0;
    for (let i = 0; i < viewA.length; i++) {
        result |= viewA[i] ^ viewB[i];
    }

    return result === 0;
}
