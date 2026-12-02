import { beforeEach, describe, expect, it, vi } from 'vitest';

const eqMock = vi.hoisted(() => vi.fn((left: unknown, right: unknown) => ({ left, right })));
const andMock = vi.hoisted(() => vi.fn((...parts: unknown[]) => ({ parts })));

vi.mock('drizzle-orm', () => ({
    eq: eqMock,
    and: andMock,
}));

type SelectChain = {
    from: ReturnType<typeof vi.fn>;
    where: ReturnType<typeof vi.fn>;
    orderBy: ReturnType<typeof vi.fn>;
    limit: ReturnType<typeof vi.fn>;
    then: Promise<unknown[]>['then'];
    catch: Promise<unknown[]>['catch'];
    finally: Promise<unknown[]>['finally'];
};

function makeSelectChain(rows: unknown[]) {
    const resolved = Promise.resolve(rows);
    const chain: SelectChain & Record<string, unknown> = {
        from: vi.fn(() => chain),
        where: vi.fn(() => chain),
        orderBy: vi.fn(() => chain),
        limit: vi.fn(async () => rows),
        then: resolved.then.bind(resolved),
        catch: resolved.catch.bind(resolved),
        finally: resolved.finally.bind(resolved),
    };

    return chain;
}

function createMockDb(selectRows: unknown[][] = [[]]) {
    const insertValuesMock = vi.fn().mockResolvedValue(undefined);
    const deleteWhereMock = vi.fn().mockResolvedValue(undefined);

    const db = {
        select: vi.fn(() => makeSelectChain(selectRows.shift() ?? [])),
        insert: vi.fn(() => ({
            values: insertValuesMock,
        })),
        delete: vi.fn(() => ({
            where: deleteWhereMock,
        })),
    } as any;

    return { db, insertValuesMock, deleteWhereMock };
}

