import { Hono } from 'hono';
import type { Env } from '../types';

const wellknown = new Hono<{ Bindings: Env }>();

/**
 * GET /.well-known/openid-configuration
 * OAuth 2.0 Authorization Server Metadata (RFC 8414)
 * Note: This is NOT a full OIDC Provider — no id_token is issued.
 */
wellknown.get('/openid-configuration', (c) => {
    const baseUrl = c.env.BASE_URL;

    c.header('Cache-Control', 'public, max-age=300, s-maxage=300');

    return c.json({
        issuer: baseUrl,
        authorization_endpoint: `${baseUrl}/oauth/authorize`,
        token_endpoint: `${baseUrl}/oauth/token`,
        userinfo_endpoint: `${baseUrl}/oauth/userinfo`,
        revocation_endpoint: `${baseUrl}/oauth/revoke`,
        service_documentation: `${baseUrl}/docs`,

        response_types_supported: ['code'],
        subject_types_supported: ['public'],
        scopes_supported: ['openid', 'profile', 'email'],
        token_endpoint_auth_methods_supported: ['client_secret_post', 'client_secret_basic', 'none'],
        claims_supported: ['sub', 'iss', 'aud', 'exp', 'iat', 'email', 'name', 'picture'],
        code_challenge_methods_supported: ['S256', 'plain'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        // Note: No jwks_uri or id_token — tokens are signed with the server-side JWT_SECRET (HS256).
        // Clients cannot verify token signatures directly. Use /oauth/userinfo to validate tokens.
    });
});

export { wellknown };
