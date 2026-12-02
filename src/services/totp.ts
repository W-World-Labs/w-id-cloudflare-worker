/**
 * TOTP Service - Time-based One-Time Password
 * Implements RFC 6238 TOTP algorithm
 */

// TOTP Configuration
const TOTP_PERIOD = 30; // seconds
const TOTP_DIGITS = 6;
const TOTP_ALGORITHM = 'SHA-1';

/**
 * Generate a random TOTP secret (base32 encoded)
 */
export function generateTotpSecret(): string {
    const bytes = new Uint8Array(20);
    crypto.getRandomValues(bytes);
    return base32Encode(bytes);
}

/**
 * Generate TOTP code from secret and time
 */
export async function generateTotp(secret: string, time?: number): Promise<string> {
    const now = time ?? Math.floor(Date.now() / 1000);
    const counter = Math.floor(now / TOTP_PERIOD);

    // Decode base32 secret
    const secretBytes = base32Decode(secret);

    // Convert counter to 8-byte big-endian
    const counterBytes = new Uint8Array(8);
    let c = counter;
    for (let i = 7; i >= 0; i--) {
        counterBytes[i] = c & 0xff;
        c = Math.floor(c / 256);
    }

    // HMAC-SHA1
    const key = await crypto.subtle.importKey(
        'raw',
        secretBytes,
        { name: 'HMAC', hash: 'SHA-1' },
        false,
        ['sign']
    );
    const hmac = await crypto.subtle.sign('HMAC', key, counterBytes);
    const hmacBytes = new Uint8Array(hmac);

    // Dynamic truncation
    const offset = hmacBytes[hmacBytes.length - 1] & 0x0f;
    const binary =
        ((hmacBytes[offset] & 0x7f) << 24) |
        ((hmacBytes[offset + 1] & 0xff) << 16) |
        ((hmacBytes[offset + 2] & 0xff) << 8) |
        (hmacBytes[offset + 3] & 0xff);

    const otp = binary % Math.pow(10, TOTP_DIGITS);
    return otp.toString().padStart(TOTP_DIGITS, '0');
}

/**
 * Verify TOTP code with time window tolerance
 */
export async function verifyTotp(secret: string, code: string, windowSize = 1): Promise<boolean> {
    const now = Math.floor(Date.now() / 1000);

    // Check current and adjacent time windows
    for (let i = -windowSize; i <= windowSize; i++) {
        const time = now + i * TOTP_PERIOD;
        const expected = await generateTotp(secret, time);
        if (expected === code) {
            return true;
        }
    }

    return false;
}

/**
 * Generate otpauth:// URI for QR code
 */
export function generateTotpUri(secret: string, email: string, issuer = 'W-ID'): string {
    const encoded = encodeURIComponent(issuer);
    const label = encodeURIComponent(`${issuer}:${email}`);
    return `otpauth://totp/${label}?secret=${secret}&issuer=${encoded}&algorithm=${TOTP_ALGORITHM}&digits=${TOTP_DIGITS}&period=${TOTP_PERIOD}`;
}

/**
 * Generate backup codes (10 random 8-character codes)
 */
export function generateBackupCodes(count = 10): string[] {
    const codes: string[] = [];
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

    for (let i = 0; i < count; i++) {
        let code = '';
        const bytes = new Uint8Array(8);
        crypto.getRandomValues(bytes);
        for (let j = 0; j < 8; j++) {
            code += chars[bytes[j] % chars.length];
        }
        codes.push(code);
    }

    return codes;
}

/**
 * Hash backup codes for storage
 */
export async function hashBackupCodes(codes: string[]): Promise<string[]> {
    const hashed: string[] = [];
    for (const code of codes) {
        const encoder = new TextEncoder();
        const data = encoder.encode(code.toUpperCase());
        const hash = await crypto.subtle.digest('SHA-256', data);
        const hashArray = new Uint8Array(hash);
        hashed.push(Array.from(hashArray).map(b => b.toString(16).padStart(2, '0')).join(''));
    }
    return hashed;
}

/**
 * Verify a backup code against hashed codes (constant-time)
 * Iterates ALL codes to prevent timing side-channel attacks.
 */
export async function verifyBackupCode(code: string, hashedCodes: string[]): Promise<number> {
    const encoder = new TextEncoder();
    const data = encoder.encode(code.toUpperCase().replace(/\s+/g, ''));
    const hash = await crypto.subtle.digest('SHA-256', data);
    const hashArray = new Uint8Array(hash);
    const codeHash = Array.from(hashArray).map(b => b.toString(16).padStart(2, '0')).join('');

    // Constant-time: always check ALL codes, record match index
    let matchIndex = -1;
    for (let i = 0; i < hashedCodes.length; i++) {
        const stored = hashedCodes[i];
        // Constant-time comparison: XOR all bytes, avoid short-circuit
        if (stored.length === codeHash.length) {
            let diff = 0;
            for (let j = 0; j < codeHash.length; j++) {
                diff |= codeHash.charCodeAt(j) ^ stored.charCodeAt(j);
            }
            if (diff === 0) {
                matchIndex = i;
            }
        }
    }

    return matchIndex;
}

// Base32 encoding/decoding (RFC 4648)
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Encode(data: Uint8Array): string {
    let result = '';
    let bits = 0;
    let value = 0;

    for (const byte of data) {
        value = (value << 8) | byte;
        bits += 8;

        while (bits >= 5) {
            bits -= 5;
            result += BASE32_ALPHABET[(value >> bits) & 0x1f];
        }
    }

    if (bits > 0) {
        result += BASE32_ALPHABET[(value << (5 - bits)) & 0x1f];
    }

    return result;
}

function base32Decode(data: string): Uint8Array {
    const cleaned = data.toUpperCase().replace(/[^A-Z2-7]/g, '');
    const bytes: number[] = [];
    let bits = 0;
    let value = 0;

    for (const char of cleaned) {
        const index = BASE32_ALPHABET.indexOf(char);
        if (index === -1) continue;

        value = (value << 5) | index;
        bits += 5;

        while (bits >= 8) {
            bits -= 8;
            bytes.push((value >> bits) & 0xff);
        }
    }

    return new Uint8Array(bytes);
}
