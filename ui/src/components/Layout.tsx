import { Outlet, NavLink } from 'react-router-dom';
import {
    LayoutDashboard,
    Boxes,
    Key,
    Users,
    Webhook,
    Mail,
    Shield,
    Settings,
    LogOut,
    UserPlus,
    CreditCard,
    Activity,
    ScrollText,
    Globe,
    Inbox,
    Send,
    AtSign,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { WorkspaceSwitcher } from './WorkspaceSwitcher';
import { useAdminRuntime } from '@/lib/admin-runtime';

const navigation = [
    { name: 'Dashboard', href: '/', icon: LayoutDashboard },
    { name: 'Workspaces', href: '/workspaces', icon: Boxes },
    { name: 'Providers', href: '/providers', icon: Shield },
    { name: 'Clients', href: '/clients', icon: Key },
    { name: 'Users', href: '/users', icon: Users },
    { name: 'Members', href: '/members', icon: UserPlus },
    { name: 'Subscription', href: '/subscription', icon: CreditCard },
    { name: 'Webhooks', href: '/webhooks', icon: Webhook },
    { name: 'API Keys', href: '/api-keys', icon: Settings },
    { name: 'Sessions', href: '/sessions', icon: Activity },
    { name: 'Logs', href: '/logs', icon: ScrollText },
    { name: 'Mail Console', href: '/email', icon: Mail, systemOnly: true },
    { name: 'Templates', href: '/email/templates', icon: ScrollText, systemOnly: true },
    { name: 'Inbox', href: '/email/inbox', icon: Inbox, systemOnly: true },
    { name: 'Threads', href: '/email/threads', icon: Mail, systemOnly: true },
    { name: 'Deliveries', href: '/email/deliveries', icon: Send, systemOnly: true },
    { name: 'Domains', href: '/email/domains', icon: Globe, systemOnly: true },
    { name: 'Addresses', href: '/email/addresses', icon: AtSign, systemOnly: true },
    { name: 'Email Logs', href: '/email-logs', icon: Inbox, systemOnly: true },
    { name: 'System Overview', href: '/system', icon: Globe, systemOnly: true },
];

export function Layout() {
    const runtime = useAdminRuntime();

    return (
        <div className="flex min-h-screen">
            <aside className="fixed inset-y-0 left-0 w-64 border-r border-dark-800 bg-dark-900">
                <div className="flex h-16 items-center gap-3 border-b border-dark-800 px-6">
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary-600 text-lg">
                        🔐
                    </div>
                    <div>
                        <h1 className="font-semibold text-white">W-ID</h1>
                        <p className="text-xs text-dark-400">Dashboard</p>
                    </div>
                </div>

                <div className="border-b border-dark-800 p-3">
                    <WorkspaceSwitcher />
                </div>

                <nav className="mt-4 px-3">
                    <ul className="space-y-1">
                        {navigation
                            .filter((item) => !('systemOnly' in item) || runtime.capabilities.canManageSystem)
                            .map((item) => (
                                <li key={item.name}>
                                    <NavLink
                                        to={item.href}
                                        end={item.href === '/'}
                                        className={({ isActive }) =>
                                            cn(
                                                'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                                                isActive
                                                    ? 'bg-primary-600/10 text-primary-400'
                                                    : 'text-dark-300 hover:bg-dark-800 hover:text-white'
                                            )
                                        }
                                    >
                                        <item.icon className="h-5 w-5" />
                                        {item.name}
                                    </NavLink>
                                </li>
                            ))}
                    </ul>
                </nav>

                <div className="absolute bottom-0 left-0 right-0 border-t border-dark-800 p-3">
                    <button className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-dark-300 hover:bg-dark-800 hover:text-white">
                        <LogOut className="h-5 w-5" />
                        Logout
                    </button>
                </div>
            </aside>

            <main className="ml-64 flex-1">
                <div className="p-8">
                    {runtime.error && (
                        <div className="mb-6 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
                            Failed to load admin runtime: {runtime.error}
                        </div>
                    )}
                    <Outlet />
                </div>
            </main>
        </div>
    );
}
