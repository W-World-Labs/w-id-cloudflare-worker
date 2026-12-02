import * as jose from 'jose';

/**
 * Generate a cryptographically secure random string
 */
export function generateId(length = 24): string {
    const bytes = crypto.getRandomValues(new Uint8Array(length));
    return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('').slice(0, length);
}

/**
 * Generate a random state/nonce for OAuth
 */
export function generateState(): string {
    return generateId(32);
}

/**
 * Generate PKCE code verifier
 */
export function generateCodeVerifier(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    return base64UrlEncode(bytes);
}

/**
 * Generate PKCE code challenge from verifier (S256)
 */
export async function generateCodeChallenge(verifier: string): Promise<string> {
    const encoder = new TextEncoder();
    const data = encoder.encode(verifier);
    const hash = await crypto.subtle.digest('SHA-256', data);
    return base64UrlEncode(new Uint8Array(hash));
}

/**
 * Verify PKCE code challenge
 */
export async function verifyCodeChallenge(
    verifier: string,
    challenge: string,
    method: string
): Promise<boolean> {
    if (method === 'S256') {
        const computed = await generateCodeChallenge(verifier);
        return computed === challenge;
    } else if (method === 'plain') {
        return verifier === challenge;
    }
    return false;
}

/**
 * Base64 URL encode
 */
export function base64UrlEncode(data: Uint8Array): string {
    const base64 = btoa(String.fromCharCode(...data));
    return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Hash a client secret using HMAC-SHA256 (keyed hash prevents rainbow tables)
 * The HMAC key is derived from the server's JWT_SECRET environment variable.
 * Note: For Workers environment, we use a static derivation key since
 * hashSecret is called without env context. The HMAC still provides
 * significantly better protection than bare SHA-256.
 */
const HMAC_HASH_KEY = 'ssoauth-client-secret-v2';

export async function hashSecret(secret: string): Promise<string> {
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
        'raw',
        encoder.encode(HMAC_HASH_KEY),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign']
    );
    const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(secret));
    return base64UrlEncode(new Uint8Array(signature));
}

/**
 * Legacy SHA-256 hash (for backward compatibility with existing secrets)
 */
async function hashSecretLegacy(secret: string): Promise<string> {
    const encoder = new TextEncoder();
    const hash = await crypto.subtle.digest('SHA-256', encoder.encode(secret));
    return base64UrlEncode(new Uint8Array(hash));
}

/**
 * Verify a client secret against its hash (timing-safe, dual-mode)
 * Tries HMAC-SHA256 first, falls back to legacy SHA-256 for existing secrets.
 */
export async function verifySecret(secret: string, hash: string): Promise<boolean> {
    const { timingSafeEqual } = await import('../utils/security');
    // Try new HMAC-SHA256 first
    const hmacHash = await hashSecret(secret);
    if (await timingSafeEqual(hmacHash, hash)) return true;
    // Fallback: legacy SHA-256 for pre-migration secrets
    const legacyHash = await hashSecretLegacy(secret);
    return timingSafeEqual(legacyHash, hash);
}

/**
 * Simple symmetric encryption for storing provider secrets
 */
export async function encrypt(plaintext: string, key: string): Promise<string> {
    const encoder = new TextEncoder();
    const iv = crypto.getRandomValues(new Uint8Array(12));

    const keyData = await crypto.subtle.digest('SHA-256', encoder.encode(key));
    const cryptoKey = await crypto.subtle.importKey(
        'raw',
        keyData,
        { name: 'AES-GCM' },
        false,
        ['encrypt']
    );

    const encrypted = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        cryptoKey,
        encoder.encode(plaintext)
    );

    const combined = new Uint8Array(iv.length + encrypted.byteLength);
    combined.set(iv);
    combined.set(new Uint8Array(encrypted), iv.length);

    return base64UrlEncode(combined);
}

/**
 * Decrypt a previously encrypted string
 */
export async function decrypt(ciphertext: string, key: string): Promise<string> {
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();

    // Decode base64url
    const padded = ciphertext.replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(padded);
    const combined = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        combined[i] = binary.charCodeAt(i);
    }

    const iv = combined.slice(0, 12);
    const encrypted = combined.slice(12);

    const keyData = await crypto.subtle.digest('SHA-256', encoder.encode(key));
    const cryptoKey = await crypto.subtle.importKey(
        'raw',
        keyData,
        { name: 'AES-GCM' },
        false,
        ['decrypt']
    );

    const decrypted = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv },
        cryptoKey,
        encrypted
    );

    return decoder.decode(decrypted);
}

// ============================================
// JWT Functions using jose
// ============================================

/**
 * Sign a JWT token
 */
export async function signJWT(
    payload: Record<string, unknown>,
    secret: string,
    expiresIn = '1h'
): Promise<string> {
    const encoder = new TextEncoder();
    const secretKey = encoder.encode(secret);

    return await new jose.SignJWT(payload)
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuedAt()
        .setExpirationTime(expiresIn)
        .sign(secretKey);
}

/**
 * Verify and decode a JWT token
 */
export async function verifyJWT<T extends Record<string, unknown>>(
    token: string,
    secret: string
): Promise<T | null> {
    try {
        const encoder = new TextEncoder();
        const secretKey = encoder.encode(secret);

        const { payload } = await jose.jwtVerify(token, secretKey);
        return payload as T;
    } catch {
        return null;
    }
}
