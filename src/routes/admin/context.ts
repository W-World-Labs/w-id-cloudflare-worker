import type { KVNamespace } from '@cloudflare/workers-types';
import type { Database } from '../../db/client';
import { isSystemWorkspace } from '../../policies/platform';
import { WorkspaceService, type WorkspaceWithRole } from '../../services/workspace';

export interface AdminActor {
  id: string;
  role: string;
}

export interface AdminWorkspaceContext {
  currentWorkspace: WorkspaceWithRole | null;
  sidebarWorkspaces: WorkspaceWithRole[];
  allWorkspaces: WorkspaceWithRole[];
  manageableWorkspaces: WorkspaceWithRole[];
  systemWorkspace: WorkspaceWithRole | null;
}

function manageable(workspaces: WorkspaceWithRole[]): WorkspaceWithRole[] {
  return workspaces.filter((ws) => ws.role === 'owner' || ws.role === 'admin');
}

export async function resolveAdminWorkspaceContext(input: {
  db: Database;
  kv: KVNamespace;
  currentUser: AdminActor;
  path: string;
  requestedWorkspaceId?: string | null;
}): Promise<AdminWorkspaceContext> {
  const workspaceService = new WorkspaceService(input.db);

  if (input.currentUser.role === 'super_admin') {
    const changed = await workspaceService.ensureSystemWorkspaceAccess(input.currentUser.id);
    if (changed) {
      await WorkspaceService.invalidateWorkspaceCache(input.currentUser.id, input.kv);
    }
  }

  const allWorkspaces = await WorkspaceService.cachedGetWorkspacesForUser(input.db, input.currentUser.id, input.kv);
  const systemWorkspace = allWorkspaces.find((ws) => isSystemWorkspace(ws)) ?? null;
  const sidebarWorkspaces = allWorkspaces.filter((ws) => !isSystemWorkspace(ws));
  const manageableWorkspaces = manageable(sidebarWorkspaces);

  if (input.path === '/admin/system' || input.path.startsWith('/admin/system/')) {
    return {
      currentWorkspace: systemWorkspace,
      sidebarWorkspaces,
      allWorkspaces,
      manageableWorkspaces,
      systemWorkspace,
    };
  }

  const requestedWorkspace = input.requestedWorkspaceId
    ? sidebarWorkspaces.find((ws) => ws.id === input.requestedWorkspaceId) ?? null
    : null;

  const currentWorkspace = requestedWorkspace ?? manageableWorkspaces[0] ?? sidebarWorkspaces[0] ?? null;

  return {
    currentWorkspace,
    sidebarWorkspaces,
    allWorkspaces,
    manageableWorkspaces,
    systemWorkspace,
  };
}
