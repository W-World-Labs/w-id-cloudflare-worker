import { useQuery } from '@tanstack/react-query';
import { Activity, Loader2 } from 'lucide-react';
import { fetchAdminLogs, formatAdminDate, type AdminLogRecord } from '@/lib/admin-api';
import { useAdminRuntime } from '@/lib/admin-runtime';

function renderMetadata(metadata: AdminLogRecord['metadata']) {
    if (!metadata) return 'No details';
    if (typeof metadata === 'string') return metadata;
    const entries = Object.entries(metadata).slice(0, 3);
    if (entries.length === 0) return 'No details';
    return entries.map(([key, value]) => `${key}: ${String(value)}`).join(' · ');
}

export function Logs() {
    const { currentWorkspace } = useAdminRuntime();
    const logsQuery = useQuery({
        queryKey: ['admin', 'logs', currentWorkspace?.id ?? 'none'],
        queryFn: ({ signal }) => fetchAdminLogs(currentWorkspace?.id ?? null, signal),
    });
    const logs = logsQuery.data ?? [];

    return (
        <div>
            <div className="mb-8">
                <h1 className="text-2xl font-bold text-white">Logs</h1>
                <p className="text-dark-400">Recent audit activity from the admin JSON endpoint.</p>
            </div>

            {logsQuery.isLoading ? (
                <div className="card p-6 text-dark-400">
                    <Loader2 className="mr-2 inline-block h-4 w-4 animate-spin" />
                    Loading logs...
                </div>
            ) : logsQuery.isError ? (
                <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-red-200">
                    {(logsQuery.error as Error).message}
                </div>
            ) : logs.length === 0 ? (
                <div className="card p-8 text-center text-dark-400">
                    <Activity className="mx-auto mb-3 h-10 w-10 text-dark-600" />
                    No audit logs found.
                </div>
            ) : (
                <div className="space-y-3">
                    {logs.map((log: AdminLogRecord) => (
                        <article key={log.id} className="card p-4">
                            <div className="flex items-start justify-between gap-4">
                                <div>
                                    <h2 className="font-medium text-white">{log.action}</h2>
                                    <p className="mt-1 text-sm text-dark-400">{renderMetadata(log.metadata)}</p>
                                </div>
                                <time className="shrink-0 text-xs text-dark-500">{formatAdminDate(log.createdAt)}</time>
                            </div>
                            <div className="mt-3 flex flex-wrap gap-4 text-xs text-dark-500">
                                <span>User: {log.email || log.userId || 'Unknown'}</span>
                                <span>IP: {log.ipAddress || 'N/A'}</span>
                            </div>
                        </article>
                    ))}
                </div>
            )}
        </div>
    );
}
