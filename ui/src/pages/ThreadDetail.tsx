import { Link, useLocation, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Loader2, Mail, MessageSquareText } from 'lucide-react';
import {
    fetchAdminEmailThread,
    fetchAdminInboxMessage,
    formatAdminDate,
    type AdminMailMessageRecord,
    type AdminMailThreadRecord,
} from '@/lib/admin-api';
import { useAdminRuntime } from '@/lib/admin-runtime';

function StatusBadge({ value }: { value?: string | null }) {
    return (
        <span className="rounded-full bg-dark-800 px-2 py-1 text-xs font-medium uppercase tracking-wide text-dark-300">
            {value || 'unknown'}
        </span>
    );
}

function MessageCard({ message, title }: { message: AdminMailMessageRecord; title: string }) {
    return (
        <section className="card p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                    <h3 className="text-lg font-semibold text-white">{title}</h3>
                    <p className="mt-1 text-sm text-dark-400">
                        {message.fromEmail || 'Unknown sender'} → {message.toEmail || 'Unknown recipient'}
                    </p>
                </div>
                <div className="flex flex-wrap gap-2">
                    <StatusBadge value={message.status} />
                    {message.direction ? <StatusBadge value={message.direction} /> : null}
                </div>
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                <Info label="Message ID" value={message.messageId || 'Unknown'} />
                <Info label="Thread ID" value={message.threadId || 'Unknown'} />
                <Info label="Received" value={formatAdminDate(message.receivedAt)} />
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <div>
                    <p className="text-xs uppercase tracking-wide text-dark-500">Subject</p>
                    <p className="mt-1 text-white">{message.subject || 'No subject'}</p>
                </div>
                <div>
                    <p className="text-xs uppercase tracking-wide text-dark-500">Route</p>
                    <p className="mt-1 text-white">
                        {message.threadId ? 'Threaded message' : 'Standalone message'}
                    </p>
                </div>
            </div>

            {message.textBody ? (
                <div className="mt-5">
                    <p className="text-xs uppercase tracking-wide text-dark-500">Text Body</p>
                    <pre className="mt-2 whitespace-pre-wrap rounded-lg border border-dark-800 bg-dark-950 p-4 text-sm text-dark-200">
                        {message.textBody}
                    </pre>
                </div>
            ) : null}

            {message.htmlBody ? (
                <div className="mt-5">
                    <p className="text-xs uppercase tracking-wide text-dark-500">HTML Body</p>
                    <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap rounded-lg border border-dark-800 bg-dark-950 p-4 text-sm text-dark-200">
                        {message.htmlBody}
                    </pre>
                </div>
            ) : null}

            {message.headers ? (
                <div className="mt-5">
                    <p className="text-xs uppercase tracking-wide text-dark-500">Headers</p>
                    <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap rounded-lg border border-dark-800 bg-dark-950 p-4 text-sm text-dark-200">
                        {typeof message.headers === 'string' ? message.headers : JSON.stringify(message.headers, null, 2)}
                    </pre>
                </div>
            ) : null}
        </section>
    );
}

function Info({ label, value }: { label: string; value: string }) {
    return (
        <div className="rounded-lg border border-dark-800 bg-dark-950 p-4">
            <p className="text-xs uppercase tracking-wide text-dark-500">{label}</p>
            <p className="mt-1 text-sm text-white">{value}</p>
        </div>
    );
}

function ThreadMessage({ message }: { message: AdminMailMessageRecord }) {
    return (
        <article className="rounded-lg border border-dark-800 bg-dark-950 p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                    <p className="text-sm font-medium text-white">{message.subject || 'No subject'}</p>
                    <p className="mt-1 text-sm text-dark-400">
                        {message.fromEmail || 'Unknown sender'} → {message.toEmail || 'Unknown recipient'}
                    </p>
                </div>
                <div className="text-right text-xs text-dark-500">
                    <div>{message.direction || 'unknown'}</div>
                    <div>{formatAdminDate(message.receivedAt)}</div>
                </div>
            </div>
            {message.textBody ? <pre className="mt-4 whitespace-pre-wrap text-sm text-dark-200">{message.textBody}</pre> : null}
            {!message.textBody && message.htmlBody ? <pre className="mt-4 whitespace-pre-wrap text-sm text-dark-200">{message.htmlBody}</pre> : null}
        </article>
    );
}

