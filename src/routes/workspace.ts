import { Hono } from 'hono';
import type { Env } from '../types';
import { createDb } from '../db/client';
import { WorkspaceService } from '../services/workspace';
import { SessionService } from '../services/session';
import { AuditService } from '../services/audit';
import { users } from '../db/schema';
import { and, eq, inArray } from 'drizzle-orm';
import { getCookie } from 'hono/cookie';

type Variables = { userId: string };

const workspace = new Hono<{ Bindings: Env; Variables: Variables }>();

// Middleware to verify session (uses SessionService for KV fast-path consistency)
async function requireAuth(c: any, next: () => Promise<void>) {
    const authHeader = c.req.header('Authorization');

    if (authHeader?.startsWith('Bearer ')) {
        const db = createDb(c.env.DB);
        const sessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);
        const token = authHeader.slice(7);
        const claims = await sessionService.validateToken(token);
        if (!claims || typeof claims.sub !== 'string') {
            return c.json({ error: 'Unauthorized' }, 401);
        }

        const userRows = await db.select({ id: users.id }).from(users).where(eq(users.id, claims.sub)).limit(1);
        if (userRows.length === 0) {
            return c.json({ error: 'Unauthorized' }, 401);
        }

        c.set('userId', claims.sub);
        await next();
        return;
    }

    const sessionId = getCookie(c, 'session_id');
    if (!sessionId) {
        return c.json({ error: 'Unauthorized' }, 401);
    }

    const db = createDb(c.env.DB);
    const sessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);
    const session = await sessionService.validateSession(sessionId);

    if (!session) {
        return c.json({ error: 'Session expired' }, 401);
    }

    c.set('userId', session.userId);
    await next();
}

// Get all workspaces for current user
workspace.get('/', requireAuth, async (c) => {
    const userId = c.get('userId') as string;
    const db = createDb(c.env.DB);
    const workspaceService = new WorkspaceService(db);

    const workspaces = await workspaceService.getWorkspacesForUser(userId);
    return c.json({ workspaces });
});

// Get personal workspace
workspace.get('/personal', requireAuth, async (c) => {
    const userId = c.get('userId') as string;
    const db = createDb(c.env.DB);
    const workspaceService = new WorkspaceService(db);

    const personal = await workspaceService.getPersonalWorkspace(userId);
    if (!personal) {
        return c.json({ error: 'Personal workspace not found' }, 404);
    }

    const quotas = await workspaceService.getQuotas(personal.id);
    return c.json({ workspace: personal, quotas });
});

// Get workspace by ID
workspace.get('/:id', requireAuth, async (c) => {
    const userId = c.get('userId') as string;
    const workspaceId = c.req.param('id');
    const db = createDb(c.env.DB);
    const workspaceService = new WorkspaceService(db);

    // Check membership
    const hasAccess = await workspaceService.hasRole(userId, workspaceId, ['owner', 'admin', 'member']);
    if (!hasAccess) {
        return c.json({ error: 'Forbidden' }, 403);
    }

    const ws = await workspaceService.findById(workspaceId);
    if (!ws) {
        return c.json({ error: 'Workspace not found' }, 404);
    }

    const subscription = await workspaceService.getSubscription(workspaceId);
    const quotas = await workspaceService.getQuotas(workspaceId);
    const members = await workspaceService.getMembers(workspaceId);

    return c.json({
        workspace: ws,
        tier: subscription?.tier || 'free',
        quotas,
        members,
    });
});

// Create team workspace
workspace.post('/', requireAuth, async (c) => {
    const userId = c.get('userId') as string;
    const body = await c.req.json();
    const { name, slug } = body;

    if (!name || !slug) {
        return c.json({ error: 'Name and slug are required' }, 400);
    }

    const db = createDb(c.env.DB);
    const workspaceService = new WorkspaceService(db);

    try {
        const ws = await workspaceService.createTeamWorkspace(userId, name, slug);
        // Audit log
        const audit = new AuditService(c.env.DB);
        await audit.log({ userId, workspaceId: ws.id, action: 'workspace_created', metadata: { name, slug } });
        return c.json({ workspace: ws }, 201);
    } catch (error: any) {
        if (error.message?.includes('UNIQUE constraint')) {
            return c.json({ error: 'Slug already taken' }, 409);
        }
        throw error;
    }
});

