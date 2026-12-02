import { useQuery } from '@tanstack/react-query';
import { Inbox, Loader2, ShieldAlert } from 'lucide-react';
import { fetchAdminEmailLogs, formatAdminDate, type AdminEmailLogRecord } from '@/lib/admin-api';
import { useAdminRuntime } from '@/lib/admin-runtime';

function buildEmailLogSummary(log: AdminEmailLogRecord): string {
    const parts: string[] = [];

    if (log.provider) parts.push(`Provider: ${log.provider}`);
    if (log.templateKey) parts.push(`Template: ${log.templateKey}`);
    if (log.messageId) parts.push(`Message: ${log.messageId}`);
    if (log.workspaceName) parts.push(`Workspace: ${log.workspaceName}`);
    if (log.workspaceId && !log.workspaceName) parts.push(`Workspace: ${log.workspaceId}`);
    if (typeof log.attempts === 'number' && Number.isFinite(log.attempts)) parts.push(`Attempts: ${log.attempts}`);
    if (log.error) parts.push(`Error: ${log.error}`);

    return parts.length > 0 ? parts.join(' · ') : 'No extra details';
}

function getRecipientLabel(log: AdminEmailLogRecord): string {
    return log.recipientEmail || 'Unknown recipient';
}

export function EmailLogs() {
    const { capabilities } = useAdminRuntime();
    const emailLogsQuery = useQuery({
        queryKey: ['admin', 'email-logs'],
        queryFn: ({ signal }) => fetchAdminEmailLogs(signal),
        enabled: capabilities.canManageSystem,
    });
    const emailLogs = emailLogsQuery.data ?? [];

    if (!capabilities.canManageSystem) {
        return (
            <div className="card p-8 text-center text-dark-400">
                <ShieldAlert className="mx-auto mb-3 h-10 w-10 text-dark-600" />
                Access Denied
                <p className="mt-2 text-sm text-dark-500">Email delivery logs are available to super admins only.</p>
            </div>
        );
    }

    return (
        <div>
            <div className="mb-8">
                <h1 className="text-2xl font-bold text-white">W-ID Email Logs</h1>
                <p className="text-dark-400">Inspect outbound email deliveries from the admin email log endpoint.</p>
            </div>

            {emailLogsQuery.isLoading ? (
                <div className="card p-6 text-dark-400">
                    <Loader2 className="mr-2 inline-block h-4 w-4 animate-spin" />
                    Loading email logs...
                </div>
            ) : emailLogsQuery.isError ? (
                <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-red-200">
                    {(emailLogsQuery.error as Error).message}
                </div>
            ) : emailLogs.length === 0 ? (
                <div className="card p-8 text-center text-dark-400">
                    <Inbox className="mx-auto mb-3 h-10 w-10 text-dark-600" />
                    No email logs found.
                </div>
            ) : (
                <div className="card overflow-hidden">
                    <table className="w-full">
                        <thead className="border-b border-dark-800 bg-dark-900">
                            <tr>
                                <th className="px-4 py-3 text-left text-xs font-medium uppercase text-dark-400">Time</th>
                                <th className="px-4 py-3 text-left text-xs font-medium uppercase text-dark-400">Recipient</th>
                                <th className="px-4 py-3 text-left text-xs font-medium uppercase text-dark-400">Subject</th>
                                <th className="px-4 py-3 text-left text-xs font-medium uppercase text-dark-400">Status</th>
                                <th className="px-4 py-3 text-left text-xs font-medium uppercase text-dark-400">Details</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-dark-800">
                            {emailLogs.map((log) => (
                                <tr key={log.id} className="align-top">
                                    <td className="px-4 py-4 text-sm text-dark-400">{formatAdminDate(log.createdAt)}</td>
                                    <td className="px-4 py-4">
                                        <div className="font-medium text-white">{getRecipientLabel(log)}</div>
                                        {log.messageId && <div className="mt-1 text-xs text-dark-500">{log.messageId}</div>}
                                    </td>
                                    <td className="px-4 py-4 text-sm text-dark-300">{log.subject || 'No subject'}</td>
                                    <td className="px-4 py-4">
                                        <span className="rounded-full bg-dark-800 px-2 py-1 text-xs font-medium uppercase tracking-wide text-dark-300">
                                            {log.status || 'unknown'}
                                        </span>
                                    </td>
                                    <td className="px-4 py-4 text-sm text-dark-400">{buildEmailLogSummary(log)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}
