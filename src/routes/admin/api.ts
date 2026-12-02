import { Hono } from 'hono';
import type { Env } from '../../types';
import { buildAdminRuntimePayload } from './contracts';
import { createDb } from '../../db/client';
import {
  fetchAdminEmailAddresses,
  fetchAdminEmailDelivery,
  fetchAdminEmailDeliveries,
  fetchAdminEmailDomains,
  fetchAdminEmailInboxMessage,
  fetchAdminEmailOverview,
  fetchAdminEmailThread,
  fetchAdminEmailThreads,
  fetchAdminEmailLogs,
  fetchAdminInbox,
  fetchAdminLogs,
  fetchAdminSessions,
  fetchAdminSystemOverview,
  revokeAdminSession,
  resolveAdminRuntimeContext,
} from './runtime';
import { emailTemplatesRouter } from './email-templates';
import { MailDomainService } from '../../services/mail-domain';
import { MailAddressService } from '../../services/mail-address';
import { SYSTEM_WORKSPACE_ID } from '../../policies/platform';

const adminApi = new Hono<{ Bindings: Env }>();

function getMailWorkspaceId(c: any): string {
  const systemWorkspace = c.get('systemWorkspace' as never) as { id?: string } | null | undefined;
  return systemWorkspace?.id ?? SYSTEM_WORKSPACE_ID;
}

function parseOptionalString(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function parseOptionalBoolean(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') {
    return value;
  }

  if (typeof value === 'number') {
    return value !== 0;
  }

  if (typeof value === 'string') {
    if (value === '1' || value.toLowerCase() === 'true') return true;
    if (value === '0' || value.toLowerCase() === 'false') return false;
  }

  return undefined;
}

adminApi.use('*', async (c, next) => {
  const context = await resolveAdminRuntimeContext(c);
  if (context instanceof Response) {
    return context;
  }

  c.set('currentUser' as never, context.actor);
  c.set('currentWorkspace' as never, context.currentWorkspace);
  c.set('adminWorkspaces' as never, context.sidebarWorkspaces);
  c.set('systemWorkspace' as never, context.systemWorkspace);

  if (context.actor.role !== 'super_admin' && (context.manageableWorkspaces.length === 0 || !context.currentWorkspace)) {
    return c.json({ error: 'forbidden' }, 403);
  }

  const path = c.req.path;
  if ((path.startsWith('/api/admin/sessions') || path.startsWith('/api/admin/system/overview') || path.startsWith('/api/admin/email/')) && context.actor.role !== 'super_admin') {
    return c.json({ error: 'forbidden' }, 403);
  }

  if (path.startsWith('/api/admin/logs') && context.actor.role !== 'super_admin' && !context.currentWorkspace) {
    return c.json({ error: 'forbidden' }, 403);
  }

  await next();
});

adminApi.get('/runtime', async (c) => {
  const actor = c.get('currentUser' as never) as Parameters<typeof buildAdminRuntimePayload>[0]['actor'];
  const currentWorkspace = c.get('currentWorkspace' as never) as Parameters<typeof buildAdminRuntimePayload>[0]['currentWorkspace'];
  const sidebarWorkspaces = c.get('adminWorkspaces' as never) as Parameters<typeof buildAdminRuntimePayload>[0]['sidebarWorkspaces'];
  const systemWorkspace = c.get('systemWorkspace' as never) as Parameters<typeof buildAdminRuntimePayload>[0]['systemWorkspace'];

  return c.json(
    buildAdminRuntimePayload({
      actor,
      currentPath: c.req.path,
      currentWorkspace,
      sidebarWorkspaces,
      systemWorkspace,
    }),
  );
});

adminApi.get('/sessions', async (c) => {
  return c.json({ sessions: await fetchAdminSessions(c) });
});

adminApi.post('/sessions/:id/revoke', async (c) => {
  const actor = c.get('currentUser' as never) as { id: string; role: string };
  const sessionId = c.req.param('id');
  await revokeAdminSession(c, sessionId, actor.id);
  return c.json({ success: true });
});

adminApi.get('/logs', async (c) => {
  const currentWorkspace = c.get('currentWorkspace' as never) as { id: string } | null | undefined;
  return c.json({
    logs: await fetchAdminLogs(c, currentWorkspace?.id ?? null),
  });
});

adminApi.get('/email/logs', async (c) => {
  return c.json({
    logs: await fetchAdminEmailLogs(c, null),
  });
});

adminApi.get('/email/inbox', async (c) => {
  return c.json({
    inbox: await fetchAdminInbox(c, null),
  });
});

adminApi.get('/email/overview', async (c) => {
  return c.json({
    overview: await fetchAdminEmailOverview(c),
  });
});

adminApi.get('/email/inbox/:id', async (c) => {
  const inbox = await fetchAdminEmailInboxMessage(c, c.req.param('id'));
  if (!inbox) {
    return c.json({ error: 'not_found' }, 404);
  }

  return c.json({ inbox });
});

adminApi.get('/email/threads', async (c) => {
  return c.json({
    threads: await fetchAdminEmailThreads(c),
  });
});

adminApi.get('/email/threads/:id', async (c) => {
  const thread = await fetchAdminEmailThread(c, c.req.param('id'));
  if (!thread) {
    return c.json({ error: 'not_found' }, 404);
  }

  return c.json({ thread });
});

adminApi.get('/email/deliveries', async (c) => {
  return c.json({
    deliveries: await fetchAdminEmailDeliveries(c),
  });
});

