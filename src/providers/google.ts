import type { OAuthProvider, OAuthProviderConfig, OAuthTokenResponse, OAuthUserProfile } from './base';
import { PROVIDER_ENDPOINTS, DEFAULT_SCOPES } from './base';

export class GoogleProvider implements OAuthProvider {
    type = 'google' as const;

    getAuthorizationUrl(config: OAuthProviderConfig, state: string, codeChallenge?: string): string {
        const params = new URLSearchParams({
            client_id: config.clientId,
            redirect_uri: config.redirectUri,
            scope: (config.scopes ?? DEFAULT_SCOPES.google).join(' '),
            state,
            response_type: 'code',
            access_type: 'offline',
            prompt: 'consent',
        });

        // PKCE support
        if (codeChallenge) {
            params.set('code_challenge', codeChallenge);
            params.set('code_challenge_method', 'S256');
        }

        return `${PROVIDER_ENDPOINTS.google.authorization}?${params}`;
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

        const response = await fetch(PROVIDER_ENDPOINTS.google.token, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
            },
            body,
        });

        if (!response.ok) {
            const error = await response.text();
            throw new Error(`Google token exchange failed: ${error}`);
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
        const response = await fetch(PROVIDER_ENDPOINTS.google.userinfo, {
            headers: {
                'Authorization': `Bearer ${accessToken}`,
            },
        });

        if (!response.ok) {
            throw new Error(`Google user info failed: ${response.status}`);
        }

        const user = await response.json() as {
            id: string;
            email: string;
            name: string;
            picture: string;
            verified_email: boolean;
        };

        if (!user.verified_email) {
            throw new Error('Google email not verified');
        }

        return {
            id: user.id,
            email: user.email,
            name: user.name,
            avatar: user.picture,
            raw: user as unknown as Record<string, unknown>,
        };
    }
}
