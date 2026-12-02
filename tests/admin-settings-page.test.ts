import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

const createDbMock = vi.fn();
const eqMock = vi.fn((left: unknown, right: unknown) => ({ left, right }));
const andMock = vi.fn((...parts: unknown[]) => ({ parts }));
const descMock = vi.fn((value: unknown) => ({ desc: value }));
const auditLogMock = vi.fn();
const generateIdMock = vi.fn(() => 'email_provider_1');
const encryptMock = vi.fn(async (value: string) => `encrypted:${value}`);
const getTenantMock = vi.fn();
const getCookieMock = vi.fn();
const validateSessionMock = vi.fn();
const emailSendMock = vi.fn();
const emailSendTestEmailMock = vi.fn();

vi.mock('../src/db/client', () => ({
  createDb: createDbMock,
}));

vi.mock('drizzle-orm', () => ({
  eq: eqMock,
  and: andMock,
  desc: descMock,
}));

vi.mock('../src/middleware/domain', () => ({
  getTenant: getTenantMock,
}));

vi.mock('../src/services/audit', () => ({
  AuditService: vi.fn(function MockAuditService() {
    return {
      log: auditLogMock,
    };
  }),
}));

vi.mock('../src/services/crypto', () => ({
  generateId: generateIdMock,
  encrypt: encryptMock,
}));

vi.mock('hono/cookie', () => ({
  getCookie: getCookieMock,
}));

vi.mock('../src/services/session', () => ({
  SessionService: class {
    constructor() {}

    validateSession(...args: unknown[]) {
      return validateSessionMock(...args);
    }
  },
}));

vi.mock('../src/services/email', () => ({
  EmailService: class {
    constructor() {}

    send(...args: unknown[]) {
      return emailSendMock(...args);
    }

    sendTestEmail(...args: unknown[]) {
      return emailSendTestEmailMock(...args);
    }
  },
}));

vi.mock('../src/routes/admin/shared', async () => {
  const actual = await vi.importActual<typeof import('../src/routes/admin/shared')>('../src/routes/admin/shared');

  return {
    ...actual,
    adminStyles: '',
    themeScript: '',
    sidebar: () => '<nav data-testid="sidebar"></nav>',
    footer: '<footer data-testid="footer"></footer>',
    scripts: '<script data-testid="scripts"></script>',
  };
});

type SelectChain = {
  from: ReturnType<typeof vi.fn>;
  where: ReturnType<typeof vi.fn>;
  orderBy: ReturnType<typeof vi.fn>;
  limit: ReturnType<typeof vi.fn>;
  then: Promise<unknown[]>['then'];
  catch: Promise<unknown[]>['catch'];
  finally: Promise<unknown[]>['finally'];
};

function makeSelectChain(rows: unknown[]): SelectChain {
  const resolved = Promise.resolve(rows);
  const chain: any = {};
  chain.from = vi.fn(() => chain);
  chain.where = vi.fn(() => chain);
  chain.orderBy = vi.fn(() => chain);
  chain.limit = vi.fn(async () => rows);
  chain.then = resolved.then.bind(resolved);
  chain.catch = resolved.catch.bind(resolved);
  chain.finally = resolved.finally.bind(resolved);
  return chain;
}

function makeDb(selectResults: unknown[][] = []) {
  const selectChains = selectResults.map((rows) => makeSelectChain(rows));
  const updateWhereMock = vi.fn(async () => undefined);
  const updateSetValuesMock = vi.fn();
  const insertValuesMock = vi.fn(async () => undefined);

  const db = {
    select: vi.fn(() => selectChains.shift() ?? makeSelectChain([])),
    update: vi.fn(() => ({
      set: vi.fn((values: unknown) => {
        updateSetValuesMock(values);
        return ({
        where: updateWhereMock,
        });
      }),
    })),
    insert: vi.fn(() => ({
      values: insertValuesMock,
    })),
  };

  createDbMock.mockReturnValue(db as never);

  return {
    db,
    updateWhereMock,
    updateSetValuesMock,
    insertValuesMock,
  };
}

