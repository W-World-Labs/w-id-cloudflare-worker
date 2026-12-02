import { beforeEach, describe, expect, it, vi } from 'vitest';

const drizzleMocks = vi.hoisted(() => ({
  eqMock: vi.fn((left: unknown, right: unknown) => ({ op: 'eq', left, right })),
  andMock: vi.fn((...parts: unknown[]) => ({ op: 'and', parts })),
  ltMock: vi.fn((left: unknown, right: unknown) => ({ op: 'lt', left, right })),
}));

const mocks = vi.hoisted(() => {
  const createDbMock = vi.fn();
  const generateIdMock = vi.fn();
  const sessionValidateSessionMock = vi.fn();
  const workspaceService = {
    hasRole: vi.fn(),
    getMembers: vi.fn(),
    addMember: vi.fn(),
  };
  const auditLogMock = vi.fn();
  const userService = {
    isSuperAdmin: vi.fn(),
  };

  return {
    createDbMock,
    generateIdMock,
    sessionValidateSessionMock,
    workspaceService,
    auditLogMock,
    userService,
  };
});

vi.mock('../src/db/client', () => ({
  createDb: mocks.createDbMock,
}));

vi.mock('../src/services/crypto', () => ({
  generateId: mocks.generateIdMock,
}));

vi.mock('../src/services/session', () => ({
  SessionService: class {
    validateSession = mocks.sessionValidateSessionMock;
  },
}));

vi.mock('../src/services/workspace', () => ({
  WorkspaceService: class {
    hasRole = mocks.workspaceService.hasRole;
    getMembers = mocks.workspaceService.getMembers;
    addMember = mocks.workspaceService.addMember;
  },
}));

vi.mock('../src/services/audit', () => ({
  AuditService: class {
    log = mocks.auditLogMock;
  },
}));

vi.mock('../src/services/user', () => ({
  UserService: class {
    isSuperAdmin = mocks.userService.isSuperAdmin;
  },
}));

vi.mock('drizzle-orm', () => ({
  eq: drizzleMocks.eqMock,
  and: drizzleMocks.andMock,
  lt: drizzleMocks.ltMock,
}));

function makeSelectChain(results: any[]) {
  const chain: any = {};
  chain.from = vi.fn(() => chain);
  chain.where = vi.fn(() => chain);
  chain.innerJoin = vi.fn(() => chain);
  chain.orderBy = vi.fn(() => chain);
  chain.limit = vi.fn(async () => results.shift() ?? []);
  chain.groupBy = vi.fn(() => chain);
  chain.then = (resolve: (value: any) => void, reject: (reason: any) => void) => {
    Promise.resolve(results.shift() ?? []).then(resolve, reject);
  };
  return chain;
}

function makeDeleteChain(results: any[]) {
  const chain: any = {};
  chain.where = vi.fn(() => chain);
  chain.returning = vi.fn(async () => results.shift() ?? []);
  chain.then = (resolve: (value: any) => void, reject: (reason: any) => void) => {
    Promise.resolve(undefined).then(resolve, reject);
  };
  return chain;
}

function makeDb(options: { selectResults?: any[]; deleteResults?: any[] } = {}) {
  const selectResults = [...(options.selectResults ?? [])];
  const deleteResults = [...(options.deleteResults ?? [])];

  return {
    select: vi.fn(() => makeSelectChain(selectResults)),
    insert: vi.fn(() => ({
      values: vi.fn().mockResolvedValue(undefined),
    })),
    update: vi.fn(() => ({
      set: vi.fn(() => ({
        where: vi.fn().mockResolvedValue(undefined),
      })),
    })),
    delete: vi.fn(() => makeDeleteChain(deleteResults)),
  } as any;
}

async function makeApp() {
  const { Hono } = await import('hono');
  const { workspace } = await import('../src/routes/workspace');
  const app = new Hono();
  app.route('/api/workspaces', workspace);
  return app;
}

const env = {
  DB: {},
  SESSIONS: {},
  JWT_SECRET: 'test-jwt-secret',
  ENCRYPTION_KEY: 'test-encryption-key',
  BASE_URL: 'https://example.com',
  STORAGE: {},
  GITHUB_CLIENT_ID: '',
  GITHUB_CLIENT_SECRET: '',
  GOOGLE_CLIENT_ID: '',
  GOOGLE_CLIENT_SECRET: '',
  MICROSOFT_CLIENT_ID: '',
  MICROSOFT_CLIENT_SECRET: '',
  ORCID_CLIENT_ID: '',
  ORCID_CLIENT_SECRET: '',
  SUPER_ADMIN_GITHUB: '',
} as any;

