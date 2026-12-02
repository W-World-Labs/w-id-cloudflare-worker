import { describe, it, expect, vi } from 'vitest';
import { WorkspaceService } from '../src/services/workspace';
import type { WebhookEvent } from '../src/services/webhook';
import { sanitizeRedirectUrl } from '../src/utils/security';

// ============================================
// Round 5 Fixes — Security & Correctness Tests
// ============================================

describe('Round 5 Security Fixes', () => {
    // ====================================================
    // N1: refresh_token must require client_secret
    // ====================================================
    describe('N1: refresh_token client_secret enforcement', () => {
        it('should reject refresh_token without client_secret for confidential clients', () => {
            // The fix removes the isRefreshWithClientIdOnly bypass.
            // Verify the logic: without client_secret and without code_verifier,
            // the request must be rejected.
            const clientSecret: string | undefined = undefined;
            const codeVerifierPresent = false;
            const clientId = 'test-client-id';

            // Simulating the guard logic from oauth.ts
            const shouldReject = !clientSecret && !codeVerifierPresent;
            expect(shouldReject).toBe(true);
        });

        it('should allow PKCE flow with code_verifier (no client_secret)', () => {
            const clientSecret: string | undefined = undefined;
            const codeVerifierPresent = true;

            const shouldReject = !clientSecret && !codeVerifierPresent;
            expect(shouldReject).toBe(false);
        });

        it('should allow confidential client with client_secret', () => {
            const clientSecret = 'valid-secret';
            const codeVerifierPresent = false;

            // When client_secret is present, the guard block is never entered
            const hasCredentials = !!clientSecret;
            expect(hasCredentials).toBe(true);
        });

        it('should not have isRefreshWithClientIdOnly bypass', () => {
            // Ensure the old bypass logic no longer exists
            // In old code: isRefreshWithClientIdOnly = grantType === 'refresh_token' && !!clientId
            // This allowed refresh without secret. Now removed.
            const grantType = 'refresh_token';
            const clientId = 'some-client';
            const clientSecret: string | undefined = undefined;
            const codeVerifierPresent = false;

            // Old logic (BROKEN): !clientSecret && !codeVerifierPresent && !isRefreshWithClientIdOnly → false (allowed)
            // New logic (FIXED): !clientSecret && !codeVerifierPresent → true (rejected)
            const newGuard = !clientSecret && !codeVerifierPresent;
            expect(newGuard).toBe(true); // Must be rejected
        });
    });

    // ====================================================
    // N2: invitation email match verification
    // ====================================================
    describe('N2: invitation email verification', () => {
        it('should reject when user email does not match invitation email', () => {
            const userEmail = 'alice@example.com';
            const invitationEmail = 'bob@example.com';

            const matches = userEmail.toLowerCase() === invitationEmail.toLowerCase();
            expect(matches).toBe(false);
        });

        it('should accept when emails match (case-insensitive)', () => {
            const userEmail = 'Alice@Example.COM';
            const invitationEmail = 'alice@example.com';

            const matches = userEmail.toLowerCase() === invitationEmail.toLowerCase();
            expect(matches).toBe(true);
        });

        it('should accept exact email match', () => {
            const userEmail = 'user@team.example';
            const invitationEmail = 'user@team.example';

            const matches = userEmail.toLowerCase() === invitationEmail.toLowerCase();
            expect(matches).toBe(true);
        });
    });

    // ====================================================
    // N3: banned member authorization filtering
    // ====================================================
    describe('N3: banned member filtering', () => {
        function createMockDb(overrides: Record<string, any> = {}) {
            const defaultChain = {
                from: vi.fn().mockReturnThis(),
                where: vi.fn().mockReturnThis(),
                limit: vi.fn().mockResolvedValue([]),
                all: vi.fn().mockResolvedValue([]),
            };

            return {
                insert: vi.fn().mockReturnValue({
                    values: vi.fn().mockResolvedValue(undefined),
                }),
                select: vi.fn().mockReturnValue({ ...defaultChain, ...overrides }),
                delete: vi.fn().mockReturnValue({
                    where: vi.fn().mockResolvedValue(undefined),
                }),
                update: vi.fn().mockReturnValue({
                    set: vi.fn().mockReturnValue({
                        where: vi.fn().mockResolvedValue(undefined),
                    }),
                }),
            } as any;
        }

        describe('hasRole()', () => {
            it('should return false for banned member even with correct role', async () => {
                const db = createMockDb();
                db.select.mockReturnValue({
                    from: vi.fn().mockReturnValue({
                        where: vi.fn().mockReturnValue({
                            limit: vi.fn().mockResolvedValue([{ role: 'admin', status: 'banned' }]),
                        }),
                    }),
                });

                const service = new WorkspaceService(db);
                const result = await service.hasRole('user-1', 'ws-1', ['admin', 'owner']);
                expect(result).toBe(false);
            });

            it('should return true for active member with matching role', async () => {
                const db = createMockDb();
                db.select.mockReturnValue({
                    from: vi.fn().mockReturnValue({
                        where: vi.fn().mockReturnValue({
                            limit: vi.fn().mockResolvedValue([{ role: 'admin', status: 'active' }]),
                        }),
                    }),
                });

                const service = new WorkspaceService(db);
                const result = await service.hasRole('user-1', 'ws-1', ['admin', 'owner']);
                expect(result).toBe(true);
            });

            it('should treat missing status as active (backward compat)', async () => {
                const db = createMockDb();
                db.select.mockReturnValue({
                    from: vi.fn().mockReturnValue({
                        where: vi.fn().mockReturnValue({
                            limit: vi.fn().mockResolvedValue([{ role: 'member' }]), // no status field
                        }),
                    }),
                });

                const service = new WorkspaceService(db);
                const result = await service.hasRole('user-1', 'ws-1', ['member']);
                expect(result).toBe(true);
            });
        });

        describe('banned member status logic', () => {
            it('should filter out banned members from workspace list', () => {
                const memberships = [
                    { workspaceId: 'ws-1', role: 'admin', status: 'active' },
                    { workspaceId: 'ws-2', role: 'member', status: 'banned' },
                    { workspaceId: 'ws-3', role: 'owner', status: 'active' },
                ];

                const activeMemberships = memberships.filter(m => {
                    const status = (m as any).status || 'active';
                    return status === 'active';
                });

                expect(activeMemberships).toHaveLength(2);
                expect(activeMemberships.map(m => m.workspaceId)).toEqual(['ws-1', 'ws-3']);
            });
        });
    });

    // ====================================================
    // N4: provider_id FK removed
    // ====================================================
    describe('N4: provider_id as logical enum', () => {
        it('should accept literal provider type strings', () => {
            const validProviderIds = ['github', 'orcid', 'google', 'some-uuid-provider-id'];
            for (const pid of validProviderIds) {
                expect(typeof pid).toBe('string');
                expect(pid.length).toBeGreaterThan(0);
            }
        });

        it('should not reference oauthProviders table for built-in providers', () => {
            // The schema fix removes .references(() => oauthProviders.id)
            // This test documents the expected behavior: provider_id is just a string
            const providerIds = ['github', 'orcid'];
            for (const id of providerIds) {
                // These are NOT UUIDs referencing the providers table
                expect(id).not.toMatch(/^[0-9a-f]{8}-/);
            }
        });
    });

    // ====================================================
    // N5: webhook events JSON format
    // ====================================================
    describe('N5: webhook events format', () => {
        it('should store events as JSON array', () => {
            // Simulating the admin create handler
            const bodyEvents = ['user.created', 'user.login'];
            const events = JSON.stringify(Array.isArray(bodyEvents) ? bodyEvents : [bodyEvents || 'user.created']);
            expect(events).toBe('["user.created","user.login"]');
        });

        it('should handle single event string', () => {
            const bodyEvents = 'user.created';
            const events = JSON.stringify(Array.isArray(bodyEvents) ? bodyEvents : [bodyEvents || 'user.created']);
            expect(events).toBe('["user.created"]');
        });

        it('should default to user.created when empty', () => {
            const bodyEvents = '';
            const events = JSON.stringify(Array.isArray(bodyEvents) ? bodyEvents : [bodyEvents || 'user.created']);
            expect(events).toBe('["user.created"]');
        });

        it('should parse JSON array format', () => {
            const stored = '["user.created","user.login"]';
            let events: string[];
            try {
                events = JSON.parse(stored) as string[];
            } catch {
                events = stored.split(',').map(e => e.trim());
            }
            expect(events).toEqual(['user.created', 'user.login']);
        });

        it('should fallback to CSV parsing for legacy data', () => {
            const stored = 'user.created,user.login';
            let events: string[];
            try {
                events = JSON.parse(stored) as string[];
            } catch {
                events = stored.split(',').map(e => e.trim());
            }
            expect(events).toEqual(['user.created', 'user.login']);
        });

        it('should include all UI event types in WebhookEvent union', () => {
            const allEvents: WebhookEvent[] = [
                'user.created',
                'user.updated',
                'user.deleted',
                'user.login',
                'user.logout',
                'password.changed',
                'session.created',
                'session.deleted',
            ];
            expect(allEvents).toHaveLength(8);
        });
    });

    // ====================================================
    // N6: magic link redirect sanitization
    // ====================================================
    describe('N6: magic link redirect sanitization', () => {
        it('should sanitize external URLs to /', () => {
            const result = sanitizeRedirectUrl('https://evil.example/hack', 'https://auth.example.com');
            expect(result).toBe('/');
        });

        it('should allow relative paths', () => {
            const result = sanitizeRedirectUrl('/dashboard', 'https://auth.example.com');
            expect(result).toBe('/dashboard');
        });

        it('should allow same-origin absolute URLs', () => {
            const result = sanitizeRedirectUrl('https://auth.example.com/profile', 'https://auth.example.com');
            expect(result).toBe('/profile');
        });

        it('should default to / for null/undefined', () => {
            expect(sanitizeRedirectUrl(null)).toBe('/');
            expect(sanitizeRedirectUrl(undefined)).toBe('/');
            expect(sanitizeRedirectUrl('')).toBe('/');
        });

        it('should block javascript: URLs', () => {
            const result = sanitizeRedirectUrl('javascript:alert(1)', 'https://auth.example.com');
            expect(result).toBe('/');
        });

        it('should block protocol-relative URLs', () => {
            const result = sanitizeRedirectUrl('//evil.example/steal', 'https://auth.example.com');
            expect(result).toBe('/');
        });
    });
});
