import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
    fetchAdminRuntime,
    normalizeRuntimeWorkspaces,
    type AdminRuntimePayload,
    type AdminWorkspace,
} from './admin-api';
import {
    pickCurrentWorkspace,
    readStoredWorkspaceId,
    storeWorkspaceId,
} from './admin-runtime-state';

interface AdminRuntimeValue {
    actor: AdminRuntimePayload['actor'] | null;
    currentWorkspace: AdminWorkspace | null;
    workspaces: AdminWorkspace[];
    systemWorkspace: AdminWorkspace | null;
    capabilities: {
        canManageSystem: boolean;
    };
    navigation: {
        currentPath: string;
        workspaceQueryKey: string;
    };
    loading: boolean;
    error: string | null;
    reload: () => void;
    setCurrentWorkspaceId: (workspaceId: string) => void;
}

const AdminRuntimeContext = createContext<AdminRuntimeValue | null>(null);

export function AdminRuntimeProvider({ children }: { children: ReactNode }) {
    const [runtime, setRuntime] = useState<AdminRuntimePayload | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [refreshToken, setRefreshToken] = useState(0);
    const runtimeRef = useRef<AdminRuntimePayload | null>(null);

    useEffect(() => {
        const controller = new AbortController();

        async function loadRuntime() {
            try {
                setLoading(true);
                const payload = await fetchAdminRuntime(readStoredWorkspaceId(), controller.signal);
                if (controller.signal.aborted) return;

                const workspaces = normalizeRuntimeWorkspaces(payload);
                const currentWorkspace = pickCurrentWorkspace({
                    ...payload,
                    workspaces,
                }, {
                    currentPath: payload.navigation?.currentPath ?? window.location.pathname,
                    storedWorkspaceId: readStoredWorkspaceId(),
                });

                const nextRuntime: AdminRuntimePayload = {
                    ...payload,
                    workspaces,
                    currentWorkspace,
                };

                runtimeRef.current = nextRuntime;
                setRuntime(nextRuntime);
                setError(null);
                storeWorkspaceId(currentWorkspace?.id ?? null);
            } catch (cause) {
                if (controller.signal.aborted) return;
                const message = cause instanceof Error ? cause.message : 'Failed to load admin runtime';
                setError(message);
            } finally {
                if (!controller.signal.aborted) {
                    setLoading(false);
                }
            }
        }

        loadRuntime();
        return () => controller.abort();
    }, [refreshToken]);

    const value = useMemo<AdminRuntimeValue>(() => {
        const workspaces = runtime?.workspaces ?? [];
        const currentWorkspace = runtime?.currentWorkspace ?? null;
        const systemWorkspace = runtime?.systemWorkspace ?? null;

        return {
            actor: runtime?.actor ?? null,
            currentWorkspace,
            workspaces,
            systemWorkspace,
            capabilities: {
                canManageSystem: Boolean(runtime?.capabilities?.canManageSystem),
            },
            navigation: {
                currentPath: runtime?.navigation?.currentPath ?? window.location.pathname,
                workspaceQueryKey: runtime?.navigation?.workspaceQueryKey ?? 'ws',
            },
            loading,
            error,
            reload: () => setRefreshToken((value) => value + 1),
            setCurrentWorkspaceId: (workspaceId: string) => {
                const next = runtimeRef.current?.workspaces.find((workspace) => workspace.id === workspaceId) ?? null;
                storeWorkspaceId(next?.id ?? workspaceId);
                if (next) {
                    runtimeRef.current = runtimeRef.current
                        ? { ...runtimeRef.current, currentWorkspace: next }
                        : runtimeRef.current;
                    setRuntime((current) => (current ? { ...current, currentWorkspace: next } : current));
                }
            },
        };
    }, [error, loading, runtime]);

    return <AdminRuntimeContext.Provider value={value}>{children}</AdminRuntimeContext.Provider>;
}

export function useAdminRuntime() {
    const context = useContext(AdminRuntimeContext);
    if (!context) {
        throw new Error('Missing AdminRuntimeProvider');
    }
    return context;
}
