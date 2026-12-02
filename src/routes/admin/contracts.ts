import type { WorkspaceWithRole } from '../../services/workspace';

export interface AdminRuntimeActor {
  id: string;
  email: string;
  role: string;
  displayName: string | null;
}

export interface AdminRuntimeWorkspace {
  id: string;
  name: string;
  slug: string;
  type: 'personal' | 'team' | 'system';
  role: 'owner' | 'admin' | 'member';
  tier: string;
}

export interface AdminRuntimePayload {
  actor: AdminRuntimeActor;
  currentWorkspace: AdminRuntimeWorkspace | null;
  workspaces: AdminRuntimeWorkspace[];
  systemWorkspace: AdminRuntimeWorkspace | null;
  capabilities: {
    canManageSystem: boolean;
  };
  navigation: {
    currentPath: string;
    workspaceQueryKey: 'ws';
  };
}

function mapWorkspace(workspace: WorkspaceWithRole): AdminRuntimeWorkspace {
  return {
    id: workspace.id,
    name: workspace.name,
    slug: workspace.slug,
    type: workspace.type,
    role: workspace.role,
    tier: workspace.tier,
  };
}

export function buildAdminRuntimePayload(input: {
  actor: AdminRuntimeActor;
  currentPath: string;
  currentWorkspace: WorkspaceWithRole | null;
  sidebarWorkspaces: WorkspaceWithRole[];
  systemWorkspace: WorkspaceWithRole | null;
}): AdminRuntimePayload {
  return {
    actor: input.actor,
    currentWorkspace: input.currentWorkspace ? mapWorkspace(input.currentWorkspace) : null,
    workspaces: input.sidebarWorkspaces.map(mapWorkspace),
    systemWorkspace: input.systemWorkspace ? mapWorkspace(input.systemWorkspace) : null,
    capabilities: {
      canManageSystem: input.actor.role === 'super_admin',
    },
    navigation: {
      currentPath: input.currentPath,
      workspaceQueryKey: 'ws',
    },
  };
}
