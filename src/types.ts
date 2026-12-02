import type { D1Database, KVNamespace, R2Bucket } from '@cloudflare/workers-types';

// Cloudflare Bindings
export interface Env {
    DB: D1Database;
    SESSIONS: KVNamespace;
    STORAGE: R2Bucket;
    EMAIL?: SendEmail;

    // OAuth Provider Secrets
    GITHUB_CLIENT_ID: string;
    GITHUB_CLIENT_SECRET: string;
    GOOGLE_CLIENT_ID: string;
    GOOGLE_CLIENT_SECRET: string;
    MICROSOFT_CLIENT_ID: string;
    MICROSOFT_CLIENT_SECRET: string;
    ORCID_CLIENT_ID: string;
    ORCID_CLIENT_SECRET: string;

    // Security
    JWT_SECRET: string;
    ENCRYPTION_KEY: string;

    // Config
    SUPER_ADMIN_GITHUB: string;
    BASE_URL: string;
    CORS_ALLOWED_ORIGINS?: string;
    ALLOW_LOCALHOST_CORS?: string;
    INBOUND_EMAIL_FORWARD_TO?: string;
}

// User Types
export interface User {
    id: string;
    tenantId: string;
    email: string;
    emailVerified: boolean;
    displayName: string | null;
    avatarUrl: string | null;
    username: string | null;
    uid: string | null;  // Short unique ID (e.g. user-a1b2c3d4)
    role: string;  // 🆕 'user' | 'admin' | 'super_admin'
    tier: string;   // 'free' | 'enterprise'
    createdAt: number;
    updatedAt: number;
}

export interface OAuthIdentity {
    id: string;
    userId: string;
    providerId: string;
    providerUserId: string;
    accessToken: string | null;
    refreshToken: string | null;
    tokenExpiresAt: number | null;
    rawProfile: string | null;
    createdAt: number;
    updatedAt: number;
}

// OAuth Provider Types
export type ProviderType = 'github' | 'google' | 'microsoft' | 'orcid' | 'oidc' | 'oauth2';

export interface OAuthProvider {
    id: string;
    tenantId: string;
    type: ProviderType;
    name: string;
    clientId: string;
    clientSecretEncrypted: string;
    authorizationUrl: string | null;
    tokenUrl: string | null;
    userinfoUrl: string | null;
    scopes: string[];
    enabled: boolean;
    createdAt: number;
    updatedAt: number;
}

// OAuth Client Types (for OAuth Server mode)
export interface OAuthClient {
    id: string;
    tenantId: string;
    name: string;
    clientSecretHash: string;
    redirectUris: string[];
    allowedScopes: string[];
    createdAt: number;
    updatedAt: number;
}

// Session Types
export interface Session {
    id: string;
    userId: string;
    tenantId: string;
    workspaceId?: string | null;
    role?: string;          // D1 cost opt: cached from user record
    email?: string;         // D1 cost opt: cached from user record
    displayName?: string | null; // D1 cost opt: cached from user record
    expiresAt: number;
    createdAt: number;
}

// JWT Claims
export interface JWTClaims {
    sub: string;  // user id
    tid: string;  // tenant id (legacy)
    wid?: string | null;  // workspace id
    email: string;
    name?: string;
    picture?: string;
    iat: number;
    exp: number;
    iss: string;
    aud: string | string[];
}

// OAuth Flow State
export interface OAuthState {
    provider: string;
    tenantId: string;
    redirectUri: string;
    codeVerifier?: string;  // PKCE
    nonce?: string;
}

// API Response Types
export interface ApiResponse<T = unknown> {
    success: boolean;
    data?: T;
    error?: string;
}

// Tenant Types
export interface Tenant {
    id: string;
    name: string;
    slug: string;
    customDomain: string | null;
    createdAt: number;
    updatedAt: number;
}
