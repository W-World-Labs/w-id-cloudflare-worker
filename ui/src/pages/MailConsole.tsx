import { useLocation, NavLink, Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Loader2, Mail, Inbox, Send, Globe, AtSign, MessageSquareText } from 'lucide-react';
import type { ReactNode } from 'react';
import {
    fetchAdminEmailDeliveries,
    fetchAdminEmailThreads,
    fetchAdminInbox,
    fetchAdminMailAddresses,
    fetchAdminMailDomains,
    fetchAdminMailOverview,
    formatAdminDate,
    type AdminInboxRecord,
    type AdminMailAddressRecord,
    type AdminMailDeliveryRecord,
    type AdminMailDomainRecord,
    type AdminMailOverviewPayload,
    type AdminMailThreadRecord,
} from '@/lib/admin-api';
import { useAdminRuntime } from '@/lib/admin-runtime';

const mailSections = [
    { name: 'Overview', href: '/email', icon: Mail },
    { name: 'Inbox', href: '/email/inbox', icon: Inbox },
    { name: 'Threads', href: '/email/threads', icon: MessageSquareText },
    { name: 'Deliveries', href: '/email/deliveries', icon: Send },
    { name: 'Domains', href: '/email/domains', icon: Globe },
    { name: 'Addresses', href: '/email/addresses', icon: AtSign },
];

function getView(pathname: string): 'overview' | 'inbox' | 'threads' | 'deliveries' | 'domains' | 'addresses' {
    if (pathname.startsWith('/email/inbox')) return 'inbox';
    if (pathname.startsWith('/email/threads')) return 'threads';
    if (pathname.startsWith('/email/deliveries')) return 'deliveries';
    if (pathname.startsWith('/email/domains')) return 'domains';
    if (pathname.startsWith('/email/addresses')) return 'addresses';
    return 'overview';
}

function getMailCount(counts: Record<string, number> | undefined, keys: string[]): number {
    if (!counts) return 0;
    for (const key of keys) {
        const value = counts[key];
        if (typeof value === 'number') return value;
    }
    return 0;
}

function MailShell({ children }: { children: ReactNode }) {
    return (
        <div className="space-y-6">
            <div>
                <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                        <h1 className="text-2xl font-bold text-white">Mail Platform</h1>
                        <p className="text-dark-400">Operational console for inboxes, threads, delivery jobs, and routing data.</p>
                    </div>
                </div>

                <div className="mt-5 flex flex-wrap gap-2">
                    {mailSections.map((item) => (
                        <NavLink
                            key={item.href}
                            to={item.href}
                            end={item.href === '/email'}
                            className={({ isActive }) => isActive
                                ? 'inline-flex items-center gap-2 rounded-full border border-primary-500/40 bg-primary-500/10 px-3 py-1.5 text-sm font-medium text-primary-300'
                                : 'inline-flex items-center gap-2 rounded-full border border-dark-800 bg-dark-900 px-3 py-1.5 text-sm font-medium text-dark-300 hover:border-dark-700 hover:text-white'
                            }
                        >
                            <item.icon className="h-4 w-4" />
                            {item.name}
                        </NavLink>
                    ))}
                </div>
            </div>

            {children}
        </div>
    );
}

function SectionEmpty({ title, description, icon: Icon }: { title: string; description: string; icon: typeof Mail }) {
    return (
        <div className="card p-8 text-center text-dark-400">
            <Icon className="mx-auto h-12 w-12 text-dark-600" />
            <p className="mt-4 text-white">{title}</p>
            <p className="mt-2 text-sm text-dark-500">{description}</p>
        </div>
    );
}

