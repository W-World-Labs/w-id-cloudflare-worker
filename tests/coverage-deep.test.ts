/**
 * Middleware & Service Deep Coverage Tests
 * Targets: domain.ts, ratelimit.ts, email.ts, user.ts
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

// ================================================================
// domain.ts — DEFAULT_TENANT_ID, appMiddleware, getTenant
// ================================================================
describe('Domain Middleware', () => {
    it('should export DEFAULT_TENANT_ID as "default"', async () => {
        const { DEFAULT_TENANT_ID } = await import('../src/middleware/domain');
        expect(DEFAULT_TENANT_ID).toBe('default');
    });

    it('should set appContext via appMiddleware', async () => {
        const { appMiddleware } = await import('../src/middleware/domain');
        let savedContext: any = null;
        const mockC = {
            set: vi.fn((key: string, val: any) => { savedContext = val; }),
        } as any;
        const mockNext = vi.fn().mockResolvedValue(undefined);

        await appMiddleware(mockC, mockNext);

        expect(mockC.set).toHaveBeenCalledWith('appContext', expect.objectContaining({
            tenant: { id: 'default', name: 'W-ID', slug: 'default' },
        }));
        expect(mockNext).toHaveBeenCalled();
    });

    it('should return tenant from getTenant', async () => {
        const { getTenant } = await import('../src/middleware/domain');
        const mockC = {
            get: vi.fn().mockReturnValue({
                tenant: { id: 'default', name: 'W-ID', slug: 'default' },
            }),
        } as any;

        const tenant = getTenant(mockC);
        expect(tenant.id).toBe('default');
        expect(tenant.name).toBe('W-ID');
        expect(tenant.slug).toBe('default');
    });
});

// ================================================================
// ratelimit.ts — checkRateLimit, loginRateLimit, apiRateLimit
// ================================================================
describe('Rate Limiting', () => {
    it('should export loginRateLimit and apiRateLimit functions', async () => {
        const { loginRateLimit, apiRateLimit } = await import('../src/middleware/ratelimit');
        expect(typeof loginRateLimit).toBe('function');
        expect(typeof apiRateLimit).toBe('function');
    });

    it('should allow first request', async () => {
        const { loginRateLimit } = await import('../src/middleware/ratelimit');
        const kvData = new Map<string, string>();
        const mockKv = {
            get: vi.fn(async (key: string) => kvData.get(key) ?? null),
            put: vi.fn(async (key: string, value: string) => { kvData.set(key, value); }),
        } as any;

        const middleware = loginRateLimit();
        const headers = new Map<string, string>();
        const mockC = {
            req: { header: vi.fn((h: string) => h === 'CF-Connecting-IP' ? '192.0.2.3' : undefined) },
            env: { SESSIONS: mockKv },
            header: vi.fn((k: string, v: string) => headers.set(k, v)),
        } as any;
        const mockNext = vi.fn().mockResolvedValue(undefined);

        await middleware(mockC, mockNext);
        expect(mockNext).toHaveBeenCalled(); // Allowed
        expect(headers.get('X-RateLimit-Remaining')).toBeDefined();
    });

    it('should block after exceeding limit', async () => {
        const { loginRateLimit } = await import('../src/middleware/ratelimit');
        const kvData = new Map<string, string>();
        // Pre-populate KV with 5 requests (at limit)
        kvData.set('rl:login:192.0.2.3', JSON.stringify({ count: 5, firstRequest: Date.now() }));

        const mockKv = {
            get: vi.fn(async (key: string) => kvData.get(key) ?? null),
            put: vi.fn(async (key: string, value: string) => { kvData.set(key, value); }),
        } as any;

        const middleware = loginRateLimit();
        let responseStatus: number | undefined;
        let responseBody: any;
        const mockC = {
            req: { header: vi.fn((h: string) => h === 'CF-Connecting-IP' ? '192.0.2.3' : undefined) },
            env: { SESSIONS: mockKv },
            header: vi.fn(),
            json: vi.fn((body: any, status: number) => { responseBody = body; responseStatus = status; return 'blocked'; }),
        } as any;
        const mockNext = vi.fn();

        const result = await middleware(mockC, mockNext);
        expect(responseStatus).toBe(429);
        expect(responseBody.error).toContain('Too many login attempts');
        expect(mockNext).not.toHaveBeenCalled();
    });

    it('should reset window after expiry', async () => {
        const { loginRateLimit } = await import('../src/middleware/ratelimit');
        const kvData = new Map<string, string>();
        // Old window (expired) — firstRequest was 20 minutes ago
        kvData.set('rl:login:192.0.2.4', JSON.stringify({
            count: 999,
            firstRequest: Date.now() - 20 * 60 * 1000, // 20 min ago, window is 15 min
        }));

        const mockKv = {
            get: vi.fn(async (key: string) => kvData.get(key) ?? null),
            put: vi.fn(async (key: string, value: string) => { kvData.set(key, value); }),
        } as any;

        const middleware = loginRateLimit();
        const mockC = {
            req: { header: vi.fn((h: string) => h === 'CF-Connecting-IP' ? '192.0.2.4' : undefined) },
            env: { SESSIONS: mockKv },
            header: vi.fn(),
        } as any;
        const mockNext = vi.fn().mockResolvedValue(undefined);

        await middleware(mockC, mockNext);
        expect(mockNext).toHaveBeenCalled(); // Window reset, allowed
    });

    it('should use X-Forwarded-For as fallback IP', async () => {
        const { apiRateLimit } = await import('../src/middleware/ratelimit');
        const kvData = new Map<string, string>();
        const mockKv = {
            get: vi.fn(async () => null),
            put: vi.fn(async (key: string, value: string) => { kvData.set(key, value); }),
        } as any;

        const middleware = apiRateLimit();
        const mockC = {
            req: {
                header: vi.fn((h: string) => {
                    if (h === 'X-Forwarded-For') return '192.0.2.1';
                    return undefined;
                }),
            },
            env: { SESSIONS: mockKv },
            header: vi.fn(),
            get: vi.fn(() => undefined), // workspace context is undefined for this test
        } as any;
        const mockNext = vi.fn().mockResolvedValue(undefined);

        await middleware(mockC, mockNext);
        expect(mockKv.put).toHaveBeenCalledWith(
            'rl:api:192.0.2.1',
            expect.any(String),
            expect.objectContaining({ expirationTtl: expect.any(Number) })
        );
    });
});

// ================================================================
// email.ts — EmailService
// ================================================================
describe('EmailService', () => {
    it('should return null when no provider configured', async () => {
        const { EmailService } = await import('../src/services/email');
        const mockDb = {
            select: vi.fn().mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        orderBy: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([]),
                        }),
                    }),
                }),
            }),
            insert: vi.fn(() => ({
                values: vi.fn().mockResolvedValue(undefined),
            })),
        } as any;

        const svc = new EmailService(mockDb, 'key');
        const provider = await svc.getProvider('tenant-1');
        expect(provider).toBeNull();
    });

    it('should return false when no provider for send', async () => {
        const { EmailService } = await import('../src/services/email');
        const mockDb = {
            select: vi.fn().mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        orderBy: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([]),
                        }),
                    }),
                }),
            }),
            insert: vi.fn(() => ({
                values: vi.fn().mockResolvedValue(undefined),
            })),
        } as any;

        const svc = new EmailService(mockDb, 'key');
        const result = await svc.send('tenant-1', {
            to: 'test@test.example',
            subject: 'Test',
            html: '<p>Hello</p>',
        });
        expect(result).toBe(false);
    });

    it('should return false for SMTP provider type (unsupported)', async () => {
        const { EmailService } = await import('../src/services/email');
        const mockDb = {
            select: vi.fn().mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        orderBy: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([{
                            id: 'p1', type: 'smtp', apiKeyEncrypted: null,
                            smtpHost: 'smtp.test.example', smtpPort: 587, smtpUser: 'user',
                            smtpPasswordEncrypted: null, fromEmail: 'no-reply@test.example', fromName: 'Test',
                        }]),
                        }),
                    }),
                }),
            }),
            insert: vi.fn(() => ({
                values: vi.fn().mockResolvedValue(undefined),
            })),
        } as any;

        const svc = new EmailService(mockDb, 'key');
        const result = await svc.send('tenant-1', {
            to: 'test@test.example', subject: 'Test', html: '<p>Hello</p>',
        });
        expect(result).toBe(false);
    });

    it('should return false for unknown provider type', async () => {
        const { EmailService } = await import('../src/services/email');
        const mockDb = {
            select: vi.fn().mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        orderBy: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([{
                            id: 'p1', type: 'unknown_provider', apiKeyEncrypted: null,
                            smtpHost: null, smtpPort: null, smtpUser: null,
                            smtpPasswordEncrypted: null, fromEmail: 'a@b.example', fromName: null,
                        }]),
                        }),
                    }),
                }),
            }),
            insert: vi.fn(() => ({
                values: vi.fn().mockResolvedValue(undefined),
            })),
        } as any;

        const svc = new EmailService(mockDb, 'key');
        const result = await svc.send('tenant-1', {
            to: 'test@test.example', subject: 'Test', html: '<p>Hello</p>',
        });
        expect(result).toBe(false);
    });

    it('should format sendMagicLink email correctly', async () => {
        const { EmailService } = await import('../src/services/email');
        // Spy on send to capture the options
        const sendSpy = vi.fn().mockResolvedValue(true);

        const mockDb = {
            select: vi.fn().mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([]),
                    }),
                }),
            }),
        } as any;
        const svc = new EmailService(mockDb, 'key');
        svc.send = sendSpy;

        await svc.sendMagicLink('t1', 'user@test.example', 'https://id.test/magic?token=abc', 'TestApp');

        expect(sendSpy).toHaveBeenCalledWith('t1', expect.objectContaining({
            to: 'user@test.example',
            subject: 'Sign in to TestApp',
        }));
        const opts = sendSpy.mock.calls[0][1];
        expect(opts.html).toContain('https://id.test/magic?token=abc');
        expect(opts.text).toContain('https://id.test/magic?token=abc');
    });

    it('should format sendVerificationEmail correctly', async () => {
        const { EmailService } = await import('../src/services/email');
        const sendSpy = vi.fn().mockResolvedValue(true);
        const mockDb = {
            select: vi.fn().mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([]),
                    }),
                }),
            }),
        } as any;
        const svc = new EmailService(mockDb, 'key');
        svc.send = sendSpy;

        await svc.sendVerificationEmail('t1', 'u@x.example', 'https://id.test/verify?t=abc', 'MyApp');

        expect(sendSpy).toHaveBeenCalledWith('t1', expect.objectContaining({
            to: 'u@x.example',
            subject: 'Verify your email for MyApp',
        }));
        const opts = sendSpy.mock.calls[0][1];
        expect(opts.html).toContain('https://id.test/verify?t=abc');
    });

    it('should format sendVerificationCode correctly', async () => {
        const { EmailService } = await import('../src/services/email');
        const sendSpy = vi.fn().mockResolvedValue(true);
        const mockDb = {
            select: vi.fn().mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([]),
                    }),
                }),
            }),
        } as any;
        const svc = new EmailService(mockDb, 'key');
        svc.send = sendSpy;

        await svc.sendVerificationCode('t1', 'u@x.example', '123456', 'MyApp');

        expect(sendSpy).toHaveBeenCalledWith('t1', expect.objectContaining({
            to: 'u@x.example',
            subject: 'Your verification code for MyApp',
        }));
        const opts = sendSpy.mock.calls[0][1];
        expect(opts.html).toContain('123456');
        expect(opts.text).toContain('123456');
    });

    it('should return false when resend provider has no apiKey', async () => {
        const { EmailService } = await import('../src/services/email');
        const mockDb = {
            select: vi.fn().mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        orderBy: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([{
                            id: 'p1', type: 'resend', apiKeyEncrypted: null,
                            smtpHost: null, smtpPort: null, smtpUser: null,
                            smtpPasswordEncrypted: null, fromEmail: 'a@b.example', fromName: null,
                        }]),
                        }),
                    }),
                }),
            }),
            insert: vi.fn(() => ({
                values: vi.fn().mockResolvedValue(undefined),
            })),
        } as any;

        const svc = new EmailService(mockDb, 'key');
        const result = await svc.send('tenant-1', {
            to: 'test@test.example', subject: 'Test', html: '<p>Hello</p>',
        });
        expect(result).toBe(false);
    });
});

// ================================================================
// email-template.ts — EmailTemplateService
// ================================================================
describe('EmailTemplateService', () => {
    it('should expose the built-in template keys', async () => {
        const { EMAIL_TEMPLATE_KEYS, EmailTemplateService } = await import('../src/services/email-template');
        expect(typeof EmailTemplateService).toBe('function');
        expect(EMAIL_TEMPLATE_KEYS).toEqual(expect.arrayContaining([
            'auth.magic_link',
            'auth.password_reset',
            'auth.email_verification_link',
            'auth.email_verification_code',
            'workspace.invitation',
            'admin.test_email',
        ]));
    });
});

// ================================================================
// user.ts — UserService deep tests
// ================================================================
describe('UserService Deep', () => {
    it('should findById and return null for missing user', async () => {
        const { UserService } = await import('../src/services/user');
        const mockDb = {
            select: vi.fn().mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([]),
                    }),
                }),
            }),
        } as any;

        const svc = new UserService(mockDb);
        expect(await svc.findById('nonexistent')).toBeNull();
    });

    it('should findById and map emailVerified correctly', async () => {
        const { UserService } = await import('../src/services/user');
        const mockDb = {
            select: vi.fn().mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([{
                            id: 'u1', tenantId: 'default', email: 'a@b.example',
                            emailVerified: 1, displayName: 'User', avatarUrl: null,
                            username: 'user1', uid: 'uid-1', role: 'admin',
                            tier: 'pro', createdAt: 1000, updatedAt: 2000,
                        }]),
                    }),
                }),
            }),
        } as any;

        const svc = new UserService(mockDb);
        const user = await svc.findById('u1');
        expect(user).not.toBeNull();
        expect(user!.emailVerified).toBe(true);
        expect(user!.role).toBe('admin');
        expect(user!.tier).toBe('pro');
    });

    it('should findByEmail return null for missing email', async () => {
        const { UserService } = await import('../src/services/user');
        const mockDb = {
            select: vi.fn().mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([]),
                    }),
                }),
            }),
        } as any;

        const svc = new UserService(mockDb);
        expect(await svc.findByEmail('default', 'x@x.example')).toBeNull();
    });

    it('should findByEmail and map defaults for missing role/tier', async () => {
        const { UserService } = await import('../src/services/user');
        const mockDb = {
            select: vi.fn().mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([{
                            id: 'u2', tenantId: 'default', email: 'test@b.example',
                            emailVerified: 0, displayName: null, avatarUrl: null,
                            username: null, uid: null, role: null, tier: null,
                            createdAt: 1000, updatedAt: 2000,
                        }]),
                    }),
                }),
            }),
        } as any;

        const svc = new UserService(mockDb);
        const user = await svc.findByEmail('default', 'test@b.example');
        expect(user).not.toBeNull();
        expect(user!.emailVerified).toBe(false);
        expect(user!.role).toBe('user');  // default
        expect(user!.tier).toBe('free');  // default
    });

    it('should getIdentities return results', async () => {
        const { UserService } = await import('../src/services/user');
        const mockDb = {
            select: vi.fn().mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockResolvedValue([
                        { id: 'id1', providerId: 'github', providerUserId: '12345' },
                    ]),
                }),
            }),
        } as any;

        const svc = new UserService(mockDb);
        const ids = await svc.getIdentities('u1');
        expect(ids).toHaveLength(1);
        expect(ids[0].providerId).toBe('github');
    });

    it('should isSuperAdmin return true for super_admin', async () => {
        const { UserService } = await import('../src/services/user');
        const mockDb = {
            select: vi.fn().mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([{ role: 'super_admin' }]),
                    }),
                }),
            }),
        } as any;

        const svc = new UserService(mockDb);
        expect(await svc.isSuperAdmin('u1')).toBe(true);
    });

    it('should isSuperAdmin return false for regular user', async () => {
        const { UserService } = await import('../src/services/user');
        const mockDb = {
            select: vi.fn().mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([{ role: 'user' }]),
                    }),
                }),
            }),
        } as any;

        const svc = new UserService(mockDb);
        expect(await svc.isSuperAdmin('u1')).toBe(false);
    });

    it('should isSuperAdmin return false for nonexistent user', async () => {
        const { UserService } = await import('../src/services/user');
        const mockDb = {
            select: vi.fn().mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([]),
                    }),
                }),
            }),
        } as any;

        const svc = new UserService(mockDb);
        expect(await svc.isSuperAdmin('nonexistent')).toBe(false);
    });

    it('should setSuperAdmin update role', async () => {
        const { UserService } = await import('../src/services/user');
        const whereFn = vi.fn().mockResolvedValue(undefined);
        const setFn = vi.fn().mockReturnValue({ where: whereFn });
        const mockDb = {
            update: vi.fn().mockReturnValue({ set: setFn }),
        } as any;

        const svc = new UserService(mockDb);
        await svc.setSuperAdmin('u1');

        expect(mockDb.update).toHaveBeenCalled();
        expect(setFn).toHaveBeenCalledWith(expect.objectContaining({
            role: 'super_admin',
        }));
    });
});