// Get workspace members
workspace.get('/:id/members', requireAuth, async (c) => {
    const userId = c.get('userId') as string;
    const workspaceId = c.req.param('id');
    const db = createDb(c.env.DB);
    const workspaceService = new WorkspaceService(db);

    // Check membership
    const hasAccess = await workspaceService.hasRole(userId, workspaceId, ['owner', 'admin', 'member']);
    if (!hasAccess) {
        return c.json({ error: 'Forbidden' }, 403);
    }

    const members = await workspaceService.getMembers(workspaceId);

    // Batch-fetch all user info in a single query (fixes N+1)
    const userIds = members.map(m => m.userId);
    const userRows = userIds.length > 0
        ? await db.select({
            id: users.id,
            email: users.email,
            displayName: users.displayName,
            avatarUrl: users.avatarUrl,
        }).from(users).where(inArray(users.id, userIds))
        : [];
    const userMap = new Map(userRows.map(u => [u.id, u]));

    const enrichedMembers = members
        .filter(m => userMap.has(m.userId))
        .map(m => ({ ...m, user: userMap.get(m.userId)! }));

    return c.json({ members: enrichedMembers });
});

// Add member to workspace (owner/admin only)
workspace.post('/:id/members', requireAuth, async (c) => {
    const userId = c.get('userId') as string;
    const workspaceId = c.req.param('id');
    const body = await c.req.json();
    const { targetUserId, role } = body;

    if (!targetUserId || !['admin', 'member'].includes(role)) {
        return c.json({ error: 'Invalid request' }, 400);
    }

    const db = createDb(c.env.DB);
    const workspaceService = new WorkspaceService(db);

    // Check permission
    const canManage = await workspaceService.hasRole(userId, workspaceId, ['owner', 'admin']);
    if (!canManage) {
        return c.json({ error: 'Forbidden' }, 403);
    }

    await workspaceService.addMember(workspaceId, targetUserId, role, userId);
    // Audit log
    const audit = new AuditService(c.env.DB);
    await audit.log({ userId, workspaceId, action: 'workspace_member_added', metadata: { targetUserId, role } });
    return c.json({ success: true }, 201);
});

// Remove member from workspace
workspace.delete('/:id/members/:memberId', requireAuth, async (c) => {
    const userId = c.get('userId') as string;
    const workspaceId = c.req.param('id');
    const memberId = c.req.param('memberId');

    const db = createDb(c.env.DB);
    const workspaceService = new WorkspaceService(db);

    // Check permission
    const canManage = await workspaceService.hasRole(userId, workspaceId, ['owner', 'admin']);
    if (!canManage) {
        return c.json({ error: 'Forbidden' }, 403);
    }

    await workspaceService.removeMember(workspaceId, memberId);
    // Audit log
    const audit = new AuditService(c.env.DB);
    await audit.log({ userId, workspaceId, action: 'workspace_member_removed', metadata: { memberId } });
    return c.json({ success: true });
});

// 🆕 Ban member in workspace (owner/admin only)
workspace.post('/:id/members/:memberId/ban', requireAuth, async (c) => {
    const userId = c.get('userId') as string;
    const workspaceId = c.req.param('id');
    const memberId = c.req.param('memberId');

    const db = createDb(c.env.DB);
    const workspaceService = new WorkspaceService(db);

    // Check permission
    const canManage = await workspaceService.hasRole(userId, workspaceId, ['owner', 'admin']);
    if (!canManage) {
        return c.json({ error: 'Forbidden' }, 403);
    }

    // Can't ban owner
    const member = await workspaceService.getMember(workspaceId, memberId);
    if (!member) {
        return c.json({ error: 'Member not found' }, 404);
    }
    if (member.role === 'owner') {
        return c.json({ error: 'Cannot ban workspace owner' }, 400);
    }

    await workspaceService.updateMemberStatus(workspaceId, memberId, 'banned');
    // Audit log
    const audit = new AuditService(c.env.DB);
    await audit.log({ userId, workspaceId, action: 'workspace_member_banned', metadata: { memberId } });
    return c.json({ success: true, status: 'banned' });
});

