import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Loader2, AtSign, Plus, Save, RefreshCcw, Mail } from 'lucide-react';
import {
    createAdminMailAddress,
    fetchAdminMailAddresses,
    fetchAdminMailDomains,
    formatAdminDate,
    updateAdminMailAddress,
    type AdminMailAddressRecord,
    type AdminMailDomainRecord,
} from '@/lib/admin-api';
import { useAdminRuntime } from '@/lib/admin-runtime';

type AddressDraft = {
    domainId: string;
    localPart: string;
    address: string;
    kind: string;
    routeType: string;
    routeValue: string;
    enabled: boolean;
    verified: boolean;
    defaultReplyTo: boolean;
};

const emptyDraft: AddressDraft = {
    domainId: '',
    localPart: '',
    address: '',
    kind: 'inbox',
    routeType: 'worker',
    routeValue: '',
    enabled: true,
    verified: false,
    defaultReplyTo: false,
};

function boolToField(value: unknown): boolean {
    return value === true || value === 1 || value === '1';
}

function resolveAddress(domainId: string, localPart: string, domains: AdminMailDomainRecord[]): string {
    const domain = domains.find((item) => item.id === domainId);
    if (!domain) return localPart.trim();
    return `${localPart.trim()}@${domain.domain}`.replace(/^@/, '');
}

function AddressCard({ address, domains }: { address: AdminMailAddressRecord; domains: AdminMailDomainRecord[] }) {
    const domain = domains.find((item) => item.id === address.domainId);

    return (
        <div className="rounded-lg border border-dark-800 bg-dark-950 p-4">
            <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                    <p className="truncate font-medium text-white">{address.address}</p>
                    <p className="mt-1 text-sm text-dark-400">
                        {address.kind || 'inbox'} · {address.routeType || 'worker'}
                    </p>
                </div>
                <div className="text-right text-xs text-dark-500">
                    <div>{address.enabled ? 'Enabled' : 'Disabled'}</div>
                    <div>{formatAdminDate(address.createdAt)}</div>
                </div>
            </div>
            <div className="mt-3 grid gap-2 text-xs text-dark-500 sm:grid-cols-2">
                <div>Domain: {domain?.domain || address.domainId || 'Unknown'}</div>
                <div>Verified: {boolToField(address.verified) ? 'Yes' : 'No'}</div>
                <div>Reply-To: {boolToField(address.defaultReplyTo) ? 'Default' : 'No'}</div>
                <div>Route value: {address.routeValue || 'None'}</div>
            </div>
        </div>
    );
}