function MailOverview({ overview }: { overview: AdminMailOverviewPayload }) {
    const counts = overview.counts ?? {};
    const cards = [
        { label: 'Inbox', value: getMailCount(counts, ['inbox', 'inboxCount', 'messages', 'messageCount', 'totalInbox']) },
        { label: 'Threads', value: getMailCount(counts, ['threads', 'threadCount', 'mailThreads']) },
        { label: 'Deliveries', value: getMailCount(counts, ['deliveries', 'deliveryCount', 'jobs']) },
        { label: 'Queued', value: getMailCount(counts, ['queued', 'queuedCount', 'queuedDeliveries']) },
        { label: 'Domains', value: getMailCount(counts, ['domains', 'domainCount']) },
        { label: 'Addresses', value: getMailCount(counts, ['addresses', 'addressCount']) },
    ];

    return (
        <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {cards.map((card) => (
                    <div key={card.label} className="card p-5">
                        <p className="text-sm text-dark-400">{card.label}</p>
                        <p className="mt-2 text-3xl font-bold text-white">{card.value}</p>
                    </div>
                ))}
            </div>

            <div className="grid gap-6 xl:grid-cols-2">
                <section className="card p-5">
                    <div className="flex items-center justify-between">
                        <div>
                            <h2 className="font-semibold text-white">Recent Inbox</h2>
                            <p className="text-sm text-dark-400">Latest inbound messages and their routing state.</p>
                        </div>
                        <Link to="/email/inbox" className="text-sm text-primary-400 hover:text-primary-300">View all</Link>
                    </div>
                    <div className="mt-4 space-y-3">
                        {(overview.recentInbox ?? overview.inbox ?? []).length ? (
                            (overview.recentInbox ?? overview.inbox ?? []).slice(0, 5).map((message) => (
                                <MailRow key={message.id} message={message} />
                            ))
                        ) : (
                            <p className="text-sm text-dark-400">No inbound mail yet.</p>
                        )}
                    </div>
                </section>

                <section className="card p-5">
                    <div className="flex items-center justify-between">
                        <div>
                            <h2 className="font-semibold text-white">Recent Deliveries</h2>
                            <p className="text-sm text-dark-400">Queued and sent delivery jobs at a glance.</p>
                        </div>
                        <Link to="/email/deliveries" className="text-sm text-primary-400 hover:text-primary-300">View all</Link>
                    </div>
                    <div className="mt-4 space-y-3">
                        {(overview.recentDeliveries ?? overview.deliveries ?? []).length ? (
                            (overview.recentDeliveries ?? overview.deliveries ?? []).slice(0, 5).map((delivery) => (
                                <DeliveryRow key={delivery.id} delivery={delivery} />
                            ))
                        ) : (
                            <p className="text-sm text-dark-400">No delivery jobs yet.</p>
                        )}
                    </div>
                </section>
            </div>

            <div className="grid gap-6 xl:grid-cols-2">
                <section className="card p-5">
                    <div className="flex items-center justify-between">
                        <div>
                            <h2 className="font-semibold text-white">Domains</h2>
                            <p className="text-sm text-dark-400">Configured mail domains and verification state.</p>
                        </div>
                        <Link to="/email/domains" className="text-sm text-primary-400 hover:text-primary-300">Manage</Link>
                    </div>
                    <div className="mt-4 space-y-3">
                        {(overview.recentDomains ?? overview.domains ?? []).length ? (
                            (overview.recentDomains ?? overview.domains ?? []).slice(0, 4).map((domain) => (
                                <DomainRow key={domain.id} domain={domain} />
                            ))
                        ) : (
                            <p className="text-sm text-dark-400">No domains configured.</p>
                        )}
                    </div>
                </section>

                <section className="card p-5">
                    <div className="flex items-center justify-between">
                        <div>
                            <h2 className="font-semibold text-white">Addresses</h2>
                            <p className="text-sm text-dark-400">Delivery endpoints and reply-to targets.</p>
                        </div>
                        <Link to="/email/addresses" className="text-sm text-primary-400 hover:text-primary-300">Manage</Link>
                    </div>
                    <div className="mt-4 space-y-3">
                        {(overview.recentAddresses ?? overview.addresses ?? []).length ? (
                            (overview.recentAddresses ?? overview.addresses ?? []).slice(0, 4).map((address) => (
                                <AddressRow key={address.id} address={address} />
                            ))
                        ) : (
                            <p className="text-sm text-dark-400">No addresses configured.</p>
                        )}
                    </div>
                </section>
            </div>
        </div>
    );
}

function MailRow({ message }: { message: AdminInboxRecord }) {
    return (
        <Link
            to={`/email/inbox/${message.id}`}
            className="flex items-start justify-between gap-4 rounded-lg border border-dark-800 bg-dark-950 px-4 py-3 transition hover:border-dark-700 hover:bg-dark-900/80"
        >
            <div className="min-w-0">
                <p className="truncate text-sm font-medium text-white">{message.subject || 'No subject'}</p>
                <p className="truncate text-xs text-dark-400">
                    {message.fromEmail || 'Unknown sender'} → {message.toEmail || 'Unknown recipient'}
                </p>
            </div>
            <div className="shrink-0 text-right text-xs text-dark-500">
                <div>{message.status || 'unknown'}</div>
                <div>{formatAdminDate(message.receivedAt)}</div>
            </div>
        </Link>
    );
}

