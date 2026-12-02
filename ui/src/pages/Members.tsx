import { useState, useEffect } from 'react';
import {
    Crown,
    Shield,
    UserCircle,
    Trash2,
    UserPlus,
    Copy,
    Check,
    AlertCircle,
    Ban,
    CheckCircle
} from 'lucide-react';
import { cn } from '@/lib/utils';

interface Member {
    id: string;
    userId: string;
    role: 'owner' | 'admin' | 'member';
    status?: 'active' | 'banned';
    joinedAt: number;
    user: {
        id: string;
        email: string;
        displayName: string | null;
        avatarUrl: string | null;
    };
}

interface Workspace {
    id: string;
    name: string;
    type: 'personal' | 'team';
}

const roleIcons = {
    owner: Crown,
    admin: Shield,
    member: UserCircle,
};

const roleColors = {
    owner: 'text-yellow-400 bg-yellow-400/10',
    admin: 'text-cyan-400 bg-cyan-400/10',
    member: 'text-dark-400 bg-dark-700',
};

export function Members() {
    const [members, setMembers] = useState<Member[]>([]);
    const [workspace, setWorkspace] = useState<Workspace | null>(null);
    const [loading, setLoading] = useState(true);
    const [inviteEmail, setInviteEmail] = useState('');
    const [inviteRole, setInviteRole] = useState<'admin' | 'member'>('member');
    const [showInvite, setShowInvite] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);

    useEffect(() => {
        fetchData();
    }, []);

    async function fetchData() {
        try {
            const wsId = localStorage.getItem('currentWorkspaceId') || '';
            const wsRes = await fetch(`/api/workspaces/${wsId}`, { credentials: 'include' });
            if (wsRes.ok) {
                const data = await wsRes.json();
                setWorkspace(data.workspace);
                setMembers(data.members || []);
            }
        } catch (err) {
            console.error('Failed to fetch members:', err);
        } finally {
            setLoading(false);
        }
    }

    async function handleRemoveMember(memberId: string) {
        if (!workspace || !confirm('Remove this member?')) return;

        try {
            const res = await fetch(`/api/workspaces/${workspace.id}/members/${memberId}`, {
                method: 'DELETE',
                credentials: 'include',
            });
            if (res.ok) {
                setMembers(members.filter(m => m.userId !== memberId));
            }
        } catch (err) {
            console.error('Failed to remove member:', err);
        }
    }

    async function handleBanMember(userId: string) {
        if (!workspace || !confirm('Ban this user from the workspace?')) return;

        try {
            const res = await fetch(`/api/workspaces/${workspace.id}/members/${userId}/ban`, {
                method: 'POST',
                credentials: 'include',
            });
            if (res.ok) {
                setMembers(members.map(m =>
                    m.userId === userId ? { ...m, status: 'banned' as const } : m
                ));
            }
        } catch (err) {
            console.error('Failed to ban member:', err);
        }
    }

    async function handleUnbanMember(userId: string) {
        if (!workspace) return;

        try {
            const res = await fetch(`/api/workspaces/${workspace.id}/members/${userId}/unban`, {
                method: 'POST',
                credentials: 'include',
            });
            if (res.ok) {
                setMembers(members.map(m =>
                    m.userId === userId ? { ...m, status: 'active' as const } : m
                ));
            }
        } catch (err) {
            console.error('Failed to unban member:', err);
        }
    }

    async function handleInvite() {
        if (!workspace || !inviteEmail) return;
        setError(null);

        try {
            const res = await fetch(`/api/workspaces/${workspace.id}/members`, {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    email: inviteEmail,
                    role: inviteRole,
                }),
            });

            if (res.ok) {
                setInviteEmail('');
                setShowInvite(false);
                fetchData();
            } else {
                const data = await res.json();
                setError(data.error || 'Failed to invite');
            }
        } catch {
            setError('Failed to send invite');
        }
    }

    function copyInviteLink() {
        const link = `${window.location.origin}/invite/${workspace?.id}`;
        navigator.clipboard.writeText(link);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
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
                <p className="text-dark-400">Select a workspace to manage members</p>
            </div>
        );
    }

    if (workspace.type === 'personal') {
        return (
            <div className="text-center py-12">
                <UserCircle className="h-12 w-12 mx-auto text-dark-500 mb-4" />
                <h2 className="text-lg font-medium text-white mb-2">Personal Workspace</h2>
                <p className="text-dark-400">Personal workspaces don't have team members.</p>
            </div>
        );
    }

    return (
        <div>
            <div className="flex items-center justify-between mb-6">
                <div>
                    <h1 className="text-2xl font-bold text-white">Team Members</h1>
                    <p className="text-dark-400 mt-1">{workspace.name}</p>
                </div>
                <button
                    onClick={() => setShowInvite(!showInvite)}
                    className="flex items-center gap-2 px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white rounded-lg"
                >
                    <UserPlus className="h-4 w-4" />
                    Invite
                </button>
            </div>

            {showInvite && (
                <div className="mb-6 p-4 bg-dark-800 rounded-lg border border-dark-700">
                    <div className="flex gap-3">
                        <input
                            type="email"
                            value={inviteEmail}
                            onChange={(e) => setInviteEmail(e.target.value)}
                            placeholder="colleague@example.com"
                            className="flex-1 px-3 py-2 bg-dark-900 border border-dark-700 rounded-lg text-white"
                        />
                        <select
                            value={inviteRole}
                            onChange={(e) => setInviteRole(e.target.value as 'admin' | 'member')}
                            className="px-3 py-2 bg-dark-900 border border-dark-700 rounded-lg text-white"
                        >
                            <option value="member">Member</option>
                            <option value="admin">Admin</option>
                        </select>
                        <button onClick={handleInvite} className="px-4 py-2 bg-primary-600 text-white rounded-lg">
                            Send
                        </button>
                    </div>
                    {error && <p className="mt-2 text-sm text-red-400">{error}</p>}
                    <button onClick={copyInviteLink} className="mt-3 flex items-center gap-2 text-sm text-primary-400">
                        {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                        {copied ? 'Copied!' : 'Copy invite link'}
                    </button>
                </div>
            )}

            <div className="bg-dark-800 rounded-lg border border-dark-700">
                <table className="w-full">
                    <thead>
                        <tr className="border-b border-dark-700">
                            <th className="px-4 py-3 text-left text-xs font-medium text-dark-400 uppercase">Member</th>
                            <th className="px-4 py-3 text-left text-xs font-medium text-dark-400 uppercase">Role</th>
                            <th className="px-4 py-3 text-left text-xs font-medium text-dark-400 uppercase">Status</th>
                            <th className="px-4 py-3 text-left text-xs font-medium text-dark-400 uppercase">Joined</th>
                            <th className="px-4 py-3 text-right text-xs font-medium text-dark-400 uppercase">Actions</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-dark-700">
                        {members.map((member) => {
                            const RoleIcon = roleIcons[member.role];
                            const isBanned = member.status === 'banned';
                            return (
                                <tr key={member.id} className={cn(isBanned && 'opacity-60')}>
                                    <td className="px-4 py-3">
                                        <div className="flex items-center gap-3">
                                            <div className={cn(
                                                "h-8 w-8 rounded-full flex items-center justify-center text-sm font-medium",
                                                isBanned ? "bg-red-600/20 text-red-400" : "bg-primary-600/20 text-primary-400"
                                            )}>
                                                {(member.user.displayName || member.user.email)[0].toUpperCase()}
                                            </div>
                                            <div>
                                                <div className="text-sm font-medium text-white">{member.user.displayName || 'No name'}</div>
                                                <div className="text-xs text-dark-400">{member.user.email}</div>
                                            </div>
                                        </div>
                                    </td>
                                    <td className="px-4 py-3">
                                        <span className={cn('inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium capitalize', roleColors[member.role])}>
                                            <RoleIcon className="h-3 w-3" />
                                            {member.role}
                                        </span>
                                    </td>
                                    <td className="px-4 py-3">
                                        {isBanned ? (
                                            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-red-400 bg-red-400/10">
                                                <Ban className="h-3 w-3" />
                                                Banned
                                            </span>
                                        ) : (
                                            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-green-400 bg-green-400/10">
                                                <CheckCircle className="h-3 w-3" />
                                                Active
                                            </span>
                                        )}
                                    </td>
                                    <td className="px-4 py-3 text-sm text-dark-400">
                                        {new Date(member.joinedAt * 1000).toLocaleDateString()}
                                    </td>
                                    <td className="px-4 py-3 text-right">
                                        {member.role !== 'owner' && (
                                            <div className="flex items-center justify-end gap-1">
                                                {isBanned ? (
                                                    <button
                                                        onClick={() => handleUnbanMember(member.userId)}
                                                        className="p-1.5 text-dark-400 hover:text-green-400 rounded"
                                                        title="Unban"
                                                    >
                                                        <CheckCircle className="h-4 w-4" />
                                                    </button>
                                                ) : (
                                                    <button
                                                        onClick={() => handleBanMember(member.userId)}
                                                        className="p-1.5 text-dark-400 hover:text-yellow-400 rounded"
                                                        title="Ban"
                                                    >
                                                        <Ban className="h-4 w-4" />
                                                    </button>
                                                )}
                                                <button
                                                    onClick={() => handleRemoveMember(member.userId)}
                                                    className="p-1.5 text-dark-400 hover:text-red-400 rounded"
                                                    title="Remove"
                                                >
                                                    <Trash2 className="h-4 w-4" />
                                                </button>
                                            </div>
                                        )}
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
        </div>
    );
}
