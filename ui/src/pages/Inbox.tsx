import { useQuery } from '@tanstack/react-query';
import { Inbox as InboxIcon, Loader2, ShieldAlert } from 'lucide-react';
import { fetchAdminInbox, formatAdminDate, type AdminInboxRecord } from '@/lib/admin-api';
import { useAdminRuntime } from '@/lib/admin-runtime';

function buildInboxSummary(message: AdminInboxRecord): string {
    const parts: string[] = [];

    if (message.provider) parts.push(`Provider: ${message.provider}`);
    if (message.workspaceName) parts.push(`Workspace: ${message.workspaceName}`);
    if (message.workspaceId && !message.workspaceName) parts.push(`Workspace: ${message.workspaceId}`);
    if (message.userId) parts.push(`User: ${message.userId}`);
    if (message.messageId) parts.push(`Message: ${message.messageId}`);
    if (message.snippet) parts.push(`Snippet: ${message.snippet}`);

    return parts.length > 0 ? parts.join(' · ') : 'No extra details';
}

function getSenderLabel(message: AdminInboxRecord): string {
    return message.fromEmail || 'Unknown sender';
}

export function Inbox() {
    const { capabilities } = useAdminRuntime();
    const inboxQuery = useQuery({
        queryKey: ['admin', 'inbox'],
        queryFn: ({ signal }) => fetchAdminInbox(signal),
        enabled: capabilities.canManageSystem,
    });
    const inbox = inboxQuery.data ?? [];

    if (!capabilities.canManageSystem) {
        return (
            <div className="card p-8 text-center text-dark-400">
                <ShieldAlert className="mx-auto mb-3 h-10 w-10 text-dark-600" />
                Access Denied
                <p className="mt-2 text-sm text-dark-500">Inbound email records are available to super admins only.</p>
            </div>
        );
    }

    return (
        <div>
            <div className="mb-8">
                <h1 className="text-2xl font-bold text-white">Inbound Email Inbox</h1>
                <p className="text-dark-400">Review inbound email records from the admin inbox endpoint.</p>
            </div>

            {inboxQuery.isLoading ? (
                <div className="card p-6 text-dark-400">
                    <Loader2 className="mr-2 inline-block h-4 w-4 animate-spin" />
                    Loading inbox messages...
                </div>
            ) : inboxQuery.isError ? (
                <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-red-200">
                    {(inboxQuery.error as Error).message}
                </div>
            ) : inbox.length === 0 ? (
                <div className="card p-8 text-center text-dark-400">
                    <InboxIcon className="mx-auto mb-3 h-10 w-10 text-dark-600" />
                    No inbound email records found.
                </div>
            ) : (
                <div className="card overflow-hidden">
                    <table className="w-full">
                        <thead className="border-b border-dark-800 bg-dark-900">
                            <tr>
                                <th className="px-4 py-3 text-left text-xs font-medium uppercase text-dark-400">Received</th>
                                <th className="px-4 py-3 text-left text-xs font-medium uppercase text-dark-400">Sender</th>
                                <th className="px-4 py-3 text-left text-xs font-medium uppercase text-dark-400">Recipient</th>
                                <th className="px-4 py-3 text-left text-xs font-medium uppercase text-dark-400">Subject</th>
                                <th className="px-4 py-3 text-left text-xs font-medium uppercase text-dark-400">Details</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-dark-800">
                            {inbox.map((message) => (
                                <tr key={message.id} className="align-top">
                                    <td className="px-4 py-4 text-sm text-dark-400">{formatAdminDate(message.receivedAt)}</td>
                                    <td className="px-4 py-4">
                                        <div className="font-medium text-white">{getSenderLabel(message)}</div>
                                        {message.messageId && <div className="mt-1 text-xs text-dark-500">{message.messageId}</div>}
                                    </td>
                                    <td className="px-4 py-4 text-sm text-dark-300">{message.toEmail || 'Unknown recipient'}</td>
                                    <td className="px-4 py-4 text-sm text-dark-300">{message.subject || 'No subject'}</td>
                                    <td className="px-4 py-4 text-sm text-dark-400">
                                        <div>{message.status || 'unknown'}</div>
                                        <div className="mt-1">{buildInboxSummary(message)}</div>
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
