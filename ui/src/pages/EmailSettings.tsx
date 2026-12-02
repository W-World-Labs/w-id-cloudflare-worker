import { useEffect, useState } from 'react';
import { Loader2, Play, RefreshCcw, Save, ShieldAlert } from 'lucide-react';
import {
    fetchAdminEmailTemplate,
    fetchAdminEmailTemplates,
    previewAdminEmailTemplate,
    resetAdminEmailTemplate,
    saveAdminEmailTemplate,
    type AdminEmailTemplateDraft,
    type AdminEmailTemplatePreviewResult,
    type AdminEmailTemplateRecord,
} from '@/lib/admin-api';
import { useAdminRuntime } from '@/lib/admin-runtime';

const defaultSampleVariables = {
    appName: 'W-ID',
    name: 'Avery Chen',
    email: 'avery@example.com',
    link: 'https://example.com/sign-in',
    code: '123456',
    workspaceName: 'Northwind',
};

const emptyDraft: AdminEmailTemplateDraft = {
    name: '',
    description: '',
    subjectTemplate: '',
    htmlTemplate: '',
    textTemplate: '',
    variables: [],
    enabled: true,
};

function stringifySampleVariables(): string {
    return JSON.stringify(defaultSampleVariables, null, 2);
}

function getErrorMessage(error: unknown, fallback: string): string {
    return error instanceof Error ? error.message : fallback;
}

function parseSampleVariables(source: string): Record<string, unknown> {
    const parsed = JSON.parse(source) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Sample variables must be a JSON object.');
    }
    return parsed as Record<string, unknown>;
}

