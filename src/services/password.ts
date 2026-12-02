/**
 * Password Service - Argon2-like hashing using Web Crypto API
 * Uses PBKDF2 for password hashing (available in Cloudflare Workers)
 */

const ITERATIONS = 100000;
const SALT_LENGTH = 16;
const KEY_LENGTH = 32;

/**
 * Hash a password using PBKDF2
 */
export async function hashPassword(password: string): Promise<string> {
    const encoder = new TextEncoder();
    const salt = crypto.getRandomValues(new Uint8Array(SALT_LENGTH));

    const keyMaterial = await crypto.subtle.importKey(
        'raw',
        encoder.encode(password),
        'PBKDF2',
        false,
        ['deriveBits']
    );

    const hashBuffer = await crypto.subtle.deriveBits(
        {
            name: 'PBKDF2',
            salt: salt,
            iterations: ITERATIONS,
            hash: 'SHA-256',
        },
        keyMaterial,
        KEY_LENGTH * 8
    );

    // Format: $pbkdf2$iterations$salt$hash
    const hashArray = new Uint8Array(hashBuffer);
    const saltB64 = btoa(String.fromCharCode(...salt));
    const hashB64 = btoa(String.fromCharCode(...hashArray));

    return `$pbkdf2$${ITERATIONS}$${saltB64}$${hashB64}`;
}

/**
 * Verify a password against a hash
 */
export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
    const parts = storedHash.split('$');
    if (parts.length !== 5 || parts[1] !== 'pbkdf2') {
        return false;
    }

    const iterations = parseInt(parts[2], 10);
    const salt = Uint8Array.from(atob(parts[3]), c => c.charCodeAt(0));
    const expectedHash = Uint8Array.from(atob(parts[4]), c => c.charCodeAt(0));

    const encoder = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
        'raw',
        encoder.encode(password),
        'PBKDF2',
        false,
        ['deriveBits']
    );

    const hashBuffer = await crypto.subtle.deriveBits(
        {
            name: 'PBKDF2',
            salt: salt,
            iterations: iterations,
            hash: 'SHA-256',
        },
        keyMaterial,
        KEY_LENGTH * 8
    );

    const computedHash = new Uint8Array(hashBuffer);

    // Constant-time comparison
    if (computedHash.length !== expectedHash.length) {
        return false;
    }

    let result = 0;
    for (let i = 0; i < computedHash.length; i++) {
        result |= computedHash[i] ^ expectedHash[i];
    }

    return result === 0;
}

/**
 * Check password strength
 */
export function checkPasswordStrength(password: string): { valid: boolean; message?: string } {
    if (password.length > 128) {
        return { valid: false, message: 'Password must not exceed 128 characters' };
    }
    if (password.length < 8) {
        return { valid: false, message: 'Password must be at least 8 characters' };
    }
    if (!/[A-Z]/.test(password)) {
        return { valid: false, message: 'Password must contain an uppercase letter' };
    }
    if (!/[a-z]/.test(password)) {
        return { valid: false, message: 'Password must contain a lowercase letter' };
    }
    if (!/[0-9]/.test(password)) {
        return { valid: false, message: 'Password must contain a number' };
    }
    if (!/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password)) {
        return { valid: false, message: 'Password must contain a special character (!@#$%^&*...)' };
    }
    return { valid: true };
}
