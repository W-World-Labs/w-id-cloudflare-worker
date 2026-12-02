import { describe, it, expect, vi } from 'vitest';
import { StorageService } from '../src/services/storage';

describe('StorageService', () => {
    function createMockBucket() {
        const storage = new Map<string, { data: any; metadata: any }>();
        return {
            put: vi.fn().mockImplementation(async (key: string, data: any, opts?: any) => {
                storage.set(key, { data, metadata: opts });
            }),
            get: vi.fn().mockImplementation(async (key: string) => {
                return storage.has(key) ? storage.get(key) : null;
            }),
            delete: vi.fn().mockImplementation(async (key: string) => {
                storage.delete(key);
            }),
            _storage: storage,
        } as any;
    }

    describe('upload', () => {
        it('should put file to R2 bucket', async () => {
            const bucket = createMockBucket();
            const service = new StorageService(bucket);

            const key = await service.upload('test/file.txt', 'hello world', {
                contentType: 'text/plain',
            });

            expect(key).toBe('test/file.txt');
            expect(bucket.put).toHaveBeenCalledWith(
                'test/file.txt',
                'hello world',
                expect.objectContaining({
                    httpMetadata: { contentType: 'text/plain' },
                })
            );
        });

        it('should upload without content type', async () => {
            const bucket = createMockBucket();
            const service = new StorageService(bucket);

            const key = await service.upload('files/data.bin', new ArrayBuffer(0));
            expect(key).toBe('files/data.bin');
            expect(bucket.put).toHaveBeenCalled();
        });

        it('should upload with custom metadata', async () => {
            const bucket = createMockBucket();
            const service = new StorageService(bucket);

            await service.upload('file.dat', 'data', {
                customMetadata: { uploadedBy: 'user-123' },
            });

            expect(bucket.put).toHaveBeenCalledWith(
                'file.dat',
                'data',
                expect.objectContaining({
                    customMetadata: { uploadedBy: 'user-123' },
                })
            );
        });
    });

    describe('uploadAvatar', () => {
        it('should store avatar with correct key pattern', async () => {
            const bucket = createMockBucket();
            const service = new StorageService(bucket);

            const key = await service.uploadAvatar('user-abc', new ArrayBuffer(100), 'image/png');
            expect(key).toBe('avatars/user-abc.png');
            expect(bucket.put).toHaveBeenCalled();
        });

        it('should handle jpeg content type', async () => {
            const bucket = createMockBucket();
            const service = new StorageService(bucket);

            const key = await service.uploadAvatar('user-def', new ArrayBuffer(50), 'image/jpeg');
            expect(key).toBe('avatars/user-def.jpeg');
        });

        it('should default to jpg extension for unknown type', async () => {
            const bucket = createMockBucket();
            const service = new StorageService(bucket);

            const key = await service.uploadAvatar('user-ghi', new ArrayBuffer(50), 'image');
            expect(key).toBe('avatars/user-ghi.jpg');
        });
    });

    describe('uploadWorkspaceLogo', () => {
        it('should store logo with correct key pattern', async () => {
            const bucket = createMockBucket();
            const service = new StorageService(bucket);

            const key = await service.uploadWorkspaceLogo('ws-123', new ArrayBuffer(200), 'image/svg+xml');
            expect(key).toBe('workspaces/ws-123/logo.svg+xml');
            expect(bucket.put).toHaveBeenCalled();
        });

        it('should default to png extension', async () => {
            const bucket = createMockBucket();
            const service = new StorageService(bucket);

            const key = await service.uploadWorkspaceLogo('ws-456', new ArrayBuffer(100), 'image');
            expect(key).toBe('workspaces/ws-456/logo.png');
        });
    });

    describe('get', () => {
        it('should return file from bucket', async () => {
            const bucket = createMockBucket();
            const service = new StorageService(bucket);

            // Pre-populate
            await service.upload('test.txt', 'content');

            bucket.get.mockResolvedValueOnce({ data: 'content' });
            const result = await service.get('test.txt');
            expect(result).toBeDefined();
        });

        it('should return null for non-existent file', async () => {
            const bucket = createMockBucket();
            const service = new StorageService(bucket);

            bucket.get.mockResolvedValueOnce(null);
            const result = await service.get('nonexistent.txt');
            expect(result).toBeNull();
        });
    });

    describe('delete', () => {
        it('should call bucket.delete', async () => {
            const bucket = createMockBucket();
            const service = new StorageService(bucket);

            await service.delete('test.txt');
            expect(bucket.delete).toHaveBeenCalledWith('test.txt');
        });
    });

    describe('getPublicUrl', () => {
        it('should generate correct public URL', () => {
            const bucket = createMockBucket();
            const service = new StorageService(bucket);

            const url = service.getPublicUrl('avatars/user.png', 'https://id.example.com');
            expect(url).toBe('https://id.example.com/assets/avatars/user.png');
        });

        it('should not double-slash base URL', () => {
            const bucket = createMockBucket();
            const service = new StorageService(bucket);

            const url = service.getPublicUrl('file.txt', 'https://example.com');
            expect(url).toBe('https://example.com/assets/file.txt');
            expect(url).not.toContain('//assets');
        });
    });

    describe('uploadTenantLogo (deprecated)', () => {
        it('should delegate to uploadWorkspaceLogo', async () => {
            const bucket = createMockBucket();
            const service = new StorageService(bucket);

            const key = await service.uploadTenantLogo('tenant-1', new ArrayBuffer(50), 'image/png');
            expect(key).toBe('workspaces/tenant-1/logo.png');
        });
    });
});
