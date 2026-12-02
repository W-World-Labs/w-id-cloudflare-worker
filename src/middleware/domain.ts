import type { Context, Next } from 'hono';
import type { Env } from '../types';

/**
 * Platform default tenant ID.
 * W-ID operates as a single-platform IdP where workspaces (not tenants)
 * are the primary isolation boundary. This constant replaces the legacy
 * per-request DB lookup for the 'default' tenant.
 */
export const DEFAULT_TENANT_ID = 'default';

export interface AppContext {
    tenant: {
        id: string;
        name: string;
        slug: string;
    };
}

/**
 * Platform middleware — sets the single platform tenant context.
 * No DB query needed; workspaces handle organizational isolation.
 */
export async function appMiddleware(c: Context<{ Bindings: Env }>, next: Next) {
    const ctx: AppContext = {
        tenant: {
            id: DEFAULT_TENANT_ID,
            name: 'W-ID',
            slug: 'default',
        },
    };

    c.set('appContext' as never, ctx);
    await next();
}

/**
 * Get current tenant (legacy compatibility).
 * Always returns the platform default tenant.
 */
export function getTenant(c: Context<{ Bindings: Env }>) {
    const ctx = c.get('appContext' as never) as AppContext;
    return ctx.tenant;
}