export function Addresses() {
    const { capabilities } = useAdminRuntime();
    const [domains, setDomains] = useState<AdminMailDomainRecord[]>([]);
    const [addresses, setAddresses] = useState<AdminMailAddressRecord[]>([]);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [draft, setDraft] = useState<AddressDraft>(emptyDraft);
    const [createDraft, setCreateDraft] = useState<AddressDraft>(emptyDraft);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [creating, setCreating] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [message, setMessage] = useState<string | null>(null);

    const selectedAddress = useMemo(
        () => addresses.find((address) => address.id === selectedId) ?? null,
        [addresses, selectedId],
    );

    useEffect(() => {
        if (!capabilities.canManageSystem) return;

        const controller = new AbortController();

        async function load() {
            setLoading(true);
            setError(null);
            try {
                const [domainRecords, addressRecords] = await Promise.all([
                    fetchAdminMailDomains(controller.signal),
                    fetchAdminMailAddresses(controller.signal),
                ]);
                if (controller.signal.aborted) return;

                setDomains(domainRecords);
                setAddresses(addressRecords);
                const firstAddress = addressRecords[0] ?? null;
                if (firstAddress) {
                    setSelectedId(firstAddress.id);
                    setDraft({
                        domainId: firstAddress.domainId ?? '',
                        localPart: firstAddress.localPart ?? '',
                        address: firstAddress.address,
                        kind: firstAddress.kind ?? 'inbox',
                        routeType: firstAddress.routeType ?? 'worker',
                        routeValue: firstAddress.routeValue ?? '',
                        enabled: boolToField(firstAddress.enabled),
                        verified: boolToField(firstAddress.verified),
                        defaultReplyTo: boolToField(firstAddress.defaultReplyTo),
                    });
                }
                if (domainRecords[0] && !createDraft.domainId) {
                    setCreateDraft((current) => ({ ...current, domainId: domainRecords[0].id }));
                }
            } catch (cause) {
                if (controller.signal.aborted) return;
                setError(cause instanceof Error ? cause.message : 'Failed to load addresses.');
            } finally {
                if (!controller.signal.aborted) setLoading(false);
            }
        }

        load();
        return () => controller.abort();
    }, [capabilities.canManageSystem]);

    useEffect(() => {
        if (!createDraft.domainId && domains[0]) {
            setCreateDraft((current) => ({ ...current, domainId: domains[0].id }));
        }
    }, [domains, createDraft.domainId]);

    useEffect(() => {
        if (!selectedAddress) return;
        setDraft({
            domainId: selectedAddress.domainId ?? '',
            localPart: selectedAddress.localPart ?? '',
            address: selectedAddress.address,
            kind: selectedAddress.kind ?? 'inbox',
            routeType: selectedAddress.routeType ?? 'worker',
            routeValue: selectedAddress.routeValue ?? '',
            enabled: boolToField(selectedAddress.enabled),
            verified: boolToField(selectedAddress.verified),
            defaultReplyTo: boolToField(selectedAddress.defaultReplyTo),
        });
    }, [selectedAddress]);

    if (!capabilities.canManageSystem) {
        return (
            <div className="card p-8 text-center text-dark-400">
                <AtSign className="mx-auto mb-3 h-10 w-10 text-dark-600" />
                Access Denied
                <p className="mt-2 text-sm text-dark-500">Address management is available to super admins only.</p>
            </div>
        );
    }

    async function handleCreate(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setCreating(true);
        setError(null);
        setMessage(null);

        try {
            const address = resolveAddress(createDraft.domainId, createDraft.localPart, domains);
            const created = await createAdminMailAddress({
                ...createDraft,
                address,
                enabled: createDraft.enabled ? 1 : 0,
                verified: createDraft.verified ? 1 : 0,
                defaultReplyTo: createDraft.defaultReplyTo ? 1 : 0,
            });
            setAddresses((current) => [created, ...current]);
            setCreateDraft((current) => ({ ...emptyDraft, domainId: current.domainId || domains[0]?.id || '' }));
            setMessage(`Created ${created.address}.`);
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Failed to create address.');
        } finally {
            setCreating(false);
        }
    }

    async function handleSave(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!selectedId) return;

        setSaving(true);
        setError(null);
        setMessage(null);

        try {
            const address = resolveAddress(draft.domainId, draft.localPart, domains);
            const updated = await updateAdminMailAddress(selectedId, {
                ...draft,
                address,
                enabled: draft.enabled ? 1 : 0,
                verified: draft.verified ? 1 : 0,
                defaultReplyTo: draft.defaultReplyTo ? 1 : 0,
            });
            setAddresses((current) => current.map((item) => (item.id === updated.id ? updated : item)));
            setMessage(`Updated ${updated.address}.`);
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Failed to update address.');
        } finally {
            setSaving(false);
        }
    }

    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-2xl font-bold text-white">Addresses</h1>
                <p className="text-dark-400">Create inbox, alias, and from-address routing targets.</p>
            </div>

            {error ? (
                <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-red-200">{error}</div>
            ) : null}
            {message ? (
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 text-emerald-200">{message}</div>
            ) : null}

            <div className="grid gap-6 xl:grid-cols-[320px_minmax(0,1fr)]">
                <section className="card overflow-hidden">
                    <div className="border-b border-dark-800 px-5 py-4">
                        <h2 className="font-semibold text-white">Configured Addresses</h2>
                    </div>
                    {loading ? (
                        <div className="p-6 text-dark-400">
                            <Loader2 className="mr-2 inline-block h-4 w-4 animate-spin" />
                            Loading addresses...
                        </div>
                    ) : addresses.length === 0 ? (
                        <div className="p-6 text-center text-dark-400">
                            <AtSign className="mx-auto mb-3 h-10 w-10 text-dark-600" />
                            <p>No addresses configured.</p>
                        </div>
                    ) : (
                        <div className="divide-y divide-dark-800">
                            {addresses.map((address) => (
                                <button
                                    key={address.id}
                                    type="button"
                                    onClick={() => setSelectedId(address.id)}
                                    className={`w-full px-5 py-4 text-left transition-colors hover:bg-dark-800/60 ${
                                        selectedId === address.id ? 'bg-primary-500/10' : ''
                                    }`}
                                >
                                    <p className="truncate font-medium text-white">{address.address}</p>
                                    <p className="mt-1 text-xs text-dark-400">
                                        {address.kind || 'inbox'} · {address.routeType || 'worker'}
                                    </p>
                                </button>
                            ))}
                        </div>
                    )}
                </section>

                <div className="space-y-6">
                    <section className="card p-5">
                        <div className="flex items-center gap-2">
                            <Plus className="h-5 w-5 text-primary-400" />
                            <h2 className="font-semibold text-white">Add Address</h2>
                        </div>
                        <form className="mt-5 space-y-4" onSubmit={handleCreate}>
                            <div>
                                <label className="label">Domain</label>
                                <select
                                    className="input"
                                    value={createDraft.domainId}
                                    onChange={(event) => setCreateDraft((current) => ({ ...current, domainId: event.target.value }))}
                                >
                                    <option value="">Select a domain</option>
                                    {domains.map((domain) => (
                                        <option key={domain.id} value={domain.id}>
                                            {domain.domain}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="label">Local Part</label>
                                <input
                                    className="input"
                                    value={createDraft.localPart}
                                    onChange={(event) => setCreateDraft((current) => ({ ...current, localPart: event.target.value }))}
                                    placeholder="support"
                                />
                            </div>
                            <div className="grid gap-4 sm:grid-cols-2">
                                <div>
                                    <label className="label">Kind</label>
                                    <input
                                        className="input"
                                        value={createDraft.kind}
                                        onChange={(event) => setCreateDraft((current) => ({ ...current, kind: event.target.value }))}
                                    />
                                </div>
                                <div>
                                    <label className="label">Route Type</label>
                                    <input
                                        className="input"
                                        value={createDraft.routeType}
                                        onChange={(event) => setCreateDraft((current) => ({ ...current, routeType: event.target.value }))}
                                    />
                                </div>
                            </div>
                            <div>
                                <label className="label">Route Value</label>
                                <input
                                    className="input"
                                    value={createDraft.routeValue}
                                    onChange={(event) => setCreateDraft((current) => ({ ...current, routeValue: event.target.value }))}
                                    placeholder="https://worker.example.com/mail"
                                />
                            </div>
                            <div className="grid gap-4 sm:grid-cols-3">
                                {[
                                    ['Enabled', 'enabled'],
                                    ['Verified', 'verified'],
                                    ['Default Reply-To', 'defaultReplyTo'],
                                ].map(([label, key]) => (
                                    <label key={key} className="flex items-center gap-2 text-sm text-dark-300">
                                        <input
                                            type="checkbox"
                                            className="h-4 w-4 rounded border-dark-700 bg-dark-900 text-primary-500"
                                            checked={createDraft[key as keyof AddressDraft] as boolean}
                                            onChange={(event) => setCreateDraft((current) => ({ ...current, [key]: event.target.checked } as AddressDraft))}
                                        />
                                        {label}
                                    </label>
                                ))}
                            </div>
                            <div className="rounded-lg border border-dark-800 bg-dark-950 p-3 text-xs text-dark-400">
                                Address preview: {resolveAddress(createDraft.domainId, createDraft.localPart, domains) || 'pending'}
                            </div>
                            <button type="submit" className="btn btn-primary" disabled={creating || !domains.length}>
                                {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
                                Create Address
                            </button>
                        </form>
                    </section>

                    <section className="card p-5">
                        <div className="flex items-center justify-between gap-4">
                            <div>
                                <h2 className="font-semibold text-white">Edit Address</h2>
                                <p className="text-sm text-dark-400">Update the selected routing target.</p>
                            </div>
                            <button
                                type="button"
                                className="inline-flex items-center gap-2 text-sm text-dark-400 hover:text-white"
                                onClick={() => {
                                    if (selectedAddress) {
                                        setSelectedId(selectedAddress.id);
                                    }
                                }}
                            >
                                <RefreshCcw className="h-4 w-4" />
                                Reset
                            </button>
                        </div>

                        <form className="mt-5 space-y-4" onSubmit={handleSave}>
                            <div>
                                <label className="label">Domain</label>
                                <select
                                    className="input"
                                    value={draft.domainId}
                                    onChange={(event) => setDraft((current) => ({ ...current, domainId: event.target.value }))}
                                >
                                    <option value="">Select a domain</option>
                                    {domains.map((domain) => (
                                        <option key={domain.id} value={domain.id}>
                                            {domain.domain}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="label">Local Part</label>
                                <input
                                    className="input"
                                    value={draft.localPart}
                                    onChange={(event) => setDraft((current) => ({ ...current, localPart: event.target.value }))}
                                />
                            </div>
                            <div className="grid gap-4 sm:grid-cols-2">
                                <div>
                                    <label className="label">Kind</label>
                                    <input
                                        className="input"
                                        value={draft.kind}
                                        onChange={(event) => setDraft((current) => ({ ...current, kind: event.target.value }))}
                                    />
                                </div>
                                <div>
                                    <label className="label">Route Type</label>
                                    <input
                                        className="input"
                                        value={draft.routeType}
                                        onChange={(event) => setDraft((current) => ({ ...current, routeType: event.target.value }))}
                                    />
                                </div>
                            </div>
                            <div>
                                <label className="label">Route Value</label>
                                <input
                                    className="input"
                                    value={draft.routeValue}
                                    onChange={(event) => setDraft((current) => ({ ...current, routeValue: event.target.value }))}
                                />
                            </div>
                            <div className="grid gap-4 sm:grid-cols-3">
                                {[
                                    ['Enabled', 'enabled'],
                                    ['Verified', 'verified'],
                                    ['Default Reply-To', 'defaultReplyTo'],
                                ].map(([label, key]) => (
                                    <label key={key} className="flex items-center gap-2 text-sm text-dark-300">
                                        <input
                                            type="checkbox"
                                            className="h-4 w-4 rounded border-dark-700 bg-dark-900 text-primary-500"
                                            checked={draft[key as keyof AddressDraft] as boolean}
                                            onChange={(event) => setDraft((current) => ({ ...current, [key]: event.target.checked } as AddressDraft))}
                                        />
                                        {label}
                                    </label>
                                ))}
                            </div>
                            <div className="rounded-lg border border-dark-800 bg-dark-950 p-3 text-xs text-dark-400">
                                Address preview: {resolveAddress(draft.domainId, draft.localPart, domains) || 'pending'}
                            </div>
                            <button type="submit" className="btn btn-primary" disabled={saving || !selectedId}>
                                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                                Save Changes
                            </button>
                        </form>
                    </section>

                    {selectedAddress ? (
                        <section className="card p-5">
                            <h2 className="font-semibold text-white">Selected Address</h2>
                            <div className="mt-4">
                                <AddressCard address={selectedAddress} domains={domains} />
                            </div>
                        </section>
                    ) : null}
                </div>
            </div>
        </div>
    );
}