adminApi.get('/email/deliveries/:id', async (c) => {
  const delivery = await fetchAdminEmailDelivery(c, c.req.param('id'));
  if (!delivery) {
    return c.json({ error: 'not_found' }, 404);
  }

  return c.json({ delivery });
});

adminApi.get('/email/domains', async (c) => {
  return c.json({
    domains: await fetchAdminEmailDomains(c),
  });
});

adminApi.post('/email/domains', async (c) => {
  const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
  const domain = parseOptionalString(body?.domain);
  if (!domain) {
    return c.json({ error: 'invalid_domain' }, 400);
  }

  const db = createDb(c.env.DB);
  const service = new MailDomainService(db);
  const id = await service.save({
    workspaceId: parseOptionalString(body?.workspaceId) ?? getMailWorkspaceId(c),
    domain,
    status: parseOptionalString(body?.status) ?? undefined,
    verificationStatus: parseOptionalString(body?.verificationStatus) ?? undefined,
    dnsRecordsJson: Array.isArray(body?.dnsRecords)
      ? body?.dnsRecords
      : Array.isArray(body?.dnsRecordsJson)
        ? body?.dnsRecordsJson
        : undefined,
    providerType: parseOptionalString(body?.providerType),
    verifiedAt: typeof body?.verifiedAt === 'number' ? body.verifiedAt : body?.verifiedAt === null ? null : undefined,
  });
  const domains = await fetchAdminEmailDomains(c);
  return c.json({ domain: domains.find((entry) => entry.id === id) ?? { id } });
});

adminApi.put('/email/domains/:id', async (c) => {
  const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
  const db = createDb(c.env.DB);
  const service = new MailDomainService(db);
  await service.save({
    id: c.req.param('id'),
    workspaceId: parseOptionalString(body?.workspaceId) ?? getMailWorkspaceId(c),
    domain: parseOptionalString(body?.domain) ?? undefined,
    status: parseOptionalString(body?.status) ?? undefined,
    verificationStatus: parseOptionalString(body?.verificationStatus) ?? undefined,
    dnsRecordsJson: Array.isArray(body?.dnsRecords)
      ? body?.dnsRecords
      : Array.isArray(body?.dnsRecordsJson)
        ? body?.dnsRecordsJson
        : undefined,
    providerType: parseOptionalString(body?.providerType),
    verifiedAt: typeof body?.verifiedAt === 'number' ? body.verifiedAt : body?.verifiedAt === null ? null : undefined,
  });
  const domains = await fetchAdminEmailDomains(c);
  return c.json({ domain: domains.find((entry) => entry.id === c.req.param('id')) ?? { id: c.req.param('id') } });
});

adminApi.get('/email/addresses', async (c) => {
  return c.json({
    addresses: await fetchAdminEmailAddresses(c),
  });
});

adminApi.post('/email/addresses', async (c) => {
  const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
  const address = parseOptionalString(body?.address);
  if (!address && !(parseOptionalString(body?.localPart) && parseOptionalString(body?.domain))) {
    return c.json({ error: 'invalid_address' }, 400);
  }

  const db = createDb(c.env.DB);
  const service = new MailAddressService(db);
  const id = await service.save({
    workspaceId: parseOptionalString(body?.workspaceId) ?? getMailWorkspaceId(c),
    address: address ?? undefined,
    localPart: parseOptionalString(body?.localPart) ?? undefined,
    domain: parseOptionalString(body?.domain) ?? undefined,
    kind: parseOptionalString(body?.kind) ?? undefined,
    routeType: parseOptionalString(body?.routeType) ?? undefined,
    routeValue: parseOptionalString(body?.routeValue),
    enabled: parseOptionalBoolean(body?.enabled),
    verified: parseOptionalBoolean(body?.verified),
    defaultReplyTo: parseOptionalBoolean(body?.defaultReplyTo),
    providerType: parseOptionalString(body?.providerType),
  });
  const addresses = await fetchAdminEmailAddresses(c);
  return c.json({ address: addresses.find((entry) => entry.id === id) ?? { id } });
});

adminApi.put('/email/addresses/:id', async (c) => {
  const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
  const db = createDb(c.env.DB);
  const service = new MailAddressService(db);
  await service.save({
    id: c.req.param('id'),
    workspaceId: parseOptionalString(body?.workspaceId) ?? getMailWorkspaceId(c),
    address: parseOptionalString(body?.address) ?? undefined,
    localPart: parseOptionalString(body?.localPart) ?? undefined,
    domain: parseOptionalString(body?.domain) ?? undefined,
    kind: parseOptionalString(body?.kind) ?? undefined,
    routeType: parseOptionalString(body?.routeType) ?? undefined,
    routeValue: parseOptionalString(body?.routeValue),
    enabled: parseOptionalBoolean(body?.enabled),
    verified: parseOptionalBoolean(body?.verified),
    defaultReplyTo: parseOptionalBoolean(body?.defaultReplyTo),
    providerType: parseOptionalString(body?.providerType),
  });
  const addresses = await fetchAdminEmailAddresses(c);
  return c.json({ address: addresses.find((entry) => entry.id === c.req.param('id')) ?? { id: c.req.param('id') } });
});

adminApi.get('/system/overview', async (c) => {
  return c.json({
    overview: await fetchAdminSystemOverview(c),
  });
});

adminApi.route('/email', emailTemplatesRouter);

export { adminApi };
