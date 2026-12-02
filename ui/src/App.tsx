import { Routes, Route, Navigate } from 'react-router-dom';
import { Layout } from './components/Layout';
import { Dashboard } from './pages/Dashboard';
import { Providers } from './pages/Providers';
import { Clients } from './pages/Clients';
import { Users } from './pages/Users';
import { EmailLogs } from './pages/EmailLogs';
import { MailConsole } from './pages/MailConsole';
import { ThreadDetail } from './pages/ThreadDetail';
import { Deliveries } from './pages/Deliveries';
import { Domains } from './pages/Domains';
import { Addresses } from './pages/Addresses';
import { EmailTemplates } from './pages/EmailTemplates';
import { Webhooks } from './pages/Webhooks';
import { ApiKeys } from './pages/ApiKeys';
import { Members } from './pages/Members';
import { Subscription } from './pages/Subscription';
import { Workspaces } from './pages/Workspaces';
import { Sessions } from './pages/Sessions';
import { Logs } from './pages/Logs';
import { SystemOverview } from './pages/SystemOverview';

export default function App() {
    return (
        <Routes>
            <Route path="/" element={<Layout />}>
                <Route index element={<Dashboard />} />
                <Route path="workspaces" element={<Workspaces />} />
                <Route path="providers" element={<Providers />} />
                <Route path="clients" element={<Clients />} />
                <Route path="users" element={<Users />} />
                <Route path="email" element={<MailConsole />} />
                <Route path="email/templates" element={<EmailTemplates />} />
                <Route path="email/inbox" element={<MailConsole />} />
                <Route path="email/inbox/:id" element={<ThreadDetail />} />
                <Route path="email/threads" element={<MailConsole />} />
                <Route path="email/threads/:id" element={<ThreadDetail />} />
                <Route path="email/deliveries" element={<Deliveries />} />
                <Route path="email/deliveries/:id" element={<Deliveries />} />
                <Route path="email/domains" element={<Domains />} />
                <Route path="email/addresses" element={<Addresses />} />
                <Route path="inbox" element={<Navigate to="/email/inbox" replace />} />
                <Route path="email-logs" element={<EmailLogs />} />
                <Route path="webhooks" element={<Webhooks />} />
                <Route path="api-keys" element={<ApiKeys />} />
                <Route path="members" element={<Members />} />
                <Route path="subscription" element={<Subscription />} />
                <Route path="sessions" element={<Sessions />} />
                <Route path="logs" element={<Logs />} />
                <Route path="system" element={<SystemOverview />} />
                <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
        </Routes>
    );
}