function ThreadRow({ thread }: { thread: AdminMailThreadRecord }) {
    return (
        <Link
            to={`/email/threads/${thread.id}`}
            className="flex items-start justify-between gap-4 rounded-lg border border-dark-800 bg-dark-950 px-4 py-3 transition hover:border-dark-700 hover:bg-dark-900/80"
        >
            <div className="min-w-0">
                <p className="truncate text-sm font-medium text-white">{thread.subjectNormalized || 'Untitled thread'}</p>
                <p className="text-xs text-dark-400">{thread.messageCount} message{thread.messageCount === 1 ? '' : 's'}</p>
            </div>
            <div className="shrink-0 text-right text-xs text-dark-500">
                <div>{formatAdminDate(thread.lastMessageAt)}</div>
                <div>{thread.id}</div>
            </div>
        </Link>
    );
}

function DeliveryRow({ delivery }: { delivery: AdminMailDeliveryRecord }) {
    return (
        <Link
            to={`/email/deliveries/${delivery.id}`}
            className="flex items-start justify-between gap-4 rounded-lg border border-dark-800 bg-dark-950 px-4 py-3 transition hover:border-dark-700 hover:bg-dark-900/80"
        >
            <div className="min-w-0">
                <p className="truncate text-sm font-medium text-white">{delivery.templateKey || 'Untitled delivery'}</p>
                <p className="truncate text-xs text-dark-400">
                    {delivery.providerType || 'unknown provider'} · {delivery.idempotencyKey || 'no idempotency key'}
                </p>
            </div>
            <div className="shrink-0 text-right text-xs text-dark-500">
                <div>{delivery.status || 'unknown'}</div>
                <div>{formatAdminDate(delivery.createdAt)}</div>
            </div>
        </Link>
    );
}

function DomainRow({ domain }: { domain: AdminMailDomainRecord }) {
    return (
        <div className="flex items-start justify-between gap-4 rounded-lg border border-dark-800 bg-dark-950 px-4 py-3">
            <div className="min-w-0">
                <p className="truncate text-sm font-medium text-white">{domain.domain}</p>
                <p className="text-xs text-dark-400">{domain.providerType || 'manual'} · {domain.verificationStatus || 'pending'}</p>
            </div>
            <div className="text-xs text-dark-500">{domain.status || 'unknown'}</div>
        </div>
    );
}

function AddressRow({ address }: { address: AdminMailAddressRecord }) {
    return (
        <div className="flex items-start justify-between gap-4 rounded-lg border border-dark-800 bg-dark-950 px-4 py-3">
            <div className="min-w-0">
                <p className="truncate text-sm font-medium text-white">{address.address}</p>
                <p className="text-xs text-dark-400">{address.kind || 'inbox'} · {address.routeType || 'worker'}</p>
            </div>
            <div className="text-xs text-dark-500">{address.enabled ? 'Enabled' : 'Disabled'}</div>
        </div>
    );
}

