import { describe, expect, it } from 'vitest';
import { formatAdminDate, formatAdminDateOnly, normalizeRuntimeWorkspaces } from '../ui/src/lib/admin-api';

describe('ui admin api helpers', () => {
    it('formats the unix epoch instead of treating zero as unknown', () => {
        expect(formatAdminDate(0)).toBe(new Date(0).toLocaleString());
        expect(formatAdminDateOnly(0)).toBe(new Date(0).toLocaleDateString());
    });

    it('keeps nullish dates unknown', () => {
        expect(formatAdminDate(undefined)).toBe('Unknown');
        expect(formatAdminDate(null)).toBe('Unknown');
        expect(formatAdminDateOnly(undefined)).toBe('Unknown');
        expect(formatAdminDateOnly(null)).toBe('Unknown');
    });

    it('falls back to sidebar workspaces and empty arrays when runtime workspaces are missing', () => {
        expect(normalizeRuntimeWorkspaces({
            actor: { id: 'user_1', email: 'owner@example.com', role: 'admin', displayName: 'Owner' },
            currentWorkspace: null,
            workspaces: [],
            sidebarWorkspaces: [{ id: 'ws_1', name: 'Alpha', slug: 'alpha', type: 'team', role: 'owner', tier: 'free' }],
            systemWorkspace: null,
        })).toEqual([
            expect.objectContaining({ id: 'ws_1', slug: 'alpha' }),
        ]);

        expect(normalizeRuntimeWorkspaces({
            actor: { id: 'user_1', email: 'owner@example.com', role: 'admin', displayName: 'Owner' },
            currentWorkspace: null,
            workspaces: [],
            sidebarWorkspaces: [],
            systemWorkspace: null,
        })).toEqual([]);
    });
});