// 🆕 Unban member in workspace (owner/admin only)
workspace.post('/:id/members/:memberId/unban', requireAuth, async (c) => {
    const userId = c.get('userId') as string;
    const workspaceId = c.req.param('id');
    const memberId = c.req.param('memberId');

    const db = createDb(c.env.DB);
    const workspaceService = new WorkspaceService(db);

    // Check permission
    const canManage = await workspaceService.hasRole(userId, workspaceId, ['owner', 'admin']);
    if (!canManage) {
        return c.json({ error: 'Forbidden' }, 403);
    }

    const member = await workspaceService.getMember(workspaceId, memberId);
    if (!member) {
        return c.json({ error: 'Member not found' }, 404);
    }

    await workspaceService.updateMemberStatus(workspaceId, memberId, 'active');
    // Audit log
    const audit = new AuditService(c.env.DB);
    await audit.log({ userId, workspaceId, action: 'workspace_member_unbanned', metadata: { memberId } });
    return c.json({ success: true, status: 'active' });
});

// 🆕 Get all users in workspace (for user management)
workspace.get('/:id/users', requireAuth, async (c) => {
    const userId = c.get('userId') as string;
    const workspaceId = c.req.param('id');
    const db = createDb(c.env.DB);
    const workspaceService = new WorkspaceService(db);

    // Check admin permission
    const canManage = await workspaceService.hasRole(userId, workspaceId, ['owner', 'admin']);
    if (!canManage) {
        return c.json({ error: 'Forbidden' }, 403);
    }

    const members = await workspaceService.getMembers(workspaceId);

    // Batch-fetch all user info in a single query (fixes N+1)
    const userIds = members.map(m => m.userId);
    const userRows = userIds.length > 0
        ? await db.select({
            id: users.id,
            email: users.email,
            displayName: users.displayName,
            avatarUrl: users.avatarUrl,
            role: users.role,
        }).from(users).where(inArray(users.id, userIds))
        : [];
    const userMap = new Map(userRows.map(u => [u.id, u]));

    const enrichedMembers = members
        .filter(m => userMap.has(m.userId))
        .map(m => ({ ...m, user: userMap.get(m.userId)! }));

    return c.json({ users: enrichedMembers });
});

// ================================================================
// S9: Workspace Invitations
// ================================================================

/**
 * POST /:id/invitations — Invite a user by email
 */
