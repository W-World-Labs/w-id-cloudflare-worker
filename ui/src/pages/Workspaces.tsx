import { useMemo, useState, type FormEvent } from 'react';
import { Building2, CheckCircle2, Loader2, Plus } from 'lucide-react';
import { useAdminRuntime } from '@/lib/admin-runtime';
import { createTeamWorkspace } from '@/lib/admin-api';
import { cn } from '@/lib/utils';

function slugify(value: string) {
    return value
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
}

export function Workspaces() {
    const { workspaces, currentWorkspace, reload, setCurrentWorkspaceId, loading } = useAdminRuntime();
    const [name, setName] = useState('');
    const [slug, setSlug] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [success, setSuccess] = useState<string | null>(null);

    const derivedSlug = useMemo(() => slug || slugify(name), [name, slug]);

    async function handleCreateWorkspace(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setError(null);
        setSuccess(null);

        if (!name.trim()) {
            setError('Workspace name is required.');
            return;
        }

        try {
            setSubmitting(true);
            const workspace = await createTeamWorkspace({
                name: name.trim(),
                slug: derivedSlug,
                type: 'team',
            });
            if (workspace.id) {
                setCurrentWorkspaceId(workspace.id);
            }
            setName('');
            setSlug('');
            setSuccess(`Created ${workspace.name}.`);
            reload();
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Failed to create workspace');
        } finally {
            setSubmitting(false);
        }
    }

    return (
        <div>
            <div className="mb-8 flex items-start justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-white">Workspaces</h1>
                    <p className="text-dark-400">List and create team workspaces using the shared admin runtime.</p>
                </div>
                <div className="rounded-full border border-dark-700 bg-dark-800 px-3 py-1 text-xs text-dark-300">
                    {currentWorkspace ? `Current: ${currentWorkspace.name}` : 'No active workspace'}
                </div>
            </div>

            <div className="grid gap-6 lg:grid-cols-[1.4fr_0.9fr]">
                <section className="card overflow-hidden">
                    <div className="border-b border-dark-800 px-5 py-4">
                        <h2 className="font-semibold text-white">Workspace List</h2>
                        <p className="mt-1 text-sm text-dark-400">Workspaces available to this admin account.</p>
                    </div>

                    {loading ? (
                        <div className="p-6 text-dark-400">
                            <Loader2 className="mr-2 inline-block h-4 w-4 animate-spin" />
                            Loading workspace runtime...
                        </div>
                    ) : workspaces.length === 0 ? (
                        <div className="p-6 text-center text-dark-400">
                            <Building2 className="mx-auto mb-3 h-10 w-10 text-dark-600" />
                            <p>No workspaces available yet.</p>
                        </div>
                    ) : (
                        <div className="divide-y divide-dark-800">
                            {workspaces.map((workspace) => (
                                <button
                                    key={workspace.id}
                                    type="button"
                                    onClick={() => setCurrentWorkspaceId(workspace.id)}
                                    className={cn(
                                        'flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-dark-800/70',
                                        workspace.id === currentWorkspace?.id && 'bg-primary-500/10'
                                    )}
                                >
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-2">
                                            <p className="truncate font-medium text-white">{workspace.name}</p>
                                            {workspace.id === currentWorkspace?.id && (
                                                <CheckCircle2 className="h-4 w-4 text-primary-400" />
                                            )}
                                        </div>
                                        <p className="mt-1 text-sm text-dark-400">
                                            {workspace.type} · {workspace.role} · {workspace.tier}
                                        </p>
                                    </div>
                                    <div className="text-right text-xs text-dark-500">
                                        <div>{workspace.slug}</div>
                                        <div>{workspace.id}</div>
                                    </div>
                                </button>
                            ))}
                        </div>
                    )}
                </section>

                <section className="card">
                    <div className="border-b border-dark-800 px-5 py-4">
                        <h2 className="font-semibold text-white">Create Team Workspace</h2>
                        <p className="mt-1 text-sm text-dark-400">Create a new workspace using the JSON API.</p>
                    </div>

                    <form className="space-y-4 p-5" onSubmit={handleCreateWorkspace}>
                        <div>
                            <label className="label" htmlFor="workspace-name">
                                Workspace Name
                            </label>
                            <input
                                id="workspace-name"
                                className="input"
                                value={name}
                                onChange={(event) => {
                                    const next = event.target.value;
                                    setName(next);
                                    if (!slug) {
                                        setSlug(slugify(next));
                                    }
                                }}
                                placeholder="Acme Product"
                                autoComplete="off"
                            />
                        </div>

                        <div>
                            <label className="label" htmlFor="workspace-slug">
                                Slug
                            </label>
                            <input
                                id="workspace-slug"
                                className="input"
                                value={slug}
                                onChange={(event) => setSlug(slugify(event.target.value))}
                                placeholder="acme-product"
                                autoComplete="off"
                            />
                            <p className="mt-1 text-xs text-dark-500">Defaults to the name if left empty.</p>
                        </div>

                        {error && (
                            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-200">
                                {error}
                            </div>
                        )}
                        {success && (
                            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-200">
                                {success}
                            </div>
                        )}

                        <button type="submit" className="btn btn-primary w-full" disabled={submitting}>
                            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                            Create Team Workspace
                        </button>
                    </form>
                </section>
            </div>
        </div>
    );
}
