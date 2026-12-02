import { getCookie } from 'hono/cookie';
import type { Context } from 'hono';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Env } from '../../types';
import { createDb } from '../../db/client';
import {
  users,
  sessions,
  auditLogs,
  oauthClients,
  tenants,
  workspaces,
  webhooks,
  emailLogs,
  inboundEmails,
  mailDomains,
  mailAddresses,
  mailThreads,
  mailMessages,
  mailDeliveryJobs,
} from '../../db/schema';
import { SessionService } from '../../services/session';
import type { WorkspaceWithRole } from '../../services/workspace';
import { resolveAdminWorkspaceContext } from './context';
import { AuditService } from '../../services/audit';

export interface AdminRuntimeActor {
  id: string;
  email: string;
  role: string;
  displayName: string | null;
}

export interface AdminRuntimeContext {
  actor: AdminRuntimeActor;
  currentWorkspace: WorkspaceWithRole | null;
  sidebarWorkspaces: WorkspaceWithRole[];
  manageableWorkspaces: WorkspaceWithRole[];
  systemWorkspace: WorkspaceWithRole | null;
}

function unauthorized(): Response {
  return new Response(JSON.stringify({ error: 'unauthorized' }), {
    status: 401,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

export async function resolveAdminRuntimeContext(c: Context<{ Bindings: Env }>): Promise<AdminRuntimeContext | Response> {
  const sessionId = getCookie(c, 'session_id');
  if (!sessionId) {
    return unauthorized();
  }

  const db = createDb(c.env.DB);
  const sessionService = new SessionService(db, c.env.SESSIONS, c.env.JWT_SECRET, c.env.BASE_URL);
  const session = await sessionService.validateSession(sessionId);
  if (!session) {
    return unauthorized();
  }

  let actor: AdminRuntimeActor;
  if (session.role && session.email) {
    actor = {
      id: session.userId,
      email: session.email,
      role: session.role,
      displayName: session.displayName ?? null,
    };
  } else {
    const userRows = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
    if (userRows.length === 0) {
      return unauthorized();
    }

    actor = {
      id: userRows[0].id,
      email: userRows[0].email,
      role: userRows[0].role ?? 'user',
      displayName: userRows[0].displayName,
    };
  }

  const workspaceContext = await resolveAdminWorkspaceContext({
    db,
    kv: c.env.SESSIONS,
    currentUser: actor,
    path: c.req.path,
    requestedWorkspaceId: c.req.query('ws') ?? null,
  });

  return {
    actor,
    currentWorkspace: workspaceContext.currentWorkspace,
    sidebarWorkspaces: workspaceContext.sidebarWorkspaces,
    manageableWorkspaces: workspaceContext.manageableWorkspaces,
    systemWorkspace: workspaceContext.systemWorkspace,
  };
}

export async function fetchAdminSessions(c: Context<{ Bindings: Env }>) {
  const db = createDb(c.env.DB);

  const rows = await db
    .select({
      session: sessions,
      user: users,
    })
    .from(sessions)
    .leftJoin(users, eq(sessions.userId, users.id))
    .orderBy(desc(sessions.createdAt))
    .limit(100);

  return rows.map(({ session, user }) => ({
    id: session.id,
    userId: session.userId,
    email: user?.email ?? null,
    role: user?.role ?? null,
    displayName: user?.displayName ?? null,
    ipAddress: session.ipAddress,
    userAgent: session.userAgent,
    createdAt: session.createdAt,
    expiresAt: session.expiresAt,
  }));
}

export async function revokeAdminSession(c: Context<{ Bindings: Env }>, sessionId: string, revokedByUserId: string): Promise<void> {
  const db = createDb(c.env.DB);

  await Promise.all([
    db.delete(sessions).where(eq(sessions.id, sessionId)),
    c.env.SESSIONS.delete(`session:${sessionId}`),
  ]);

  const audit = new AuditService(c.env.DB);
  await audit.log({
    userId: revokedByUserId,
    action: 'session_revoke',
    ipAddress: c.req.header('CF-Connecting-IP') ?? undefined,
    userAgent: c.req.header('User-Agent') ?? undefined,
    metadata: { revokedSessionId: sessionId },
  });
}

export async function fetchAdminLogs(c: Context<{ Bindings: Env }>, workspaceId: string | null) {
  const db = createDb(c.env.DB);

  const rows = await db
    .select({
      log: auditLogs,
      user: users,
    })
    .from(auditLogs)
    .leftJoin(users, eq(auditLogs.userId, users.id))
    .where(workspaceId ? eq(auditLogs.workspaceId, workspaceId) : undefined)
    .orderBy(desc(auditLogs.createdAt))
    .limit(100);

  return rows.map(({ log, user }) => ({
    id: log.id,
    action: log.action,
    workspaceId: log.workspaceId,
    userId: log.userId,
    userEmail: user?.email ?? null,
    userDisplayName: user?.displayName ?? null,
    ipAddress: log.ipAddress,
    userAgent: log.userAgent,
    metadata: log.metadata,
    createdAt: log.createdAt,
  }));
}

function parseJsonMetadata(metadata: unknown): unknown {
  if (metadata == null || typeof metadata !== 'string') {
    return metadata ?? null;
  }

  try {
    return JSON.parse(metadata);
  } catch {
    return metadata;
  }
}

export async function fetchAdminEmailLogs(c: Context<{ Bindings: Env }>, workspaceId: string | null) {
  const db = createDb(c.env.DB);

  const rows = await db
    .select({ log: emailLogs })
    .from(emailLogs)
    .where(workspaceId ? eq(emailLogs.workspaceId, workspaceId) : undefined)
    .orderBy(desc(emailLogs.createdAt))
    .limit(100);

  return rows.map(({ log }) => {
    return {
      id: log.id,
      createdAt: log.createdAt,
      completedAt: log.completedAt,
      recipientEmail: log.recipientEmail,
      subject: log.subject,
      templateKey: log.templateKey,
      source: log.source,
      providerType: log.providerType,
      status: log.status,
      success: log.success === 1,
      providerMessageId: log.providerMessageId,
      errorMessage: log.errorMessage,
      workspaceId: log.workspaceId,
      userId: log.userId,
      metadata: parseJsonMetadata(log.metadata),
    };
  });
}

function parseAdminJsonValue(value: unknown): unknown {
  if (value == null || typeof value !== 'string') {
    return value ?? null;
  }

  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

interface AdminInboxMessage {
  id: string;
  threadId: string | null;
  receivedAt: number;
  fromEmail: string | null;
  toEmail: string | null;
  subject: string | null;
  snippet: string | null;
  provider: string | null;
  status: string | null;
  workspaceId: string | null;
  workspaceName: string | null;
  userId: string | null;
  messageId: string | null;
  textBody?: string | null;
  htmlBody?: string | null;
  rawStorageKey?: string | null;
  inReplyTo?: string | null;
  references?: unknown;
  metadata: unknown;
}

function getEmailDomain(value: string | null): string | null {
  if (!value || !value.includes('@')) {
    return null;
  }
  return value.split('@').pop()?.toLowerCase() ?? null;
}

function getEmailLocalPart(value: string | null): string | null {
  if (!value || !value.includes('@')) {
    return null;
  }
  return value.split('@')[0]?.toLowerCase() ?? null;
}

function buildMessageSnippet(textBody: string | null | undefined, htmlBody: string | null | undefined): string | null {
  if (typeof textBody === 'string' && textBody.trim()) {
    return textBody.slice(0, 160);
  }

  if (typeof htmlBody === 'string' && htmlBody.trim()) {
    return htmlBody.replace(/<[^>]*>/g, '').slice(0, 160);
  }

  return null;
}

function mapMailMessage(
  message: Record<string, any>,
  workspaceName: string | null,
  inboundRecord?: Record<string, any> | null,
) {
  const metadata = parseAdminJsonValue(message.headersJson ?? inboundRecord?.headersJson ?? message.metadata);
  const provider = metadata && typeof metadata === 'object' && metadata !== null && 'providerType' in metadata
    ? ((metadata as Record<string, unknown>).providerType as string | null) ?? null
    : message.provider ?? message.providerType ?? inboundRecord?.provider ?? inboundRecord?.providerType ?? null;

  return {
    id: message.id,
    threadId: message.threadId ?? null,
    receivedAt: inboundRecord?.processedAt ?? message.createdAt ?? inboundRecord?.createdAt ?? 0,
    fromEmail: message.fromEmail ?? inboundRecord?.senderEmail ?? null,
    toEmail: message.toEmail ?? inboundRecord?.routeAddress ?? null,
    subject: message.subject ?? null,
    snippet: message.snippet ?? buildMessageSnippet(message.textBody, message.htmlBody),
    provider,
    direction: message.direction ?? null,
    status: message.status ?? null,
    workspaceId: message.workspaceId ?? null,
    workspaceName,
    userId: null,
    messageId: message.messageId ?? null,
    textBody: message.textBody ?? inboundRecord?.textBody ?? null,
    htmlBody: message.htmlBody ?? inboundRecord?.htmlBody ?? null,
    rawStorageKey: message.rawStorageKey ?? inboundRecord?.rawStorageKey ?? null,
    inReplyTo: message.inReplyTo ?? null,
    references: parseAdminJsonValue(message.referencesJson ?? '[]'),
    headersJson: metadata,
    headers: metadata,
    metadata,
  };
}

function mapEmailDeliveryLog(log: Record<string, any>) {
  return {
    id: log.id,
    createdAt: log.createdAt,
    updatedAt: log.completedAt ?? log.createdAt,
    completedAt: log.completedAt,
    recipientEmail: log.recipientEmail,
    senderEmail: log.senderEmail ?? null,
    subject: log.subject,
    templateKey: log.templateKey ?? null,
    source: log.source,
    providerType: log.providerType ?? null,
    status: log.status,
    success: log.success === 1 || log.success === true,
    providerMessageId: log.providerMessageId ?? null,
    errorMessage: log.errorMessage ?? null,
    attempts: log.attempts ?? null,
    workspaceId: log.workspaceId ?? null,
    workspaceName: null,
    userId: log.userId ?? null,
    payload: null,
    metadata: parseAdminJsonValue(log.metadata),
  };
}

function mapDeliveryJob(
  job: Record<string, any> | null | undefined,
  address?: Record<string, any> | null,
  workspace?: Record<string, any> | null,
) {
  if (!job) {
    return null;
  }

  const payload = parseAdminJsonValue(job.payloadJson ?? '{}') as Record<string, unknown> | null;

  return {
    id: job.id,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    completedAt: job.sentAt ?? null,
    recipientEmail: typeof payload?.recipientEmail === 'string' ? payload.recipientEmail : '',
    senderEmail: address?.address ?? null,
    subject: typeof payload?.subject === 'string' ? payload.subject : job.templateKey,
    templateKey: job.templateKey ?? null,
    source: typeof payload?.source === 'string' ? payload.source : 'mail.queue',
    providerType: job.providerType ?? null,
    status: job.status,
    success: job.status === 'sent' ? true : job.status === 'failed' ? false : null,
    providerMessageId: job.providerMessageId ?? null,
    failureReason: job.failureReason ?? null,
    errorMessage: job.failureReason ?? null,
    attempts: job.attempts ?? null,
    nextAttemptAt: job.nextAttemptAt ?? null,
    lockedAt: job.lockedAt ?? null,
    sentAt: job.sentAt ?? null,
    addressId: job.addressId ?? null,
    address: address ? {
      id: address.id,
      domainId: address.domainId,
      address: address.address,
      localPart: address.localPart,
      kind: address.kind,
      routeType: address.routeType,
      routeValue: address.routeValue,
      enabled: address.enabled,
      verified: address.verified,
      defaultReplyTo: address.defaultReplyTo,
      createdAt: address.createdAt,
      updatedAt: address.updatedAt,
    } : null,
    workspaceId: job.workspaceId ?? null,
    workspaceName: workspace?.name ?? null,
    userId: null,
    payloadJson: payload,
    payload,
    idempotencyKey: job.idempotencyKey ?? null,
    metadata: {
      idempotencyKey: job.idempotencyKey ?? null,
    },
  };
}

async function fetchInboundRecordsByMessageIds(c: Context<{ Bindings: Env }>, messageIds: string[]) {
  const db = createDb(c.env.DB);

  if (messageIds.length === 0) {
    return new Map<string, Record<string, any>>();
  }

  const rows = await db
    .select({ message: inboundEmails })
    .from(inboundEmails)
    .where(inArray(inboundEmails.messageId, messageIds))
    .orderBy(desc(inboundEmails.createdAt))
    .limit(200);

  const records = new Map<string, Record<string, any>>();
  for (const row of rows) {
    const message = (row as { message?: Record<string, any> }).message;
    if (message?.messageId && !records.has(message.messageId)) {
      records.set(message.messageId, message);
    }
  }

  return records;
}

async function fetchAdminInboxMessages(c: Context<{ Bindings: Env }>, workspaceId: string | null): Promise<AdminInboxMessage[]> {
  const db = createDb(c.env.DB);
  const condition = workspaceId
    ? and(eq(mailMessages.direction, 'inbound'), eq(mailMessages.workspaceId, workspaceId))
    : eq(mailMessages.direction, 'inbound');

  const rows = await db
    .select({
      message: mailMessages,
      workspace: workspaces,
    })
    .from(mailMessages)
    .leftJoin(workspaces, eq(mailMessages.workspaceId, workspaces.id))
    .where(condition)
    .orderBy(desc(mailMessages.createdAt))
    .limit(100);

  const inboundByMessageId = await fetchInboundRecordsByMessageIds(
    c,
    rows.map((row) => row.message.messageId).filter((value): value is string => Boolean(value)),
  );

  return rows.map((row) => {
    const message = row.message as Record<string, any>;
    const inboundRecord = inboundByMessageId.get(message.messageId) ?? null;
    return mapMailMessage(message, row.workspace?.name ?? null, inboundRecord);
  });
}

async function fetchThreadSummaryRows(c: Context<{ Bindings: Env }>) {
  const db = createDb(c.env.DB);
  const rows = await db
    .select({
      thread: mailThreads,
      workspace: workspaces,
    })
    .from(mailThreads)
    .leftJoin(workspaces, eq(mailThreads.workspaceId, workspaces.id))
    .orderBy(desc(mailThreads.lastMessageAt))
    .limit(100);

  if (rows.length === 0) {
    return [];
  }

  const threadIds = rows.map((row) => row.thread.id);
  const messageRows = await db
    .select({ message: mailMessages })
    .from(mailMessages)
    .where(inArray(mailMessages.threadId, threadIds))
    .orderBy(desc(mailMessages.createdAt))
    .limit(500);

  const messagesByThread = new Map<string, Array<Record<string, any>>>();
  for (const row of messageRows) {
    const list = messagesByThread.get(row.message.threadId) ?? [];
    list.push(row.message as Record<string, any>);
    messagesByThread.set(row.message.threadId, list);
  }

  return rows.map((row) => {
    const messages = messagesByThread.get(row.thread.id) ?? [];
    const latest = messages[0];
    const participants = Array.from(new Set(
      messages.flatMap((message) => [message.fromEmail, message.toEmail]).filter((value): value is string => Boolean(value)),
    ));

    return {
      id: row.thread.id,
      subject: latest?.subject ?? row.thread.subjectNormalized,
      subjectNormalized: row.thread.subjectNormalized,
      messageCount: row.thread.messageCount,
      lastMessageAt: row.thread.lastMessageAt,
      createdAt: row.thread.createdAt,
      updatedAt: row.thread.updatedAt,
      latestMessageId: latest?.id ?? null,
      latestSnippet: buildMessageSnippet(latest?.textBody ?? null, latest?.htmlBody ?? null),
      workspaceId: row.thread.workspaceId,
      workspaceName: row.workspace?.name ?? null,
      participants,
      messages,
    };
  });
}

export async function fetchAdminInbox(c: Context<{ Bindings: Env }>, workspaceId: string | null) {
  return fetchAdminInboxMessages(c, workspaceId);
}

export async function fetchAdminEmailInboxMessage(c: Context<{ Bindings: Env }>, id: string) {
  const db = createDb(c.env.DB);

  const rows = await db
    .select({
      message: mailMessages,
      workspace: workspaces,
    })
    .from(mailMessages)
    .leftJoin(workspaces, eq(mailMessages.workspaceId, workspaces.id))
    .where(eq(mailMessages.id, id))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return null;
  }

  const inboundByMessageId = await fetchInboundRecordsByMessageIds(c, row.message.messageId ? [row.message.messageId] : []);
  return mapMailMessage(row.message as Record<string, any>, row.workspace?.name ?? null, inboundByMessageId.get(row.message.messageId) ?? null);
}

export async function fetchAdminEmailThreads(c: Context<{ Bindings: Env }>) {
  const entries = await fetchThreadSummaryRows(c);
  return entries.map((entry) => {
    const { messages: _messages, ...thread } = entry;
    return thread;
  });
}

export async function fetchAdminEmailThread(c: Context<{ Bindings: Env }>, id: string) {
  const db = createDb(c.env.DB);
  const threadRows = await db
    .select({
      thread: mailThreads,
      workspace: workspaces,
    })
    .from(mailThreads)
    .leftJoin(workspaces, eq(mailThreads.workspaceId, workspaces.id))
    .where(eq(mailThreads.id, id))
    .limit(1);

  const threadRow = threadRows[0];
  if (!threadRow) {
    return null;
  }

  const messageRows = await db
    .select({ message: mailMessages })
    .from(mailMessages)
    .where(eq(mailMessages.threadId, id))
    .orderBy(asc(mailMessages.createdAt))
    .limit(200);

  const inboundByMessageId = await fetchInboundRecordsByMessageIds(
    c,
    messageRows.map((row) => row.message.messageId).filter((value): value is string => Boolean(value)),
  );
  const messages = messageRows.map((row) =>
    mapMailMessage(row.message as Record<string, any>, threadRow.workspace?.name ?? null, inboundByMessageId.get(row.message.messageId) ?? null),
  );

  return {
    id: threadRow.thread.id,
    subject: messages[messages.length - 1]?.subject ?? threadRow.thread.subjectNormalized,
    subjectNormalized: threadRow.thread.subjectNormalized,
    messageCount: threadRow.thread.messageCount,
    lastMessageAt: threadRow.thread.lastMessageAt,
    createdAt: threadRow.thread.createdAt,
    updatedAt: threadRow.thread.updatedAt,
    workspaceId: threadRow.thread.workspaceId,
    workspaceName: threadRow.workspace?.name ?? null,
    messages,
  };
}

export async function fetchAdminEmailDeliveries(c: Context<{ Bindings: Env }>) {
  const db = createDb(c.env.DB);
  const rows = await db
    .select({
      job: mailDeliveryJobs,
      address: mailAddresses,
      workspace: workspaces,
    })
    .from(mailDeliveryJobs)
    .leftJoin(mailAddresses, eq(mailDeliveryJobs.addressId, mailAddresses.id))
    .leftJoin(workspaces, eq(mailDeliveryJobs.workspaceId, workspaces.id))
    .orderBy(desc(mailDeliveryJobs.createdAt))
    .limit(100);

  return rows.map((row) => mapDeliveryJob(row.job as Record<string, any>, row.address as Record<string, any> | null, row.workspace as Record<string, any> | null));
}

export async function fetchAdminEmailDelivery(c: Context<{ Bindings: Env }>, id: string) {
  const db = createDb(c.env.DB);

  const rows = await db
    .select({
      job: mailDeliveryJobs,
      address: mailAddresses,
      workspace: workspaces,
    })
    .from(mailDeliveryJobs)
    .leftJoin(mailAddresses, eq(mailDeliveryJobs.addressId, mailAddresses.id))
    .leftJoin(workspaces, eq(mailDeliveryJobs.workspaceId, workspaces.id))
    .where(eq(mailDeliveryJobs.id, id))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return null;
  }

  if ('log' in row && row.log) {
    return mapEmailDeliveryLog(row.log as Record<string, any>);
  }

  const delivery = mapDeliveryJob(row.job as Record<string, any> | undefined, row.address as Record<string, any> | null, row.workspace as Record<string, any> | null);
  if (!delivery) {
    return null;
  }

  if (!delivery.providerMessageId) {
    return delivery;
  }

  const logRows = await db
    .select({ log: emailLogs })
    .from(emailLogs)
    .where(eq(emailLogs.providerMessageId, delivery.providerMessageId))
    .limit(1);

  const deliveryLog = logRows[0]?.log ? mapEmailDeliveryLog(logRows[0].log as Record<string, any>) : null;
  return {
    ...delivery,
    deliveryLog,
  };
}

export async function fetchAdminEmailDomains(c: Context<{ Bindings: Env }>) {
  const db = createDb(c.env.DB);
  const rows = await db
    .select({
      domain: mailDomains,
      workspace: workspaces,
    })
    .from(mailDomains)
    .leftJoin(workspaces, eq(mailDomains.workspaceId, workspaces.id))
    .orderBy(desc(mailDomains.updatedAt))
    .limit(100);

  const domainIds = rows.map((row) => row.domain.id);
  const addressRows = domainIds.length > 0
    ? await db
      .select({ address: mailAddresses })
      .from(mailAddresses)
      .where(inArray(mailAddresses.domainId, domainIds))
      .limit(500)
    : [];
  const addressCountByDomain = new Map<string, number>();
  for (const row of addressRows) {
    addressCountByDomain.set(row.address.domainId, (addressCountByDomain.get(row.address.domainId) ?? 0) + 1);
  }

  return rows.map((row) => ({
    id: row.domain.id,
    workspaceId: row.domain.workspaceId,
    workspaceName: row.workspace?.name ?? null,
    domain: row.domain.domain,
    status: row.domain.status,
    verificationStatus: row.domain.verificationStatus,
    dnsRecords: parseAdminJsonValue(row.domain.dnsRecordsJson),
    providerType: row.domain.providerType,
    verifiedAt: row.domain.verifiedAt,
    addressCount: addressCountByDomain.get(row.domain.id) ?? 0,
    createdAt: row.domain.createdAt,
    updatedAt: row.domain.updatedAt,
  }));
}

export async function fetchAdminEmailAddresses(c: Context<{ Bindings: Env }>) {
  const db = createDb(c.env.DB);
  const rows = await db
    .select({
      address: mailAddresses,
      domain: mailDomains,
      workspace: workspaces,
    })
    .from(mailAddresses)
    .leftJoin(mailDomains, eq(mailAddresses.domainId, mailDomains.id))
    .leftJoin(workspaces, eq(mailAddresses.workspaceId, workspaces.id))
    .orderBy(desc(mailAddresses.updatedAt))
    .limit(200);

  return rows.map((row) => ({
    id: row.address.id,
    workspaceId: row.address.workspaceId,
    workspaceName: row.workspace?.name ?? null,
    domainId: row.address.domainId,
    domain: row.domain?.domain ?? getEmailDomain(row.address.address),
    localPart: row.address.localPart ?? getEmailLocalPart(row.address.address),
    address: row.address.address,
    kind: row.address.kind,
    routeType: row.address.routeType,
    routeValue: row.address.routeValue,
    enabled: row.address.enabled === 1,
    verified: row.address.verified === 1,
    defaultReplyTo: row.address.defaultReplyTo === 1,
    createdAt: row.address.createdAt,
    updatedAt: row.address.updatedAt,
  }));
}

export async function fetchAdminEmailOverview(c: Context<{ Bindings: Env }>) {
  const db = createDb(c.env.DB);
  const [inboundCountRows, deliveryCountRows, threadCountRows, domainCountRows, addressCountRows, deliveryStatusRows, recentInbound, recentDeliveries, threadSummaries, domains, addresses] = await Promise.all([
    db.select({ count: sql<number>`count(*)` }).from(mailMessages).where(eq(mailMessages.direction, 'inbound')),
    db.select({ count: sql<number>`count(*)` }).from(mailDeliveryJobs),
    db.select({ count: sql<number>`count(*)` }).from(mailThreads),
    db.select({ count: sql<number>`count(*)` }).from(mailDomains),
    db.select({ count: sql<number>`count(*)` }).from(mailAddresses),
    db.select({
      status: mailDeliveryJobs.status,
      count: sql<number>`count(*)`,
    }).from(mailDeliveryJobs).groupBy(mailDeliveryJobs.status),
    fetchAdminInboxMessages(c, null),
    fetchAdminEmailDeliveries(c),
    fetchThreadSummaryRows(c),
    fetchAdminEmailDomains(c),
    fetchAdminEmailAddresses(c),
  ]);
  const deliveryStatusBreakdown = deliveryStatusRows.map((row) => ({
    status: row.status,
    count: row.count,
  }));
  const backlogStatuses = new Set(['queued', 'processing']);
  const queueBacklog = deliveryStatusBreakdown
    .filter((entry) => backlogStatuses.has(entry.status))
    .reduce((sum, entry) => sum + entry.count, 0);

  return {
    counts: {
      inboundMessages: inboundCountRows[0]?.count ?? 0,
      inbox: inboundCountRows[0]?.count ?? 0,
      outboundDeliveries: deliveryCountRows[0]?.count ?? 0,
      deliveries: deliveryCountRows[0]?.count ?? 0,
      threads: threadCountRows[0]?.count ?? 0,
      domains: domainCountRows[0]?.count ?? 0,
      addresses: addressCountRows[0]?.count ?? 0,
      queueBacklog,
      queued: queueBacklog,
    },
    deliveryStatusBreakdown,
    inbox: recentInbound.slice(0, 5),
    recentInbox: recentInbound.slice(0, 5),
    recentInbound: recentInbound.slice(0, 5),
    threads: threadSummaries.slice(0, 5).map((entry) => {
      const { messages: _messages, ...thread } = entry;
      return thread;
    }),
    recentThreads: threadSummaries.slice(0, 5).map((entry) => {
      const { messages: _messages, ...thread } = entry;
      return thread;
    }),
    deliveries: recentDeliveries.slice(0, 5),
    recentDeliveries: recentDeliveries.slice(0, 5),
    domains: domains.slice(0, 5),
    recentDomains: domains.slice(0, 5),
    addresses: addresses.slice(0, 5),
    recentAddresses: addresses.slice(0, 5),
  };
}

export async function fetchAdminSystemOverview(c: Context<{ Bindings: Env }>) {
  const db = createDb(c.env.DB);

  const [
    totalUsers,
    totalSessions,
    totalClients,
    totalTenants,
    totalWorkspaces,
    totalAuditLogs,
    totalWebhooks,
    superAdmins,
    recentUsers,
    recentActivity,
  ] = await Promise.all([
    db.select({ count: sql<number>`count(*)` }).from(users),
    db.select({ count: sql<number>`count(*)` }).from(sessions),
    db.select({ count: sql<number>`count(*)` }).from(oauthClients),
    db.select({ count: sql<number>`count(*)` }).from(tenants),
    db.select({ count: sql<number>`count(*)` }).from(workspaces),
    db.select({ count: sql<number>`count(*)` }).from(auditLogs),
    db.select({ count: sql<number>`count(*)` }).from(webhooks),
    db.select({ count: sql<number>`count(*)` }).from(users).where(eq(users.role, 'super_admin')),
    db.select().from(users).orderBy(desc(users.createdAt)).limit(5),
    db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(10),
  ]);

  const roleDistribution = await db.select({
    role: users.role,
    count: sql<number>`count(*)`,
  }).from(users).groupBy(users.role);

  const workspaceTypes = await db.select({
    type: workspaces.type,
    count: sql<number>`count(*)`,
  }).from(workspaces).groupBy(workspaces.type);

  return {
    counts: {
      totalUsers: totalUsers[0].count,
      totalSessions: totalSessions[0].count,
      totalClients: totalClients[0].count,
      totalTenants: totalTenants[0].count,
      totalWorkspaces: totalWorkspaces[0].count,
      totalAuditLogs: totalAuditLogs[0].count,
      totalWebhooks: totalWebhooks[0].count,
      superAdmins: superAdmins[0].count,
    },
    recentUsers,
    recentActivity,
    roleDistribution,
    workspaceTypes,
  };
}