workspace.post('/:id/invitations', requireAuth, async (c) => {
    const userId = c.get('userId') as string;
    const workspaceId = c.req.param('id');
    const body = await c.req.json<{ email: string; role?: string }>();

    if (!body.email || !body.email.includes('@')) {
        return c.json({ error: 'Valid email required' }, 400);
    }

    const role = body.role || 'member';
    if (!['admin', 'member'].includes(role)) {
        return c.json({ error: 'Role must be admin or member' }, 400);
    }

    const db = createDb(c.env.DB);
    const workspaceService = new WorkspaceService(db);

    // Must be owner/admin to invite
    const canManage = await workspaceService.hasRole(userId, workspaceId, ['owner', 'admin']);
    if (!canManage) {
        return c.json({ error: 'Forbidden' }, 403);
    }

    // Check if user is already a member
    const members = await workspaceService.getMembers(workspaceId);
    const { eq } = await import('drizzle-orm');
    const targetUser = await db.select().from(users).where(eq(users.email, body.email.toLowerCase())).limit(1);
    if (targetUser.length > 0 && members.some(m => m.userId === targetUser[0].id)) {
        return c.json({ error: 'User is already a member' }, 409);
    }

    // Check for existing pending invitation
    const { workspaceInvitations } = await import('../db/schema');
    const { and } = await import('drizzle-orm');
    const existing = await db.select().from(workspaceInvitations)
        .where(and(
            eq(workspaceInvitations.workspaceId, workspaceId),
            eq(workspaceInvitations.email, body.email.toLowerCase()),
        ))
        .limit(1);

    const now = Math.floor(Date.now() / 1000);
    if (existing.length > 0 && !existing[0].acceptedAt && existing[0].expiresAt > now) {
        return c.json({ error: 'Invitation already pending' }, 409);
    }

    // Create invitation
    const { generateId } = await import('../services/crypto');
    const inviteId = generateId();
    const token = generateId(64);

    await db.insert(workspaceInvitations).values({
        id: inviteId,
        workspaceId,
        email: body.email.toLowerCase(),
        role,
        token,
        invitedBy: userId,
        expiresAt: now + 7 * 24 * 60 * 60, // 7 days
        createdAt: now,
    });

    // Send invitation email (best-effort)
    try {
        const { EmailService } = await import('../services/email');
        const emailService = new EmailService(db, c.env.ENCRYPTION_KEY || c.env.JWT_SECRET, c.env.EMAIL);
        const inviteUrl = `${c.env.BASE_URL}/api/workspaces/invitations/accept?token=${token}`;
        const inviterRows = await db
            .select({
                displayName: users.displayName,
                email: users.email,
            })
            .from(users)
            .where(eq(users.id, userId))
            .limit(1);
        // Fetch workspace name for email
        const { workspaces } = await import('../db/schema');
        const wsRows = await db.select({ name: workspaces.name }).from(workspaces).where(eq(workspaces.id, workspaceId)).limit(1);
        const wsName = wsRows[0]?.name || 'a workspace';
        const inviterName = inviterRows[0]?.displayName || inviterRows[0]?.email || 'A teammate';
        await emailService.sendWorkspaceInvitation('default', body.email, inviteUrl, wsName, inviterName);
    } catch { /* email is best-effort */ }

    // Audit log
    const audit = new AuditService(c.env.DB);
    await audit.log({ userId, workspaceId, action: 'workspace_member_added', metadata: { email: body.email, role, method: 'invitation' } });

    return c.json({ id: inviteId, email: body.email, role, expiresIn: '7 days' }, 201);
});

/**
 * GET /:id/invitations — List pending invitations
 */
workspace.get('/:id/invitations', requireAuth, async (c) => {
    const userId = c.get('userId') as string;
    const workspaceId = c.req.param('id');
    const db = createDb(c.env.DB);
    const workspaceService = new WorkspaceService(db);

    const canManage = await workspaceService.hasRole(userId, workspaceId, ['owner', 'admin']);
    if (!canManage) {
        return c.json({ error: 'Forbidden' }, 403);
    }

    const { workspaceInvitations } = await import('../db/schema');
    const { eq } = await import('drizzle-orm');
    const invitations = await db.select().from(workspaceInvitations)
        .where(eq(workspaceInvitations.workspaceId, workspaceId));

    const now = Math.floor(Date.now() / 1000);
    return c.json({
        invitations: invitations.map(inv => ({
            id: inv.id,
            email: inv.email,
            role: inv.role,
            status: inv.acceptedAt ? 'accepted' : inv.expiresAt < now ? 'expired' : 'pending',
            invitedAt: new Date(inv.createdAt * 1000).toISOString(),
            expiresAt: new Date(inv.expiresAt * 1000).toISOString(),
        })),
    });
});

/**
 * DELETE /:id/invitations/:inviteId — Cancel an invitation
 */
workspace.delete('/:id/invitations/:inviteId', requireAuth, async (c) => {
    const userId = c.get('userId') as string;
    const workspaceId = c.req.param('id');
    const inviteId = c.req.param('inviteId');
    const db = createDb(c.env.DB);
    const workspaceService = new WorkspaceService(db);

    const canManage = await workspaceService.hasRole(userId, workspaceId, ['owner', 'admin']);
    if (!canManage) {
        return c.json({ error: 'Forbidden' }, 403);
    }

    const { workspaceInvitations } = await import('../db/schema');
    const { eq } = await import('drizzle-orm');
    await db.delete(workspaceInvitations).where(
        and(
            eq(workspaceInvitations.id, inviteId),
            eq(workspaceInvitations.workspaceId, workspaceId),
        ),
    );
    return c.json({ success: true });
});

/**
 * POST /invitations/accept — Accept an invitation by token (public, no auth required for link clicks)
 * If user is logged in, adds them directly; otherwise redirects to login with return URL
 */
