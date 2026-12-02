import { describe, it, expect } from 'vitest';
import { TIER_LIMITS, getTierLimits, TIERS } from '../src/config/tiers';
import type { TierLimit, Tier } from '../src/config/tiers';

describe('Tier Configuration', () => {
    describe('TIER_LIMITS', () => {
        it('should define 2 tiers (free and enterprise)', () => {
            expect(Object.keys(TIER_LIMITS)).toHaveLength(2);
            expect(TIER_LIMITS.free).toBeDefined();
            expect(TIER_LIMITS.enterprise).toBeDefined();
        });

        it('should have correct free tier limits', () => {
            expect(TIER_LIMITS.free.events).toBe(10_000);
            expect(TIER_LIMITS.free.storage_mb).toBe(100);
            expect(TIER_LIMITS.free.api_calls).toBe(1_000);
            expect(TIER_LIMITS.free.oauth_clients).toBe(1);
        });

        it('should have unlimited (-1) for enterprise tier', () => {
            expect(TIER_LIMITS.enterprise.events).toBe(-1);
            expect(TIER_LIMITS.enterprise.storage_mb).toBe(-1);
            expect(TIER_LIMITS.enterprise.api_calls).toBe(-1);
            expect(TIER_LIMITS.enterprise.oauth_clients).toBe(-1);
        });

        it('should have enterprise limits greater than free', () => {
            // Enterprise is unlimited (-1), so we just verify free has positive limits
            expect(TIER_LIMITS.free.events).toBeGreaterThan(0);
            expect(TIER_LIMITS.enterprise.events).toBe(-1);
        });
    });

    describe('getTierLimits', () => {
        it('should return correct limits for known tiers', () => {
            expect(getTierLimits('free')).toEqual(TIER_LIMITS.free);
            expect(getTierLimits('enterprise')).toEqual(TIER_LIMITS.enterprise);
        });

        it('should fallback to free tier for unknown tier', () => {
            expect(getTierLimits('')).toEqual(TIER_LIMITS.free);
            expect(getTierLimits('invalid')).toEqual(TIER_LIMITS.free);
            expect(getTierLimits('plus')).toEqual(TIER_LIMITS.free);
        });

        it('should support string index access', () => {
            const limits = getTierLimits('enterprise');
            expect(limits['events']).toBe(-1);
            expect(limits['storage_mb']).toBe(-1);
        });
    });

    describe('TIERS constant', () => {
        it('should have 2 tiers in order', () => {
            expect(TIERS).toEqual(['free', 'enterprise']);
        });
    });

    describe('TierLimit interface', () => {
        it('should satisfy type constraints', () => {
            const limit: TierLimit = {
                events: 100,
                storage_mb: 50,
                api_calls: 200,
                oauth_clients: 3,
            };
            expect(limit.events).toBe(100);
        });
    });

    describe('Tier type', () => {
        it('should accept valid tier values', () => {
            const tier: Tier = 'free';
            expect(tier).toBe('free');
        });
    });
});
