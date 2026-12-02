import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

function code(path: string) {
    return readFileSync(path, 'utf-8');
}

describe('admin scope and billing regressions', () => {
    it('scopes dashboard user/session data through workspace membership instead of global tables', () => {
        const dashboard = code('./src/routes/admin/dashboard.ts');
        expect(dashboard).toContain('workspaceService.getMembers');
        expect(dashboard).toContain('inArray');
    });

    it('requires super_admin for subscription tier changes', () => {
        const subscription = code('./src/routes/admin/subscription.ts');
        expect(subscription).toContain("currentUser.role !== 'super_admin'");
        expect(subscription).toContain("return c.redirect('/admin/subscription?message=error')");
    });

    it('uses the shared tier configuration in admin quota and subscription pages', () => {
        const appQuotas = code('./src/routes/admin/app-quotas.ts');
        const subscription = code('./src/routes/admin/subscription.ts');
        const system = code('./src/routes/admin/system.ts');

        expect(appQuotas).toContain('getTierLimits');
        expect(subscription).toContain('getTierLimits');
        expect(system).toContain('getTierLimits');
        expect(appQuotas).not.toContain('oauth_clients: 3');
        expect(subscription).not.toContain('oauth_clients: 3');
        expect(system).not.toContain('plus:');
        expect(system).not.toContain('pro:');
        expect(system).not.toContain('ultra:');
    });

    it('avoids N+1 subscription lookups in the super-admin subscriptions page', () => {
        const system = code('./src/routes/admin/system.ts');

        expect(system).toContain('workspaceSubscriptions');
        expect(system).toContain('inArray');
        expect(system).not.toContain('await workspaceService.getSubscription(ws.id)');
    });
});
