import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2, Github } from 'lucide-react';

interface Provider {
    id: string;
    type: string;
    name: string;
    clientId: string;
    enabled: boolean;
    createdAt: number;
}

async function fetchProviders(): Promise<Provider[]> {
    const res = await fetch('/api/providers', { credentials: 'include' });
    if (!res.ok) throw new Error('Failed to fetch');
    const json = await res.json();
    return json.data ?? json;
}

const providerIcons: Record<string, React.ReactNode> = {
    github: <Github className="h-5 w-5" />,
    google: <span className="text-lg">G</span>,
    microsoft: <span className="text-lg">M</span>,
};

export function Providers() {
    const [showForm, setShowForm] = useState(false);
    const queryClient = useQueryClient();

    const { data: providers, isLoading } = useQuery({
        queryKey: ['providers'],
        queryFn: fetchProviders,
    });

    const deleteMutation = useMutation({
        mutationFn: async (id: string) => {
            await fetch(`/api/providers/${id}`, { method: 'DELETE', credentials: 'include' });
        },
        onSuccess: () => queryClient.invalidateQueries({ queryKey: ['providers'] }),
    });

    return (
        <div>
            <div className="mb-8 flex items-center justify-between">
                <div>
                    <h1 className="text-2xl font-bold text-white">OAuth Providers</h1>
                    <p className="text-dark-400">Configure external login providers</p>
                </div>
                <button className="btn btn-primary" onClick={() => setShowForm(true)}>
                    <Plus className="h-4 w-4" />
                    Add Provider
                </button>
            </div>

            {isLoading ? (
                <div className="text-dark-400">Loading...</div>
            ) : providers?.length === 0 ? (
                <div className="card p-8 text-center">
                    <p className="text-dark-400">No providers configured</p>
                    <button className="btn btn-primary mt-4" onClick={() => setShowForm(true)}>
                        Add your first provider
                    </button>
                </div>
            ) : (
                <div className="space-y-4">
                    {providers?.map((p) => (
                        <div key={p.id} className="card flex items-center justify-between p-4">
                            <div className="flex items-center gap-4">
                                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-dark-800">
                                    {providerIcons[p.type] ?? p.type[0].toUpperCase()}
                                </div>
                                <div>
                                    <h3 className="font-medium text-white">{p.name}</h3>
                                    <p className="text-sm text-dark-400">Client ID: {p.clientId}</p>
                                </div>
                            </div>
                            <div className="flex items-center gap-2">
                                <span className={`text-xs ${p.enabled ? 'text-green-400' : 'text-dark-500'}`}>
                                    {p.enabled ? 'Enabled' : 'Disabled'}
                                </span>
                                <button
                                    className="btn btn-ghost text-red-400 hover:text-red-300"
                                    onClick={() => deleteMutation.mutate(p.id)}
                                >
                                    <Trash2 className="h-4 w-4" />
                                </button>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {/* Add Provider Modal would go here */}
            {showForm && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
                    <div className="card w-full max-w-md p-6">
                        <h2 className="mb-4 text-lg font-semibold text-white">Add OAuth Provider</h2>
                        <form onSubmit={(e) => { e.preventDefault(); setShowForm(false); }}>
                            <div className="space-y-4">
                                <div>
                                    <label className="label">Type</label>
                                    <select className="input">
                                        <option value="github">GitHub</option>
                                        <option value="google">Google</option>
                                        <option value="microsoft">Microsoft</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="label">Display Name</label>
                                    <input className="input" placeholder="e.g., GitHub" />
                                </div>
                                <div>
                                    <label className="label">Client ID</label>
                                    <input className="input" placeholder="Your OAuth Client ID" />
                                </div>
                                <div>
                                    <label className="label">Client Secret</label>
                                    <input className="input" type="password" placeholder="Your OAuth Client Secret" />
                                </div>
                            </div>
                            <div className="mt-6 flex justify-end gap-3">
                                <button type="button" className="btn btn-secondary" onClick={() => setShowForm(false)}>
                                    Cancel
                                </button>
                                <button type="submit" className="btn btn-primary">
                                    Add Provider
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
