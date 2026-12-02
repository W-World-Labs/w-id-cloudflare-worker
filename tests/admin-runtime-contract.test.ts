import { describe, expect, it } from 'vitest';
import { buildAdminRuntimePayload } from '../src/routes/admin/contracts';

describe('admin runtime contract', () => {
    it('returns actor, workspace, capability, and navigation-safe workspace data', () => {
        const payload = buildAdminRuntimePayload({
            actor: {
                id: 'user_1',
                email: 'owner@example.com',
                role: 'admin',
                displayName: 'Owner',
            },
            currentPath: '/admin/logs',
            currentWorkspace: {
                id: 'ws_1',
                name: 'Alpha',
                slug: 'alpha',
                type: 'team',
                role: 'owner',
                tier: 'free',
            } as any,
            sidebarWorkspaces: [
                {
                    id: 'ws_1',
                    name: 'Alpha',
                    slug: 'alpha',
                    type: 'team',
                    role: 'owner',
                    tier: 'free',
                },
            ] as any,
            systemWorkspace: null,
        });

        expect(payload.actor.email).toBe('owner@example.com');
        expect(payload.currentWorkspace?.id).toBe('ws_1');
        expect(payload.capabilities.canManageSystem).toBe(false);
        expect(payload.navigation.workspaceQueryKey).toBe('ws');
        expect(payload.workspaces).toEqual([
            expect.objectContaining({
                id: 'ws_1',
                name: 'Alpha',
                role: 'owner',
            }),
        ]);
    });

    it('exposes system capability for super admins and keeps system workspace separate', () => {
        const payload = buildAdminRuntimePayload({
            actor: {
                id: 'user_2',
                email: 'root@example.com',
                role: 'super_admin',
                displayName: 'Root',
            },
            currentPath: '/admin/system',
            currentWorkspace: null,
            sidebarWorkspaces: [],
            systemWorkspace: {
                id: 'ws_system_platform',
                name: 'Platform',
                slug: 'platform',
                type: 'system',
                role: 'owner',
                tier: 'enterprise',
            } as any,
        });

        expect(payload.capabilities.canManageSystem).toBe(true);
        expect(payload.systemWorkspace).toEqual(
            expect.objectContaining({
                id: 'ws_system_platform',
                type: 'system',
            }),
        );
        expect(payload.navigation.currentPath).toBe('/admin/system');
    });
});
