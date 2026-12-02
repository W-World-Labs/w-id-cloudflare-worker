import { describe, it, expect } from 'vitest';
import fs from 'node:fs';

describe('Versioning policy', () => {
    it('should expose a single runtime APP_VERSION source', async () => {
        const { APP_VERSION } = await import('../src/version');
        const pkg = JSON.parse(fs.readFileSync('./package.json', 'utf-8'));
        expect(APP_VERSION).toBe(pkg.version);
    });

    it('health endpoint should use APP_VERSION (no hardcoded version)', () => {
        const code = fs.readFileSync('./src/index.ts', 'utf-8');
        expect(code).toContain("import { APP_VERSION } from './version'");
        expect(code).toContain('version: APP_VERSION');
        expect(code).not.toContain("version: '1.0.0'");
    });

    it('SDK route should use APP_VERSION (no hardcoded 1.0.0)', () => {
        const code = fs.readFileSync('./src/routes/sdk.ts', 'utf-8');
        expect(code).toContain("import { APP_VERSION } from '../version'");
        expect(code).toContain("version: '${appVersion}'");
        expect(code).not.toContain("version: '1.0.0'");
    });
});

