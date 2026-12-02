/**
 * Rate Limiting Middleware for Cloudflare Workers
 * Uses KV for distributed rate limiting
 */
import type { Context, Next } from 'hono';
import type { Env } from '../types';

interface RateLimitConfig {
    maxRequests: number;
    windowMs: number;
    keyPrefix: string;
}

const DEFAULT_LOGIN_LIMIT: RateLimitConfig = {
    maxRequests: 5,
    windowMs: 15 * 60 * 1000, // 15 minutes
    keyPrefix: 'rl:login:',
};

const DEFAULT_API_LIMIT: RateLimitConfig = {
    maxRequests: 100,
    windowMs: 60 * 1000, // 1 minute
    keyPrefix: 'rl:api:',
};

/**
 * Get rate limit key (IP or token-based)
 */
function getRateLimitKey(c: Context<{ Bindings: Env }>, prefix: string): string {
    const ip = c.req.header('CF-Connecting-IP') || c.req.header('X-Forwarded-For') || 'unknown';
    return `${prefix}${ip}`;
}

/**
 * Check and update rate limit
 */
async function checkRateLimit(
    kv: KVNamespace,
    key: string,
    config: RateLimitConfig
): Promise<{ allowed: boolean; remaining: number; resetAt: number }> {
    const now = Date.now();
    const windowStart = now - config.windowMs;

    // Get current count
    const data = await kv.get(key);
    let count = 0;
    let firstRequest = now;

    if (data) {
        const parsed = JSON.parse(data);
        if (parsed.firstRequest > windowStart) {
            count = parsed.count;
            firstRequest = parsed.firstRequest;
        }
    }

    const allowed = count < config.maxRequests;

    if (allowed) {
        // Update count
        await kv.put(key, JSON.stringify({
            count: count + 1,
            firstRequest: count === 0 ? now : firstRequest,
        }), {
            expirationTtl: Math.ceil(config.windowMs / 1000),
        });
    }

    return {
        allowed,
        remaining: Math.max(0, config.maxRequests - count - 1),
        resetAt: firstRequest + config.windowMs,
    };
}

/**
 * Rate limit middleware for login endpoints
 */
export function loginRateLimit() {
    return async (c: Context<{ Bindings: Env }>, next: Next) => {
        const key = getRateLimitKey(c, DEFAULT_LOGIN_LIMIT.keyPrefix);
        const result = await checkRateLimit(c.env.SESSIONS, key, DEFAULT_LOGIN_LIMIT);

        // Set rate limit headers
        c.header('X-RateLimit-Limit', DEFAULT_LOGIN_LIMIT.maxRequests.toString());
        c.header('X-RateLimit-Remaining', result.remaining.toString());
        c.header('X-RateLimit-Reset', Math.ceil(result.resetAt / 1000).toString());

        if (!result.allowed) {
            return c.json({
                error: 'Too many login attempts',
                message: 'Please try again later',
                retryAfter: Math.ceil((result.resetAt - Date.now()) / 1000),
            }, 429);
        }

        await next();
    };
}

/**
 * Workspace-only rate limit middleware.
 * Must run after workspace context has been resolved and set on request context.
 */
export function workspaceRateLimit() {
    return async (c: Context<{ Bindings: Env }>, next: Next) => {
        const workspaceId = c.get('workspaceId' as never) as string | undefined;
        if (!workspaceId) {
            return next();
        }

        const wsConfig: RateLimitConfig = {
            maxRequests: 200, // 200 requests per minute per workspace
            windowMs: 60 * 1000,
            keyPrefix: 'rl:ws:',
        };
        const wsKey = `${wsConfig.keyPrefix}${workspaceId}`;
        const wsResult = await checkRateLimit(c.env.SESSIONS, wsKey, wsConfig);

        c.header('X-Workspace-RateLimit-Limit', wsConfig.maxRequests.toString());
        c.header('X-Workspace-RateLimit-Remaining', wsResult.remaining.toString());

        if (!wsResult.allowed) {
            return c.json({
                error: 'Workspace rate limit exceeded',
                retryAfter: Math.ceil((wsResult.resetAt - Date.now()) / 1000),
            }, 429);
        }

        await next();
    };
}

/**
 * Rate limit middleware for API endpoints
 * Supports both IP-level and workspace-level rate limiting
 */
export function apiRateLimit() {
    return async (c: Context<{ Bindings: Env }>, next: Next) => {
        // Layer 1: Workspace-level rate limit (if workspace context exists)
        const workspaceId = c.get('workspaceId' as never) as string | undefined;
        if (workspaceId) {
            const wsConfig: RateLimitConfig = {
                maxRequests: 200,      // 200 requests per minute per workspace
                windowMs: 60 * 1000,
                keyPrefix: 'rl:ws:',
            };
            const wsKey = `${wsConfig.keyPrefix}${workspaceId}`;
            const wsResult = await checkRateLimit(c.env.SESSIONS, wsKey, wsConfig);

            c.header('X-Workspace-RateLimit-Limit', wsConfig.maxRequests.toString());
            c.header('X-Workspace-RateLimit-Remaining', wsResult.remaining.toString());

            if (!wsResult.allowed) {
                return c.json({
                    error: 'Workspace rate limit exceeded',
                    retryAfter: Math.ceil((wsResult.resetAt - Date.now()) / 1000),
                }, 429);
            }
        }

        // Layer 2: IP-level rate limit (always applied)
        const key = getRateLimitKey(c, DEFAULT_API_LIMIT.keyPrefix);
        const result = await checkRateLimit(c.env.SESSIONS, key, DEFAULT_API_LIMIT);

        c.header('X-RateLimit-Limit', DEFAULT_API_LIMIT.maxRequests.toString());
        c.header('X-RateLimit-Remaining', result.remaining.toString());
        c.header('X-RateLimit-Reset', Math.ceil(result.resetAt / 1000).toString());

        if (!result.allowed) {
            return c.json({
                error: 'Rate limit exceeded',
                retryAfter: Math.ceil((result.resetAt - Date.now()) / 1000),
            }, 429);
        }

        await next();
    };
}
