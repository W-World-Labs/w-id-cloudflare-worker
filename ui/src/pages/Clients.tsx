import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus, Copy } from 'lucide-react';

interface Client {
    id: string;
    name: string;
    redirectUris: string[];
    allowedScopes: string[];
    createdAt: number;
}

async function fetchClients(): Promise<Client[]> {
    const res = await fetch('/api/clients', { credentials: 'include' });
    if (!res.ok) throw new Error('Failed to fetch');
    const json = await res.json();
    return json.data ?? json;
}

export function Clients() {
    const [showForm, setShowForm] = useState(false);

    const { data: clients, isLoading } = useQuery({
        queryKey: ['clients'],
        queryFn: fetchClients,
    });

    const copyToClipboard = (text: string) => {
        navigator.clipboard.writeText(text);
    };

    return (
        <div>
            <div className="mb-8 flex items-center justify-between">
                <div>
                    <h1 className="text-2xl font-bold text-white">OAuth Clients</h1>
                    <p className="text-dark-400">Apps that use your SSO as their identity provider</p>
                </div>
                <button className="btn btn-primary" onClick={() => setShowForm(true)}>
                    <Plus className="h-4 w-4" />
                    Create Client
                </button>
            </div>

            {isLoading ? (
                <div className="text-dark-400">Loading...</div>
            ) : clients?.length === 0 ? (
                <div className="card p-8 text-center">
                    <p className="text-dark-400">No OAuth clients yet</p>
                    <button className="btn btn-primary mt-4" onClick={() => setShowForm(true)}>
                        Create your first client
                    </button>
                </div>
            ) : (
                <div className="space-y-4">
                    {clients?.map((client) => (
                        <div key={client.id} className="card p-4">
                            <div className="flex items-start justify-between">
                                <div>
                                    <h3 className="font-medium text-white">{client.name}</h3>
                                    <div className="mt-2 flex items-center gap-2">
                                        <span className="text-sm text-dark-400">Client ID:</span>
                                        <code className="rounded bg-dark-800 px-2 py-1 text-xs text-primary-400">
                                            {client.id}
                                        </code>
                                        <button
                                            className="text-dark-400 hover:text-white"
                                            onClick={() => copyToClipboard(client.id)}
                                        >
                                            <Copy className="h-4 w-4" />
                                        </button>
                                    </div>
                                </div>
                                <span className="text-xs text-dark-500">
                                    {new Date(client.createdAt * 1000).toLocaleDateString()}
                                </span>
                            </div>
                            <div className="mt-4 border-t border-dark-800 pt-4">
                                <p className="text-sm text-dark-400">Redirect URIs:</p>
                                <div className="mt-2 flex flex-wrap gap-2">
                                    {client.redirectUris.map((uri) => (
                                        <span key={uri} className="rounded bg-dark-800 px-2 py-1 text-xs text-dark-300">
                                            {uri}
                                        </span>
                                    ))}
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {/* Create Client Modal */}
            {showForm && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
                    <div className="card w-full max-w-md p-6">
                        <h2 className="mb-4 text-lg font-semibold text-white">Create OAuth Client</h2>
                        <form onSubmit={(e) => { e.preventDefault(); setShowForm(false); }}>
                            <div className="space-y-4">
                                <div>
                                    <label className="label">Application Name</label>
                                    <input className="input" placeholder="My App" />
                                </div>
                                <div>
                                    <label className="label">Redirect URIs (one per line)</label>
                                    <textarea
                                        className="input min-h-[100px]"
                                        placeholder="https://myapp.com/callback"
                                    />
                                </div>
                            </div>
                            <div className="mt-6 flex justify-end gap-3">
                                <button type="button" className="btn btn-secondary" onClick={() => setShowForm(false)}>
                                    Cancel
                                </button>
                                <button type="submit" className="btn btn-primary">
                                    Create Client
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
