import type { OAuthProvider, OAuthProviderConfig, OAuthTokenResponse, OAuthUserProfile } from './base';
import { PROVIDER_ENDPOINTS, DEFAULT_SCOPES } from './base';

export class OrcidProvider implements OAuthProvider {
    type = 'orcid' as const;

    getAuthorizationUrl(config: OAuthProviderConfig, state: string): string {
        const params = new URLSearchParams({
            client_id: config.clientId,
            redirect_uri: config.redirectUri,
            scope: (config.scopes ?? DEFAULT_SCOPES.orcid).join(' '),
            state,
            response_type: 'code',
        });
        return `${PROVIDER_ENDPOINTS.orcid.authorization}?${params}`;
    }

    async exchangeCode(config: OAuthProviderConfig, code: string): Promise<OAuthTokenResponse> {
        const response = await fetch(PROVIDER_ENDPOINTS.orcid.token, {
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
                grant_type: 'authorization_code',
            }),
        });

        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`ORCID token exchange failed: ${response.status} - ${errorText}`);
        }

        const data = await response.json() as {
            access_token: string;
            token_type: string;
            refresh_token?: string;
            expires_in?: number;
            orcid: string;
            name?: string;
            error?: string;
            error_description?: string;
        };

        if (data.error) {
            throw new Error(`ORCID OAuth error: ${data.error_description || data.error}`);
        }

        // ORCID returns user info in token response
        // Store orcid and name in token for later use
        return {
            accessToken: data.access_token,
            tokenType: data.token_type,
            refreshToken: data.refresh_token,
            expiresIn: data.expires_in,
            // Store ORCID ID in accessToken metadata (we'll extract it in getUserProfile)
        };
    }

    async getUserProfile(accessToken: string): Promise<OAuthUserProfile> {
        // Get the ORCID ID from the token endpoint response
        // First, we need to introspect the token or use it to get user info

        // ORCID's public API to get basic record
        // Note: We need the ORCID iD which was returned in the token response
        // For now, we'll try to get it from the token info endpoint

        const tokenInfoResponse = await fetch('https://orcid.org/oauth/userinfo', {
            headers: {
                'Authorization': `Bearer ${accessToken}`,
                'Accept': 'application/json',
            },
        });

        if (!tokenInfoResponse.ok) {
            const errorText = await tokenInfoResponse.text();
            throw new Error(`ORCID user info failed: ${tokenInfoResponse.status} - ${errorText}`);
        }

        const userInfo = await tokenInfoResponse.json() as {
            sub: string;  // ORCID ID
            name?: string;
            family_name?: string;
            given_name?: string;
        };

        // ORCID doesn't provide email via OAuth by default
        // The sub is the ORCID ID (e.g., 0000-0002-1234-5678)
        const orcidId = userInfo.sub;
        const name = userInfo.name ||
            (userInfo.given_name && userInfo.family_name
                ? `${userInfo.given_name} ${userInfo.family_name}`
                : null);

        return {
            id: orcidId,
            email: `${orcidId}@noemail.ssoauth.internal`, // ORCID doesn't expose email, use non-routable placeholder
            name: name ?? undefined,
            avatar: undefined,
            raw: userInfo as unknown as Record<string, unknown>,
        };
    }
}