async function requestSettings(
  path: string,
  init?: RequestInit,
  options?: {
    currentUser?: { id: string; role: string };
    selectResults?: unknown[][];
    cookieValue?: string | undefined;
    sessionValue?: unknown;
    emailSendValue?: boolean;
    emailBinding?: unknown;
  },
) {
  const { settingsRouter } = await import('../src/routes/admin/settings');
  const { db, updateWhereMock, updateSetValuesMock, insertValuesMock } = makeDb(options?.selectResults ?? [[]]);
  const app = new Hono<{ Bindings: any }>();

  getTenantMock.mockReturnValue({
    id: 'tenant_1',
    name: 'Acme Corp',
    slug: 'acme',
  });
  if (options && 'cookieValue' in options) {
    getCookieMock.mockReturnValue(options.cookieValue);
  } else {
    getCookieMock.mockReturnValue('session_1');
  }

  if (options && 'sessionValue' in options) {
    validateSessionMock.mockResolvedValue(options.sessionValue);
  } else {
    validateSessionMock.mockResolvedValue({
      userId: 'user_1',
    });
  }
  emailSendMock.mockResolvedValue(options?.emailSendValue ?? true);
  emailSendTestEmailMock.mockResolvedValue(options?.emailSendValue ?? true);

  app.use('*', async (c, next) => {
    c.set('currentUser' as never, options?.currentUser ?? { id: 'root', role: 'super_admin' });
    c.set('currentWorkspace' as never, null);
    c.set('adminWorkspaces' as never, []);
    await next();
  });

  app.route('/admin/settings', settingsRouter);

  const res = await app.request(path, init, {
    DB: {},
    SESSIONS: {},
    JWT_SECRET: 'jwt-secret',
    BASE_URL: 'https://example.test',
    ENCRYPTION_KEY: 'enc-key',
    EMAIL: options?.emailBinding,
  } as any);

  return {
    res,
    db,
    updateWhereMock,
    updateSetValuesMock,
    insertValuesMock,
  };
}