describe('workspace route edge coverage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.generateIdMock.mockImplementation(() => 'generated-id');
    mocks.sessionValidateSessionMock.mockReset();
    mocks.workspaceService.hasRole.mockReset();
    mocks.workspaceService.getMembers.mockReset();
    mocks.workspaceService.addMember.mockReset();
    mocks.auditLogMock.mockReset();
    mocks.userService.isSuperAdmin.mockReset();
    drizzleMocks.eqMock.mockClear();
    drizzleMocks.andMock.mockClear();
    drizzleMocks.ltMock.mockClear();
  });

  it('rejects invitation acceptance when the token is already accepted', async () => {
    const now = Math.floor(Date.now() / 1000);
    const db = makeDb({
      selectResults: [[
        {
          id: 'invite_1',
          workspaceId: 'ws_1',
          email: 'member@example.com',
          role: 'member',
          invitedBy: 'admin_1',
          acceptedAt: now - 10,
          expiresAt: now + 1000,
          createdAt: now - 100,
        },
      ]],
    });
    mocks.createDbMock.mockReturnValue(db);

    const app = await makeApp();
    const res = await app.request('/api/workspaces/invitations/accept', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: 'token_1' }),
    }, env);

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'Invitation already accepted' });
  });

  it('rejects invitation acceptance when the token is expired', async () => {
    const now = Math.floor(Date.now() / 1000);
    const db = makeDb({
      selectResults: [[
        {
          id: 'invite_2',
          workspaceId: 'ws_2',
          email: 'member@example.com',
          role: 'admin',
          invitedBy: 'admin_2',
          acceptedAt: null,
          expiresAt: now - 1,
          createdAt: now - 100,
        },
      ]],
    });
    mocks.createDbMock.mockReturnValue(db);

    const app = await makeApp();
    const res = await app.request('/api/workspaces/invitations/accept', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: 'token_2' }),
    }, env);

    expect(res.status).toBe(410);
    expect(await res.json()).toEqual({ error: 'Invitation expired' });
  });

  it('returns user not found when the invitation matches a missing account', async () => {
    const now = Math.floor(Date.now() / 1000);
    const db = makeDb({
      selectResults: [
        [
          {
            id: 'invite_3',
            workspaceId: 'ws_3',
            email: 'member@example.com',
            role: 'member',
            invitedBy: 'admin_3',
            acceptedAt: null,
            expiresAt: now + 1000,
            createdAt: now - 100,
          },
        ],
        [],
      ],
    });
    mocks.createDbMock.mockReturnValue(db);
    mocks.sessionValidateSessionMock.mockResolvedValue({ userId: 'missing_user' });

    const app = await makeApp();
    const res = await app.request('/api/workspaces/invitations/accept', {
      method: 'POST',
      headers: {
        cookie: 'session_id=valid-session',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ token: 'token_3' }),
    }, env);

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'User not found' });
    expect(mocks.workspaceService.addMember).not.toHaveBeenCalled();
  });

  it('returns cleanup counts for each expired artifact type', async () => {
    const db = makeDb({
      deleteResults: [
        [{ id: 'code_1' }, { id: 'code_2' }],
        [{ id: 'refresh_1' }],
        [{ id: 'magic_1' }, { id: 'magic_2' }],
        [{ id: 'reset_1' }, { id: 'reset_2' }, { id: 'reset_3' }],
      ],
    });
    mocks.createDbMock.mockReturnValue(db);
    mocks.sessionValidateSessionMock.mockResolvedValue({ userId: 'root' });
    mocks.userService.isSuperAdmin.mockResolvedValue(true);

    const app = await makeApp();
    const res = await app.request('/api/workspaces/cleanup', {
      method: 'POST',
      headers: { cookie: 'session_id=valid-session' },
    }, env);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      cleaned: {
        authorization_codes: 2,
        refresh_tokens: 1,
        magic_links: 2,
        password_reset_tokens: 3,
      },
      timestamp: expect.any(String),
    });
    expect(drizzleMocks.ltMock).toHaveBeenCalledTimes(4);
  });

  it('allows workspace admins to fetch an empty user list and forbids non-admins', async () => {
    const adminDb = makeDb();
    mocks.createDbMock.mockReturnValue(adminDb);
    mocks.sessionValidateSessionMock.mockResolvedValue({ userId: 'admin_1' });
    mocks.workspaceService.hasRole.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    mocks.workspaceService.getMembers.mockResolvedValue([]);

    const app = await makeApp();

    const allowed = await app.request('/api/workspaces/ws_1/users', {
      headers: { cookie: 'session_id=valid-session' },
    }, env);
    expect(allowed.status).toBe(200);
    expect(await allowed.json()).toEqual({ users: [] });
    expect(adminDb.select).not.toHaveBeenCalled();

    const forbidden = await app.request('/api/workspaces/ws_2/users', {
      headers: { cookie: 'session_id=valid-session' },
    }, env);
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toEqual({ error: 'Forbidden' });
  });

  it('scopes invitation deletion to the workspace and invitation ids', async () => {
    const db = makeDb();
    mocks.createDbMock.mockReturnValue(db);
    mocks.sessionValidateSessionMock.mockResolvedValue({ userId: 'admin_1' });
    mocks.workspaceService.hasRole.mockResolvedValue(true);

    const { workspaceInvitations } = await import('../src/db/schema');
    const app = await makeApp();
    const res = await app.request('/api/workspaces/ws_1/invitations/invite_1', {
      method: 'DELETE',
      headers: { cookie: 'session_id=valid-session' },
    }, env);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(drizzleMocks.eqMock).toHaveBeenCalledWith(workspaceInvitations.id, 'invite_1');
    expect(drizzleMocks.eqMock).toHaveBeenCalledWith(workspaceInvitations.workspaceId, 'ws_1');
    expect(drizzleMocks.andMock).toHaveBeenCalled();
  });
});
