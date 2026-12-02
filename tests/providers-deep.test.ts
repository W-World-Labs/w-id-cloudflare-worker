import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

describe('GitHub Provider — exchangeCode & getUserProfile', () => {
    beforeEach(() => { mockFetch.mockReset(); });

    it('exchangeCode: should POST to GitHub token endpoint and return access token', async () => {
        const { GitHubProvider } = await import('../src/providers/github');
        const provider = new GitHubProvider();

        mockFetch.mockResolvedValueOnce({
            ok: true,
            json: async () => ({ access_token: 'gho_abc123', token_type: 'bearer', scope: 'user:email' }),
        });

        const config = { clientId: 'id', clientSecret: 'secret', redirectUri: 'https://example.com/cb' };
        const result = await provider.exchangeCode(config, 'auth_code_123');

        expect(result.accessToken).toBe('gho_abc123');
        expect(result.tokenType).toBe('bearer');
        expect(mockFetch).toHaveBeenCalledWith(
            expect.stringContaining('github.com'),
            expect.objectContaining({ method: 'POST' })
        );
    });

    it('exchangeCode: should throw on HTTP error', async () => {
        const { GitHubProvider } = await import('../src/providers/github');
        const provider = new GitHubProvider();

        mockFetch.mockResolvedValueOnce({ ok: false, status: 401 });

        const config = { clientId: 'id', clientSecret: 'secret', redirectUri: 'https://example.com/cb' };
        await expect(provider.exchangeCode(config, 'bad_code')).rejects.toThrow('GitHub token exchange failed');
    });

    it('exchangeCode: should throw on OAuth error in response body', async () => {
        const { GitHubProvider } = await import('../src/providers/github');
        const provider = new GitHubProvider();

        mockFetch.mockResolvedValueOnce({
            ok: true,
            json: async () => ({ error: 'bad_verification_code', error_description: 'The code is invalid' }),
        });

        const config = { clientId: 'id', clientSecret: 'secret', redirectUri: 'https://example.com/cb' };
        await expect(provider.exchangeCode(config, 'bad_code')).rejects.toThrow('GitHub OAuth error');
    });

    it('getUserProfile: should fetch user info and return profile', async () => {
        const { GitHubProvider } = await import('../src/providers/github');
        const provider = new GitHubProvider();

        mockFetch.mockResolvedValueOnce({
            ok: true,
            json: async () => ({
                id: 12345,
                login: 'testuser',
                email: 'test@github.example',
                name: 'Test User',
                avatar_url: 'https://avatars.example.test/u/12345',
            }),
        });

        const profile = await provider.getUserProfile('gho_token');
        expect(profile.id).toBe('testuser'); // GitHub uses login, not numeric id
        expect(profile.email).toBe('test@github.example');
        expect(profile.name).toBe('Test User');
        expect(profile.avatar).toContain('avatars.example.test');
    });

    it('getUserProfile: should fetch private email if user.email is null', async () => {
        const { GitHubProvider } = await import('../src/providers/github');
        const provider = new GitHubProvider();

        // First call: user info (email is null)
        mockFetch.mockResolvedValueOnce({
            ok: true,
            json: async () => ({
                id: 99, login: 'privateuser', email: null, name: 'Private', avatar_url: 'https://example.com/a.png',
            }),
        });
        // Second call: emails endpoint
        mockFetch.mockResolvedValueOnce({
            ok: true,
            json: async () => [
                { email: 'secondary@example.com', primary: false, verified: true },
                { email: 'primary@example.com', primary: true, verified: true },
            ],
        });

        const profile = await provider.getUserProfile('gho_token');
        expect(profile.email).toBe('primary@example.com');
        expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it('getUserProfile: should throw on HTTP error', async () => {
        const { GitHubProvider } = await import('../src/providers/github');
        const provider = new GitHubProvider();

        mockFetch.mockResolvedValueOnce({ ok: false, status: 401, text: async () => 'Unauthorized' });

        await expect(provider.getUserProfile('bad_token')).rejects.toThrow('GitHub user info failed');
    });
});

describe('Google Provider — exchangeCode & getUserProfile', () => {
    beforeEach(() => { mockFetch.mockReset(); });

    it('exchangeCode: should return access token with PKCE code_verifier', async () => {
        const { GoogleProvider } = await import('../src/providers/google');
        const provider = new GoogleProvider();

        mockFetch.mockResolvedValueOnce({
            ok: true,
            json: async () => ({ access_token: 'ya29.xxx', token_type: 'Bearer', expires_in: 3600 }),
        });

        const config = { clientId: 'gid', clientSecret: 'gsecret', redirectUri: 'https://example.com/cb' };
        const result = await provider.exchangeCode(config, 'google_code', 'pkce_verifier_123');

        expect(result.accessToken).toBe('ya29.xxx');
        // Check code_verifier was included
        const calledBody = mockFetch.mock.calls[0][1].body;
        expect(calledBody.toString()).toContain('pkce_verifier_123');
    });

    it('getUserProfile: should fetch from Google userinfo', async () => {
        const { GoogleProvider } = await import('../src/providers/google');
        const provider = new GoogleProvider();

        mockFetch.mockResolvedValueOnce({
            ok: true,
            json: async () => ({
                id: 'google-user-123',
                email: 'user@gmail.example',
                verified_email: true,
                name: 'Google User',
                picture: 'https://lh3.googleusercontent.com/photo',
            }),
        });

        const profile = await provider.getUserProfile('ya29.xxx');
        expect(profile.id).toBe('google-user-123');
        expect(profile.email).toBe('user@gmail.example');
        expect(profile.name).toBe('Google User');
    });
});

describe('Microsoft Provider — exchangeCode & getUserProfile', () => {
    beforeEach(() => { mockFetch.mockReset(); });

    it('exchangeCode: should POST to Microsoft token endpoint', async () => {
        const { MicrosoftProvider } = await import('../src/providers/microsoft');
        const provider = new MicrosoftProvider();

        mockFetch.mockResolvedValueOnce({
            ok: true,
            json: async () => ({ access_token: 'ms_token_xxx', token_type: 'Bearer' }),
        });

        const config = { clientId: 'msid', clientSecret: 'mssecret', redirectUri: 'https://example.com/cb' };
        const result = await provider.exchangeCode(config, 'ms_code');

        expect(result.accessToken).toBe('ms_token_xxx');
    });

    it('getUserProfile: should fetch from Microsoft Graph', async () => {
        const { MicrosoftProvider } = await import('../src/providers/microsoft');
        const provider = new MicrosoftProvider();

        mockFetch.mockResolvedValueOnce({
            ok: true,
            json: async () => ({
                id: 'ms-user-456',
                mail: 'user@outlook.example',
                displayName: 'MS User',
                userPrincipalName: 'user@outlook.example',
            }),
        });

        const profile = await provider.getUserProfile('ms_token_xxx');
        expect(profile.id).toBe('ms-user-456');
        expect(profile.email).toBe('user@outlook.example');
        expect(profile.name).toBe('MS User');
    });
});

describe('ORCID Provider — exchangeCode & getUserProfile', () => {
    beforeEach(() => { mockFetch.mockReset(); });

    it('exchangeCode: should POST to ORCID token endpoint', async () => {
        const { OrcidProvider } = await import('../src/providers/orcid');
        const provider = new OrcidProvider();

        mockFetch.mockResolvedValueOnce({
            ok: true,
            json: async () => ({ access_token: 'orcid_token', token_type: 'bearer', orcid: '0000-0002-1234-5678', name: 'Research User' }),
        });

        const config = { clientId: 'oid', clientSecret: 'osecret', redirectUri: 'https://example.com/cb' };
        const result = await provider.exchangeCode(config, 'orcid_code');

        expect(result.accessToken).toBe('orcid_token');
    });

    it('getUserProfile: should fetch from ORCID /oauth/userinfo', async () => {
        const { OrcidProvider } = await import('../src/providers/orcid');
        const provider = new OrcidProvider();

        // ORCID getUserProfile only takes accessToken, calls /oauth/userinfo
        mockFetch.mockResolvedValueOnce({
            ok: true,
            json: async () => ({
                sub: '0000-0002-1234-5678',
                name: 'Research User',
                given_name: 'Research',
                family_name: 'User',
            }),
        });

        const profile = await provider.getUserProfile('orcid_token');
        expect(profile.id).toBe('0000-0002-1234-5678');
        expect(profile.name).toBe('Research User');
    });
});
