import { describe, it, expect } from 'vitest';
import { sanitizeRedirectUrl } from '../src/utils/security';

describe('sanitizeRedirectUrl', () => {
    it('should allow valid relative paths', () => {
        expect(sanitizeRedirectUrl('/dashboard')).toBe('/dashboard');
        expect(sanitizeRedirectUrl('/profile')).toBe('/profile');
        expect(sanitizeRedirectUrl('/settings?tab=security')).toBe('/settings?tab=security');
    });

    it('should allow root path', () => {
        expect(sanitizeRedirectUrl('/')).toBe('/');
    });

    it('should return / for null/undefined/empty', () => {
        expect(sanitizeRedirectUrl(null)).toBe('/');
        expect(sanitizeRedirectUrl(undefined)).toBe('/');
        expect(sanitizeRedirectUrl('')).toBe('/');
        expect(sanitizeRedirectUrl('   ')).toBe('/');
    });

    it('should block protocol-relative URLs', () => {
        expect(sanitizeRedirectUrl('//evil.example')).toBe('/');
        expect(sanitizeRedirectUrl('//evil.example/path')).toBe('/');
    });

    it('should block absolute URLs with schemes (no baseUrl)', () => {
        expect(sanitizeRedirectUrl('https://evil.example')).toBe('/');
        expect(sanitizeRedirectUrl('http://evil.example')).toBe('/');
        expect(sanitizeRedirectUrl('javascript:alert(1)')).toBe('/');
        expect(sanitizeRedirectUrl('data:text/html,<h1>XSS</h1>')).toBe('/');
    });

    it('should allow same-origin absolute URLs when baseUrl is provided', () => {
        const base = 'https://auth.example.com';
        expect(sanitizeRedirectUrl('https://auth.example.com/oauth/authorize?client_id=abc', base))
            .toBe('/oauth/authorize?client_id=abc');
        expect(sanitizeRedirectUrl('https://auth.example.com/dashboard', base))
            .toBe('/dashboard');
    });

    it('should block cross-origin absolute URLs even with baseUrl', () => {
        const base = 'https://auth.example.com';
        expect(sanitizeRedirectUrl('https://evil.example/steal', base)).toBe('/');
        expect(sanitizeRedirectUrl('https://auth.evil.example/path', base)).toBe('/');
    });

    it('should still block javascript: even with baseUrl', () => {
        expect(sanitizeRedirectUrl('javascript:alert(1)', 'https://auth.example.com')).toBe('/');
    });

    it('should block backslash-based redirects', () => {
        expect(sanitizeRedirectUrl('\\\\evil.example')).toBe('/');
        expect(sanitizeRedirectUrl('/path\\evil')).toBe('/');
    });

    it('should block paths not starting with /', () => {
        expect(sanitizeRedirectUrl('evil.example')).toBe('/');
        expect(sanitizeRedirectUrl('path/to/something')).toBe('/');
    });

    it('should preserve query strings and fragments', () => {
        expect(sanitizeRedirectUrl('/login?next=/dashboard')).toBe('/login?next=/dashboard');
        expect(sanitizeRedirectUrl('/page#section')).toBe('/page#section');
    });
});

describe('timingSafeEqual', () => {
    it('should return true for equal strings', async () => {
        const { timingSafeEqual } = await import('../src/utils/security');
        const result = await timingSafeEqual('hello-world', 'hello-world');
        expect(result).toBe(true);
    });

    it('should return false for different strings of same length', async () => {
        const { timingSafeEqual } = await import('../src/utils/security');
        const result = await timingSafeEqual('hello-world', 'hello-earth');
        expect(result).toBe(false);
    });

    it('should return false for different length strings', async () => {
        const { timingSafeEqual } = await import('../src/utils/security');
        const result = await timingSafeEqual('short', 'much-longer-string');
        expect(result).toBe(false);
    });

    it('should return true for empty strings', async () => {
        const { timingSafeEqual } = await import('../src/utils/security');
        const result = await timingSafeEqual('', '');
        expect(result).toBe(true);
    });

    it('should handle hash-like strings', async () => {
        const { timingSafeEqual } = await import('../src/utils/security');
        const hash = 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4';
        const result = await timingSafeEqual(hash, hash);
        expect(result).toBe(true);
    });

    it('should detect single-character difference', async () => {
        const { timingSafeEqual } = await import('../src/utils/security');
        const result = await timingSafeEqual(
            'abcdefghijklmnop',
            'abcdefghijklmnoo'  // last char different
        );
        expect(result).toBe(false);
    });
});
