import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Loader2, Mail, Send } from 'lucide-react';
import {
    fetchAdminEmailDelivery,
    fetchAdminEmailDeliveries,
    formatAdminDate,
    type AdminMailDeliveryRecord,
} from '@/lib/admin-api';
import { useAdminRuntime } from '@/lib/admin-runtime';

function StatusBadge({ value }: { value?: string | null }) {
    const tone =
        value === 'sent'
            ? 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30'
            : value === 'failed'
                ? 'text-red-300 bg-red-500/10 border-red-500/30'
                : value === 'processing'
                    ? 'text-amber-300 bg-amber-500/10 border-amber-500/30'
                    : 'text-dark-300 bg-dark-800 border-dark-700';

    return (
        <span className={`rounded-full border px-2 py-1 text-xs font-medium uppercase tracking-wide ${tone}`}>
            {value || 'unknown'}
        </span>
    );
}

function DeliveryDetailCard({ delivery }: { delivery: AdminMailDeliveryRecord }) {
    return (
        <section className="card p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                    <h2 className="text-lg font-semibold text-white">{delivery.templateKey || 'Delivery detail'}</h2>
                    <p className="text-sm text-dark-400">
                        {delivery.providerType || 'unknown provider'} · {delivery.idempotencyKey || 'no idempotency key'}
                    </p>
                </div>
                <StatusBadge value={delivery.status} />
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                <Info label="Delivery ID" value={delivery.id} />
                <Info label="Workspace" value={delivery.workspaceId || 'Unknown'} />
                <Info label="Address" value={delivery.addressId || 'Unknown'} />
                <Info label="Attempts" value={String(delivery.attempts ?? 0)} />
                <Info label="Created" value={formatAdminDate(delivery.createdAt)} />
                <Info label="Updated" value={formatAdminDate(delivery.updatedAt)} />
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <Info label="Queued For" value={delivery.nextAttemptAt ? formatAdminDate(delivery.nextAttemptAt) : 'Immediate'} />
                <Info label="Sent At" value={delivery.sentAt ? formatAdminDate(delivery.sentAt) : 'Not sent yet'} />
            </div>

            {delivery.failureReason ? (
                <div className="mt-5 rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
                    {delivery.failureReason}
                </div>
            ) : null}

            {delivery.payloadJson ? (
                <div className="mt-5">
                    <p className="text-xs uppercase tracking-wide text-dark-500">Payload</p>
                    <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap rounded-lg border border-dark-800 bg-dark-950 p-4 text-sm text-dark-200">
                        {typeof delivery.payloadJson === 'string' ? delivery.payloadJson : JSON.stringify(delivery.payloadJson, null, 2)}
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

export function Deliveries() {
    const { id } = useParams();
    const { capabilities } = useAdminRuntime();

    const listQuery = useQuery({
        queryKey: ['admin', 'mail-deliveries'],
        queryFn: ({ signal }) => fetchAdminEmailDeliveries(signal),
        enabled: capabilities.canManageSystem,
    });

    const detailQuery = useQuery({
        queryKey: ['admin', 'mail-delivery', id],
        queryFn: ({ signal }) => fetchAdminEmailDelivery(id ?? '', signal),
        enabled: capabilities.canManageSystem && Boolean(id),
    });

    if (!capabilities.canManageSystem) {
        return (
            <div className="card p-8 text-center text-dark-400">
                <Mail className="mx-auto mb-3 h-10 w-10 text-dark-600" />
                Access Denied
                <p className="mt-2 text-sm text-dark-500">Delivery jobs are available to super admins only.</p>
            </div>
        );
    }

    const deliveries = listQuery.data ?? [];

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-white">Deliveries</h1>
                    <p className="text-dark-400">Queued and processed outbound delivery jobs.</p>
                </div>
                {id ? (
                    <Link to="/email/deliveries" className="inline-flex items-center gap-2 text-sm text-dark-400 hover:text-white">
                        <ArrowLeft className="h-4 w-4" />
                        Back to list
                    </Link>
                ) : null}
            </div>

            {detailQuery.isError ? (
                <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-red-200">
                    {(detailQuery.error as Error).message}
                </div>
            ) : null}

            {detailQuery.isLoading && id ? (
                <div className="card p-6 text-dark-400">
                    <Loader2 className="mr-2 inline-block h-4 w-4 animate-spin" />
                    Loading delivery details...
                </div>
            ) : detailQuery.data ? (
                <DeliveryDetailCard delivery={detailQuery.data} />
            ) : null}

            {listQuery.isLoading ? (
                <div className="card p-6 text-dark-400">
                    <Loader2 className="mr-2 inline-block h-4 w-4 animate-spin" />
                    Loading deliveries...
                </div>
            ) : listQuery.isError ? (
                <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-red-200">
                    {(listQuery.error as Error).message}
                </div>
            ) : deliveries.length === 0 ? (
                <div className="card p-8 text-center text-dark-400">
                    <Send className="mx-auto h-12 w-12 text-dark-500" />
                    <p className="mt-4 text-white">No delivery jobs found.</p>
                    <p className="mt-2 text-sm text-dark-500">Outbound jobs will appear here once mail sending starts.</p>
                </div>
            ) : (
                <section className="card overflow-hidden">
                    <div className="border-b border-dark-800 px-5 py-4">
                        <h2 className="font-semibold text-white">Delivery Jobs</h2>
                        <p className="mt-1 text-sm text-dark-400">Recent mutable queue entries.</p>
                    </div>
                    <div className="divide-y divide-dark-800">
                        {deliveries.map((delivery) => (
                            <Link
                                key={delivery.id}
                                to={`/email/deliveries/${delivery.id}`}
                                className="flex items-center justify-between gap-4 px-5 py-4 transition hover:bg-dark-800/50"
                            >
                                <div className="min-w-0">
                                    <p className="truncate font-medium text-white">{delivery.templateKey || 'Untitled delivery'}</p>
                                    <p className="truncate text-sm text-dark-400">
                                        {delivery.providerType || 'unknown provider'} · {delivery.addressId || 'no address'}
                                    </p>
                                </div>
                                <div className="shrink-0 text-right">
                                    <StatusBadge value={delivery.status} />
                                    <p className="mt-2 text-xs text-dark-500">{formatAdminDate(delivery.createdAt)}</p>
                                </div>
                            </Link>
                        ))}
                    </div>
                </section>
            )}
        </div>
    );
}
