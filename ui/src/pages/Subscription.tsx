import { useState, useEffect } from 'react';
import {
    CreditCard,
    Zap,
    Database,
    Activity,
    Key,
    TrendingUp,
    AlertCircle,
    CheckCircle,
} from 'lucide-react';
import { cn } from '@/lib/utils';

interface Quota {
    id: string;
    resource: string;
    used: number;
    limit?: number;
    periodStart: number;
}

interface Workspace {
    id: string;
    name: string;
    type: 'personal' | 'team';
    tier: string;
}

const tierConfig = {
    free: {
        color: 'text-dark-400 bg-dark-700',
        icon: Zap,
        limits: { events: 10000, storage_mb: 100, api_calls: 1000, oauth_clients: 1 },
    },
    enterprise: {
        color: 'text-primary-400 bg-primary-400/10',
        icon: Zap,
        limits: { events: -1, storage_mb: -1, api_calls: -1, oauth_clients: -1 }, // -1 = unlimited
    },
};

const resourceIcons: Record<string, typeof Zap> = {
    events: Activity,
    storage_mb: Database,
    api_calls: TrendingUp,
    oauth_clients: Key,
};

const resourceLabels: Record<string, string> = {
    events: 'Events',
    storage_mb: 'Storage',
    api_calls: 'API Calls',
    oauth_clients: 'OAuth Clients',
};

const resourceUnits: Record<string, string> = {
    events: '',
    storage_mb: 'MB',
    api_calls: '',
    oauth_clients: '',
};

export function Subscription() {
    const [workspace, setWorkspace] = useState<Workspace | null>(null);
    const [quotas, setQuotas] = useState<Quota[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        fetchData();
    }, []);

    async function fetchData() {
        try {
            const wsId = localStorage.getItem('currentWorkspaceId') || '';
            const res = await fetch(`/api/workspaces/${wsId}`, { credentials: 'include' });
            if (res.ok) {
                const data = await res.json();
                setWorkspace(data.workspace);
                // Convert quotas object to array
                const quotaArr = Object.entries(data.quotas || {}).map(([resource, q]: [string, any]) => ({
                    id: q.id,
                    resource,
                    used: q.used,
                    limit: q.limit,
                    periodStart: q.periodStart,
                }));
                setQuotas(quotaArr);
            }
        } catch (err) {
            console.error('Failed to fetch subscription:', err);
        } finally {
            setLoading(false);
        }
    }

    if (loading) {
        return (
            <div className="flex items-center justify-center h-64">
                <div className="animate-spin h-8 w-8 border-2 border-primary-500 border-t-transparent rounded-full" />
            </div>
        );
    }

    if (!workspace) {
        return (
            <div className="text-center py-12">
                <AlertCircle className="h-12 w-12 mx-auto text-dark-500 mb-4" />
                <p className="text-dark-400">Select a workspace to view subscription</p>
            </div>
        );
    }

    const tier = workspace.tier as keyof typeof tierConfig || 'free';
    const config = tierConfig[tier] || tierConfig.free;
    const TierIcon = config.icon;

    return (
        <div>
            <div className="mb-6">
                <h1 className="text-2xl font-bold text-white">Subscription & Quotas</h1>
                <p className="text-dark-400 mt-1">{workspace.name}</p>
            </div>

            {/* Current Plan */}
            <div className="mb-8 p-6 bg-dark-800 rounded-lg border border-dark-700">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-4">
                        <div className={cn('h-12 w-12 rounded-lg flex items-center justify-center', config.color)}>
                            <TierIcon className="h-6 w-6" />
                        </div>
                        <div>
                            <h2 className="text-lg font-semibold text-white capitalize">{tier} Plan</h2>
                            <p className="text-sm text-dark-400">
                                {tier === 'enterprise' ? 'Unlimited resources' : 'Current subscription tier'}
                            </p>
                        </div>
                    </div>
                    {tier !== 'enterprise' && (
                        <button className="px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white rounded-lg transition-colors flex items-center gap-2">
                            <CreditCard className="h-4 w-4" />
                            Upgrade Plan
                        </button>
                    )}
                </div>

                {/* Plan Features */}
                <div className="mt-6 grid grid-cols-2 md:grid-cols-4 gap-4">
                    {Object.entries(config.limits).map(([resource, limit]) => {
                        const Icon = resourceIcons[resource] || Zap;
                        const label = resourceLabels[resource] || resource;
                        const unit = resourceUnits[resource] || '';
                        return (
                            <div key={resource} className="p-3 bg-dark-900 rounded-lg">
                                <div className="flex items-center gap-2 text-dark-400 text-xs mb-1">
                                    <Icon className="h-3 w-3" />
                                    {label}
                                </div>
                                <div className="text-white font-medium">
                                    {limit === -1 ? 'Unlimited' : `${limit.toLocaleString()} ${unit}`}
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>

            {/* Usage */}
            <h3 className="text-lg font-semibold text-white mb-4">Current Usage</h3>
            <div className="grid gap-4 md:grid-cols-2">
                {quotas.map((quota) => {
                    const Icon = resourceIcons[quota.resource] || Zap;
                    const label = resourceLabels[quota.resource] || quota.resource;
                    const unit = resourceUnits[quota.resource] || '';
                    const limit = config.limits[quota.resource as keyof typeof config.limits] || 0;
                    const isUnlimited = limit === -1;
                    const percentage = isUnlimited ? 0 : limit > 0 ? Math.min((quota.used / limit) * 100, 100) : 0;
                    const isWarning = percentage >= 80;
                    const isDanger = percentage >= 95;

                    return (
                        <div key={quota.id} className="p-4 bg-dark-800 rounded-lg border border-dark-700">
                            <div className="flex items-center justify-between mb-3">
                                <div className="flex items-center gap-2">
                                    <Icon className="h-5 w-5 text-dark-400" />
                                    <span className="font-medium text-white">{label}</span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                    {isDanger ? (
                                        <AlertCircle className="h-4 w-4 text-red-400" />
                                    ) : isWarning ? (
                                        <AlertCircle className="h-4 w-4 text-yellow-400" />
                                    ) : (
                                        <CheckCircle className="h-4 w-4 text-green-400" />
                                    )}
                                    <span className={cn(
                                        'text-sm',
                                        isDanger ? 'text-red-400' : isWarning ? 'text-yellow-400' : 'text-green-400'
                                    )}>
                                        {isUnlimited ? 'Unlimited' : `${percentage.toFixed(0)}%`}
                                    </span>
                                </div>
                            </div>

                            {!isUnlimited && (
                                <div className="mb-2 h-2 bg-dark-700 rounded-full overflow-hidden">
                                    <div
                                        className={cn(
                                            'h-full rounded-full transition-all',
                                            isDanger ? 'bg-red-500' : isWarning ? 'bg-yellow-500' : 'bg-green-500'
                                        )}
                                        style={{ width: `${percentage}%` }}
                                    />
                                </div>
                            )}

                            <div className="text-sm text-dark-400">
                                <span className="text-white font-medium">{quota.used.toLocaleString()}</span>
                                {unit && ` ${unit}`}
                                {!isUnlimited && (
                                    <> / {limit.toLocaleString()} {unit}</>
                                )}
                            </div>
                        </div>
                    );
                })}
            </div>

            {/* Billing Period */}
            {quotas.length > 0 && (
                <p className="mt-6 text-sm text-dark-500">
                    Billing period started: {new Date(quotas[0].periodStart * 1000).toLocaleDateString()}
                </p>
            )}
        </div>
    );
}
