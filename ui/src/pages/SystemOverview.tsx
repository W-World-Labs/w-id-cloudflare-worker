import { useQuery } from '@tanstack/react-query';
import { Activity, Database, Loader2, ShieldAlert, Users, Building2, Globe } from 'lucide-react';
import { fetchAdminOverview, formatAdminDate, type AdminOverviewPayload } from '@/lib/admin-api';
import { useAdminRuntime } from '@/lib/admin-runtime';

const statMeta = [
    { key: 'totalUsers', label: 'Users', icon: Users },
    { key: 'totalSessions', label: 'Sessions', icon: Activity },
    { key: 'totalWorkspaces', label: 'Workspaces', icon: Building2 },
    { key: 'totalClients', label: 'Clients', icon: Database },
    { key: 'totalWebhooks', label: 'Webhooks', icon: Globe },
    { key: 'superAdmins', label: 'Super Admins', icon: ShieldAlert },
] as const;

export function SystemOverview() {
    const { capabilities, systemWorkspace } = useAdminRuntime();
    const overviewQuery = useQuery({
        queryKey: ['admin', 'system-overview'],
        queryFn: ({ signal }) => fetchAdminOverview(signal),
        enabled: capabilities.canManageSystem,
    });
    const overview = overviewQuery.data;

    if (!capabilities.canManageSystem) {
        return (
            <div className="card p-8 text-center text-dark-400">
                <ShieldAlert className="mx-auto mb-3 h-10 w-10 text-dark-600" />
                System overview is available to super admins only.
            </div>
        );
    }

    return (
        <div>
            <div className="mb-8">
                <h1 className="text-2xl font-bold text-white">System Overview</h1>
                <p className="text-dark-400">
                    Platform-wide metrics
                    {systemWorkspace ? ` · ${systemWorkspace.name}` : ''}
                </p>
            </div>

            {overviewQuery.isLoading ? (
                <div className="card p-6 text-dark-400">
                    <Loader2 className="mr-2 inline-block h-4 w-4 animate-spin" />
                    Loading system overview...
                </div>
            ) : overviewQuery.isError ? (
                <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-red-200">
                    {(overviewQuery.error as Error).message}
                </div>
            ) : (
                <OverviewContent overview={(overview ?? {}) as AdminOverviewPayload} />
            )}
        </div>
    );
}

function OverviewContent({ overview }: { overview: AdminOverviewPayload }) {
    return (
        <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {statMeta.map(({ key, label, icon: Icon }) => (
                    <div key={key} className="card p-5">
                        <div className="flex items-center justify-between">
                            <div>
                                <p className="text-sm text-dark-400">{label}</p>
                                <p className="mt-2 text-3xl font-bold text-white">
                                    {(overview[key as keyof AdminOverviewPayload] as number | undefined) ?? 0}
                                </p>
                            </div>
                            <Icon className="h-6 w-6 text-primary-400" />
                        </div>
                    </div>
                ))}
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
                <section className="card p-5">
                    <h2 className="font-semibold text-white">Role Distribution</h2>
                    <div className="mt-4 space-y-3">
                        {overview.roleDistribution?.length ? (
                            overview.roleDistribution.map((item) => (
                                <div key={item.role} className="flex items-center justify-between text-sm">
                                    <span className="text-dark-300">{item.role}</span>
                                    <span className="text-white">{item.count}</span>
                                </div>
                            ))
                        ) : (
                            <p className="text-sm text-dark-400">No role distribution data.</p>
                        )}
                    </div>
                </section>

                <section className="card p-5">
                    <h2 className="font-semibold text-white">Workspace Types</h2>
                    <div className="mt-4 space-y-3">
                        {overview.workspaceTypes?.length ? (
                            overview.workspaceTypes.map((item) => (
                                <div key={item.type} className="flex items-center justify-between text-sm">
                                    <span className="text-dark-300">{item.type}</span>
                                    <span className="text-white">{item.count}</span>
                                </div>
                            ))
                        ) : (
                            <p className="text-sm text-dark-400">No workspace type breakdown available.</p>
                        )}
                    </div>
                </section>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
                <section className="card p-5">
                    <h2 className="font-semibold text-white">Recent Users</h2>
                    <div className="mt-4 space-y-3">
                        {overview.recentUsers?.length ? (
                            overview.recentUsers.map((user) => (
                                <div key={user.id} className="flex items-center justify-between gap-4 text-sm">
                                    <div className="min-w-0">
                                        <p className="truncate text-white">{user.displayName || user.email}</p>
                                        <p className="truncate text-dark-400">{user.email}</p>
                                    </div>
                                    <span className="shrink-0 text-dark-500">{formatAdminDate(user.createdAt)}</span>
                                </div>
                            ))
                        ) : (
                            <p className="text-sm text-dark-400">No recent users yet.</p>
                        )}
                    </div>
                </section>

                <section className="card p-5">
                    <h2 className="font-semibold text-white">Recent Activity</h2>
                    <div className="mt-4 space-y-3">
                        {overview.recentActivity?.length ? (
                            overview.recentActivity.map((activity, index) => (
                                <div key={activity.id ?? `${activity.action}-${index}`} className="flex items-center justify-between text-sm">
                                    <span className="text-dark-300">{activity.action}</span>
                                    <span className="text-dark-500">{formatAdminDate(activity.createdAt)}</span>
                                </div>
                            ))
                        ) : (
                            <p className="text-sm text-dark-400">No recent activity available.</p>
                        )}
                    </div>
                </section>
            </div>
        </div>
    );
}
