import { useState } from 'react';
import { ChevronDown, Building2, User, Plus, Check } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { useAdminRuntime } from '@/lib/admin-runtime';

interface WorkspaceSwitcherProps {
    className?: string;
}

export function WorkspaceSwitcher({ className }: WorkspaceSwitcherProps) {
    const [isOpen, setIsOpen] = useState(false);
    const navigate = useNavigate();
    const { workspaces, currentWorkspace, loading, setCurrentWorkspaceId } = useAdminRuntime();

    if (loading) {
        return <div className={cn('h-10 animate-pulse rounded-lg bg-dark-800', className)} />;
    }

    if (!currentWorkspace) {
        return null;
    }

    return (
        <div className={cn('relative', className)}>
            <button
                onClick={() => setIsOpen(!isOpen)}
                className="flex w-full items-center justify-between gap-2 rounded-lg border border-dark-700 bg-dark-800/50 px-3 py-2 text-left transition-colors hover:border-dark-600 hover:bg-dark-800"
            >
                <div className="flex min-w-0 items-center gap-2">
                    <div
                        className={cn(
                            'flex h-7 w-7 items-center justify-center rounded-md text-sm',
                            currentWorkspace.type === 'personal'
                                ? 'bg-primary-600/20 text-primary-400'
                                : 'bg-cyan-600/20 text-cyan-400'
                        )}
                    >
                        {currentWorkspace.type === 'personal' ? (
                            <User className="h-4 w-4" />
                        ) : (
                            <Building2 className="h-4 w-4" />
                        )}
                    </div>
                    <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium text-white">{currentWorkspace.name}</div>
                        <div className="flex items-center gap-1.5 text-xs text-dark-400">
                            <span className="capitalize">{currentWorkspace.tier}</span>
                            <span>•</span>
                            <span className="capitalize">{currentWorkspace.role}</span>
                        </div>
                    </div>
                </div>
                <ChevronDown className={cn('h-4 w-4 text-dark-400 transition-transform', isOpen && 'rotate-180')} />
            </button>

            {isOpen && (
                <>
                    <div className="fixed inset-0 z-10" onClick={() => setIsOpen(false)} />
                    <div className="absolute left-0 right-0 top-full z-20 mt-1 overflow-hidden rounded-lg border border-dark-700 bg-dark-900 shadow-xl">
                        <div className="max-h-64 overflow-y-auto p-1">
                            {workspaces.map((workspace) => (
                                <button
                                    key={workspace.id}
                                    type="button"
                                    onClick={() => {
                                        setCurrentWorkspaceId(workspace.id);
                                        setIsOpen(false);
                                    }}
                                    className={cn(
                                        'flex w-full items-center gap-2 rounded-md px-3 py-2 text-left transition-colors',
                                        workspace.id === currentWorkspace.id
                                            ? 'bg-primary-600/10 text-primary-400'
                                            : 'text-dark-300 hover:bg-dark-800 hover:text-white'
                                    )}
                                >
                                    <div
                                        className={cn(
                                            'flex h-7 w-7 items-center justify-center rounded-md text-sm',
                                            workspace.type === 'personal'
                                                ? 'bg-primary-600/20 text-primary-400'
                                                : 'bg-cyan-600/20 text-cyan-400'
                                        )}
                                    >
                                        {workspace.type === 'personal' ? (
                                            <User className="h-4 w-4" />
                                        ) : (
                                            <Building2 className="h-4 w-4" />
                                        )}
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        <div className="truncate text-sm font-medium">{workspace.name}</div>
                                        <div className="text-xs text-dark-400 capitalize">
                                            {workspace.tier} • {workspace.role}
                                        </div>
                                    </div>
                                    {workspace.id === currentWorkspace.id && <Check className="h-4 w-4 text-primary-400" />}
                                </button>
                            ))}
                        </div>
                        <div className="border-t border-dark-700 p-1">
                            <button
                                type="button"
                                className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-dark-300 hover:bg-dark-800 hover:text-white"
                                onClick={() => {
                                    setIsOpen(false);
                                    navigate('/workspaces');
                                }}
                            >
                                <Plus className="h-4 w-4" />
                                Create Team Workspace
                            </button>
                        </div>
                    </div>
                </>
            )}
        </div>
    );
}
