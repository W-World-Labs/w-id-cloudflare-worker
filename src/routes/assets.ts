import { Hono } from 'hono';
import type { Env } from '../types';
import { StorageService } from '../services/storage';

const assets = new Hono<{ Bindings: Env }>();

/**
 * GET /assets/*
 * Serve files from R2 storage
 */
assets.get('/*', async (c) => {
    const key = c.req.path.replace('/assets/', '');

    if (!key) {
        return c.json({ error: 'Not found' }, 404);
    }

    const storage = new StorageService(c.env.STORAGE);
    const object = await storage.get(key);

    if (!object) {
        return c.json({ error: 'Not found' }, 404);
    }

    // Get content type from R2 metadata
    const contentType = object.httpMetadata?.contentType ?? 'application/octet-stream';

    // Return with caching headers
    return new Response(object.body, {
        headers: {
            'Content-Type': contentType,
            'Cache-Control': 'public, max-age=31536000, immutable',
            'ETag': object.etag,
        },
    });
});

export { assets };
