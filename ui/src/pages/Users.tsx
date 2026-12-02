import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useState } from 'react';

interface User {
    id: string;
    email: string;
    displayName: string | null;
    avatarUrl: string | null;
    role: string;
    createdAt: number;
}

async function fetchUsers(): Promise<User[]> {
    const res = await fetch('/api/users', { credentials: 'include' });
    if (!res.ok) throw new Error('Failed to fetch');
    const json = await res.json();
    return json.data ?? json;
}

export function Users() {
    const [search, setSearch] = useState('');

    const { data: users, isLoading } = useQuery({
        queryKey: ['users'],
        queryFn: fetchUsers,
    });

    const filteredUsers = users?.filter(
        (u) =>
            u.email.toLowerCase().includes(search.toLowerCase()) ||
            u.displayName?.toLowerCase().includes(search.toLowerCase())
    );

    return (
        <div>
            <div className="mb-8">
                <h1 className="text-2xl font-bold text-white">Users</h1>
                <p className="text-dark-400">Manage your authenticated users</p>
            </div>

            {/* Search */}
            <div className="mb-6 relative">
                <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-dark-400" />
                <input
                    className="input pl-10"
                    placeholder="Search by email or name..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                />
            </div>

            {isLoading ? (
                <div className="text-dark-400">Loading...</div>
            ) : (
                <div className="card overflow-hidden">
                    <table className="w-full">
                        <thead className="border-b border-dark-800 bg-dark-900">
                            <tr>
                                <th className="px-4 py-3 text-left text-sm font-medium text-dark-400">User</th>
                                <th className="px-4 py-3 text-left text-sm font-medium text-dark-400">Role</th>
                                <th className="px-4 py-3 text-left text-sm font-medium text-dark-400">Joined</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-dark-800">
                            {filteredUsers?.map((user) => (
                                <tr key={user.id} className="hover:bg-dark-800/50">
                                    <td className="px-4 py-3">
                                        <div className="flex items-center gap-3">
                                            {user.avatarUrl ? (
                                                <img
                                                    src={user.avatarUrl}
                                                    alt=""
                                                    className="h-8 w-8 rounded-full"
                                                />
                                            ) : (
                                                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary-600 text-sm font-medium text-white">
                                                    {user.email[0].toUpperCase()}
                                                </div>
                                            )}
                                            <div>
                                                <p className="font-medium text-white">{user.displayName ?? user.email}</p>
                                                {user.displayName && (
                                                    <p className="text-sm text-dark-400">{user.email}</p>
                                                )}
                                            </div>
                                        </div>
                                    </td>
                                    <td className="px-4 py-3">
                                        <span
                                            className={`rounded px-2 py-1 text-xs font-medium ${user.role === 'super_admin'
                                                ? 'bg-red-500/20 text-red-400'
                                                : user.role === 'admin'
                                                    ? 'bg-primary-500/20 text-primary-400'
                                                    : 'bg-dark-700 text-dark-300'
                                                }`}
                                        >
                                            {user.role}
                                        </span>
                                    </td>
                                    <td className="px-4 py-3 text-sm text-dark-400">
                                        {new Date(user.createdAt * 1000).toLocaleDateString()}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}
