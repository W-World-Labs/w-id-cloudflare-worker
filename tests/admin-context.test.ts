import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkspaceWithRole } from '../src/services/workspace';

const mocks = vi.hoisted(() => ({
    ensureSystemWorkspaceAccessMock: vi.fn(),
    cachedGetWorkspacesForUserMock: vi.fn(),
    invalidateWorkspaceCacheMock: vi.fn(),
}));

vi.mock('../src/services/workspace', async () => {
    const actual = await vi.importActual<typeof import('../src/services/workspace')>('../src/services/workspace');

    class MockWorkspaceService {
        constructor(_db: any) {}

        ensureSystemWorkspaceAccess = mocks.ensureSystemWorkspaceAccessMock;

        static cachedGetWorkspacesForUser = mocks.cachedGetWorkspacesForUserMock;
        static invalidateWorkspaceCache = mocks.invalidateWorkspaceCacheMock;
    }

    return {
        ...actual,
        WorkspaceService: MockWorkspaceService,
    };
});

const systemWorkspace: WorkspaceWithRole = {
    id: 'ws_system_platform',
    name: 'Obscura Platform',
    slug: 'obscura-platform',
    type: 'system',
    role: 'owner',
    tier: 'enterprise',
    avatarUrl: null,
    createdAt: 1700000000,
    updatedAt: 1700000000,
};

const teamWorkspace: WorkspaceWithRole = {
    id: 'ws_team_1',
    name: 'Alpha',
    slug: 'alpha',
    type: 'team',
    role: 'owner',
    tier: 'free',
    avatarUrl: null,
    createdAt: 1700000000,
    updatedAt: 1700000000,
};

const adminUser = {
    id: 'user_1',
    role: 'super_admin',
};

async function loadContext() {
    return import('../src/routes/admin/context');
}

describe('resolveAdminWorkspaceContext', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('calls ensureSystemWorkspaceAccess for super admins and invalidates cache only when membership changes', async () => {
        const { resolveAdminWorkspaceContext } = await loadContext();
        const db = {} as any;
        const kv = {} as any;

        mocks.ensureSystemWorkspaceAccessMock.mockResolvedValueOnce(true);
        mocks.cachedGetWorkspacesForUserMock.mockResolvedValueOnce([systemWorkspace, teamWorkspace]);

        await resolveAdminWorkspaceContext({
            db,
            kv,
            currentUser: adminUser,
            path: '/admin',
        });

        expect(mocks.ensureSystemWorkspaceAccessMock).toHaveBeenCalledWith('user_1');
        expect(mocks.invalidateWorkspaceCacheMock).toHaveBeenCalledWith('user_1', kv);
    });

    it('does not invalidate the cache when super admin access is already current', async () => {
        const { resolveAdminWorkspaceContext } = await loadContext();
        const db = {} as any;
        const kv = {} as any;

        mocks.ensureSystemWorkspaceAccessMock.mockResolvedValueOnce(false);
        mocks.cachedGetWorkspacesForUserMock.mockResolvedValueOnce([systemWorkspace, teamWorkspace]);

        await resolveAdminWorkspaceContext({
            db,
            kv,
            currentUser: adminUser,
            path: '/admin',
        });

        expect(mocks.ensureSystemWorkspaceAccessMock).toHaveBeenCalledWith('user_1');
        expect(mocks.invalidateWorkspaceCacheMock).not.toHaveBeenCalled();
    });

    it('returns the system workspace as currentWorkspace on /admin/system', async () => {
        const { resolveAdminWorkspaceContext } = await loadContext();

        mocks.cachedGetWorkspacesForUserMock.mockResolvedValueOnce([systemWorkspace, teamWorkspace]);

        const context = await resolveAdminWorkspaceContext({
            db: {} as any,
            kv: {} as any,
            currentUser: adminUser,
            path: '/admin/system',
        });

        expect(context.currentWorkspace).toEqual(systemWorkspace);
        expect(context.systemWorkspace).toEqual(systemWorkspace);
        expect(context.sidebarWorkspaces).toEqual([teamWorkspace]);
    });

    it('does not treat similar prefixes like /admin/system-settings as the system path', async () => {
        const { resolveAdminWorkspaceContext } = await loadContext();

        mocks.cachedGetWorkspacesForUserMock.mockResolvedValueOnce([systemWorkspace, teamWorkspace]);

        const context = await resolveAdminWorkspaceContext({
            db: {} as any,
            kv: {} as any,
            currentUser: adminUser,
            path: '/admin/system-settings',
        });

        expect(context.currentWorkspace).toEqual(teamWorkspace);
        expect(context.systemWorkspace).toEqual(systemWorkspace);
        expect(context.sidebarWorkspaces).toEqual([teamWorkspace]);
    });

    it('prefers a requested sidebar workspace over fallbacks', async () => {
        const { resolveAdminWorkspaceContext } = await loadContext();

        mocks.cachedGetWorkspacesForUserMock.mockResolvedValueOnce([systemWorkspace, teamWorkspace]);

        const context = await resolveAdminWorkspaceContext({
            db: {} as any,
            kv: {} as any,
            currentUser: adminUser,
            path: '/admin',
            requestedWorkspaceId: 'ws_team_1',
        });

        expect(context.currentWorkspace).toEqual(teamWorkspace);
    });

    it('falls back to manageable workspaces, then sidebar workspaces, then null', async () => {
        const { resolveAdminWorkspaceContext } = await loadContext();

        const ownerWorkspace = {
            ...teamWorkspace,
            id: 'ws_team_owner',
            role: 'owner',
        } satisfies WorkspaceWithRole;
        const memberWorkspace = {
            ...teamWorkspace,
            id: 'ws_team_member',
            role: 'member',
        } satisfies WorkspaceWithRole;

        mocks.cachedGetWorkspacesForUserMock.mockResolvedValueOnce([systemWorkspace, ownerWorkspace, memberWorkspace]);

        const contextWithManageable = await resolveAdminWorkspaceContext({
            db: {} as any,
            kv: {} as any,
            currentUser: adminUser,
            path: '/admin',
        });

        expect(contextWithManageable.currentWorkspace).toEqual(ownerWorkspace);

        mocks.cachedGetWorkspacesForUserMock.mockResolvedValueOnce([systemWorkspace, memberWorkspace]);

        const contextWithSidebarOnly = await resolveAdminWorkspaceContext({
            db: {} as any,
            kv: {} as any,
            currentUser: adminUser,
            path: '/admin',
        });

        expect(contextWithSidebarOnly.currentWorkspace).toEqual(memberWorkspace);

        mocks.cachedGetWorkspacesForUserMock.mockResolvedValueOnce([systemWorkspace]);

        const contextWithNoSidebar = await resolveAdminWorkspaceContext({
            db: {} as any,
            kv: {} as any,
            currentUser: adminUser,
            path: '/admin',
        });

        expect(contextWithNoSidebar.currentWorkspace).toBeNull();
        expect(contextWithNoSidebar.sidebarWorkspaces).toEqual([]);
    });
});
