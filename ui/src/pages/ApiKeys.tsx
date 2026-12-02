import { useState } from 'react';
import { Plus, Copy, Trash2, Key } from 'lucide-react';

interface ApiKey {
    id: string;
    name: string;
    keyPrefix: string;
    type: 'anon' | 'service';
    createdAt: number;
    lastUsedAt: number | null;
}

export function ApiKeys() {
    const [showForm, setShowForm] = useState(false);
    const [newKey, setNewKey] = useState<{ id: string; key: string } | null>(null);

    // Mock data
    const apiKeys: ApiKey[] = [];

    const copyToClipboard = (text: string) => {
        navigator.clipboard.writeText(text);
    };

    return (
        <div>
            <div className="mb-8 flex items-center justify-between">
                <div>
                    <h1 className="text-2xl font-bold text-white">API Keys</h1>
                    <p className="text-dark-400">Keys for SDK authentication</p>
                </div>
                <button className="btn btn-primary" onClick={() => setShowForm(true)}>
                    <Plus className="h-4 w-4" />
                    Create Key
                </button>
            </div>

            {/* New Key Alert */}
            {newKey && (
                <div className="mb-6 rounded-lg border border-yellow-500/50 bg-yellow-500/10 p-4">
                    <div className="flex items-center gap-2 text-yellow-400">
                        <Key className="h-5 w-5" />
                        <span className="font-medium">Save your API key now - it won't be shown again!</span>
                    </div>
                    <div className="mt-3 flex items-center gap-2">
                        <code className="flex-1 rounded bg-dark-800 px-3 py-2 text-sm text-white">
                            {newKey.key}
                        </code>
                        <button
                            className="btn btn-secondary"
                            onClick={() => copyToClipboard(newKey.key)}
                        >
                            <Copy className="h-4 w-4" />
                            Copy
                        </button>
                    </div>
                    <button
                        className="mt-3 text-sm text-dark-400 hover:text-white"
                        onClick={() => setNewKey(null)}
                    >
                        I've saved my key
                    </button>
                </div>
            )}

            {apiKeys.length === 0 ? (
                <div className="card p-8 text-center">
                    <Key className="mx-auto h-12 w-12 text-dark-500" />
                    <p className="mt-4 text-dark-400">No API keys created</p>
                    <p className="mt-2 text-sm text-dark-500">
                        Create an API key to use with the JavaScript SDK
                    </p>
                    <button className="btn btn-primary mt-4" onClick={() => setShowForm(true)}>
                        Create your first key
                    </button>
                </div>
            ) : (
                <div className="space-y-4">
                    {apiKeys.map((key) => (
                        <div key={key.id} className="card flex items-center justify-between p-4">
                            <div className="flex items-center gap-4">
                                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-dark-800">
                                    <Key className="h-5 w-5 text-primary-400" />
                                </div>
                                <div>
                                    <h3 className="font-medium text-white">{key.name}</h3>
                                    <p className="text-sm text-dark-400">
                                        {key.keyPrefix}••••••••••••
                                    </p>
                                </div>
                            </div>
                            <div className="flex items-center gap-4">
                                <span className={`text-xs ${key.type === 'service' ? 'text-red-400' : 'text-green-400'}`}>
                                    {key.type}
                                </span>
                                <button className="text-dark-400 hover:text-red-400">
                                    <Trash2 className="h-4 w-4" />
                                </button>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {/* Create Key Modal */}
            {showForm && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
                    <div className="card w-full max-w-md p-6">
                        <h2 className="mb-4 text-lg font-semibold text-white">Create API Key</h2>
                        <form onSubmit={(e) => {
                            e.preventDefault();
                            setNewKey({ id: '1', key: 'ssoauth_anon_' + Math.random().toString(36).slice(2) });
                            setShowForm(false);
                        }}>
                            <div className="space-y-4">
                                <div>
                                    <label className="label">Key Name</label>
                                    <input className="input" placeholder="e.g., Production Frontend" />
                                </div>
                                <div>
                                    <label className="label">Key Type</label>
                                    <select className="input">
                                        <option value="anon">Anonymous (Public)</option>
                                        <option value="service">Service Role (Secret)</option>
                                    </select>
                                    <p className="mt-1 text-xs text-dark-500">
                                        Anonymous keys are safe to expose in frontend code
                                    </p>
                                </div>
                            </div>
                            <div className="mt-6 flex justify-end gap-3">
                                <button type="button" className="btn btn-secondary" onClick={() => setShowForm(false)}>
                                    Cancel
                                </button>
                                <button type="submit" className="btn btn-primary">
                                    Create Key
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
