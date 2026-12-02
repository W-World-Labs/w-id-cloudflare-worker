import { useQuery } from '@tanstack/react-query';
import { Loader2, RotateCcw, ShieldAlert } from 'lucide-react';
import { fetchAdminSessions, formatAdminDate, revokeAdminSession, type AdminSessionRecord } from '@/lib/admin-api';
import { useAdminRuntime } from '@/lib/admin-runtime';

export function Sessions() {
    const { capabilities } = useAdminRuntime();
    const sessionsQuery = useQuery({
        queryKey: ['admin', 'sessions'],
        queryFn: ({ signal }) => fetchAdminSessions(signal),
    });
    const sessions = sessionsQuery.data ?? [];

    async function handleRevoke(sessionId: string) {
        if (!confirm('Revoke this session?')) return;
        await revokeAdminSession(sessionId);
        await sessionsQuery.refetch();
    }

    return (
        <div>
            <div className="mb-8">
                <h1 className="text-2xl font-bold text-white">Sessions</h1>
                <p className="text-dark-400">Monitor and revoke active sessions from the admin JSON endpoint.</p>
            </div>

            {sessionsQuery.isLoading ? (
                <div className="card p-6 text-dark-400">
                    <Loader2 className="mr-2 inline-block h-4 w-4 animate-spin" />
                    Loading sessions...
                </div>
            ) : sessionsQuery.isError ? (
                <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-red-200">
                    {(sessionsQuery.error as Error).message}
                </div>
            ) : sessions.length === 0 ? (
                <div className="card p-8 text-center text-dark-400">
                    <ShieldAlert className="mx-auto mb-3 h-10 w-10 text-dark-600" />
                    No active sessions found.
                </div>
            ) : (
                <div className="card overflow-hidden">
                    <table className="w-full">
                        <thead className="border-b border-dark-800 bg-dark-900">
                            <tr>
                                <th className="px-4 py-3 text-left text-xs font-medium uppercase text-dark-400">User</th>
                                <th className="px-4 py-3 text-left text-xs font-medium uppercase text-dark-400">IP</th>
                                <th className="px-4 py-3 text-left text-xs font-medium uppercase text-dark-400">User Agent</th>
                                <th className="px-4 py-3 text-left text-xs font-medium uppercase text-dark-400">Created</th>
                                <th className="px-4 py-3 text-right text-xs font-medium uppercase text-dark-400">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-dark-800">
                            {sessions.map((session: AdminSessionRecord) => (
                                <tr key={session.id} className="align-top">
                                    <td className="px-4 py-4">
                                        <div className="font-medium text-white">
                                            {session.displayName || session.email || session.userId || 'Unknown user'}
                                        </div>
                                        {session.workspaceName && <div className="text-sm text-dark-400">{session.workspaceName}</div>}
                                    </td>
                                    <td className="px-4 py-4 text-sm text-dark-300">{session.ipAddress || 'N/A'}</td>
                                    <td className="px-4 py-4 text-sm text-dark-300">{session.userAgent || 'N/A'}</td>
                                    <td className="px-4 py-4 text-sm text-dark-400">{formatAdminDate(session.createdAt)}</td>
                                    <td className="px-4 py-4 text-right">
                                        <button
                                            type="button"
                                            className="btn btn-danger"
                                            onClick={() => handleRevoke(session.id)}
                                            disabled={!capabilities.canManageSystem}
                                        >
                                            <RotateCcw className="h-4 w-4" />
                                            Revoke
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}
