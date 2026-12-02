export * from './base';
export { GitHubProvider } from './github';
export { GoogleProvider } from './google';
export { MicrosoftProvider } from './microsoft';
export { OrcidProvider } from './orcid';

import type { OAuthProvider } from './base';
import { GitHubProvider } from './github';
import { GoogleProvider } from './google';
import { MicrosoftProvider } from './microsoft';
import { OrcidProvider } from './orcid';

/**
 * Get provider instance by type
 */
export function getProvider(type: string): OAuthProvider | null {
    switch (type) {
        case 'github':
            return new GitHubProvider();
        case 'google':
            return new GoogleProvider();
        case 'microsoft':
            return new MicrosoftProvider();
        case 'orcid':
            return new OrcidProvider();
        default:
            return null;
    }
}
