import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const rootDir = join(__dirname, '..');
const text = (path: string) => readFileSync(join(rootDir, path), 'utf-8');

describe('sdk package alias migration', () => {
    it('keeps the legacy @ssoauth/js package and no longer carries the dropped @w-id/sdk re-publisher', () => {
        // The canonical @w-id/sdk is now published from the identity-w-id repo to
        // the gitea npm registry. The local sdk-obscura/ re-package was a duplicate
        // publisher and has been removed, so this repo must not ship it any more.
        expect(existsSync(join(rootDir, 'sdk', 'package.json'))).toBe(true);
        expect(existsSync(join(rootDir, 'sdk-obscura'))).toBe(false);

        const legacyPkg = JSON.parse(text('sdk/package.json'));
        expect(legacyPkg.name).toBe('@ssoauth/js');
    });

    it('version sync no longer references the dropped alias package', () => {
        const sync = text('scripts/sync-version.mjs');

        expect(sync).not.toContain('sdk-obscura');
        expect(sync).not.toContain('obscuraSdkPkgPath');
        // The legacy sdk/ package is still version-synced from the root package.json.
        expect(sync).toContain("'sdk', 'package.json'");
    });

    it('documents @w-id/sdk as preferred while keeping @ssoauth/js as the legacy name', () => {
        const docs = text('src/routes/docs.ts');
        const readme = text('README.md');

        expect(docs).toContain('@w-id/sdk');
        expect(docs).toContain('@ssoauth/js');
        expect(docs).toContain('legacy package name');

        expect(readme).toContain('@w-id/sdk');
        expect(readme).toContain('@ssoauth/js');
        // The stale sibling directory must not be advertised any more.
        expect(readme).not.toContain('sdk-obscura/');
    });
});
