import { normalizeRuntimeWorkspaces, type AdminRuntimePayload, type AdminWorkspace } from './admin-api';

const STORAGE_KEY = 'currentWorkspaceId';

interface WorkspaceStorage {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
}

function getWorkspaceStorage(): WorkspaceStorage | null {
    try {
        return globalThis.localStorage as WorkspaceStorage;
    } catch {
        return null;
    }
}

export function readStoredWorkspaceId(): string | null {
    const storage = getWorkspaceStorage();
    if (!storage) return null;

    try {
        return storage.getItem(STORAGE_KEY);
    } catch {
        return null;
    }
}

export function storeWorkspaceId(workspaceId: string | null): void {
    const storage = getWorkspaceStorage();
    if (!storage) return;

    try {
        if (workspaceId) {
            storage.setItem(STORAGE_KEY, workspaceId);
        } else {
            storage.removeItem(STORAGE_KEY);
        }
    } catch {
        // Ignore storage failures in tests and restricted browser modes.
    }
}

export function pickCurrentWorkspace(
    payload: AdminRuntimePayload,
    options: {
        currentPath?: string;
        storedWorkspaceId?: string | null;
    } = {},
): AdminWorkspace | null {
    const workspaces = normalizeRuntimeWorkspaces(payload);
    const currentPath = options.currentPath ?? payload.navigation?.currentPath ?? '/admin';
    const storedWorkspaceId = options.storedWorkspaceId ?? null;

    if (currentPath.startsWith('/admin/system')) {
        return payload.systemWorkspace ?? payload.currentWorkspace ?? workspaces[0] ?? null;
    }

    if (storedWorkspaceId) {
        const stored = workspaces.find((workspace) => workspace.id === storedWorkspaceId);
        if (stored) {
            return stored;
        }
    }

    return payload.currentWorkspace ?? workspaces[0] ?? null;
}