export function ThreadDetail() {
    const { id = '' } = useParams();
    const { pathname } = useLocation();
    const { capabilities } = useAdminRuntime();
    const isInboxDetail = pathname.includes('/email/inbox/');

    const query = useQuery({
        queryKey: ['admin', 'mail-thread-detail', isInboxDetail ? 'inbox' : 'thread', id],
        queryFn: async ({ signal }) => (isInboxDetail ? fetchAdminInboxMessage(id, signal) : fetchAdminEmailThread(id, signal)),
        enabled: capabilities.canManageSystem && Boolean(id),
    });

    if (!capabilities.canManageSystem) {
        return (
            <div className="card p-8 text-center text-dark-400">
                <Mail className="mx-auto mb-3 h-10 w-10 text-dark-600" />
                Access Denied
                <p className="mt-2 text-sm text-dark-500">Mail thread details are available to super admins only.</p>
            </div>
        );
    }

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                    <Link to={isInboxDetail ? '/email/inbox' : '/email/threads'} className="inline-flex items-center gap-2 text-sm text-dark-400 hover:text-white">
                        <ArrowLeft className="h-4 w-4" />
                        Back to {isInboxDetail ? 'Inbox' : 'Threads'}
                    </Link>
                    <h1 className="mt-3 text-2xl font-bold text-white">
                        {isInboxDetail ? 'Inbox Message' : 'Thread Detail'}
                    </h1>
                    <p className="text-dark-400">
                        {isInboxDetail ? 'Inspect a single inbound message and its normalized metadata.' : 'Inspect a normalized conversation thread and its messages.'}
                    </p>
                </div>
                <StatusBadge value={isInboxDetail ? 'inbox' : 'thread'} />
            </div>

            {query.isLoading ? (
                <div className="card p-6 text-dark-400">
                    <Loader2 className="mr-2 inline-block h-4 w-4 animate-spin" />
                    Loading thread details...
                </div>
            ) : query.isError ? (
                <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-red-200">
                    {(query.error as Error).message}
                </div>
            ) : isInboxDetail ? (
                <InboxDetail message={query.data as AdminMailMessageRecord} />
            ) : (
                <ThreadView thread={query.data as AdminMailThreadRecord} />
            )}
        </div>
    );
}

function InboxDetail({ message }: { message: AdminMailMessageRecord }) {
    return (
        <div className="space-y-6">
            <MessageCard message={message} title={message.subject || 'Inbox message'} />
            {message.threadId ? (
                <div className="card p-5">
                    <div className="flex items-center justify-between gap-4">
                        <div>
                            <h2 className="font-semibold text-white">Thread Link</h2>
                            <p className="text-sm text-dark-400">Open the normalized conversation for this message.</p>
                        </div>
                        <Link to={`/email/threads/${message.threadId}`} className="inline-flex items-center gap-2 text-sm text-primary-400 hover:text-primary-300">
                            Open thread
                            <ArrowRight className="h-4 w-4" />
                        </Link>
                    </div>
                </div>
            ) : null}
        </div>
    );
}

function ThreadView({ thread }: { thread: AdminMailThreadRecord }) {
    const messages = thread.messages ?? (thread.latestMessage ? [thread.latestMessage] : []);

    return (
        <div className="space-y-6">
            <section className="card p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                        <h2 className="text-lg font-semibold text-white">{thread.subjectNormalized || 'Untitled thread'}</h2>
                        <p className="text-sm text-dark-400">{thread.messageCount} message{thread.messageCount === 1 ? '' : 's'}</p>
                    </div>
                    <div className="text-right text-xs text-dark-500">
                        <div>Created {formatAdminDate(thread.createdAt)}</div>
                        <div>Updated {formatAdminDate(thread.updatedAt)}</div>
                    </div>
                </div>
                <div className="mt-4 grid gap-4 sm:grid-cols-3">
                    <Info label="Thread ID" value={thread.id} />
                    <Info label="Workspace" value={thread.workspaceId || 'Unknown'} />
                    <Info label="Last Message" value={formatAdminDate(thread.lastMessageAt)} />
                </div>
            </section>

            <section className="space-y-4">
                <div className="flex items-center gap-2">
                    <MessageSquareText className="h-5 w-5 text-primary-400" />
                    <h3 className="font-semibold text-white">Messages</h3>
                </div>
                {messages.length > 0 ? (
                    <div className="space-y-4">
                        {messages.map((message) => (
                            <ThreadMessage key={message.id} message={message} />
                        ))}
                    </div>
                ) : (
                    <div className="card p-6 text-dark-400">No messages were returned for this thread.</div>
                )}
            </section>
        </div>
    );
}
