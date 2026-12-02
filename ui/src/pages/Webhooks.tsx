import { useState } from 'react';
import { Plus, Webhook as WebhookIcon } from 'lucide-react';

const eventTypes = [
    { id: 'user.created', name: 'User Created', description: 'When a new user signs up' },
    { id: 'user.updated', name: 'User Updated', description: 'When user profile changes' },
    { id: 'session.created', name: 'Session Created', description: 'When a user logs in' },
    { id: 'session.deleted', name: 'Session Deleted', description: 'When a user logs out' },
];

export function Webhooks() {
    const [showForm, setShowForm] = useState(false);
    const [selectedEvents, setSelectedEvents] = useState<string[]>([]);

    const toggleEvent = (eventId: string) => {
        setSelectedEvents((prev) =>
            prev.includes(eventId) ? prev.filter((e) => e !== eventId) : [...prev, eventId]
        );
    };

    return (
        <div>
            <div className="mb-8 flex items-center justify-between">
                <div>
                    <h1 className="text-2xl font-bold text-white">Webhooks</h1>
                    <p className="text-dark-400">Get notified when events happen in your SSO</p>
                </div>
                <button className="btn btn-primary" onClick={() => setShowForm(true)}>
                    <Plus className="h-4 w-4" />
                    Add Webhook
                </button>
            </div>

            {/* Empty State */}
            <div className="card p-8 text-center">
                <WebhookIcon className="mx-auto h-12 w-12 text-dark-500" />
                <p className="mt-4 text-dark-400">No webhooks configured</p>
                <button className="btn btn-primary mt-4" onClick={() => setShowForm(true)}>
                    Add your first webhook
                </button>
            </div>

            {/* Add Webhook Modal */}
            {showForm && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
                    <div className="card w-full max-w-lg p-6">
                        <h2 className="mb-4 text-lg font-semibold text-white">Add Webhook</h2>
                        <form onSubmit={(e) => { e.preventDefault(); setShowForm(false); }}>
                            <div className="space-y-4">
                                <div>
                                    <label className="label">Endpoint URL</label>
                                    <input className="input" placeholder="https://yourapp.com/webhooks/sso" />
                                </div>
                                <div>
                                    <label className="label">Events</label>
                                    <div className="mt-2 space-y-2">
                                        {eventTypes.map((event) => (
                                            <label
                                                key={event.id}
                                                className={`flex cursor-pointer items-center gap-3 rounded-lg border p-3 transition-colors ${selectedEvents.includes(event.id)
                                                    ? 'border-primary-500 bg-primary-500/10'
                                                    : 'border-dark-700 hover:border-dark-600'
                                                    }`}
                                            >
                                                <input
                                                    type="checkbox"
                                                    className="h-4 w-4 rounded border-dark-600 bg-dark-800 text-primary-600"
                                                    checked={selectedEvents.includes(event.id)}
                                                    onChange={() => toggleEvent(event.id)}
                                                />
                                                <div>
                                                    <p className="font-medium text-white">{event.name}</p>
                                                    <p className="text-sm text-dark-400">{event.description}</p>
                                                </div>
                                            </label>
                                        ))}
                                    </div>
                                </div>
                            </div>
                            <div className="mt-6 flex justify-end gap-3">
                                <button type="button" className="btn btn-secondary" onClick={() => setShowForm(false)}>
                                    Cancel
                                </button>
                                <button type="submit" className="btn btn-primary">
                                    Create Webhook
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