describe('admin settings page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    emailSendMock.mockReset();
    emailSendTestEmailMock.mockReset();
  });

  it('denies non-super-admin GET requests with a 403 page', async () => {
    const { res } = await requestSettings('/admin/settings', undefined, {
      currentUser: { id: 'user_1', role: 'admin' },
    });

    expect(res.status).toBe(403);
    const html = await res.text();
    expect(html).toContain('Access Denied');
    expect(html).toContain('Super Admin privileges required for global settings.');
  });

  it('renders the configured provider state and saved banners', async () => {
    const { res } = await requestSettings('/admin/settings?message=saved', undefined, {
      selectResults: [[{
        id: 'email_1',
        tenantId: 'tenant_1',
        type: 'resend',
        name: 'Resend',
        apiKeyEncrypted: 'encrypted-key',
        smtpHost: null,
        smtpPort: null,
        smtpUser: null,
        smtpPasswordEncrypted: null,
        fromEmail: 'noreply@example.com',
        fromName: 'Acme',
        enabled: 1,
        createdAt: 1700000000,
        updatedAt: 1700000000,
      }]],
    });

    const html = await res.text();
    expect(html).toContain('✓ Settings saved successfully');
    expect(html).toContain('✓ Resend configured');
    expect(html).toContain('value="resend" selected');
    expect(html).toContain('noreply@example.com');
  });

  it('renders Cloudflare Email Sending as a selectable provider', async () => {
    const { res } = await requestSettings('/admin/settings', undefined, {
      selectResults: [[{
        id: 'email_1',
        tenantId: 'tenant_1',
        type: 'cloudflare',
        name: 'Cloudflare',
        apiKeyEncrypted: null,
        smtpHost: null,
        smtpPort: null,
        smtpUser: null,
        smtpPasswordEncrypted: null,
        fromEmail: 'auth@platform.example',
        fromName: 'Acme',
        enabled: 1,
        createdAt: 1700000000,
        updatedAt: 1700000000,
      }]],
    });

    const html = await res.text();
    expect(html).toContain('Cloudflare Email Sending');
    expect(html).toContain('value="cloudflare" selected');
    expect(html).toContain('name="cloudflareFromEmail"');
    expect(html).toContain('auth@platform.example');
    expect(html).toContain('noreply@platform.example');
    expect(html).toContain('support@platform.example');
    expect(html).toContain('/api/mail/*');
    expect(html).toContain('Platform Mail Service');
  });

  it('renders an error banner when provider validation fails', async () => {
    const { res } = await requestSettings('/admin/settings?message=error');

    const html = await res.text();
    expect(html).toContain('Please fill in all required fields.');
  });

  it('renders a Cloudflare binding warning banner when that provider is unavailable', async () => {
    const { res } = await requestSettings('/admin/settings?message=cloudflare_unavailable');

    const html = await res.text();
    expect(html).toContain('Cloudflare Email Sending binding is not configured');
  });

  it('updates general settings, logs audit, and redirects to message=saved', async () => {
    const { res, updateWhereMock } = await requestSettings('/admin/settings', {
      method: 'POST',
      body: new URLSearchParams({ siteName: 'New Name' }),
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'User-Agent': 'TestBrowser/1.0' },
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/settings?message=saved');
    expect(updateWhereMock).toHaveBeenCalled();
    expect(auditLogMock).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'root',
      action: 'settings_updated',
      userAgent: 'TestBrowser/1.0',
      metadata: { tenantId: 'tenant_1', siteName: 'New Name' },
    }));
  });

  it('rejects email provider updates with missing required fields', async () => {
    const { res, db } = await requestSettings('/admin/settings/email', {
      method: 'POST',
      body: new URLSearchParams({ fromEmail: 'noreply@example.com' }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/settings?message=error');
    expect(db.update).not.toHaveBeenCalled();
    expect(db.insert).not.toHaveBeenCalled();
  });

  it('updates an existing email provider and redirects to email_saved', async () => {
    const { res, db } = await requestSettings('/admin/settings/email', {
      method: 'POST',
      body: new URLSearchParams({
        type: 'sendgrid',
        apiKey: 'new-api-key',
        fromEmail: 'billing@example.com',
        fromName: 'Billing',
      }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    }, {
      selectResults: [[{
        id: 'email_existing',
        tenantId: 'tenant_1',
        type: 'resend',
        name: 'Resend',
        apiKeyEncrypted: 'old-encrypted',
        smtpHost: null,
        smtpPort: null,
        smtpUser: null,
        smtpPasswordEncrypted: null,
        fromEmail: 'old@example.com',
        fromName: 'Old',
        enabled: 1,
        createdAt: 1700000000,
        updatedAt: 1700000000,
      }]],
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/settings?message=email_saved');
    expect(encryptMock).toHaveBeenCalledWith('new-api-key', 'enc-key');
    expect(db.update).toHaveBeenCalled();
    expect(db.insert).not.toHaveBeenCalled();
    expect(auditLogMock).toHaveBeenCalledWith(expect.objectContaining({
      action: 'email_provider_saved',
      metadata: { tenantId: 'tenant_1', type: 'sendgrid' },
    }));
  });

  it('creates a new email provider when none exists', async () => {
    const { res, db } = await requestSettings('/admin/settings/email', {
      method: 'POST',
      body: new URLSearchParams({
        type: 'resend',
        apiKey: 'fresh-api-key',
        fromEmail: 'noreply@example.com',
      }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    }, {
      selectResults: [[]],
      emailBinding: { send: vi.fn() },
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/settings?message=email_saved');
    expect(db.insert).toHaveBeenCalled();
    expect(generateIdMock).toHaveBeenCalled();
  });

  it('saves a Cloudflare email provider without requiring an API key', async () => {
    const { res, db, updateSetValuesMock } = await requestSettings('/admin/settings/email', {
      method: 'POST',
      body: new URLSearchParams({
        type: 'cloudflare',
        cloudflareFromEmail: 'noreply@platform.example',
        fromName: 'Acme',
      }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    }, {
      selectResults: [[]],
      emailBinding: { send: vi.fn() },
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/settings?message=email_saved');
    expect(encryptMock).not.toHaveBeenCalled();
    expect(db.insert).toHaveBeenCalled();
    expect(auditLogMock).toHaveBeenCalledWith(expect.objectContaining({
      action: 'email_provider_saved',
      metadata: { tenantId: 'tenant_1', type: 'cloudflare' },
    }));
  });

  it('clears a stored API key when switching an existing provider to cloudflare', async () => {
    const { res, db, updateSetValuesMock } = await requestSettings('/admin/settings/email', {
      method: 'POST',
      body: new URLSearchParams({
        type: 'cloudflare',
        cloudflareFromEmail: 'noreply@platform.example',
      }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    }, {
      selectResults: [[{
        id: 'email_existing',
        tenantId: 'tenant_1',
        type: 'resend',
        name: 'Resend',
        apiKeyEncrypted: 'old-encrypted',
        smtpHost: null,
        smtpPort: null,
        smtpUser: null,
        smtpPasswordEncrypted: null,
        fromEmail: 'old@example.com',
        fromName: 'Old',
        enabled: 1,
        createdAt: 1700000000,
        updatedAt: 1700000000,
      }]],
      emailBinding: { send: vi.fn() },
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/settings?message=email_saved');
    expect(db.update).toHaveBeenCalled();
    expect(encryptMock).not.toHaveBeenCalled();
    expect(updateSetValuesMock).toHaveBeenCalledWith(expect.objectContaining({
      apiKeyEncrypted: null,
    }));
  });

  it('disables duplicate tenant providers before re-enabling the selected provider', async () => {
    const { res, db } = await requestSettings('/admin/settings/email', {
      method: 'POST',
      body: new URLSearchParams({
        type: 'cloudflare',
        cloudflareFromEmail: 'noreply@platform.example',
      }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    }, {
      selectResults: [[
        {
          id: 'email_old',
          tenantId: 'tenant_1',
          type: 'resend',
          name: 'Resend',
          apiKeyEncrypted: 'encrypted-1',
          fromEmail: 'old@example.com',
          fromName: 'Old',
          enabled: 1,
          createdAt: 1700000000,
          updatedAt: 1700000000,
        },
        {
          id: 'email_new',
          tenantId: 'tenant_1',
          type: 'sendgrid',
          name: 'SendGrid',
          apiKeyEncrypted: 'encrypted-2',
          fromEmail: 'new@example.com',
          fromName: 'New',
          enabled: 1,
          createdAt: 1700000100,
          updatedAt: 1700000100,
        },
      ]],
      emailBinding: { send: vi.fn() },
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/settings?message=email_saved');
    expect(db.update).toHaveBeenCalledTimes(2);
  });

  it('rejects cloudflare provider saves when the EMAIL binding is unavailable', async () => {
    const { res, db } = await requestSettings('/admin/settings/email', {
      method: 'POST',
      body: new URLSearchParams({
        type: 'cloudflare',
        cloudflareFromEmail: 'noreply@platform.example',
      }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    }, {
      selectResults: [[]],
      emailBinding: undefined,
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/settings?message=cloudflare_unavailable');
    expect(db.insert).not.toHaveBeenCalled();
    expect(db.update).not.toHaveBeenCalled();
  });

  it('rejects cloudflare provider saves when the sender is outside the approved list', async () => {
    const { res, db } = await requestSettings('/admin/settings/email', {
      method: 'POST',
      body: new URLSearchParams({
        type: 'cloudflare',
        cloudflareFromEmail: 'dev@external.example',
      }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    }, {
      selectResults: [[]],
      emailBinding: { send: vi.fn() },
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/settings?message=cloudflare_sender_invalid');
    expect(db.insert).not.toHaveBeenCalled();
    expect(db.update).not.toHaveBeenCalled();
  });

  it('disables an existing email provider and redirects to email_disabled', async () => {
    const { res, db } = await requestSettings('/admin/settings/email/disable', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    }, {
      selectResults: [[]],
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/settings?message=email_disabled');
    expect(db.update).toHaveBeenCalled();
    expect(auditLogMock).toHaveBeenCalledWith(expect.objectContaining({
      action: 'email_provider_disabled',
      metadata: { tenantId: 'tenant_1' },
    }));
  });

  it('redirects test_failed when the session cookie is missing', async () => {
    const { res } = await requestSettings('/admin/settings/email/test', {
      method: 'POST',
    }, {
      cookieValue: undefined,
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/settings?message=test_failed');
    expect(validateSessionMock).not.toHaveBeenCalled();
    expect(emailSendMock).not.toHaveBeenCalled();
  });

  it('redirects test_failed when the session cannot be validated', async () => {
    const { res } = await requestSettings('/admin/settings/email/test', {
      method: 'POST',
    }, {
      sessionValue: null,
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/settings?message=test_failed');
    expect(validateSessionMock).toHaveBeenCalledWith('session_1');
    expect(emailSendMock).not.toHaveBeenCalled();
  });

  it('redirects test_failed when the session user cannot be found', async () => {
    const { res } = await requestSettings('/admin/settings/email/test', {
      method: 'POST',
    }, {
      sessionValue: { userId: 'user_missing' },
      selectResults: [[]],
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/settings?message=test_failed');
    expect(emailSendMock).not.toHaveBeenCalled();
  });

  it('redirects test_sent when the test email is delivered', async () => {
    const { res, db } = await requestSettings('/admin/settings/email/test', {
      method: 'POST',
    }, {
      sessionValue: { userId: 'user_1' },
      selectResults: [[{ id: 'user_1', email: 'owner@example.com' }]],
      emailSendValue: true,
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/settings?message=test_sent');
    expect(emailSendTestEmailMock).toHaveBeenCalledWith('tenant_1', 'owner@example.com', 'Acme Corp');
    expect(db.select).toHaveBeenCalled();
  });

  it('redirects test_failed when the test email cannot be delivered', async () => {
    const { res } = await requestSettings('/admin/settings/email/test', {
      method: 'POST',
    }, {
      sessionValue: { userId: 'user_1' },
      selectResults: [[{ id: 'user_1', email: 'owner@example.com' }]],
      emailSendValue: false,
    });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/settings?message=test_failed');
    expect(emailSendTestEmailMock).toHaveBeenCalled();
  });
});
