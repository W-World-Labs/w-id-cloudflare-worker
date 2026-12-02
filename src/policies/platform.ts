export interface ClientBoundaryShape {
    workspaceId: string | null;
    isFirstParty?: number | boolean | null;
}

export interface WorkspaceBoundaryShape {
    id: string;
}

export interface NormalizeClientCreationInput {
    actorRole: string;
    requestedWorkspaceId?: string | null;
    requestedIsFirstParty?: boolean;
    fallbackWorkspaceId?: string | null;
}

export const SYSTEM_WORKSPACE_ID = 'ws_system_platform';
export const SYSTEM_WORKSPACE_SLUG = 'obscura-platform';
export const SYSTEM_WORKSPACE_NAME = 'Obscura Platform';

function isTruthyFlag(value: number | boolean | null | undefined): boolean {
    return value === true || value === 1;
}

export function isSystemWorkspace(workspace: WorkspaceBoundaryShape | null | undefined): boolean {
    return !!workspace && workspace.id === SYSTEM_WORKSPACE_ID;
}

export function isPlatformOwnedClient(client: ClientBoundaryShape | null | undefined): boolean {
    return !!client && client.workspaceId === SYSTEM_WORKSPACE_ID;
}

export function isPlatformFirstPartyClient(client: ClientBoundaryShape | null | undefined): boolean {
    return isPlatformOwnedClient(client) && isTruthyFlag(client?.isFirstParty);
}

export function canReceiveInternalClientClaims(client: ClientBoundaryShape | null | undefined): boolean {
    return isPlatformFirstPartyClient(client);
}

export function normalizeClientCreation(input: NormalizeClientCreationInput): { workspaceId: string | null; isFirstParty: 0 | 1 } {
    const requestedWorkspaceId = input.requestedWorkspaceId ?? input.fallbackWorkspaceId ?? null;
    const requestedIsFirstParty = !!input.requestedIsFirstParty;

    if (
        input.actorRole === 'super_admin' &&
        requestedIsFirstParty &&
        (input.requestedWorkspaceId == null || input.requestedWorkspaceId === SYSTEM_WORKSPACE_ID)
    ) {
        return {
            workspaceId: SYSTEM_WORKSPACE_ID,
            isFirstParty: 1,
        };
    }

    return {
        workspaceId: requestedWorkspaceId,
        isFirstParty: 0,
    };
}

export function canManageClient(input: {
    actorRole: string;
    manageableWorkspaceIds: string[];
    client: ClientBoundaryShape;
}): boolean {
    if (input.actorRole === 'super_admin') {
        return true;
    }

    if (!input.client.workspaceId || isPlatformOwnedClient(input.client)) {
        return false;
    }

    return input.manageableWorkspaceIds.includes(input.client.workspaceId);
}
