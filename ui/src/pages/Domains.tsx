import { useEffect, useState, type FormEvent } from 'react';
import { Loader2, Globe, Plus, Save, RefreshCcw, Mail } from 'lucide-react';
import {
    createAdminMailDomain,
    fetchAdminMailDomains,
    formatAdminDate,
    updateAdminMailDomain,
    type AdminMailDomainRecord,
} from '@/lib/admin-api';
import { useAdminRuntime } from '@/lib/admin-runtime';

type DomainDraft = {
    domain: string;
    status: string;
    verificationStatus: string;
    providerType: string;
    dnsRecordsJson: string;
};

const emptyDraft: DomainDraft = {
    domain: '',
    status: 'active',
    verificationStatus: 'pending',
    providerType: '',
    dnsRecordsJson: '[]',
};

function stringifyDns(value: unknown): string {
    if (typeof value === 'string') return value;
    try {
        return JSON.stringify(value ?? [], null, 2);
    } catch {
        return '[]';
    }
}

function parseDns(source: string): unknown {
    if (!source.trim()) return [];
    return JSON.parse(source);
}

export function Domains() {
    const { capabilities } = useAdminRuntime();
    const [domains, setDomains] = useState<AdminMailDomainRecord[]>([]);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [draft, setDraft] = useState<DomainDraft>(emptyDraft);
    const [createDraft, setCreateDraft] = useState<DomainDraft>(emptyDraft);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [creating, setCreating] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [message, setMessage] = useState<string | null>(null);

    useEffect(() => {
        if (!capabilities.canManageSystem) return;

        const controller = new AbortController();

        async function load() {
            setLoading(true);
            setError(null);
            try {
                const records = await fetchAdminMailDomains(controller.signal);
                if (controller.signal.aborted) return;
                setDomains(records);
                const first = records[0] ?? null;
                setSelectedId(first?.id ?? null);
                setDraft(first ? {
                    domain: first.domain,
                    status: first.status ?? 'active',
                    verificationStatus: first.verificationStatus ?? 'pending',
                    providerType: first.providerType ?? '',
                    dnsRecordsJson: stringifyDns(first.dnsRecordsJson),
                } : emptyDraft);
            } catch (cause) {
                if (controller.signal.aborted) return;
                setError(cause instanceof Error ? cause.message : 'Failed to load domains.');
            } finally {
                if (!controller.signal.aborted) setLoading(false);
            }
        }

        load();
        return () => controller.abort();
    }, [capabilities.canManageSystem]);

    if (!capabilities.canManageSystem) {
        return (
            <div className="card p-8 text-center text-dark-400">
                <Globe className="mx-auto mb-3 h-10 w-10 text-dark-600" />
                Access Denied
                <p className="mt-2 text-sm text-dark-500">Domain management is available to super admins only.</p>
            </div>
        );
    }

    async function handleCreate(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setCreating(true);
        setMessage(null);
        setError(null);

        try {
            const created = await createAdminMailDomain({
                ...createDraft,
                dnsRecordsJson: parseDns(createDraft.dnsRecordsJson),
            });
            setDomains((current) => [created, ...current]);
            setCreateDraft(emptyDraft);
            setMessage(`Created ${created.domain}.`);
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Failed to create domain.');
        } finally {
            setCreating(false);
        }
    }

    async function handleSave(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!selectedId) return;

        setSaving(true);
        setMessage(null);
        setError(null);

        try {
            const updated = await updateAdminMailDomain(selectedId, {
                ...draft,
                dnsRecordsJson: parseDns(draft.dnsRecordsJson),
            });
            setDomains((current) => current.map((item) => (item.id === updated.id ? updated : item)));
            setDraft({
                domain: updated.domain,
                status: updated.status ?? 'active',
                verificationStatus: updated.verificationStatus ?? 'pending',
                providerType: updated.providerType ?? '',
                dnsRecordsJson: stringifyDns(updated.dnsRecordsJson),
            });
            setMessage(`Updated ${updated.domain}.`);
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Failed to update domain.');
        } finally {
            setSaving(false);
        }
    }

    function selectDomain(domain: AdminMailDomainRecord) {
        setSelectedId(domain.id);
        setDraft({
            domain: domain.domain,
            status: domain.status ?? 'active',
            verificationStatus: domain.verificationStatus ?? 'pending',
            providerType: domain.providerType ?? '',
            dnsRecordsJson: stringifyDns(domain.dnsRecordsJson),
        });
    }

    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-2xl font-bold text-white">Domains</h1>
                <p className="text-dark-400">Manage mail domains, verification state, and routing metadata.</p>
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
                        <h2 className="font-semibold text-white">Configured Domains</h2>
                    </div>
                    {loading ? (
                        <div className="p-6 text-dark-400">
                            <Loader2 className="mr-2 inline-block h-4 w-4 animate-spin" />
                            Loading domains...
                        </div>
                    ) : domains.length === 0 ? (
                        <div className="p-6 text-center text-dark-400">
                            <Globe className="mx-auto mb-3 h-10 w-10 text-dark-600" />
                            <p>No domains configured.</p>
                        </div>
                    ) : (
                        <div className="divide-y divide-dark-800">
                            {domains.map((domain) => (
                                <button
                                    key={domain.id}
                                    type="button"
                                    onClick={() => selectDomain(domain)}
                                    className={`flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-dark-800/60 ${
                                        selectedId === domain.id ? 'bg-primary-500/10' : ''
                                    }`}
                                >
                                    <div className="min-w-0">
                                        <p className="truncate font-medium text-white">{domain.domain}</p>
                                        <p className="truncate text-xs text-dark-400">
                                            {domain.providerType || 'manual'} · {domain.verificationStatus || 'pending'}
                                        </p>
                                    </div>
                                    <span className="shrink-0 text-xs text-dark-500">{formatAdminDate(domain.createdAt)}</span>
                                </button>
                            ))}
                        </div>
                    )}
                </section>

                <div className="space-y-6">
                    <section className="card p-5">
                        <div className="flex items-center gap-2">
                            <Plus className="h-5 w-5 text-primary-400" />
                            <h2 className="font-semibold text-white">Add Domain</h2>
                        </div>
                        <form className="mt-5 space-y-4" onSubmit={handleCreate}>
                            <div>
                                <label className="label">Domain</label>
                                <input
                                    className="input"
                                    value={createDraft.domain}
                                    onChange={(event) => setCreateDraft((current) => ({ ...current, domain: event.target.value }))}
                                    placeholder="example.com"
                                />
                            </div>
                            <div className="grid gap-4 sm:grid-cols-2">
                                <div>
                                    <label className="label">Status</label>
                                    <input
                                        className="input"
                                        value={createDraft.status}
                                        onChange={(event) => setCreateDraft((current) => ({ ...current, status: event.target.value }))}
                                    />
                                </div>
                                <div>
                                    <label className="label">Verification Status</label>
                                    <input
                                        className="input"
                                        value={createDraft.verificationStatus}
                                        onChange={(event) => setCreateDraft((current) => ({ ...current, verificationStatus: event.target.value }))}
                                    />
                                </div>
                            </div>
                            <div>
                                <label className="label">Provider Type</label>
                                <input
                                    className="input"
                                    value={createDraft.providerType}
                                    onChange={(event) => setCreateDraft((current) => ({ ...current, providerType: event.target.value }))}
                                    placeholder="cloudflare"
                                />
                            </div>
                            <div>
                                <label className="label">DNS Records JSON</label>
                                <textarea
                                    className="input min-h-[120px]"
                                    value={createDraft.dnsRecordsJson}
                                    onChange={(event) => setCreateDraft((current) => ({ ...current, dnsRecordsJson: event.target.value }))}
                                />
                            </div>
                            <button type="submit" className="btn btn-primary" disabled={creating}>
                                {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
                                Create Domain
                            </button>
                        </form>
                    </section>

                    <section className="card p-5">
                        <div className="flex items-center justify-between gap-4">
                            <div>
                                <h2 className="font-semibold text-white">Edit Domain</h2>
                                <p className="text-sm text-dark-400">Update the selected domain's metadata.</p>
                            </div>
                            <button
                                type="button"
                                className="inline-flex items-center gap-2 text-sm text-dark-400 hover:text-white"
                                onClick={() => {
                                    const selected = domains.find((domain) => domain.id === selectedId) ?? null;
                                    if (selected) {
                                        selectDomain(selected);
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
                                <input
                                    className="input"
                                    value={draft.domain}
                                    onChange={(event) => setDraft((current) => ({ ...current, domain: event.target.value }))}
                                />
                            </div>
                            <div className="grid gap-4 sm:grid-cols-2">
                                <div>
                                    <label className="label">Status</label>
                                    <input
                                        className="input"
                                        value={draft.status}
                                        onChange={(event) => setDraft((current) => ({ ...current, status: event.target.value }))}
                                    />
                                </div>
                                <div>
                                    <label className="label">Verification Status</label>
                                    <input
                                        className="input"
                                        value={draft.verificationStatus}
                                        onChange={(event) => setDraft((current) => ({ ...current, verificationStatus: event.target.value }))}
                                    />
                                </div>
                            </div>
                            <div>
                                <label className="label">Provider Type</label>
                                <input
                                    className="input"
                                    value={draft.providerType}
                                    onChange={(event) => setDraft((current) => ({ ...current, providerType: event.target.value }))}
                                />
                            </div>
                            <div>
                                <label className="label">DNS Records JSON</label>
                                <textarea
                                    className="input min-h-[120px]"
                                    value={draft.dnsRecordsJson}
                                    onChange={(event) => setDraft((current) => ({ ...current, dnsRecordsJson: event.target.value }))}
                                />
                            </div>
                            <button type="submit" className="btn btn-primary" disabled={saving || !selectedId}>
                                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                                Save Changes
                            </button>
                        </form>
                    </section>
                </div>
            </div>
        </div>
    );
}