describe('EmailTemplateService', () => {
    const now = 1_700_000_000;
    const nowSpy = vi.spyOn(Date, 'now');

    beforeEach(() => {
        vi.clearAllMocks();
        nowSpy.mockReturnValue(now * 1000);
    });

    it('exposes the built-in template keys', async () => {
        const { EMAIL_TEMPLATE_KEYS, EmailTemplateService } = await import('../src/services/email-template');

        expect(typeof EmailTemplateService).toBe('function');
        expect(EMAIL_TEMPLATE_KEYS).toEqual(
            expect.arrayContaining([
                'auth.magic_link',
                'auth.password_reset',
                'auth.email_verification_link',
                'auth.email_verification_code',
                'workspace.invitation',
                'admin.test_email',
            ]),
        );
    });

    it('renders a built-in template with deterministic interpolation', async () => {
        const { EmailTemplateService } = await import('../src/services/email-template');
        const { db } = createMockDb([[]]);
        const service = new EmailTemplateService(db);

        const rendered = await service.renderTemplate('tenant-1', 'auth.magic_link', {
            tenantName: 'Acme',
            magicLinkUrl: 'https://example.com/magic',
        });

        expect(rendered.key).toBe('auth.magic_link');
        expect(rendered.subject).toBe('Sign in to Acme');
        expect(rendered.html).toContain('https://example.com/magic');
        expect(rendered.text).toContain('Acme');
        expect(rendered.html).not.toContain('{{');
        expect(rendered.text).not.toContain('{{');
    });

    it('loads a tenant override from D1 and falls back to built-in fields when absent', async () => {
        const { EmailTemplateService } = await import('../src/services/email-template');
        const { db } = createMockDb([[
            {
                id: 'tmpl-1',
                tenantId: 'tenant-1',
                key: 'auth.magic_link',
                name: 'Magic link override',
                description: null,
                subjectTemplate: 'Custom sign in for {{tenantName}}',
                htmlTemplate: null,
                textTemplate: null,
                variablesJson: '["tenantName","magicLinkUrl"]',
                enabled: 1,
                createdAt: now,
                updatedAt: now,
            },
        ]]);
        const service = new EmailTemplateService(db);

        const template = await service.resolveTemplate('tenant-1', 'auth.magic_link');

        expect(template).toMatchObject({
            key: 'auth.magic_link',
            name: 'Magic link override',
            subjectTemplate: 'Custom sign in for {{tenantName}}',
            htmlTemplate: expect.stringContaining('{{magicLinkUrl}}'),
            textTemplate: expect.stringContaining('{{magicLinkUrl}}'),
        });
        expect(template.variables).toEqual(['tenantName', 'magicLinkUrl']);
    });

    it('renders preview output from an explicit template draft', async () => {
        const { EmailTemplateService } = await import('../src/services/email-template');
        const { db } = createMockDb([[]]);
        const service = new EmailTemplateService(db);

        const preview = service.previewTemplate(
            {
                key: 'workspace.invitation',
                name: 'Workspace invitation',
                description: 'Invite a collaborator',
                subjectTemplate: 'Join {{workspaceName}} at {{tenantName}}',
                htmlTemplate: '<p>Join {{workspaceName}} at {{tenantName}}</p>',
                textTemplate: 'Join {{workspaceName}} at {{tenantName}}',
                variables: ['workspaceName', 'tenantName'],
                enabled: true,
            },
            {
                workspaceName: 'Docs',
                tenantName: 'Acme',
            },
        );

        expect(preview.subject).toBe('Join Docs at Acme');
        expect(preview.html).toContain('Join Docs at Acme');
        expect(preview.text).toBe('Join Docs at Acme');
    });

    it('saves and resets a tenant override', async () => {
        const { EmailTemplateService } = await import('../src/services/email-template');
        const { db, insertValuesMock, deleteWhereMock } = createMockDb([[
            {
                id: 'tmpl-override',
                tenantId: 'tenant-1',
                key: 'workspace.invitation',
                name: 'Workspace invite',
                description: 'Tenant custom invite',
                subjectTemplate: 'Invite to {{workspaceName}}',
                htmlTemplate: '<p>Invite to {{workspaceName}}</p>',
                textTemplate: 'Invite to {{workspaceName}}',
                variablesJson: '["workspaceName"]',
                enabled: 1,
                createdAt: now,
                updatedAt: now,
            },
            {
                id: 'tmpl-default',
                tenantId: 'tenant-1',
                key: 'workspace.invitation',
                name: 'Workspace invitation',
                description: 'Default invite',
                subjectTemplate: 'You are invited to {{workspaceName}}',
                htmlTemplate: '<p>You are invited to {{workspaceName}}</p>',
                textTemplate: 'You are invited to {{workspaceName}}',
                variablesJson: '["workspaceName"]',
                enabled: 1,
                createdAt: now,
                updatedAt: now,
            },
        ]]);
        const service = new EmailTemplateService(db);

        await service.saveTemplateOverride('tenant-1', {
            key: 'workspace.invitation',
            name: 'Workspace invite',
            description: 'Tenant custom invite',
            subjectTemplate: 'Invite to {{workspaceName}}',
            htmlTemplate: '<p>Invite to {{workspaceName}}</p>',
            textTemplate: 'Invite to {{workspaceName}}',
            variables: ['workspaceName'],
            enabled: true,
        });

        const override = await service.resolveTemplate('tenant-1', 'workspace.invitation');
        expect(override?.subjectTemplate).toBe('Invite to {{workspaceName}}');

        expect(insertValuesMock).toHaveBeenCalledWith(
            expect.objectContaining({
                tenantId: 'tenant-1',
                key: 'workspace.invitation',
                name: 'Workspace invite',
                description: 'Tenant custom invite',
                subjectTemplate: 'Invite to {{workspaceName}}',
                htmlTemplate: '<p>Invite to {{workspaceName}}</p>',
                textTemplate: 'Invite to {{workspaceName}}',
                variablesJson: '["workspaceName"]',
                enabled: 1,
                createdAt: now,
                updatedAt: now,
            }),
        );

        await service.resetTemplateOverride('tenant-1', 'workspace.invitation');

        expect(deleteWhereMock).toHaveBeenCalled();

        const resolved = await service.resolveTemplate('tenant-1', 'workspace.invitation');
        expect(resolved.subjectTemplate).toBe('You are invited to {{workspaceName}}');
    });
});
