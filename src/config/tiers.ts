/**
 * Shared Tier Limits — Single source of truth for subscription tier quotas
 *
 * IMPORTANT: This file is the canonical definition. Do NOT define tier limits elsewhere.
 * Used by: WorkspaceService.getQuotas, OAuth /subscription endpoint, admin dashboard
 */

export interface TierLimit {
    events: number;
    storage_mb: number;
    api_calls: number;
    oauth_clients: number;   // -1 = unlimited
    [key: string]: number;   // Allow string indexing for dynamic resource lookup
}

export const TIER_LIMITS: Record<string, TierLimit> = {
    free:       { events:  10_000, storage_mb:   100, api_calls:    1_000, oauth_clients:  1 },
    enterprise: { events:      -1, storage_mb:    -1, api_calls:       -1, oauth_clients: -1 }, // unlimited
};

/**
 * Get limits for a given tier, falling back to free tier
 */
export function getTierLimits(tier: string): TierLimit {
    return TIER_LIMITS[tier] || TIER_LIMITS.free;
}

/**
 * All available tiers in order
 */
export const TIERS = ['free', 'enterprise'] as const;
export type Tier = typeof TIERS[number];
