import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const rootDir = join(__dirname, '..');
const file = (path: string) => readFileSync(join(rootDir, path), 'utf-8');

describe('react admin runtime adoption', () => {
    it('uses shared runtime hooks in layout and workspace switcher', () => {
        expect(file('ui/src/components/Layout.tsx')).toContain('useAdminRuntime');
        expect(file('ui/src/components/WorkspaceSwitcher.tsx')).toContain('useAdminRuntime');
        expect(file('ui/src/components/WorkspaceSwitcher.tsx')).not.toContain("fetch('/api/workspaces'");
    });

    it('mounts the runtime provider at the app root', () => {
        expect(file('ui/src/main.tsx')).toContain('AdminRuntimeProvider');
    });
});
