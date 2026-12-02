import type { R2Bucket } from '@cloudflare/workers-types';

/**
 * R2 Storage Service
 * Handles file uploads for avatars, tenant logos, and other assets
 */
export class StorageService {
    constructor(private bucket: R2Bucket) { }

    /**
     * Upload a file to R2
     */
    async upload(
        key: string,
        data: ArrayBuffer | ReadableStream | string,
        options?: {
            contentType?: string;
            customMetadata?: Record<string, string>;
        }
    ): Promise<string> {
        await this.bucket.put(key, data, {
            httpMetadata: options?.contentType
                ? { contentType: options.contentType }
                : undefined,
            customMetadata: options?.customMetadata,
        });
        return key;
    }

    /**
     * Upload user avatar
     */
    async uploadAvatar(
        userId: string,
        data: ArrayBuffer,
        contentType: string
    ): Promise<string> {
        const ext = contentType.split('/')[1] || 'jpg';
        const key = `avatars/${userId}.${ext}`;
        await this.upload(key, data, { contentType });
        return key;
    }

    /**
     * Upload workspace logo
     */
    async uploadWorkspaceLogo(
        workspaceId: string,
        data: ArrayBuffer,
        contentType: string
    ): Promise<string> {
        const ext = contentType.split('/')[1] || 'png';
        const key = `workspaces/${workspaceId}/logo.${ext}`;
        await this.upload(key, data, { contentType });
        return key;
    }

    /** @deprecated Use uploadWorkspaceLogo */
    async uploadTenantLogo(tenantId: string, data: ArrayBuffer, contentType: string): Promise<string> {
        return this.uploadWorkspaceLogo(tenantId, data, contentType);
    }

    /**
     * Get a file from R2
     */
    async get(key: string): Promise<R2ObjectBody | null> {
        return this.bucket.get(key);
    }

    /**
     * Delete a file from R2
     */
    async delete(key: string): Promise<void> {
        await this.bucket.delete(key);
    }

    /**
     * Generate a public URL for an asset (requires public bucket or signed URL)
     */
    getPublicUrl(key: string, baseUrl: string): string {
        return `${baseUrl}/assets/${key}`;
    }
}

// Type for R2 object body
type R2ObjectBody = Awaited<ReturnType<R2Bucket['get']>>;
