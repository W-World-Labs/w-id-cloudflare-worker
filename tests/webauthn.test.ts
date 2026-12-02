import { describe, it, expect } from 'vitest';
import {
    getWebAuthnConfig,
    uint8ArrayToBase64Url,
    base64UrlToUint8Array,
} from '../src/services/webauthn';

describe('WebAuthn Service', () => {
    describe('getWebAuthnConfig', () => {
        it('should extract RP config from BASE_URL', () => {
            const config = getWebAuthnConfig('https://id.example.com');
            expect(config.rpName).toBe('W-ID');
            expect(config.rpID).toBe('id.example.com');
            expect(config.origin).toBe('https://id.example.com');
        });

        it('should handle URL with port', () => {
            const config = getWebAuthnConfig('http://localhost:3000');
            expect(config.rpID).toBe('localhost');
            expect(config.origin).toBe('http://localhost:3000');
        });

        it('should handle URL with path', () => {
            const config = getWebAuthnConfig('https://auth.example.com/sso');
            expect(config.rpID).toBe('auth.example.com');
            expect(config.origin).toBe('https://auth.example.com');
        });

        it('should always return "W-ID" as rpName', () => {
            const config = getWebAuthnConfig('https://any-domain.com');
            expect(config.rpName).toBe('W-ID');
        });
    });

    describe('uint8ArrayToBase64Url', () => {
        it('should encode bytes to base64url string', () => {
            const bytes = new Uint8Array([72, 101, 108, 108, 111]); // "Hello"
            const result = uint8ArrayToBase64Url(bytes);
            expect(result).toBe('SGVsbG8'); // base64url of "Hello" without padding
        });

        it('should not contain + / = characters', () => {
            // Create bytes that would produce +, / and = in standard base64
            const bytes = new Uint8Array([255, 254, 253, 252, 251]);
            const result = uint8ArrayToBase64Url(bytes);
            expect(result).not.toContain('+');
            expect(result).not.toContain('/');
            expect(result).not.toContain('=');
        });

        it('should handle empty array', () => {
            const result = uint8ArrayToBase64Url(new Uint8Array([]));
            expect(result).toBe('');
        });

        it('should handle single byte', () => {
            const result = uint8ArrayToBase64Url(new Uint8Array([0]));
            expect(result).toBeTruthy();
        });
    });

    describe('base64UrlToUint8Array', () => {
        it('should decode base64url string to bytes', () => {
            const result = base64UrlToUint8Array('SGVsbG8'); // "Hello"
            expect(result).toEqual(new Uint8Array([72, 101, 108, 108, 111]));
        });

        it('should handle strings with - and _', () => {
            // These replace + and / in standard base64
            const original = new Uint8Array([255, 254, 253, 252, 251]);
            const encoded = uint8ArrayToBase64Url(original);
            const decoded = base64UrlToUint8Array(encoded);
            expect(decoded).toEqual(original);
        });

        it('should handle empty string', () => {
            const result = base64UrlToUint8Array('');
            expect(result).toEqual(new Uint8Array([]));
        });
    });

    describe('base64url round trip', () => {
        it('should encode and decode correctly for random data', () => {
            const original = new Uint8Array(32);
            crypto.getRandomValues(original);
            const encoded = uint8ArrayToBase64Url(original);
            const decoded = base64UrlToUint8Array(encoded);
            expect(decoded).toEqual(original);
        });

        it('should handle credential-sized data (64 bytes)', () => {
            const original = new Uint8Array(64);
            crypto.getRandomValues(original);
            const encoded = uint8ArrayToBase64Url(original);
            const decoded = base64UrlToUint8Array(encoded);
            expect(decoded).toEqual(original);
        });

        it('should handle public key sized data (256 bytes)', () => {
            const original = new Uint8Array(256);
            crypto.getRandomValues(original);
            const encoded = uint8ArrayToBase64Url(original);
            const decoded = base64UrlToUint8Array(encoded);
            expect(decoded).toEqual(original);
        });
    });
});
