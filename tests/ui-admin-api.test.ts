import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    createTeamWorkspace,
    fetchAdminEmailTemplate,
    fetchAdminEmailTemplates,
    fetchAdminEmailLogs,
    fetchAdminInbox,
    fetchAdminLogs,
    fetchAdminOverview,
    fetchAdminRuntime,
    previewAdminEmailTemplate,
    resetAdminEmailTemplate,
    revokeAdminSession,
    saveAdminEmailTemplate,
} from '../ui/src/lib/admin-api';

describe('ui admin api adapters', () => {
    beforeEach(() => {
        vi.stubGlobal('fetch', vi.fn());
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('unwraps the nested system overview payload returned by /api/admin/system/overview', async () => {
        vi.mocked(fetch).mockResolvedValue(
            new Response(JSON.stringify({
                overview: {
                    counts: {
                        totalUsers: 12,
                        totalSessions: 8,
                    },
                    roleDistribution: [{ role: 'admin', count: 2 }],
                },
            }), {
                status: 200,
                headers: { 'content-type': 'application/json' },
            }),
        );

        const overview = await fetchAdminOverview();

        expect(overview.totalUsers).toBe(12);
        expect(overview.totalSessions).toBe(8);
        expect(overview.roleDistribution).toEqual([{ role: 'admin', count: 2 }]);
    });

    it('normalizes admin logs so userEmail becomes the email field used by the UI', async () => {
        vi.mocked(fetch).mockResolvedValue(
            new Response(JSON.stringify({
                logs: [{
                    id: 'log_1',
                    action: 'login',
                    userId: 'user_1',
                    userEmail: 'owner@example.com',
                    metadata: '{"method":"password"}',
                    createdAt: 1700000000,
                }],
            }), {
                status: 200,
                headers: { 'content-type': 'application/json' },
            }),
        );

        const logs = await fetchAdminLogs();

        expect(logs[0]).toEqual(expect.objectContaining({
            email: 'owner@example.com',
            metadata: { method: 'password' },
        }));
    });

    it('loads email delivery logs from the admin email logs endpoint', async () => {
        vi.mocked(fetch).mockResolvedValue(
            new Response(JSON.stringify({
                logs: [{
                    id: 'email_1',
                    recipientEmail: 'recipient@example.com',
                    subject: 'Welcome',
                    provider: 'smtp',
                    templateKey: 'auth.magic_link',
                    status: 'sent',
                    messageId: '<msg-1@example.com>',
                    createdAt: 1700000000,
                }],
            }), {
                status: 200,
                headers: { 'content-type': 'application/json' },
            }),
        );

        const logs = await fetchAdminEmailLogs();

        expect(logs).toEqual([
            expect.objectContaining({
                id: 'email_1',
                recipientEmail: 'recipient@example.com',
                subject: 'Welcome',
            }),
        ]);
        expect(fetch).toHaveBeenCalledWith(
            '/api/admin/email/logs',
            expect.objectContaining({ credentials: 'include' }),
        );
    });

    it('loads inbox messages from the admin inbox endpoint', async () => {
        vi.mocked(fetch).mockResolvedValue(
            new Response(JSON.stringify({
                inbox: [{
                    id: 'inbox_1',
                    receivedAt: 1700000000,
                    fromEmail: 'sender@example.com',
                    toEmail: 'recipient@example.com',
                    subject: 'Hello',
                    snippet: 'A quick note',
                    provider: 'mailgun',
                    status: 'received',
                    messageId: '<msg-1@example.com>',
                    createdAt: 1700000000,
                }],
            }), {
                status: 200,
                headers: { 'content-type': 'application/json' },
            }),
        );

        const inbox = await fetchAdminInbox();

        expect(inbox).toEqual([
            expect.objectContaining({
                id: 'inbox_1',
                fromEmail: 'sender@example.com',
                toEmail: 'recipient@example.com',
                subject: 'Hello',
                snippet: 'A quick note',
            }),
        ]);
        expect(fetch).toHaveBeenCalledWith(
            '/api/admin/email/inbox',
            expect.objectContaining({ credentials: 'include' }),
        );
    });

    it('passes through malformed metadata strings instead of dropping them', async () => {
        vi.mocked(fetch).mockResolvedValue(
            new Response(JSON.stringify({
                logs: [{
                    id: 'log_1',
                    action: 'login',
                    userId: 'user_1',
                    email: 'owner@example.com',
                    metadata: '{not-json}',
                    createdAt: 1700000000,
                }],
            }), {
                status: 200,
                headers: { 'content-type': 'application/json' },
            }),
        );

        const logs = await fetchAdminLogs();

        expect(logs[0]?.metadata).toBe('{not-json}');
    });

    it('surfaces plain text error responses from the admin runtime endpoint', async () => {
        vi.mocked(fetch).mockResolvedValue(
            new Response('backend exploded', {
                status: 500,
                headers: { 'content-type': 'text/plain' },
            }),
        );

        await expect(fetchAdminRuntime()).rejects.toThrow('backend exploded');
    });

    it('accepts a 204 revoke response without trying to parse a body', async () => {
        vi.mocked(fetch).mockResolvedValue(
            new Response(null, { status: 204 }),
        );

        await expect(revokeAdminSession('sess_1')).resolves.toBeUndefined();
        expect(fetch).toHaveBeenCalledWith(
            '/api/admin/sessions/sess_1/revoke',
            expect.objectContaining({
                credentials: 'include',
                method: 'POST',
            }),
        );
    });

    it('fills in the default team workspace shape when the backend returns only identity fields', async () => {
        vi.mocked(fetch).mockResolvedValue(
            new Response(JSON.stringify({
                id: 'ws_1',
                name: 'Alpha',
                slug: 'alpha',
            }), {
                status: 200,
                headers: { 'content-type': 'application/json' },
            }),
        );

        const workspace = await createTeamWorkspace({ name: 'Alpha', slug: 'alpha' });

        expect(workspace).toEqual({
            id: 'ws_1',
            name: 'Alpha',
            slug: 'alpha',
            type: 'team',
            role: 'owner',
            tier: 'free',
        });
    });

    it('passes the selected workspace through the runtime query string', async () => {
        vi.mocked(fetch).mockResolvedValue(
            new Response(JSON.stringify({
                actor: { id: 'user_1', email: 'owner@example.com', role: 'admin', displayName: 'Owner' },
                currentWorkspace: null,
                workspaces: [],
                systemWorkspace: null,
                capabilities: { canManageSystem: false },
                navigation: { currentPath: '/admin', workspaceQueryKey: 'ws' },
            }), {
                status: 200,
                headers: { 'content-type': 'application/json' },
            }),
        );

        await fetchAdminRuntime('ws_123');

        expect(fetch).toHaveBeenCalledWith(
            '/api/admin/runtime?ws=ws_123',
            expect.objectContaining({
                credentials: 'include',
            }),
        );
    });

    it('loads tenant-global email templates without adding a workspace query', async () => {
        vi.mocked(fetch).mockResolvedValue(
            new Response(JSON.stringify({
                templates: [{
                    template: {
                        key: 'auth.magic_link',
                        name: 'Magic link',
                        description: 'Send sign-in links',
                        subjectTemplate: 'Sign in',
                        htmlTemplate: '<p>Hi</p>',
                        textTemplate: 'Hi',
                        variables: ['tenantName'],
                        enabled: true,
                    },
                    defaultTemplate: {
                        key: 'auth.magic_link',
                        name: 'Magic link',
                        description: 'Send sign-in links',
                        subjectTemplate: 'Sign in',
                        htmlTemplate: '<p>Hi</p>',
                        textTemplate: 'Hi',
                        variables: ['tenantName'],
                        enabled: true,
                    },
                    isCustomized: false,
                }],
            }), {
                status: 200,
                headers: { 'content-type': 'application/json' },
            }),
        );

        const templates = await fetchAdminEmailTemplates();

        expect(templates).toEqual([
            expect.objectContaining({ key: 'auth.magic_link', name: 'Magic link' }),
        ]);
        expect(fetch).toHaveBeenCalledWith(
            '/api/admin/email/templates',
            expect.objectContaining({ credentials: 'include' }),
        );
    });

    it('fetches one email template by key using the tenant-global admin endpoint', async () => {
        vi.mocked(fetch).mockResolvedValue(
            new Response(JSON.stringify({
                template: {
                    key: 'auth.magic_link',
                    name: 'Magic link',
                    description: 'Send sign-in links',
                    subjectTemplate: 'Sign in',
                    htmlTemplate: '<p>Hi</p>',
                    textTemplate: 'Hi',
                    variables: ['tenantName'],
                    enabled: true,
                },
            }), {
                status: 200,
                headers: { 'content-type': 'application/json' },
            }),
        );

        const template = await fetchAdminEmailTemplate('auth.magic_link');

        expect(template.key).toBe('auth.magic_link');
        expect(fetch).toHaveBeenCalledWith(
            '/api/admin/email/templates/auth.magic_link',
            expect.objectContaining({ credentials: 'include' }),
        );
    });

    it('saves, previews, and resets tenant-global email templates through the same route family', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(
            new Response(JSON.stringify({
                template: {
                    key: 'auth.magic_link',
                    name: 'Magic link',
                    description: 'Send sign-in links',
                    subjectTemplate: 'Sign in',
                    htmlTemplate: '<p>Hi</p>',
                    textTemplate: 'Hi',
                    variables: ['tenantName'],
                    enabled: true,
                },
            }), {
                status: 200,
                headers: { 'content-type': 'application/json' },
            }),
        );
        vi.mocked(fetch).mockResolvedValueOnce(
            new Response(JSON.stringify({
                preview: {
                    html: '<p>Preview</p>',
                    text: 'Preview',
                    subject: 'Preview subject',
                },
            }), {
                status: 200,
                headers: { 'content-type': 'application/json' },
            }),
        );
        vi.mocked(fetch).mockResolvedValueOnce(
            new Response(null, { status: 204 }),
        );

        await expect(saveAdminEmailTemplate('auth.magic_link', {
            name: 'Magic link',
            description: 'Send sign-in links',
            subjectTemplate: 'Sign in',
            htmlTemplate: '<p>Hi</p>',
            textTemplate: 'Hi',
            variables: ['tenantName'],
            enabled: true,
        })).resolves.toBeUndefined();

        await expect(previewAdminEmailTemplate('auth.magic_link', {
            name: 'Magic link',
            description: 'Send sign-in links',
            subjectTemplate: 'Sign in',
            htmlTemplate: '<p>Hi</p>',
            textTemplate: 'Hi',
            variables: ['tenantName'],
            enabled: true,
            sampleVariables: { tenantName: 'Acme' },
        })).resolves.toEqual(expect.objectContaining({ subject: 'Preview subject' }));

        await expect(resetAdminEmailTemplate('auth.magic_link')).resolves.toBeUndefined();

        expect(fetch).toHaveBeenCalledWith(
            '/api/admin/email/templates/auth.magic_link',
            expect.objectContaining({
                credentials: 'include',
                method: 'PUT',
            }),
        );
        expect(JSON.parse((vi.mocked(fetch).mock.calls[0]?.[1] as RequestInit).body as string)).toEqual(expect.objectContaining({
            variables: ['tenantName'],
        }));
        expect(fetch).toHaveBeenCalledWith(
            '/api/admin/email/templates/auth.magic_link/preview',
            expect.objectContaining({
                credentials: 'include',
                method: 'POST',
            }),
        );
        expect(JSON.parse((vi.mocked(fetch).mock.calls[1]?.[1] as RequestInit).body as string)).toEqual({
            variables: { tenantName: 'Acme' },
            template: expect.objectContaining({
                variables: ['tenantName'],
            }),
        });
        expect(fetch).toHaveBeenCalledWith(
            '/api/admin/email/templates/auth.magic_link/reset',
            expect.objectContaining({
                credentials: 'include',
                method: 'POST',
            }),
        );
    });
});
