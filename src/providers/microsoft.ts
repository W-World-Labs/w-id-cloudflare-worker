import type { OAuthProvider, OAuthProviderConfig, OAuthTokenResponse, OAuthUserProfile } from './base';
import { PROVIDER_ENDPOINTS, DEFAULT_SCOPES } from './base';

export class MicrosoftProvider implements OAuthProvider {
    type = 'microsoft' as const;

    getAuthorizationUrl(config: OAuthProviderConfig, state: string, codeChallenge?: string): string {
        const params = new URLSearchParams({
            client_id: config.clientId,
            redirect_uri: config.redirectUri,
            scope: (config.scopes ?? DEFAULT_SCOPES.microsoft).join(' '),
            state,
            response_type: 'code',
            response_mode: 'query',
        });

        // PKCE support
        if (codeChallenge) {
            params.set('code_challenge', codeChallenge);
            params.set('code_challenge_method', 'S256');
        }

        return `${PROVIDER_ENDPOINTS.microsoft.authorization}?${params}`;
    }

    async exchangeCode(config: OAuthProviderConfig, code: string, codeVerifier?: string): Promise<OAuthTokenResponse> {
        const body = new URLSearchParams({
            client_id: config.clientId,
            client_secret: config.clientSecret,
            code,
            redirect_uri: config.redirectUri,
            grant_type: 'authorization_code',
        });

        if (codeVerifier) {
            body.set('code_verifier', codeVerifier);
        }

        const response = await fetch(PROVIDER_ENDPOINTS.microsoft.token, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
            },
            body,
        });

        if (!response.ok) {
            const error = await response.text();
            throw new Error(`Microsoft token exchange failed: ${error}`);
        }

        const data = await response.json() as {
            access_token: string;
            refresh_token?: string;
            expires_in: number;
            token_type: string;
            id_token?: string;
        };

        return {
            accessToken: data.access_token,
            refreshToken: data.refresh_token,
            expiresIn: data.expires_in,
            tokenType: data.token_type,
            idToken: data.id_token,
        };
    }

    async getUserProfile(accessToken: string): Promise<OAuthUserProfile> {
        const response = await fetch(PROVIDER_ENDPOINTS.microsoft.userinfo, {
            headers: {
                'Authorization': `Bearer ${accessToken}`,
            },
        });

        if (!response.ok) {
            throw new Error(`Microsoft user info failed: ${response.status}`);
        }

        const user = await response.json() as {
            id: string;
            mail: string | null;
            userPrincipalName: string;
            displayName: string;
        };

        // Microsoft may return email in 'mail' or 'userPrincipalName'
        const email = user.mail ?? user.userPrincipalName;
        if (!email || !email.includes('@')) {
            throw new Error('Could not get email from Microsoft');
        }

        // Fetch profile photo
        let avatar: string | undefined;
        try {
            const photoResponse = await fetch('https://graph.microsoft.com/v1.0/me/photo/$value', {
                headers: {
                    'Authorization': `Bearer ${accessToken}`,
                },
            });
            if (photoResponse.ok) {
                const blob = await photoResponse.arrayBuffer();
                const base64 = btoa(String.fromCharCode(...new Uint8Array(blob)));
                avatar = `data:image/jpeg;base64,${base64}`;
            }
        } catch {
            // Photo not available
        }

        return {
            id: user.id,
            email,
            name: user.displayName,
            avatar,
            raw: user as unknown as Record<string, unknown>,
        };
    }
}
