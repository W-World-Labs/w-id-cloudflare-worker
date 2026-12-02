import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readStoredWorkspaceId, storeWorkspaceId, pickCurrentWorkspace } from '../ui/src/lib/admin-runtime-state';
import type { AdminRuntimePayload } from '../ui/src/lib/admin-api';

function makePayload(overrides: Partial<AdminRuntimePayload> = {}): AdminRuntimePayload {
    return {
        actor: { id: 'user_1', email: 'owner@example.com', role: 'admin', displayName: 'Owner' },
        currentWorkspace: null,
        workspaces: [],
        systemWorkspace: null,
        capabilities: { canManageSystem: false },
        navigation: { currentPath: '/admin', workspaceQueryKey: 'ws' },
        ...overrides,
    };
}

describe('admin runtime state helpers', () => {
    beforeEach(() => {
        vi.unstubAllGlobals();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('reads and stores the current workspace id without throwing when storage fails', () => {
        const storage = {
            getItem: vi.fn(() => {
                throw new Error('blocked');
            }),
            setItem: vi.fn(() => {
                throw new Error('blocked');
            }),
            removeItem: vi.fn(() => {
                throw new Error('blocked');
            }),
        };

        vi.stubGlobal('localStorage', storage);

        expect(readStoredWorkspaceId()).toBeNull();
        expect(() => storeWorkspaceId('ws_1')).not.toThrow();
        expect(() => storeWorkspaceId(null)).not.toThrow();
    });

    it('prefers the system workspace on the system path', () => {
        const systemWorkspace = { id: 'ws_system', name: 'Platform', slug: 'platform', type: 'system', role: 'owner', tier: 'enterprise' } as const;
        const payload = makePayload({
            currentWorkspace: { id: 'ws_current', name: 'Current', slug: 'current', type: 'team', role: 'owner', tier: 'free' } as any,
            workspaces: [
                { id: 'ws_current', name: 'Current', slug: 'current', type: 'team', role: 'owner', tier: 'free' } as any,
                { id: 'ws_system', name: 'Platform', slug: 'platform', type: 'system', role: 'owner', tier: 'enterprise' } as any,
            ],
            systemWorkspace,
        });

        expect(pickCurrentWorkspace(payload, { currentPath: '/admin/system', storedWorkspaceId: 'ws_current' })).toEqual(systemWorkspace);
    });

    it('uses the stored workspace when it is still available', () => {
        const payload = makePayload({
            currentWorkspace: { id: 'ws_current', name: 'Current', slug: 'current', type: 'team', role: 'owner', tier: 'free' } as any,
            workspaces: [
                { id: 'ws_alpha', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' } as any,
                { id: 'ws_current', name: 'Current', slug: 'current', type: 'team', role: 'owner', tier: 'free' } as any,
            ],
        });

        expect(pickCurrentWorkspace(payload, { currentPath: '/admin', storedWorkspaceId: 'ws_alpha' })).toEqual(payload.workspaces[0]);
    });

    it('falls back to the payload current workspace and then the first workspace', () => {
        const currentWorkspace = { id: 'ws_current', name: 'Current', slug: 'current', type: 'team', role: 'owner', tier: 'free' } as const;
        const firstWorkspace = { id: 'ws_first', name: 'First', slug: 'first', type: 'team', role: 'member', tier: 'free' } as const;

        expect(
            pickCurrentWorkspace(makePayload({
                currentWorkspace,
                workspaces: [firstWorkspace],
            }), { currentPath: '/admin', storedWorkspaceId: 'missing' }),
        ).toEqual(currentWorkspace);

        expect(
            pickCurrentWorkspace(makePayload({
                currentWorkspace: null,
                workspaces: [firstWorkspace],
            }), { currentPath: '/admin', storedWorkspaceId: null }),
        ).toEqual(firstWorkspace);
    });
});
