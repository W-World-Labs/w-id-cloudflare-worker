import type { ProviderType } from '../types';

/**
 * OAuth Provider Interface
 */
export interface OAuthProviderConfig {
    clientId: string;
    clientSecret: string;
    redirectUri: string;
    scopes?: string[];
}

export interface OAuthTokenResponse {
    accessToken: string;
    refreshToken?: string;
    expiresIn?: number;
    tokenType: string;
    idToken?: string;
}

export interface OAuthUserProfile {
    id: string;
    email: string;
    name?: string;
    avatar?: string;
    raw: Record<string, unknown>;
}

export interface OAuthProvider {
    type: ProviderType;
    getAuthorizationUrl(config: OAuthProviderConfig, state: string, codeChallenge?: string): string;
    exchangeCode(config: OAuthProviderConfig, code: string, codeVerifier?: string): Promise<OAuthTokenResponse>;
    getUserProfile(accessToken: string): Promise<OAuthUserProfile>;
}

/**
 * Built-in provider endpoints
 */
export const PROVIDER_ENDPOINTS = {
    github: {
        authorization: 'https://github.com/login/oauth/authorize',
        token: 'https://github.com/login/oauth/access_token',
        userinfo: 'https://api.github.com/user',
    },
    google: {
        authorization: 'https://accounts.google.com/o/oauth2/v2/auth',
        token: 'https://oauth2.googleapis.com/token',
        userinfo: 'https://www.googleapis.com/oauth2/v2/userinfo',
    },
    microsoft: {
        authorization: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
        token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
        userinfo: 'https://graph.microsoft.com/v1.0/me',
    },
    orcid: {
        authorization: 'https://orcid.org/oauth/authorize',
        token: 'https://orcid.org/oauth/token',
        userinfo: 'https://pub.orcid.org/v3.0',
    },
} as const;

export const DEFAULT_SCOPES = {
    github: ['read:user', 'user:email'],
    google: ['openid', 'email', 'profile'],
    microsoft: ['openid', 'email', 'profile', 'User.Read'],
    orcid: ['openid'], // Public API uses openid scope
} as const;