export function EmailSettings() {
    const { capabilities } = useAdminRuntime();
    const [templates, setTemplates] = useState<AdminEmailTemplateRecord[]>([]);
    const [selectedKey, setSelectedKey] = useState<string | null>(null);
    const [draft, setDraft] = useState<AdminEmailTemplateDraft>(emptyDraft);
    const [sampleVariables, setSampleVariables] = useState(stringifySampleVariables());
    const [previewResult, setPreviewResult] = useState<AdminEmailTemplatePreviewResult | null>(null);
    const [listLoading, setListLoading] = useState(true);
    const [detailLoading, setDetailLoading] = useState(false);
    const [previewLoading, setPreviewLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [resetting, setResetting] = useState(false);
    const [listError, setListError] = useState<string | null>(null);
    const [detailError, setDetailError] = useState<string | null>(null);
    const [previewError, setPreviewError] = useState<string | null>(null);
    const [actionMessage, setActionMessage] = useState<string | null>(null);

    useEffect(() => {
        if (!capabilities.canManageSystem) return;

        const controller = new AbortController();

        async function loadTemplates() {
            setListLoading(true);
            setListError(null);

            try {
                const records = await fetchAdminEmailTemplates(controller.signal);
                if (controller.signal.aborted) return;

                setTemplates(records);
                setSelectedKey((current) => {
                    if (current && records.some((template) => template.key === current)) {
                        return current;
                    }
                    return records[0]?.key ?? null;
                });

                if (!records.length) {
                    setDraft(emptyDraft);
                    setSampleVariables(stringifySampleVariables());
                    setPreviewResult(null);
                }
            } catch (error) {
                if (controller.signal.aborted) return;
                setTemplates([]);
                setSelectedKey(null);
                setListError(getErrorMessage(error, 'Failed to load email templates.'));
            } finally {
                if (!controller.signal.aborted) {
                    setListLoading(false);
                }
            }
        }

        loadTemplates();
        return () => controller.abort();
    }, [capabilities.canManageSystem]);

    useEffect(() => {
        if (!capabilities.canManageSystem || !selectedKey) return;
        const templateKey = selectedKey;

        const controller = new AbortController();

        async function loadTemplate() {
            setDetailLoading(true);
            setDetailError(null);
            setPreviewError(null);
            setActionMessage(null);

            try {
                const template = await fetchAdminEmailTemplate(templateKey, controller.signal);
                if (controller.signal.aborted) return;

                setDraft({
                    name: template.name,
                    description: template.description ?? '',
                    subjectTemplate: template.subjectTemplate,
                    htmlTemplate: template.htmlTemplate,
                    textTemplate: template.textTemplate,
                    variables: template.variables,
                    enabled: template.enabled,
                });
                setSampleVariables(stringifySampleVariables());
                setPreviewResult(null);
            } catch (error) {
                if (controller.signal.aborted) return;
                setDetailError(getErrorMessage(error, 'Failed to load the selected template.'));
            } finally {
                if (!controller.signal.aborted) {
                    setDetailLoading(false);
                }
            }
        }

        loadTemplate();
        return () => controller.abort();
    }, [capabilities.canManageSystem, selectedKey]);

    async function handlePreview() {
        if (!selectedKey) return;

        setPreviewLoading(true);
        setPreviewError(null);
        setActionMessage(null);

        try {
            const preview = await previewAdminEmailTemplate(selectedKey, {
                ...draft,
                sampleVariables: parseSampleVariables(sampleVariables),
            });
            setPreviewResult(preview);
        } catch (error) {
            setPreviewError(getErrorMessage(error, 'Failed to preview the template.'));
        } finally {
            setPreviewLoading(false);
        }
    }

    async function handleSave() {
        if (!selectedKey) return;

        setSaving(true);
        setActionMessage(null);
        setPreviewError(null);

        try {
            await saveAdminEmailTemplate(selectedKey, draft);
            const records = await fetchAdminEmailTemplates();
            setTemplates(records);
            const template = await fetchAdminEmailTemplate(selectedKey);
            setSelectedKey((current) => {
                if (current && records.some((item) => item.key === current)) {
                    return current;
                }
                return records[0]?.key ?? null;
            });
            setDraft({
                name: template.name,
                description: template.description ?? '',
                subjectTemplate: template.subjectTemplate,
                htmlTemplate: template.htmlTemplate,
                textTemplate: template.textTemplate,
                variables: template.variables,
                enabled: template.enabled,
            });
            setSampleVariables(stringifySampleVariables());
            setPreviewResult(null);
            setActionMessage('Template saved.');
        } catch (error) {
            setActionMessage(null);
            setPreviewError(getErrorMessage(error, 'Failed to save the template.'));
        } finally {
            setSaving(false);
        }
    }

    async function handleReset() {
        if (!selectedKey) return;

        setResetting(true);
        setActionMessage(null);
        setPreviewError(null);

        try {
            await resetAdminEmailTemplate(selectedKey);
            const records = await fetchAdminEmailTemplates();
            setTemplates(records);
            const template = await fetchAdminEmailTemplate(selectedKey);
            setSelectedKey((current) => {
                if (current && records.some((item) => item.key === current)) {
                    return current;
                }
                return records[0]?.key ?? null;
            });
            setDraft({
                name: template.name,
                description: template.description ?? '',
                subjectTemplate: template.subjectTemplate,
                htmlTemplate: template.htmlTemplate,
                textTemplate: template.textTemplate,
                variables: template.variables,
                enabled: template.enabled,
            });
            setSampleVariables(stringifySampleVariables());
            setPreviewResult(null);
            setActionMessage('Template reset to defaults.');
        } catch (error) {
            setActionMessage(null);
            setPreviewError(getErrorMessage(error, 'Failed to reset the template.'));
        } finally {
            setResetting(false);
        }
    }

    if (!capabilities.canManageSystem) {
        return (
            <div className="card p-8 text-center text-dark-400">
                <ShieldAlert className="mx-auto mb-3 h-10 w-10 text-dark-600" />
                Access Denied
                <p className="mt-2 text-sm text-dark-500">Email template management is available to super admins only.</p>
            </div>
        );
    }

    const selectedTemplate = templates.find((template) => template.key === selectedKey) ?? null;

    return (
        <div>
            <div className="mb-8">
                <h1 className="text-2xl font-bold text-white">W-ID Email Templates</h1>
                <p className="text-dark-400">Manage tenant-global outbound templates, preview them with sample variables, and reset them back to defaults.</p>
            </div>

            {listLoading ? (
                <div className="card p-6 text-dark-400">
                    <Loader2 className="mr-2 inline-block h-4 w-4 animate-spin" />
                    Loading email templates...
                </div>
            ) : listError ? (
                <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-red-200">
                    {listError}
                </div>
            ) : (
                <div className="grid gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
                    <aside className="card p-4">
                        <h2 className="text-sm font-semibold uppercase tracking-wide text-dark-400">Templates</h2>
                        <div className="mt-4 space-y-2">
                            {templates.length === 0 ? (
                                <p className="text-sm text-dark-500">No templates available.</p>
                            ) : (
                                templates.map((template) => (
                                    <button
                                        key={template.key}
                                        type="button"
                                        className={`w-full rounded-lg border px-3 py-3 text-left transition ${
                                            template.key === selectedKey
                                                ? 'border-primary-500/60 bg-primary-500/10'
                                                : 'border-dark-800 bg-dark-950 hover:border-dark-700'
                                        }`}
                                        onClick={() => setSelectedKey(template.key)}
                                    >
                                        <div className="flex items-center justify-between gap-3">
                                            <span className="text-sm font-medium text-white">{template.name}</span>
                                            <span className={`text-xs ${template.enabled ? 'text-emerald-400' : 'text-dark-500'}`}>
                                                {template.enabled ? 'Enabled' : 'Disabled'}
                                            </span>
                                        </div>
                                        <p className="mt-1 text-xs text-dark-400">{template.key}</p>
                                        {template.description ? <p className="mt-1 text-xs text-dark-500">{template.description}</p> : null}
                                    </button>
                                ))
                            )}
                        </div>
                    </aside>

                    <main className="space-y-6">
                        {detailLoading ? (
                            <div className="card p-6 text-dark-400">
                                <Loader2 className="mr-2 inline-block h-4 w-4 animate-spin" />
                                Loading template details...
                            </div>
                        ) : detailError ? (
                            <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-red-200">
                                {detailError}
                            </div>
                        ) : selectedTemplate ? (
                            <>
                                <section className="card p-6">
                                    <div className="flex flex-wrap items-start justify-between gap-4">
                                        <div>
                                            <h2 className="text-lg font-semibold text-white">{draft.name || selectedTemplate.name}</h2>
                                            <p className="text-sm text-dark-400">{selectedTemplate.key}</p>
                                        </div>
                                        <label className="inline-flex items-center gap-2 text-sm text-dark-300">
                                            <input
                                                type="checkbox"
                                                className="h-4 w-4 rounded border-dark-700 bg-dark-900 text-primary-500"
                                                checked={draft.enabled}
                                                onChange={(event) => setDraft((current) => ({ ...current, enabled: event.target.checked }))}
                                            />
                                            Enabled
                                        </label>
                                    </div>

                                    <div className="mt-5 grid gap-4">
                                        <div>
                                            <label className="mb-1 block text-sm text-dark-300">Name</label>
                                            <input
                                                className="w-full rounded-lg border border-dark-800 bg-dark-950 px-3 py-2 text-white outline-none transition focus:border-primary-500"
                                                value={draft.name}
                                                onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))}
                                            />
                                        </div>

                                        <div>
                                            <label className="mb-1 block text-sm text-dark-300">Description</label>
                                            <textarea
                                                className="min-h-20 w-full rounded-lg border border-dark-800 bg-dark-950 px-3 py-2 text-white outline-none transition focus:border-primary-500"
                                                value={draft.description ?? ''}
                                                onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))}
                                            />
                                        </div>

                                        <div>
                                            <label className="mb-1 block text-sm text-dark-300">Subject</label>
                                            <input
                                                className="w-full rounded-lg border border-dark-800 bg-dark-950 px-3 py-2 text-white outline-none transition focus:border-primary-500"
                                                value={draft.subjectTemplate}
                                                onChange={(event) => setDraft((current) => ({ ...current, subjectTemplate: event.target.value }))}
                                            />
                                        </div>

                                        <div className="grid gap-4 lg:grid-cols-2">
                                            <div>
                                                <label className="mb-1 block text-sm text-dark-300">HTML</label>
                                                <textarea
                                                    className="min-h-56 w-full rounded-lg border border-dark-800 bg-dark-950 px-3 py-2 font-mono text-sm text-white outline-none transition focus:border-primary-500"
                                                    value={draft.htmlTemplate}
                                                    onChange={(event) => setDraft((current) => ({ ...current, htmlTemplate: event.target.value }))}
                                                />
                                            </div>

                                            <div>
                                                <label className="mb-1 block text-sm text-dark-300">Text</label>
                                                <textarea
                                                    className="min-h-56 w-full rounded-lg border border-dark-800 bg-dark-950 px-3 py-2 font-mono text-sm text-white outline-none transition focus:border-primary-500"
                                                    value={draft.textTemplate}
                                                    onChange={(event) => setDraft((current) => ({ ...current, textTemplate: event.target.value }))}
                                                />
                                            </div>
                                        </div>
                                    </div>

                                    <div className="mt-5 flex flex-wrap gap-3">
                                        <button
                                            type="button"
                                            className="btn btn-primary inline-flex items-center gap-2"
                                            onClick={handleSave}
                                            disabled={saving || resetting || previewLoading}
                                        >
                                            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                                            Save
                                        </button>
                                        <button
                                            type="button"
                                            className="btn inline-flex items-center gap-2"
                                            onClick={handlePreview}
                                            disabled={previewLoading || saving || resetting}
                                        >
                                            {previewLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                                            Preview
                                        </button>
                                        <button
                                            type="button"
                                            className="btn btn-danger inline-flex items-center gap-2"
                                            onClick={handleReset}
                                            disabled={resetting || saving || previewLoading}
                                        >
                                            {resetting ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCcw className="h-4 w-4" />}
                                            Reset
                                        </button>
                                    </div>

                                    {actionMessage ? <p className="mt-4 text-sm text-emerald-400">{actionMessage}</p> : null}
                                    {previewError ? <p className="mt-4 text-sm text-red-300">{previewError}</p> : null}
                                </section>

                                <section className="grid gap-6 lg:grid-cols-2">
                                    <div className="card p-5">
                                        <div className="flex items-center justify-between gap-4">
                                            <div>
                                                <h3 className="font-semibold text-white">Sample Variables</h3>
                                                <p className="text-sm text-dark-400">Used when rendering the preview output.</p>
                                            </div>
                                        </div>
                                        <textarea
                                            className="mt-4 min-h-56 w-full rounded-lg border border-dark-800 bg-dark-950 px-3 py-2 font-mono text-sm text-white outline-none transition focus:border-primary-500"
                                            value={sampleVariables}
                                            onChange={(event) => setSampleVariables(event.target.value)}
                                        />
                                    </div>

                                    <div className="card p-5">
                                        <h3 className="font-semibold text-white">Preview</h3>
                                        <p className="text-sm text-dark-400">Rendered subject, HTML, and text output for the current draft.</p>

                                        {previewResult ? (
                                            <div className="mt-4 space-y-4">
                                                <div>
                                                    <p className="text-xs uppercase tracking-wide text-dark-500">Subject</p>
                                                    <p className="mt-1 text-white">{previewResult.subject || 'Untitled preview'}</p>
                                                </div>

                                                <div>
                                                    <p className="text-xs uppercase tracking-wide text-dark-500">HTML</p>
                                                    <iframe
                                                        title="Email preview HTML"
                                                        className="mt-2 h-64 w-full rounded-lg border border-dark-800 bg-white"
                                                        sandbox=""
                                                        srcDoc={previewResult.html || ''}
                                                    />
                                                </div>

                                                <div>
                                                    <p className="text-xs uppercase tracking-wide text-dark-500">Text</p>
                                                    <pre className="mt-2 whitespace-pre-wrap rounded-lg border border-dark-800 bg-dark-950 p-3 text-sm text-dark-200">
                                                        {previewResult.text || ''}
                                                    </pre>
                                                </div>
                                            </div>
                                        ) : (
                                            <div className="mt-4 rounded-lg border border-dashed border-dark-800 p-4 text-sm text-dark-500">
                                                Run preview to render the email with your sample variables.
                                            </div>
                                        )}
                                    </div>
                                </section>
                            </>
                        ) : (
                            <div className="card p-8 text-center text-dark-400">
                                <ShieldAlert className="mx-auto mb-3 h-10 w-10 text-dark-600" />
                                No email templates found.
                            </div>
                        )}
                    </main>
                </div>
            )}
        </div>
    );
}
