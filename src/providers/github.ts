import type { OAuthProvider, OAuthProviderConfig, OAuthTokenResponse, OAuthUserProfile } from './base';
import { PROVIDER_ENDPOINTS, DEFAULT_SCOPES } from './base';

export class GitHubProvider implements OAuthProvider {
    type = 'github' as const;

    getAuthorizationUrl(config: OAuthProviderConfig, state: string): string {
        const params = new URLSearchParams({
            client_id: config.clientId,
            redirect_uri: config.redirectUri,
            scope: (config.scopes ?? DEFAULT_SCOPES.github).join(' '),
            state,
            allow_signup: 'true',
        });
        return `${PROVIDER_ENDPOINTS.github.authorization}?${params}`;
    }

    async exchangeCode(config: OAuthProviderConfig, code: string): Promise<OAuthTokenResponse> {
        const response = await fetch(PROVIDER_ENDPOINTS.github.token, {
            method: 'POST',
            headers: {
                'Accept': 'application/json',
                'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: new URLSearchParams({
                client_id: config.clientId,
                client_secret: config.clientSecret,
                code,
                redirect_uri: config.redirectUri,
            }),
        });

        if (!response.ok) {
            throw new Error(`GitHub token exchange failed: ${response.status}`);
        }

        const data = await response.json() as {
            access_token: string;
            token_type: string;
            scope: string;
            error?: string;
            error_description?: string;
        };

        if (data.error) {
            throw new Error(`GitHub OAuth error: ${data.error_description || data.error}`);
        }

        return {
            accessToken: data.access_token,
            tokenType: data.token_type,
        };
    }

    async getUserProfile(accessToken: string): Promise<OAuthUserProfile> {
        // Fetch user info
        const userResponse = await fetch(PROVIDER_ENDPOINTS.github.userinfo, {
            headers: {
                'Authorization': `token ${accessToken}`,
                'Accept': 'application/json',
                'User-Agent': 'W-ID',
            },
        });

        if (!userResponse.ok) {
            const errorText = await userResponse.text();
            throw new Error(`GitHub user info failed: ${userResponse.status} - ${errorText}`);
        }

        const user = await userResponse.json() as {
            id: number;
            login: string;
            email: string | null;
            name: string | null;
            avatar_url: string;
        };

        // Email might be private, fetch from emails endpoint
        let email = user.email;
        if (!email) {
            const emailsResponse = await fetch('https://api.github.com/user/emails', {
                headers: {
                    'Authorization': `token ${accessToken}`,
                    'Accept': 'application/json',
                    'User-Agent': 'W-ID',
                },
            });

            if (emailsResponse.ok) {
                const emails = await emailsResponse.json() as Array<{
                    email: string;
                    primary: boolean;
                    verified: boolean;
                }>;
                const primary = emails.find(e => e.primary && e.verified);
                email = primary?.email ?? emails[0]?.email ?? null;
            }
        }

        if (!email) {
            throw new Error('Could not get email from GitHub');
        }

        return {
            id: user.login, // GitHub login (username) for SUPER_ADMIN_GITHUB compatibility
            email,
            name: user.name ?? user.login,
            avatar: user.avatar_url,
            raw: user as unknown as Record<string, unknown>,
        };
    }
}