export function MailConsole() {
    const { capabilities } = useAdminRuntime();
    const location = useLocation();
    const view = getView(location.pathname);

    const query = useQuery({
        queryKey: ['admin', 'mail-console', view],
        queryFn: async ({ signal }) => {
            if (view === 'inbox') return fetchAdminInbox(signal);
            if (view === 'threads') return fetchAdminEmailThreads(signal);
            if (view === 'deliveries') return fetchAdminEmailDeliveries(signal);
            if (view === 'domains') return fetchAdminMailDomains(signal);
            if (view === 'addresses') return fetchAdminMailAddresses(signal);
            return fetchAdminMailOverview(signal);
        },
        enabled: capabilities.canManageSystem,
    });

    if (!capabilities.canManageSystem) {
        return (
            <div className="card p-8 text-center text-dark-400">
                <Mail className="mx-auto mb-3 h-10 w-10 text-dark-600" />
                Access Denied
                <p className="mt-2 text-sm text-dark-500">Mail console access is available to super admins only.</p>
            </div>
        );
    }

    const data = query.data as AdminMailOverviewPayload | AdminInboxRecord[] | AdminMailThreadRecord[] | AdminMailDeliveryRecord[] | AdminMailDomainRecord[] | AdminMailAddressRecord[] | undefined;

    return (
        <MailShell>
            {query.isLoading ? (
                <div className="card p-6 text-dark-400">
                    <Loader2 className="mr-2 inline-block h-4 w-4 animate-spin" />
                    Loading mail console...
                </div>
            ) : query.isError ? (
                <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-red-200">
                    {(query.error as Error).message}
                </div>
            ) : view === 'overview' ? (
                <MailOverview overview={(data ?? {}) as AdminMailOverviewPayload} />
            ) : view === 'inbox' ? (
                (Array.isArray(data) && data.length > 0) ? (
                    <section className="card overflow-hidden">
                        <div className="border-b border-dark-800 px-5 py-4">
                            <h2 className="font-semibold text-white">Inbox</h2>
                            <p className="mt-1 text-sm text-dark-400">All inbound messages received by the mail platform.</p>
                        </div>
                        <div className="divide-y divide-dark-800">
                            {data.map((message) => (
                                <Link
                                    key={(message as AdminInboxRecord).id}
                                    to={`/email/inbox/${(message as AdminInboxRecord).id}`}
                                    className="flex items-center justify-between gap-4 px-5 py-4 transition hover:bg-dark-800/50"
                                >
                                    <div className="min-w-0">
                                        <p className="truncate font-medium text-white">{(message as AdminInboxRecord).subject || 'No subject'}</p>
                                        <p className="truncate text-sm text-dark-400">
                                            {(message as AdminInboxRecord).fromEmail || 'Unknown sender'} → {(message as AdminInboxRecord).toEmail || 'Unknown recipient'}
                                        </p>
                                    </div>
                                    <div className="shrink-0 text-right text-xs text-dark-500">
                                        <div>{(message as AdminInboxRecord).status || 'unknown'}</div>
                                        <div>{formatAdminDate((message as AdminInboxRecord).receivedAt)}</div>
                                    </div>
                                </Link>
                            ))}
                        </div>
                    </section>
                ) : (
                    <SectionEmpty
                        title="No inbound email records found."
                        description="Inbound messages will appear here once the system starts receiving mail."
                        icon={Inbox}
                    />
                )
            ) : view === 'threads' ? (
                (Array.isArray(data) && data.length > 0) ? (
                    <section className="card overflow-hidden">
                        <div className="border-b border-dark-800 px-5 py-4">
                            <h2 className="font-semibold text-white">Threads</h2>
                            <p className="mt-1 text-sm text-dark-400">Conversation groups derived from inbound and outbound messages.</p>
                        </div>
                        <div className="divide-y divide-dark-800">
                            {data.map((thread) => (
                                <div key={(thread as AdminMailThreadRecord).id} className="px-5 py-4">
                                    <ThreadRow thread={thread as AdminMailThreadRecord} />
                                </div>
                            ))}
                        </div>
                    </section>
                ) : (
                    <SectionEmpty
                        title="No threads found."
                        description="Threads are created once mail traffic is normalized into conversations."
                        icon={MessageSquareText}
                    />
                )
            ) : view === 'deliveries' ? (
                (Array.isArray(data) && data.length > 0) ? (
                    <section className="card overflow-hidden">
                        <div className="border-b border-dark-800 px-5 py-4">
                            <h2 className="font-semibold text-white">Deliveries</h2>
                            <p className="mt-1 text-sm text-dark-400">Delivery jobs queued for outbound mail transport.</p>
                        </div>
                        <div className="divide-y divide-dark-800">
                            {data.map((delivery) => (
                                <div key={(delivery as AdminMailDeliveryRecord).id} className="px-5 py-4">
                                    <DeliveryRow delivery={delivery as AdminMailDeliveryRecord} />
                                </div>
                            ))}
                        </div>
                    </section>
                ) : (
                    <SectionEmpty
                        title="No delivery jobs found."
                        description="Queued outbound jobs will appear here once mail sending starts."
                        icon={Send}
                    />
                )
            ) : view === 'domains' ? (
                (Array.isArray(data) && data.length > 0) ? (
                    <section className="card overflow-hidden">
                        <div className="border-b border-dark-800 px-5 py-4">
                            <h2 className="font-semibold text-white">Domains</h2>
                            <p className="mt-1 text-sm text-dark-400">Registered mail domains and verification state.</p>
                        </div>
                        <div className="divide-y divide-dark-800">
                            {data.map((domain) => (
                                <div key={(domain as AdminMailDomainRecord).id} className="px-5 py-4">
                                    <DomainRow domain={domain as AdminMailDomainRecord} />
                                </div>
                            ))}
                        </div>
                    </section>
                ) : (
                    <SectionEmpty
                        title="No domains configured."
                        description="Add your first mail domain to begin routing inbound and outbound addresses."
                        icon={Globe}
                    />
                )
            ) : (Array.isArray(data) && data.length > 0) ? (
                <section className="card overflow-hidden">
                    <div className="border-b border-dark-800 px-5 py-4">
                        <h2 className="font-semibold text-white">Addresses</h2>
                        <p className="mt-1 text-sm text-dark-400">Mail addresses and route intents for the platform.</p>
                    </div>
                    <div className="divide-y divide-dark-800">
                        {data.map((address) => (
                            <div key={(address as AdminMailAddressRecord).id} className="px-5 py-4">
                                <AddressRow address={address as AdminMailAddressRecord} />
                            </div>
                        ))}
                    </div>
                </section>
            ) : (
                <SectionEmpty
                    title="No addresses configured."
                    description="Create addresses for inboxes, aliases, or from-addresses."
                    icon={AtSign}
                />
            )}
        </MailShell>
    );
}
