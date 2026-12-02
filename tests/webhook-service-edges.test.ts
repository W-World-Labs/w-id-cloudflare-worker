import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

function createMockDb() {
  const updateSetMock = vi.fn(() => ({
    where: vi.fn().mockResolvedValue(undefined),
  }));
  const insertValuesMock = vi.fn().mockResolvedValue(undefined);

  return {
    select: vi.fn().mockReturnThis(),
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockResolvedValue([]),
    update: vi.fn(() => ({
      set: updateSetMock,
    })),
    insert: vi.fn(() => ({
      values: insertValuesMock,
    })),
    set: vi.fn().mockReturnThis(),
    values: insertValuesMock,
    _updateSetMock: updateSetMock,
    _insertValuesMock: insertValuesMock,
  } as any;
}

describe('WebhookService edge cases', () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  it('increments failureCount after a non-2xx response', async () => {
    const { WebhookService } = await import('../src/services/webhook');
    const db = createMockDb();
    db.where.mockResolvedValueOnce([
      {
        id: 'wh-1',
        url: 'https://hook.example.com',
        secretHash: 'secret',
        events: '["user.created"]',
        enabled: 1,
        failureCount: 2,
      },
    ]);
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 503,
      text: async () => 'service unavailable',
    });
    const sleepSpy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((cb: TimerHandler) => {
      if (typeof cb === 'function') cb();
      return 0 as any;
    }) as any);

    try {
      const service = new WebhookService(db);
      await service.trigger('tenant-1', 'user.created', { userId: 'u1' });

      expect(db._updateSetMock).toHaveBeenCalledWith(expect.objectContaining({
        failureCount: 3,
        lastTriggeredAt: expect.any(Number),
        updatedAt: expect.any(Number),
      }));
      expect(db._insertValuesMock).toHaveBeenCalledWith(expect.objectContaining({
        success: 0,
        statusCode: 503,
        attempts: 3,
      }));
    } finally {
      sleepSpy.mockRestore();
    }
  });

  it('disables a webhook once a failed attempt crosses the threshold', async () => {
    const { WebhookService } = await import('../src/services/webhook');
    const db = createMockDb();
    db.where.mockResolvedValueOnce([
      {
        id: 'wh-2',
        url: 'https://hook.example.com',
        secretHash: 'secret',
        events: '["user.updated"]',
        enabled: 1,
        failureCount: 9,
      },
    ]);
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      text: async () => 'internal error',
    });
    const sleepSpy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((cb: TimerHandler) => {
      if (typeof cb === 'function') cb();
      return 0 as any;
    }) as any);

    try {
      const service = new WebhookService(db);
      await service.trigger('tenant-1', 'user.updated', { userId: 'u2' });

      expect(db.update).toHaveBeenCalledTimes(2);
      expect(db._updateSetMock).toHaveBeenNthCalledWith(2, expect.objectContaining({
        enabled: 0,
        updatedAt: expect.any(Number),
      }));
    } finally {
      sleepSpy.mockRestore();
    }
  });

  it('emits the expected payload shape and signature headers', async () => {
    const { WebhookService } = await import('../src/services/webhook');
    const db = createMockDb();
    db.where.mockResolvedValueOnce([
      {
        id: 'wh-3',
        url: 'https://hook.example.com',
        secretHash: 'secret',
        events: '["session.deleted"]',
        enabled: 1,
        failureCount: 0,
      },
    ]);
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => 'ok',
    });

    const service = new WebhookService(db);
    const data = { sessionId: 'sess-1', reason: 'logout' };
    await service.trigger('tenant-1', 'session.deleted', data);

    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe('https://hook.example.com');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual(expect.objectContaining({
      'Content-Type': 'application/json',
      'X-Webhook-Event': 'session.deleted',
      'X-Webhook-Signature': expect.any(String),
      'X-Webhook-Timestamp': expect.any(String),
      'X-Webhook-Attempt': '1',
    }));
    expect(JSON.parse(init.body as string)).toEqual(expect.objectContaining({
      event: 'session.deleted',
      data,
      timestamp: expect.any(Number),
    }));
  });

  it('keeps webhook delivery best-effort when one hook throws while logging', async () => {
    const { WebhookService } = await import('../src/services/webhook');
    const db = createMockDb();
    db.where.mockResolvedValueOnce([
      {
        id: 'wh-4a',
        url: 'https://hook-a.example.com',
        secretHash: 'secret-a',
        events: '["user.deleted"]',
        enabled: 1,
        failureCount: 0,
      },
      {
        id: 'wh-4b',
        url: 'https://hook-b.example.com',
        secretHash: 'secret-b',
        events: '["user.deleted"]',
        enabled: 1,
        failureCount: 0,
      },
    ]);

    mockFetch
      .mockResolvedValueOnce({ ok: true, status: 200, text: async () => 'ok' })
      .mockResolvedValueOnce({ ok: true, status: 200, text: async () => 'ok' });
    db._insertValuesMock
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('log write failed'));

    const service = new WebhookService(db);

    await expect(service.trigger('tenant-1', 'user.deleted', { userId: 'u3' })).resolves.toBeUndefined();
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });
});