workspace.post('/invitations/accept', async (c) => {
    const { token } = await c.req.json<{ token: string }>();
    if (!token) {
        return c.json({ error: 'Token required' }, 400);
    }

    const db = createDb(c.env.DB);
    const { workspaceInvitations } = await import('../db/schema');
    const { eq } = await import('drizzle-orm');

    const rows = await db.select().from(workspaceInvitations)
        .where(eq(workspaceInvitations.token, token))
        .limit(1);

    if (rows.length === 0) {
        return c.json({ error: 'Invalid invitation' }, 404);
    }

    const invitation = rows[0];
    const now = Math.floor(Date.now() / 1000);

    if (invitation.acceptedAt) {
        return c.json({ error: 'Invitation already accepted' }, 409);
    }
    if (invitation.expiresAt < now) {
        return c.json({ error: 'Invitation expired' }, 410);
    }

    // Check if requester is logged in
    const { getCookie } = await import('hono/cookie');
    const sessionId = getCookie(c, 'session_id');
    if (!sessionId) {
        return c.json({ error: 'login_required', login_url: `/login?next=/api/workspaces/invitations/accept?token=${token}` }, 401);
    }

    const { SessionService } = await import('../services/session');
    const sessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);
    const session = await sessionService.validateSession(sessionId);
    if (!session) {
        return c.json({ error: 'login_required' }, 401);
    }

    // Verify email matches
    const userRows = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
    if (userRows.length === 0) {
        return c.json({ error: 'User not found' }, 404);
    }

    // N2: Verify logged-in user's email matches invitation email
    if (userRows[0].email.toLowerCase() !== invitation.email.toLowerCase()) {
        return c.json({
            error: 'email_mismatch',
            message: 'Your account email does not match the invitation. Please log in with the correct account.',
        }, 403);
    }

    // Accept: add member + mark accepted
    const workspaceService = new WorkspaceService(db);
    await workspaceService.addMember(invitation.workspaceId, session.userId, invitation.role as 'admin' | 'member', invitation.invitedBy);
    await db.update(workspaceInvitations)
        .set({ acceptedAt: now })
        .where(eq(workspaceInvitations.id, invitation.id));

    const audit = new AuditService(c.env.DB);
    await audit.log({ userId: session.userId, workspaceId: invitation.workspaceId, action: 'workspace_member_added', metadata: { method: 'invitation_accepted', role: invitation.role } });

    return c.json({ success: true, workspaceId: invitation.workspaceId, role: invitation.role });
});

// ================================================================
// R6: Expired Data Cleanup (admin-only endpoint)
// ================================================================
workspace.post('/cleanup', requireAuth, async (c) => {
    const userId = c.get('userId') as string;
    const db = createDb(c.env.DB);

    // Only super_admin can trigger cleanup
    const { UserService } = await import('../services/user');
    const userService = new UserService(db);
    const isSuperAdmin = await userService.isSuperAdmin(userId);
    if (!isSuperAdmin) {
        return c.json({ error: 'Forbidden: super_admin only' }, 403);
    }

    const now = Math.floor(Date.now() / 1000);
    const { authorizationCodes, refreshTokens, magicLinks, passwordResetTokens } = await import('../db/schema');
    const { lt } = await import('drizzle-orm');

    // Clean expired authorization codes
    const codes = await db.delete(authorizationCodes).where(lt(authorizationCodes.expiresAt, now)).returning({ id: authorizationCodes.code });
    // Clean expired refresh tokens
    const tokens = await db.delete(refreshTokens).where(lt(refreshTokens.expiresAt, now)).returning({ id: refreshTokens.id });
    // Clean expired magic links
    const links = await db.delete(magicLinks).where(lt(magicLinks.expiresAt, now)).returning({ id: magicLinks.id });
    // Clean used/expired password reset tokens
    const resets = await db.delete(passwordResetTokens).where(lt(passwordResetTokens.expiresAt, now)).returning({ id: passwordResetTokens.id });

    return c.json({
        cleaned: {
            authorization_codes: codes.length,
            refresh_tokens: tokens.length,
            magic_links: links.length,
            password_reset_tokens: resets.length,
        },
        timestamp: new Date().toISOString(),
    });
});

export { workspace };
