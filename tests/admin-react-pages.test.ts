import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const rootDir = join(__dirname, '..');
const file = (path: string) => readFileSync(join(rootDir, path), 'utf-8');

describe('react admin product pages', () => {
    it('registers the expanded mail console route family alongside the core admin routes', () => {
        const app = file('ui/src/App.tsx');

        expect(app).toContain('Workspaces');
        expect(app).toContain('Sessions');
        expect(app).toContain('Logs');
        expect(app).toContain('EmailLogs');
        expect(app).toContain('MailConsole');
        expect(app).toContain('ThreadDetail');
        expect(app).toContain('Deliveries');
        expect(app).toContain('Domains');
        expect(app).toContain('Addresses');
        expect(app).toContain('EmailTemplates');
        expect(app).toContain('SystemOverview');
        expect(app).toContain('path="workspaces"');
        expect(app).toContain('path="sessions"');
        expect(app).toContain('path="logs"');
        expect(app).toContain('path="email"');
        expect(app).toContain('path="email/templates"');
        expect(app).toContain('path="email/inbox"');
        expect(app).toContain('path="email/threads"');
        expect(app).toContain('path="email/deliveries"');
        expect(app).toContain('path="email/domains"');
        expect(app).toContain('path="email/addresses"');
        expect(app).toContain('path="email-logs"');
        expect(app).toContain('path="system"');
    });

    it('replaces workspace creation TODO with a real React workspace page', () => {
        const switcher = file('ui/src/components/WorkspaceSwitcher.tsx');

        expect(file('ui/src/pages/Workspaces.tsx')).toContain('Create Team Workspace');
        expect(switcher).not.toContain('TODO: Open create workspace modal');
    });

    it('makes the email page point to the live server-backed settings surface', () => {
        const emailPage = file('ui/src/pages/EmailSettings.tsx');

        expect(emailPage).toContain('Email Templates');
        expect(emailPage).toContain('canManageSystem');
        expect(emailPage).toContain('Access Denied');
        expect(emailPage).toContain('fetchAdminEmailTemplates');
        expect(emailPage).toContain('fetchAdminEmailTemplate');
        expect(emailPage).toContain('previewAdminEmailTemplate');
        expect(emailPage).toContain('saveAdminEmailTemplate');
        expect(emailPage).toContain('resetAdminEmailTemplate');
        expect(emailPage).not.toContain('Available Providers');
        expect(emailPage).not.toContain('Open Live Email Settings');
    });

    it('adds a system-only mail console navigation and page family', () => {
        const layout = file('ui/src/components/Layout.tsx');
        const emailLogsPage = file('ui/src/pages/EmailLogs.tsx');
        const mailConsolePage = file('ui/src/pages/MailConsole.tsx');
        const deliveriesPage = file('ui/src/pages/Deliveries.tsx');
        const domainsPage = file('ui/src/pages/Domains.tsx');
        const addressesPage = file('ui/src/pages/Addresses.tsx');
        const threadDetailPage = file('ui/src/pages/ThreadDetail.tsx');

        expect(layout).toContain('Mail Console');
        expect(layout).toContain('Templates');
        expect(layout).toContain('Email Logs');
        expect(layout).toContain('Inbox');
        expect(layout).toContain('Threads');
        expect(layout).toContain('Deliveries');
        expect(layout).toContain('Domains');
        expect(layout).toContain('Addresses');
        expect(layout).toContain('systemOnly: true');
        expect(layout).toContain('href: \'/email\'');
        expect(layout).toContain('href: \'/email/templates\'');
        expect(layout).toContain('href: \'/email/inbox\'');
        expect(layout).toContain('href: \'/email/threads\'');
        expect(layout).toContain('href: \'/email/deliveries\'');
        expect(layout).toContain('href: \'/email/domains\'');
        expect(layout).toContain('href: \'/email/addresses\'');
        expect(layout).toContain('href: \'/email-logs\'');
        expect(emailLogsPage).toContain('fetchAdminEmailLogs');
        expect(emailLogsPage).toContain('useAdminRuntime');
        expect(emailLogsPage).toContain('useQuery');
        expect(emailLogsPage).toContain('Loading email logs');
        expect(emailLogsPage).toContain('No email logs found.');
        expect(mailConsolePage).toContain('fetchAdminMailOverview');
        expect(mailConsolePage).toContain('fetchAdminInbox');
        expect(mailConsolePage).toContain('fetchAdminEmailThreads');
        expect(mailConsolePage).toContain('fetchAdminEmailDeliveries');
        expect(deliveriesPage).toContain('fetchAdminEmailDeliveries');
        expect(deliveriesPage).toContain('fetchAdminEmailDelivery');
        expect(domainsPage).toContain('fetchAdminMailDomains');
        expect(domainsPage).toContain('createAdminMailDomain');
        expect(addressesPage).toContain('fetchAdminMailAddresses');
        expect(addressesPage).toContain('createAdminMailAddress');
        expect(threadDetailPage).toContain('fetchAdminInboxMessage');
        expect(threadDetailPage).toContain('fetchAdminEmailThread');
    });
});
