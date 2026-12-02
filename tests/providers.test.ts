import { describe, it, expect } from 'vitest';
import { getProvider } from '../src/providers';
import { PROVIDER_ENDPOINTS, DEFAULT_SCOPES } from '../src/providers/base';

describe('Provider Factory', () => {
    it('should return GitHubProvider for "github"', () => {
        const provider = getProvider('github');
        expect(provider).not.toBeNull();
        expect(provider!.type).toBe('github');
    });

    it('should return GoogleProvider for "google"', () => {
        const provider = getProvider('google');
        expect(provider).not.toBeNull();
        expect(provider!.type).toBe('google');
    });

    it('should return MicrosoftProvider for "microsoft"', () => {
        const provider = getProvider('microsoft');
        expect(provider).not.toBeNull();
        expect(provider!.type).toBe('microsoft');
    });

    it('should return OrcidProvider for "orcid"', () => {
        const provider = getProvider('orcid');
        expect(provider).not.toBeNull();
        expect(provider!.type).toBe('orcid');
    });

    it('should return null for unknown provider', () => {
        const provider = getProvider('facebook');
        expect(provider).toBeNull();
    });

    it('should return null for empty string', () => {
        const provider = getProvider('');
        expect(provider).toBeNull();
    });
});

describe('Provider Authorization URLs', () => {
    const baseConfig = {
        clientId: 'test-client-id',
        clientSecret: 'test-client-secret',
        redirectUri: 'https://example.com/callback',
    };
    const state = 'test-state-12345';
    const codeChallenge = 'test-code-challenge-abc';

    describe('GitHubProvider', () => {
        it('should generate correct authorization URL', () => {
            const provider = getProvider('github')!;
            const url = provider.getAuthorizationUrl(baseConfig, state, codeChallenge);

            expect(url).toContain(PROVIDER_ENDPOINTS.github.authorization);
            expect(url).toContain(`client_id=${baseConfig.clientId}`);
            expect(url).toContain(`state=${state}`);
            expect(url).toContain('allow_signup=true');
        });

        it('should include default scopes', () => {
            const provider = getProvider('github')!;
            const url = provider.getAuthorizationUrl(baseConfig, state);
            // URLSearchParams encodes spaces as '+', not '%20'
            expect(url).toContain('scope=read%3Auser+user%3Aemail');
        });
    });

    describe('GoogleProvider', () => {
        it('should generate correct authorization URL', () => {
            const provider = getProvider('google')!;
            const url = provider.getAuthorizationUrl(baseConfig, state, codeChallenge);

            expect(url).toContain(PROVIDER_ENDPOINTS.google.authorization);
            expect(url).toContain(`client_id=${baseConfig.clientId}`);
            expect(url).toContain(`state=${state}`);
            expect(url).toContain('access_type=offline');
            expect(url).toContain('prompt=consent');
        });

        it('should include PKCE when code_challenge is provided', () => {
            const provider = getProvider('google')!;
            const url = provider.getAuthorizationUrl(baseConfig, state, codeChallenge);
            expect(url).toContain(`code_challenge=${codeChallenge}`);
            expect(url).toContain('code_challenge_method=S256');
        });

        it('should not include PKCE when no code_challenge', () => {
            const provider = getProvider('google')!;
            const url = provider.getAuthorizationUrl(baseConfig, state);
            expect(url).not.toContain('code_challenge');
        });
    });

    describe('MicrosoftProvider', () => {
        it('should generate correct authorization URL', () => {
            const provider = getProvider('microsoft')!;
            const url = provider.getAuthorizationUrl(baseConfig, state, codeChallenge);

            expect(url).toContain(PROVIDER_ENDPOINTS.microsoft.authorization);
            expect(url).toContain(`client_id=${baseConfig.clientId}`);
            expect(url).toContain('response_mode=query');
        });

        it('should include PKCE when provided', () => {
            const provider = getProvider('microsoft')!;
            const url = provider.getAuthorizationUrl(baseConfig, state, codeChallenge);
            expect(url).toContain(`code_challenge=${codeChallenge}`);
            expect(url).toContain('code_challenge_method=S256');
        });
    });

    describe('OrcidProvider', () => {
        it('should generate correct authorization URL', () => {
            const provider = getProvider('orcid')!;
            const url = provider.getAuthorizationUrl(baseConfig, state);

            expect(url).toContain(PROVIDER_ENDPOINTS.orcid.authorization);
            expect(url).toContain(`client_id=${baseConfig.clientId}`);
            expect(url).toContain(`state=${state}`);
        });

        it('should include ORCID default scopes', () => {
            const provider = getProvider('orcid')!;
            const url = provider.getAuthorizationUrl(baseConfig, state);
            // ORCID scope is /authenticate which needs URL encoding
            expect(url).toContain('scope=');
        });
    });
});

describe('Provider Endpoints', () => {
    it('should have valid GitHub endpoints', () => {
        expect(PROVIDER_ENDPOINTS.github.authorization).toContain('github.com');
        expect(PROVIDER_ENDPOINTS.github.token).toContain('github.com');
        expect(PROVIDER_ENDPOINTS.github.userinfo).toContain('api.github.com');
    });

    it('should have valid Google endpoints', () => {
        expect(PROVIDER_ENDPOINTS.google.authorization).toContain('google.com');
        expect(PROVIDER_ENDPOINTS.google.token).toContain('googleapis.com');
        expect(PROVIDER_ENDPOINTS.google.userinfo).toContain('googleapis.com');
    });

    it('should have valid Microsoft endpoints', () => {
        expect(PROVIDER_ENDPOINTS.microsoft.authorization).toContain('microsoft');
        expect(PROVIDER_ENDPOINTS.microsoft.token).toContain('microsoft');
        expect(PROVIDER_ENDPOINTS.microsoft.userinfo).toContain('microsoft');
    });

    it('should have valid ORCID endpoints', () => {
        expect(PROVIDER_ENDPOINTS.orcid.authorization).toContain('orcid.org');
        expect(PROVIDER_ENDPOINTS.orcid.token).toContain('orcid.org');
    });
});

describe('Default Scopes', () => {
    it('should have github scopes', () => {
        expect(DEFAULT_SCOPES.github).toContain('read:user');
        expect(DEFAULT_SCOPES.github).toContain('user:email');
    });

    it('should have google scopes', () => {
        expect(DEFAULT_SCOPES.google).toContain('openid');
        expect(DEFAULT_SCOPES.google).toContain('email');
        expect(DEFAULT_SCOPES.google).toContain('profile');
    });

    it('should have microsoft scopes', () => {
        expect(DEFAULT_SCOPES.microsoft).toContain('openid');
        expect(DEFAULT_SCOPES.microsoft).toContain('email');
    });

    it('should have orcid scopes', () => {
        expect(DEFAULT_SCOPES.orcid.length).toBeGreaterThan(0);
    });
});
