import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const rootDir = join(__dirname, '..');
const src = (path: string) => readFileSync(join(rootDir, 'src', path), 'utf-8');

describe('Platform boundary policy', () => {
    it('only treats system-workspace first-party clients as platform first-party', async () => {
        const { SYSTEM_WORKSPACE_ID, isPlatformFirstPartyClient, isSystemWorkspace } = await import('../src/policies/platform');

        expect(isSystemWorkspace({ id: SYSTEM_WORKSPACE_ID })).toBe(true);
        expect(isSystemWorkspace({ id: 'ws_123' })).toBe(false);
        expect(isPlatformFirstPartyClient({ workspaceId: SYSTEM_WORKSPACE_ID, isFirstParty: 1 })).toBe(true);
        expect(isPlatformFirstPartyClient({ workspaceId: 'ws_123', isFirstParty: 1 })).toBe(false);
        expect(isPlatformFirstPartyClient({ workspaceId: null, isFirstParty: 1 })).toBe(false);
        expect(isPlatformFirstPartyClient({ workspaceId: SYSTEM_WORKSPACE_ID, isFirstParty: 0 })).toBe(false);
    });

    it('forces non-super-admin client creation back into workspace scope', async () => {
        const { normalizeClientCreation } = await import('../src/policies/platform');

        expect(normalizeClientCreation({
            actorRole: 'admin',
            requestedWorkspaceId: null,
            requestedIsFirstParty: true,
            fallbackWorkspaceId: 'ws_team_1',
        })).toEqual({
            workspaceId: 'ws_team_1',
            isFirstParty: 0,
        });
    });

    it('allows super-admin to create platform first-party clients explicitly', async () => {
        const { SYSTEM_WORKSPACE_ID, normalizeClientCreation } = await import('../src/policies/platform');

        expect(normalizeClientCreation({
            actorRole: 'super_admin',
            requestedWorkspaceId: null,
            requestedIsFirstParty: true,
            fallbackWorkspaceId: 'ws_team_1',
        })).toEqual({
            workspaceId: SYSTEM_WORKSPACE_ID,
            isFirstParty: 1,
        });
    });

    it('only allows internal claims for platform first-party clients', async () => {
        const { SYSTEM_WORKSPACE_ID, canReceiveInternalClientClaims } = await import('../src/policies/platform');

        expect(canReceiveInternalClientClaims({ workspaceId: SYSTEM_WORKSPACE_ID, isFirstParty: 1 })).toBe(true);
        expect(canReceiveInternalClientClaims({ workspaceId: 'ws_team_1', isFirstParty: 1 })).toBe(false);
        expect(canReceiveInternalClientClaims({ workspaceId: null, isFirstParty: 1 })).toBe(false);
        expect(canReceiveInternalClientClaims({ workspaceId: 'ws_team_1', isFirstParty: 0 })).toBe(false);
    });
});

describe('Admin workspace boundary regressions', () => {
    it('adds a shared admin workspace context resolver', () => {
        const code = src('routes/admin/context.ts');
        expect(code).toContain('resolveAdminWorkspaceContext');
        expect(code).toContain('isSystemWorkspace');
    });

    it('scopes app quota management to the active workspace clients only', () => {
        const code = src('routes/admin/app-quotas.ts');
        expect(code).toContain('getClientsForWorkspace(currentWs.id)');
        expect(code).not.toContain('getClientsForWorkspace()');
    });

    it('uses the shared platform boundary policy in admin client management', () => {
        const code = src('routes/admin/clients.ts');
        expect(code).toContain('normalizeClientCreation');
        expect(code).toContain('canManageClient');
    });

    it('routes admin workspace selection through the shared resolver instead of raw first-workspace fallbacks', () => {
        const indexCode = src('routes/admin/index.ts');
        const dashboardCode = src('routes/admin/dashboard.ts');
        const clientsCode = src('routes/admin/clients.ts');

        expect(indexCode).toContain('resolveAdminWorkspaceContext');
        expect(dashboardCode).toContain("c.get('currentWorkspace'");
        expect(clientsCode).toContain("c.get('currentWorkspace'");
        expect(dashboardCode).not.toContain('userWorkspaces[0]');
        expect(clientsCode).not.toContain('userWorkspaces[0]');
    });
});

describe('OAuth claim boundary regressions', () => {
    it('gates internal userinfo claims through the shared platform policy', () => {
        const code = src('routes/oauth.ts');
        expect(code).toContain('canReceiveInternalClientClaims');
        expect(code).toContain('claims.aud');
    });

    it('reuses the same client trust gate for subscription and app quota endpoints', () => {
        const code = src('routes/oauth.ts');
        expect(code).toContain("oauth.get('/subscription'");
        expect(code).toContain("oauth.get('/app-quotas'");
        expect(code.match(/canReceiveInternalClientClaims/g)?.length ?? 0).toBeGreaterThanOrEqual(3);
    });
});
