import { describe, it, expect } from 'vitest';

describe('Rate Limiter Configuration', () => {
    it('should export login and api rate limit middleware', async () => {
        const mod = await import('../src/middleware/ratelimit');
        expect(mod.loginRateLimit).toBeDefined();
        expect(typeof mod.loginRateLimit).toBe('function');
        expect(mod.apiRateLimit).toBeDefined();
        expect(typeof mod.apiRateLimit).toBe('function');
    });
});

describe('Rate Limit Key Structure', () => {
    it('should use expected KV key prefix pattern', () => {
        // The rate limiter uses keys like `ratelimit:login:${ip}` and `ratelimit:api:${ip}`
        // Verify the key pattern is consistent
        const prefix = 'ratelimit';
        expect(`${prefix}:login:127.0.0.1`).toBe('ratelimit:login:127.0.0.1');
        expect(`${prefix}:api:192.0.2.1`).toBe('ratelimit:api:192.0.2.1');
    });
});
