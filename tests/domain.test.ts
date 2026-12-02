import { describe, it, expect } from 'vitest';
import { DEFAULT_TENANT_ID } from '../src/middleware/domain';

describe('Domain Middleware', () => {
    describe('DEFAULT_TENANT_ID', () => {
        it('should be "default"', () => {
            expect(DEFAULT_TENANT_ID).toBe('default');
        });

        it('should be a non-empty string', () => {
            expect(typeof DEFAULT_TENANT_ID).toBe('string');
            expect(DEFAULT_TENANT_ID.length).toBeGreaterThan(0);
        });
    });
});
