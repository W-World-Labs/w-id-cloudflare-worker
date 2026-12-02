import { useQuery } from '@tanstack/react-query';
import { Users, Key, Shield, Activity, Boxes } from 'lucide-react';
import { useAdminRuntime } from '@/lib/admin-runtime';

interface Stats {
    users: number;
    providers: number;
    clients: number;
    sessions: number | null;
}

async function fetchStats(): Promise<Stats> {
    const [usersRes, providersRes, clientsRes] = await Promise.all([
        fetch('/api/users?limit=1', { credentials: 'include' }),
        fetch('/api/providers?limit=1', { credentials: 'include' }),
        fetch('/api/clients?limit=1', { credentials: 'include' }),
    ]);

    const [usersJson, providersJson, clientsJson] = await Promise.all([
        usersRes.ok ? usersRes.json() : Promise.resolve({ pagination: { total: 0 } }),
        providersRes.ok ? providersRes.json() : Promise.resolve({ pagination: { total: 0 } }),
        clientsRes.ok ? clientsRes.json() : Promise.resolve({ pagination: { total: 0 } }),
    ]);

    return {
        users: usersJson.pagination?.total ?? 0,
        providers: providersJson.pagination?.total ?? 0,
        clients: clientsJson.pagination?.total ?? 0,
        sessions: null,
    };
}

const statCards = [
    { name: 'Total Users', key: 'users' as const, icon: Users, color: 'text-blue-400' },
    { name: 'OAuth Providers', key: 'providers' as const, icon: Shield, color: 'text-green-400' },
    { name: 'OAuth Clients', key: 'clients' as const, icon: Key, color: 'text-purple-400' },
    { name: 'Active Sessions', key: 'sessions' as const, icon: Activity, color: 'text-orange-400' },
];

export function Dashboard() {
    const { currentWorkspace, workspaces, actor } = useAdminRuntime();
    const { data: stats } = useQuery({
        queryKey: ['stats'],
        queryFn: fetchStats,
    });

    return (
        <div>
            <div className="mb-8">
                <h1 className="text-2xl font-bold text-white">Dashboard</h1>
                <p className="text-dark-400">
                    Overview of your SSO platform
                    {currentWorkspace ? ` · ${currentWorkspace.name}` : ''}
                    {actor?.displayName ? ` · ${actor.displayName}` : ''}
                </p>
            </div>

            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-5">
                {statCards.map((card) => (
                    <div key={card.name} className="card p-6">
                        <div className="flex items-center justify-between">
                            <div>
                                <p className="text-sm text-dark-400">{card.name}</p>
                                <p className="mt-1 text-3xl font-bold text-white">
                                    {stats?.[card.key] ?? '—'}
                                </p>
                                {card.key === 'sessions' && (
                                    <p className="mt-1 text-xs text-dark-500">No dedicated API yet</p>
                                )}
                            </div>
                            <div className={`rounded-lg bg-dark-800 p-3 ${card.color}`}>
                                <card.icon className="h-6 w-6" />
                            </div>
                        </div>
                    </div>
                ))}
                <div className="card p-6">
                    <div className="flex items-center justify-between">
                        <div>
                            <p className="text-sm text-dark-400">Workspaces</p>
                            <p className="mt-1 text-3xl font-bold text-white">{workspaces.length || '—'}</p>
                            <p className="mt-1 text-xs text-dark-500">From shared runtime</p>
                        </div>
                        <div className="rounded-lg bg-dark-800 p-3 text-cyan-400">
                            <Boxes className="h-6 w-6" />
                        </div>
                    </div>
                </div>
            </div>

            <div className="mt-8">
                <h2 className="mb-4 text-lg font-semibold text-white">Quick Actions</h2>
                <div className="grid gap-4 sm:grid-cols-3">
                    <a href="/providers" className="card p-4 hover:border-primary-500 transition-colors">
                        <Shield className="h-8 w-8 text-primary-400" />
                        <h3 className="mt-3 font-medium text-white">Configure Provider</h3>
                        <p className="mt-1 text-sm text-dark-400">Add GitHub, Google, or Microsoft login</p>
                    </a>
                    <a href="/clients" className="card p-4 hover:border-primary-500 transition-colors">
                        <Key className="h-8 w-8 text-primary-400" />
                        <h3 className="mt-3 font-medium text-white">Create OAuth Client</h3>
                        <p className="mt-1 text-sm text-dark-400">Register an app to use your SSO</p>
                    </a>
                    <a href="/workspaces" className="card p-4 hover:border-primary-500 transition-colors">
                        <Boxes className="h-8 w-8 text-primary-400" />
                        <h3 className="mt-3 font-medium text-white">Manage Workspaces</h3>
                        <p className="mt-1 text-sm text-dark-400">Create and switch team workspaces</p>
                    </a>
                </div>
            </div>
        </div>
    );
}
