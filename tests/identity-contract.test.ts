import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { unstable_dev, type Unstable_DevWorker } from 'wrangler';
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { hashPassword } from '../src/services/password';
import { encrypt, hashSecret } from '../src/services/crypto';
import { generateTotp } from '../src/services/totp';

type ContractClient = {
    fetch(path: string, init?: RequestInit): Promise<Response>;
    issuer: string;
};

const WORKER_ISSUER = 'https://id.example.test';
const ALLOWED_ORIGIN = 'https://app.example.test';
const DISALLOWED_ORIGIN = 'https://evil.example.test';
const SEEDED_USER_ID = 'contract-user-verified';
const SEEDED_USER_EMAIL = 'verified.contract@example.test';
const SEEDED_USER_PASSWORD = 'CorrectHorse1!';
const SEEDED_WORKSPACE_ID = `ws_personal_${SEEDED_USER_ID}`;
const SEEDED_MFA_USER_ID = 'contract-user-mfa';
const SEEDED_MFA_USER_EMAIL = 'mfa.contract@example.test';
const SEEDED_MFA_USER_PASSWORD = 'CorrectHorse1!';
const SEEDED_MFA_WORKSPACE_ID = `ws_personal_${SEEDED_MFA_USER_ID}`;
const SEEDED_MFA_SECRET = 'JBSWY3DPEHPK3PXP';
const SEEDED_RESET_TOKEN = 'contract-reset-token';
const SEEDED_RESET_PASSWORD = 'NewCorrectHorse1!';
const SEEDED_OAUTH_CLIENT_ID = 'contract-public-client';
const SEEDED_NON_PLATFORM_CLIENT_ID = 'contract-non-platform-client';
const SEEDED_SYSTEM_WORKSPACE_ID = 'ws_system_platform';
const SEEDED_REDIRECT_URI = 'https://app.example.test/callback';
const TEST_ENCRYPTION_KEY = 'test-encryption-key-contract-32chars';

let worker: Unstable_DevWorker | null = null;
let client: ContractClient;
let localPersistDir: string | null = null;
let localStatefulContracts = false;
let requestIpCounter = 40;

const execFileAsync = promisify(execFile);

function normalizeBaseUrl(value: string): string {
    return value.replace(/\/$/, '');
}

function createExternalClient(baseUrl: string): ContractClient {
    const issuer = normalizeBaseUrl(baseUrl);
    return {
        issuer,
        fetch(path, init) {
            return fetch(new URL(path, `${issuer}/`).toString(), init);
        },
    };
}

function createWorkerClient(devWorker: Unstable_DevWorker): ContractClient {
    return {
        issuer: WORKER_ISSUER,
        fetch(path, init) {
            return devWorker.fetch(path, init);
        },
    };
}

async function applyLocalD1Migrations(persistTo: string) {
    await execFileAsync(
        'npx',
        ['wrangler', 'd1', 'migrations', 'apply', 'ssoauth-db', '--local', '--persist-to', persistTo],
        { maxBuffer: 10 * 1024 * 1024 },
    );
}

function sqlValue(value: string): string {
    return `'${value.replace(/'/g, "''")}'`;
}

async function executeLocalD1(persistTo: string, command: string) {
    try {
        await execFileAsync(
            'npx',
            ['wrangler', 'd1', 'execute', 'ssoauth-db', '--local', '--persist-to', persistTo, '--command', command, '--json'],
            { maxBuffer: 10 * 1024 * 1024 },
        );
    } catch (error) {
        const details = error as { stdout?: string; stderr?: string; message?: string };
        throw new Error([
            details.message,
            details.stdout,
            details.stderr,
        ].filter(Boolean).join('\n'));
    }
}

async function seedLocalContractData(persistTo: string) {
    const now = Math.floor(Date.now() / 1000);
    const passwordHash = await hashPassword(SEEDED_USER_PASSWORD);
    const mfaPasswordHash = await hashPassword(SEEDED_MFA_USER_PASSWORD);
    const encryptedMfaSecret = await encrypt(SEEDED_MFA_SECRET, TEST_ENCRYPTION_KEY);
    const resetTokenHash = await hashSecret(SEEDED_RESET_TOKEN);
    const allowedScopes = JSON.stringify([
        'openid',
        'profile',
        'email',
        'offline_access',
        'workspace',
        'quotas',
        'mail.send',
        'mail.read',
        'mail.reply',
        'mail.delivery.read',
        'mail.settings.read',
        'mail.settings.write',
        'mail.manage',
    ]);
    const redirectUris = JSON.stringify([SEEDED_REDIRECT_URI]);
    const quotaResources = ['events', 'storage_mb', 'api_calls', 'oauth_clients'];
    const githubRawProfile = JSON.stringify({
        login: 'verified-github',
        avatar_url: 'https://avatars.example.test/verified.png',
    });
    const orcidRawProfile = JSON.stringify({
        name: 'Verified Contract User',
    });

    const statements = [
        `INSERT OR IGNORE INTO tenants (id, name, slug, created_at, updated_at) VALUES ('default', 'Default', 'default', ${now}, ${now})`,
        `INSERT OR REPLACE INTO users (id, tenant_id, email, email_verified, display_name, username, uid, role, tier, password_hash, created_at, updated_at) VALUES (${sqlValue(SEEDED_USER_ID)}, 'default', ${sqlValue(SEEDED_USER_EMAIL)}, 1, 'Verified Contract User', 'verified-contract', 'user-contract', 'user', 'free', ${sqlValue(passwordHash)}, ${now}, ${now})`,
        `INSERT OR REPLACE INTO users (id, tenant_id, email, email_verified, display_name, username, uid, role, tier, password_hash, totp_secret, mfa_enabled, created_at, updated_at) VALUES (${sqlValue(SEEDED_MFA_USER_ID)}, 'default', ${sqlValue(SEEDED_MFA_USER_EMAIL)}, 1, 'MFA Contract User', 'mfa-contract', 'user-contract-mfa', 'user', 'free', ${sqlValue(mfaPasswordHash)}, ${sqlValue(encryptedMfaSecret)}, 1, ${now}, ${now})`,
        `INSERT OR REPLACE INTO password_reset_tokens (id, user_id, token_hash, expires_at, used, created_at) VALUES ('contract-reset-token-row', ${sqlValue(SEEDED_USER_ID)}, ${sqlValue(resetTokenHash)}, ${now + 3600}, 0, ${now})`,
        `INSERT OR REPLACE INTO workspaces (id, name, slug, type, created_at, updated_at) VALUES (${sqlValue(SEEDED_SYSTEM_WORKSPACE_ID)}, 'Obscura Platform', 'obscura-platform', 'system', ${now}, ${now})`,
        `INSERT OR REPLACE INTO workspaces (id, name, slug, type, created_at, updated_at) VALUES (${sqlValue(SEEDED_WORKSPACE_ID)}, 'verified-contract', 'verified-contract', 'personal', ${now}, ${now})`,
        `INSERT OR REPLACE INTO workspaces (id, name, slug, type, created_at, updated_at) VALUES (${sqlValue(SEEDED_MFA_WORKSPACE_ID)}, 'mfa-contract', 'mfa-contract', 'personal', ${now}, ${now})`,
        `INSERT OR REPLACE INTO workspace_members (id, workspace_id, user_id, role, status, tier, joined_at) VALUES ('contract-workspace-member', ${sqlValue(SEEDED_WORKSPACE_ID)}, ${sqlValue(SEEDED_USER_ID)}, 'owner', 'active', 'free', ${now})`,
        `INSERT OR REPLACE INTO workspace_members (id, workspace_id, user_id, role, status, tier, joined_at) VALUES ('contract-mfa-workspace-member', ${sqlValue(SEEDED_MFA_WORKSPACE_ID)}, ${sqlValue(SEEDED_MFA_USER_ID)}, 'owner', 'active', 'free', ${now})`,
        `INSERT OR REPLACE INTO workspace_subscriptions (id, workspace_id, tier, started_at, created_at, updated_at) VALUES ('contract-workspace-subscription', ${sqlValue(SEEDED_WORKSPACE_ID)}, 'free', ${now}, ${now}, ${now})`,
        `INSERT OR REPLACE INTO workspace_subscriptions (id, workspace_id, tier, started_at, created_at, updated_at) VALUES ('contract-mfa-workspace-subscription', ${sqlValue(SEEDED_MFA_WORKSPACE_ID)}, 'free', ${now}, ${now}, ${now})`,
        ...quotaResources.map((resource) => (
            `INSERT OR REPLACE INTO workspace_quotas (id, workspace_id, resource, used, period_start, created_at, updated_at) VALUES (${sqlValue(`contract-quota-${resource}`)}, ${sqlValue(SEEDED_WORKSPACE_ID)}, ${sqlValue(resource)}, 0, ${now}, ${now}, ${now})`
        )),
        ...quotaResources.map((resource) => (
            `INSERT OR REPLACE INTO workspace_quotas (id, workspace_id, resource, used, period_start, created_at, updated_at) VALUES (${sqlValue(`contract-mfa-quota-${resource}`)}, ${sqlValue(SEEDED_MFA_WORKSPACE_ID)}, ${sqlValue(resource)}, 0, ${now}, ${now}, ${now})`
        )),
        `INSERT OR REPLACE INTO oauth_clients (id, tenant_id, workspace_id, name, client_secret_hash, redirect_uris, allowed_scopes, is_first_party, token_endpoint_auth_method, created_at, updated_at) VALUES (${sqlValue(SEEDED_OAUTH_CLIENT_ID)}, 'default', ${sqlValue(SEEDED_SYSTEM_WORKSPACE_ID)}, 'Contract Public Client', '', ${sqlValue(redirectUris)}, ${sqlValue(allowedScopes)}, 1, 'none', ${now}, ${now})`,
        `INSERT OR REPLACE INTO oauth_clients (id, tenant_id, workspace_id, name, client_secret_hash, redirect_uris, allowed_scopes, is_first_party, token_endpoint_auth_method, created_at, updated_at) VALUES (${sqlValue(SEEDED_NON_PLATFORM_CLIENT_ID)}, 'default', ${sqlValue(SEEDED_WORKSPACE_ID)}, 'Contract Non-Platform Client', '', ${sqlValue(redirectUris)}, ${sqlValue(allowedScopes)}, 1, 'none', ${now}, ${now})`,
        `INSERT OR REPLACE INTO oauth_providers (id, tenant_id, type, name, client_id, client_secret_encrypted, enabled, created_at, updated_at) VALUES ('github', 'default', 'github', 'GitHub', 'github-client', 'github-secret', 1, ${now}, ${now})`,
        `INSERT OR REPLACE INTO oauth_providers (id, tenant_id, type, name, client_id, client_secret_encrypted, enabled, created_at, updated_at) VALUES ('orcid', 'default', 'orcid', 'ORCID', 'orcid-client', 'orcid-secret', 1, ${now}, ${now})`,
        `INSERT OR REPLACE INTO oauth_identities (id, user_id, provider_id, provider_user_id, access_token, refresh_token, raw_profile, created_at, updated_at) VALUES ('contract-github-identity', ${sqlValue(SEEDED_USER_ID)}, 'github', '12345678', 'github-token', null, ${sqlValue(githubRawProfile)}, ${now}, ${now})`,
        `INSERT OR REPLACE INTO oauth_identities (id, user_id, provider_id, provider_user_id, access_token, refresh_token, raw_profile, created_at, updated_at) VALUES ('contract-orcid-identity', ${sqlValue(SEEDED_USER_ID)}, 'orcid', '0000-0002-1234-5678', 'orcid-token', null, ${sqlValue(orcidRawProfile)}, ${now}, ${now})`,
    ];

    await executeLocalD1(persistTo, statements.join(';\n'));
}

beforeAll(async () => {
    const externalBaseUrl = process.env.IDENTITY_CONTRACT_BASE_URL;
    if (externalBaseUrl) {
        client = createExternalClient(externalBaseUrl);
        return;
    }

    localPersistDir = await mkdtemp(join(tmpdir(), 'ssoauth-contract-d1-'));
    await applyLocalD1Migrations(localPersistDir);
    await seedLocalContractData(localPersistDir);
    localStatefulContracts = true;

    worker = await unstable_dev('src/index.ts', {
        experimental: { disableExperimentalWarning: true },
        local: true,
        persist: true,
        persistTo: localPersistDir,
        vars: {
            JWT_SECRET: 'test-jwt-secret-for-contract-tests-32chars',
            ENCRYPTION_KEY: TEST_ENCRYPTION_KEY,
            BASE_URL: WORKER_ISSUER,
            CORS_ALLOWED_ORIGINS: ALLOWED_ORIGIN,
            ALLOW_LOCALHOST_CORS: '0',
            SUPER_ADMIN_GITHUB: 'testadmin',
            GITHUB_CLIENT_ID: 'test',
            GITHUB_CLIENT_SECRET: 'test',
            GOOGLE_CLIENT_ID: 'test',
            GOOGLE_CLIENT_SECRET: 'test',
            MICROSOFT_CLIENT_ID: 'test',
            MICROSOFT_CLIENT_SECRET: 'test',
            ORCID_CLIENT_ID: 'test',
            ORCID_CLIENT_SECRET: 'test',
        },
    });
    client = createWorkerClient(worker);
}, 60000);

afterAll(async () => {
    if (worker) {
        await worker.stop();
    }
    if (localPersistDir) {
        await rm(localPersistDir, { recursive: true, force: true });
    }
});

async function expectJson(response: Response): Promise<Record<string, unknown>> {
    expect(response.headers.get('content-type') ?? '').toContain('application/json');
    return response.json() as Promise<Record<string, unknown>>;
}

function uniqueContractEmail(prefix: string): string {
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}@example.test`;
}

function expectStatefulContractsAvailable() {
    if (!localStatefulContracts) {
        return false;
    }
    return true;
}

function extractCookieHeader(response: Response): string {
    const setCookie = response.headers.get('set-cookie') ?? '';
    const sessionId = setCookie.match(/session_id=[^;]+/)?.[0];
    const token = setCookie.match(/token=[^;]+/)?.[0];
    return [sessionId, token].filter(Boolean).join('; ');
}

function nextRequestIp(): string {
    requestIpCounter += 1;
    return `198.51.100.${requestIpCounter}`;
}

async function loginSeededUser(next = '/oauth-ready'): Promise<string> {
    const login = await client.fetch('/login', {
        method: 'POST',
        redirect: 'manual',
        headers: {
            'content-type': 'application/x-www-form-urlencoded',
            'CF-Connecting-IP': nextRequestIp(),
        },
        body: new URLSearchParams({
            next,
            email: SEEDED_USER_EMAIL,
            password: SEEDED_USER_PASSWORD,
        }),
    });
    expect(login.status).toBe(302);
    const cookie = extractCookieHeader(login);
    expect(cookie).toContain('session_id=');
    return cookie;
}

async function issueOAuthTokens(options: {
    clientId?: string;
    scope?: string;
    codeChallenge?: string;
    codeVerifier?: string;
} = {}): Promise<Record<string, unknown>> {
    const clientId = options.clientId ?? SEEDED_OAUTH_CLIENT_ID;
    const codeChallenge = options.codeChallenge ?? 'contract-verifier';
    const codeVerifier = options.codeVerifier ?? codeChallenge;
    const scope = options.scope ?? 'openid profile email workspace quotas';
    const cookie = await loginSeededUser();

    const authorizeParams = new URLSearchParams({
        client_id: clientId,
        redirect_uri: SEEDED_REDIRECT_URI,
        response_type: 'code',
        scope,
        state: 'contract-state',
        code_challenge: codeChallenge,
        code_challenge_method: 'plain',
    });
    const authorize = await client.fetch(`/oauth/authorize?${authorizeParams}`, {
        redirect: 'manual',
        headers: { cookie },
    });
    expect(authorize.status).toBe(302);
    const callbackUrl = new URL(authorize.headers.get('location')!);
    expect(`${callbackUrl.origin}${callbackUrl.pathname}`).toBe(SEEDED_REDIRECT_URI);
    const code = callbackUrl.searchParams.get('code');
    expect(code).toBeTruthy();

    const token = await client.fetch('/oauth/token', {
        method: 'POST',
        headers: {
            'content-type': 'application/x-www-form-urlencoded',
            'CF-Connecting-IP': nextRequestIp(),
        },
        body: new URLSearchParams({
            grant_type: 'authorization_code',
            client_id: clientId,
            redirect_uri: SEEDED_REDIRECT_URI,
            code: code!,
            code_verifier: codeVerifier,
        }),
    });
    expect(token.status).toBe(200);
    return expectJson(token);
}

describe('identity HTTP contract', () => {
    it('publishes OAuth authorization server metadata without OIDC-only signing metadata', async () => {
        const response = await client.fetch('/.well-known/openid-configuration');
        expect(response.status).toBe(200);
        expect(response.headers.get('cache-control')).toContain('public');

        const body = await expectJson(response);
        expect(body).toMatchObject({
            issuer: client.issuer,
            authorization_endpoint: `${client.issuer}/oauth/authorize`,
            token_endpoint: `${client.issuer}/oauth/token`,
            userinfo_endpoint: `${client.issuer}/oauth/userinfo`,
            revocation_endpoint: `${client.issuer}/oauth/revoke`,
            service_documentation: `${client.issuer}/docs`,
            response_types_supported: ['code'],
            subject_types_supported: ['public'],
            code_challenge_methods_supported: ['S256', 'plain'],
            grant_types_supported: ['authorization_code', 'refresh_token'],
        });
        expect(body.token_endpoint_auth_methods_supported).toEqual(
            expect.arrayContaining(['client_secret_post', 'client_secret_basic', 'none']),
        );
        expect(body.scopes_supported).toEqual(expect.arrayContaining(['openid', 'profile', 'email']));
        expect(body).not.toHaveProperty('jwks_uri');
        expect(body).not.toHaveProperty('id_token_signing_alg_values_supported');
    });

    it('returns a strict unauthenticated auth snapshot when no session cookie is present', async () => {
        const response = await client.fetch('/auth/me');
        expect(response.status).toBe(401);
        expect(await expectJson(response)).toEqual({ authenticated: false });
    });

    it('only reflects credentials-mode CORS for configured origins', async () => {
        const allowed = await client.fetch('/auth/me', {
            headers: { Origin: ALLOWED_ORIGIN },
        });
        expect(allowed.status).toBe(401);
        expect(allowed.headers.get('access-control-allow-origin')).toBe(ALLOWED_ORIGIN);
        expect(allowed.headers.get('access-control-allow-credentials')).toBe('true');

        const disallowed = await client.fetch('/auth/me', {
            headers: { Origin: DISALLOWED_ORIGIN },
        });
        expect(disallowed.status).toBe(401);
        expect(disallowed.headers.get('access-control-allow-origin')).toBeNull();
    });

    it('requires bearer tokens for userinfo and internal OAuth resource endpoints', async () => {
        for (const path of ['/oauth/userinfo', '/oauth/subscription', '/oauth/app-quotas', '/oauth/identities']) {
            const response = await client.fetch(path);
            expect(response.status, path).toBe(401);
            expect(await expectJson(response), path).toEqual({ error: 'invalid_token' });
        }
    });

    it('uses OAuth-compatible errors for malformed authorization and revocation requests', async () => {
        const authorize = await client.fetch('/oauth/authorize');
        expect(authorize.status).toBe(400);
        expect(await expectJson(authorize)).toEqual({ error: 'invalid_request' });

        const revoke = await client.fetch('/oauth/revoke', {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({}),
        });
        expect(revoke.status).toBe(400);
        expect(await expectJson(revoke)).toEqual({ error: 'invalid_request' });
    });

    it('protects workspace APIs before any workspace data is disclosed or modified', async () => {
        const paths = [
            '/api/workspaces',
            '/api/workspaces/personal',
            '/api/workspaces/ws_1',
            '/api/workspaces/ws_1/members',
            '/api/workspaces/ws_1/invitations',
        ];

        for (const path of paths) {
            const response = await client.fetch(path);
            expect(response.status, path).toBe(401);
            expect(await expectJson(response), path).toEqual({ error: 'Unauthorized' });
        }
    });

    it('renders the primary login entrypoint with password, GitHub, ORCID, passkey, and magic-link options', async () => {
        const response = await client.fetch('/login?next=/profile', {
            headers: { 'CF-Connecting-IP': '198.51.100.10' },
        });
        expect(response.status).toBe(200);
        expect(response.headers.get('content-type') ?? '').toContain('text/html');

        const html = await response.text();
        expect(html).toContain('<title>Sign In - W-ID</title>');
        expect(html).toContain('action="/login"');
        expect(html).toContain('name="email"');
        expect(html).toContain('name="password"');
        expect(html).toContain('/auth/github/login?redirect=%2Fprofile');
        expect(html).toContain('/auth/orcid/login?redirect=%2Fprofile');
        expect(html).toContain('Sign in with Passkey');
        expect(html).toContain('/passkeys/login-options');
        expect(html).toContain('/login/magic?next=%2Fprofile');
        expect(html).toContain('/login/forgot');
        expect(html).toContain('/login?mode=register&next=%2Fprofile');
    });

    it('renders OAuth reauthentication context with passkey as the recommended method', async () => {
        const next = `/oauth/authorize?client_id=infra-monitor&response_type=code&redirect_uri=${encodeURIComponent('https://serverstatus.platform.example/auth/callback')}&scope=openid%20profile&state=reauth-state`;
        const response = await client.fetch(`/login?reauth=1&next=${encodeURIComponent(next)}`, {
            headers: { 'CF-Connecting-IP': '198.51.100.12' },
        });
        expect(response.status).toBe(200);

        const html = await response.text();
        expect(html).toContain('auth-context-panel');
        expect(html).toContain('Security verification');
        expect(html).toContain('Reconfirm your identity');
        expect(html).toContain('infra-monitor');
        expect(html).toContain('serverstatus.platform.example');
        expect(html).toContain('Passkey recommended');
        expect(html).toContain('Verify with Passkey');
    });

    it('renders the registration entrypoint with required profile and password fields', async () => {
        const response = await client.fetch('/login?mode=register&next=/onboarding', {
            headers: { 'CF-Connecting-IP': '198.51.100.11' },
        });
        expect(response.status).toBe(200);
        expect(response.headers.get('content-type') ?? '').toContain('text/html');

        const html = await response.text();
        expect(html).toContain('<title>Create Account - W-ID</title>');
        expect(html).toContain('action="/login?mode=register"');
        expect(html).toContain('name="next" value="/onboarding"');
        expect(html).toContain('name="name"');
        expect(html).toContain('name="email"');
        expect(html).toContain('name="password"');
        expect(html).toContain('name="confirmPassword"');
        expect(html).toContain('/auth/github/login?redirect=%2Fonboarding');
        expect(html).toContain('/auth/orcid/login?redirect=%2Fonboarding');
        expect(html).toContain('/login?next=%2Fonboarding');
    });

    it('rejects malformed registration submissions before account creation', async () => {
        const missingEmail = await client.fetch('/login?mode=register', {
            method: 'POST',
            redirect: 'manual',
            headers: {
                'content-type': 'application/x-www-form-urlencoded',
                'CF-Connecting-IP': '198.51.100.12',
            },
            body: new URLSearchParams({
                next: '/onboarding',
                name: 'Example User',
                password: 'correct horse battery staple',
                confirmPassword: 'correct horse battery staple',
            }),
        });
        expect(missingEmail.status).toBe(302);
        expect(missingEmail.headers.get('location')).toContain('/login?mode=register');
        expect(missingEmail.headers.get('location')).toContain('Valid%20email%20required');

        const mismatchedPassword = await client.fetch('/login?mode=register', {
            method: 'POST',
            redirect: 'manual',
            headers: {
                'content-type': 'application/x-www-form-urlencoded',
                'CF-Connecting-IP': '198.51.100.13',
            },
            body: new URLSearchParams({
                next: '/onboarding',
                name: 'Example User',
                email: 'user@example.test',
                password: 'correct horse battery staple',
                confirmPassword: 'different horse battery staple',
            }),
        });
        expect(mismatchedPassword.status).toBe(302);
        expect(mismatchedPassword.headers.get('location')).toContain('/login?mode=register');
        expect(mismatchedPassword.headers.get('location')).toContain('Passwords%20do%20not%20match');
    });

    it('registers a password account then gates first password login on email verification', async () => {
        if (!expectStatefulContractsAvailable()) return;

        const email = uniqueContractEmail('register');
        const password = 'CorrectHorse1!';
        const register = await client.fetch('/login?mode=register', {
            method: 'POST',
            redirect: 'manual',
            headers: {
                'content-type': 'application/x-www-form-urlencoded',
                'CF-Connecting-IP': '198.51.100.29',
            },
            body: new URLSearchParams({
                next: '/profile',
                name: 'Contract User',
                email,
                password,
                confirmPassword: password,
            }),
        });
        expect(register.status).toBe(302);

        const registerLocation = register.headers.get('location');
        expect(registerLocation).toBeTruthy();
        const verificationUrl = new URL(registerLocation!, client.issuer);
        expect(verificationUrl.pathname).toBe('/login/verify-email');
        expect(verificationUrl.searchParams.get('email')).toBe(email);
        expect(verificationUrl.searchParams.get('next')).toBe('/profile');

        const verificationPage = await client.fetch(registerLocation!, {
            headers: { 'CF-Connecting-IP': '198.51.100.30' },
        });
        expect(verificationPage.status).toBe(200);
        const verificationHtml = await verificationPage.text();
        expect(verificationHtml).toContain('Verify Your Email');
        expect(verificationHtml).toContain(`name="email" value="${email}"`);
        expect(verificationHtml).toContain('name="code"');

        const invalidVerification = await client.fetch('/login/verify-email', {
            method: 'POST',
            redirect: 'manual',
            headers: {
                'content-type': 'application/x-www-form-urlencoded',
                'CF-Connecting-IP': '198.51.100.33',
            },
            body: new URLSearchParams({
                email,
                code: '000000',
                next: '/profile',
            }),
        });
        expect(invalidVerification.status).toBe(302);
        const invalidVerificationLocation = invalidVerification.headers.get('location');
        expect(invalidVerificationLocation).toContain('/login/verify-email');
        const invalidVerificationUrl = new URL(invalidVerificationLocation!, client.issuer);
        expect(invalidVerificationUrl.searchParams.get('error')).toBe('Invalid verification code.');

        const duplicateRegister = await client.fetch('/login?mode=register', {
            method: 'POST',
            redirect: 'manual',
            headers: {
                'content-type': 'application/x-www-form-urlencoded',
                'CF-Connecting-IP': '198.51.100.31',
            },
            body: new URLSearchParams({
                next: '/profile',
                name: 'Contract User',
                email,
                password,
                confirmPassword: password,
            }),
        });
        expect(duplicateRegister.status).toBe(302);
        expect(duplicateRegister.headers.get('location')).toContain('/login?mode=register');
        expect(duplicateRegister.headers.get('location')).toContain('Email%20already%20registered');

        const login = await client.fetch('/login', {
            method: 'POST',
            redirect: 'manual',
            headers: {
                'content-type': 'application/x-www-form-urlencoded',
                'CF-Connecting-IP': '198.51.100.32',
            },
            body: new URLSearchParams({
                next: '/profile',
                email,
                password,
            }),
        });
        expect(login.status).toBe(302);
        const loginLocation = login.headers.get('location');
        expect(loginLocation).toBeTruthy();
        const loginVerificationUrl = new URL(loginLocation!, client.issuer);
        expect(loginVerificationUrl.pathname).toBe('/login/verify-email');
        expect(loginVerificationUrl.searchParams.get('email')).toBe(email);
        expect(loginVerificationUrl.searchParams.get('next')).toBe('/profile');
    });

    it('logs in a verified password user and exposes the authenticated session snapshot', async () => {
        if (!expectStatefulContractsAvailable()) return;

        const login = await client.fetch('/login', {
            method: 'POST',
            redirect: 'manual',
            headers: {
                'content-type': 'application/x-www-form-urlencoded',
                'CF-Connecting-IP': '198.51.100.34',
            },
            body: new URLSearchParams({
                next: '/profile',
                email: SEEDED_USER_EMAIL,
                password: SEEDED_USER_PASSWORD,
            }),
        });
        expect(login.status).toBe(302);
        expect(login.headers.get('location')).toBe('/profile');
        expect(login.headers.get('set-cookie')).toContain('session_id=');
        expect(login.headers.get('set-cookie')).toContain('token=');

        const cookie = extractCookieHeader(login);
        expect(cookie).toContain('session_id=');
        expect(cookie).toContain('token=');

        const me = await client.fetch('/auth/me', {
            headers: { cookie },
        });
        expect(me.status).toBe(200);
        expect(await expectJson(me)).toEqual({
            authenticated: true,
            user: {
                id: SEEDED_USER_ID,
                email: SEEDED_USER_EMAIL,
                displayName: 'Verified Contract User',
                avatarUrl: null,
            },
        });
    });

    it('runs the first-party OAuth authorization-code flow through token exchange and userinfo', async () => {
        if (!expectStatefulContractsAvailable()) return;

        const login = await client.fetch('/login', {
            method: 'POST',
            redirect: 'manual',
            headers: {
                'content-type': 'application/x-www-form-urlencoded',
                'CF-Connecting-IP': '198.51.100.35',
            },
            body: new URLSearchParams({
                next: '/oauth-ready',
                email: SEEDED_USER_EMAIL,
                password: SEEDED_USER_PASSWORD,
            }),
        });
        const cookie = extractCookieHeader(login);
        expect(cookie).toContain('session_id=');

        const authorizeParams = new URLSearchParams({
            client_id: SEEDED_OAUTH_CLIENT_ID,
            redirect_uri: SEEDED_REDIRECT_URI,
            response_type: 'code',
            scope: 'openid profile email workspace quotas',
            state: 'contract-state',
            code_challenge: 'contract-verifier',
            code_challenge_method: 'plain',
        });
        const authorize = await client.fetch(`/oauth/authorize?${authorizeParams}`, {
            redirect: 'manual',
            headers: { cookie },
        });
        expect(authorize.status).toBe(302);
        const callbackUrl = new URL(authorize.headers.get('location')!);
        expect(`${callbackUrl.origin}${callbackUrl.pathname}`).toBe(SEEDED_REDIRECT_URI);
        expect(callbackUrl.searchParams.get('state')).toBe('contract-state');
        const code = callbackUrl.searchParams.get('code');
        expect(code).toBeTruthy();

        const token = await client.fetch('/oauth/token', {
            method: 'POST',
            headers: {
                'content-type': 'application/x-www-form-urlencoded',
                'CF-Connecting-IP': '198.51.100.36',
            },
            body: new URLSearchParams({
                grant_type: 'authorization_code',
                client_id: SEEDED_OAUTH_CLIENT_ID,
                redirect_uri: SEEDED_REDIRECT_URI,
                code: code!,
                code_verifier: 'contract-verifier',
            }),
        });
        expect(token.status).toBe(200);
        const tokenBody = await expectJson(token);
        expect(tokenBody.token_type).toBe('Bearer');
        expect(tokenBody.expires_in).toBe(3600);
        expect(typeof tokenBody.access_token).toBe('string');
        expect(typeof tokenBody.refresh_token).toBe('string');
        expect(tokenBody.scope).toBe('openid profile email workspace quotas');

        const replay = await client.fetch('/oauth/token', {
            method: 'POST',
            headers: {
                'content-type': 'application/x-www-form-urlencoded',
                'CF-Connecting-IP': '198.51.100.37',
            },
            body: new URLSearchParams({
                grant_type: 'authorization_code',
                client_id: SEEDED_OAUTH_CLIENT_ID,
                redirect_uri: SEEDED_REDIRECT_URI,
                code: code!,
                code_verifier: 'contract-verifier',
            }),
        });
        expect(replay.status).toBe(400);
        expect(await expectJson(replay)).toEqual({ error: 'invalid_grant' });

        const userinfo = await client.fetch('/oauth/userinfo', {
            headers: { authorization: `Bearer ${tokenBody.access_token}` },
        });
        expect(userinfo.status).toBe(200);
        expect(await expectJson(userinfo)).toMatchObject({
            sub: SEEDED_USER_ID,
            email: SEEDED_USER_EMAIL,
            email_verified: true,
            name: 'Verified Contract User',
            workspace: {
                id: SEEDED_WORKSPACE_ID,
                name: 'verified-contract',
                type: 'personal',
                role: 'owner',
                tier: 'free',
            },
        });
    });

    it('rotates refresh tokens and revokes access tokens by session id', async () => {
        if (!expectStatefulContractsAvailable()) return;

        const firstToken = await issueOAuthTokens({
            scope: 'openid profile email offline_access',
        });
        const firstAccessToken = firstToken.access_token as string;
        const firstRefreshToken = firstToken.refresh_token as string;
        expect(firstAccessToken).toBeTruthy();
        expect(firstRefreshToken).toBeTruthy();

        const refresh = await client.fetch('/oauth/token', {
            method: 'POST',
            headers: {
                'content-type': 'application/x-www-form-urlencoded',
                'CF-Connecting-IP': nextRequestIp(),
            },
            body: new URLSearchParams({
                grant_type: 'refresh_token',
                client_id: SEEDED_OAUTH_CLIENT_ID,
                refresh_token: firstRefreshToken,
            }),
        });
        expect(refresh.status).toBe(200);
        const rotatedToken = await expectJson(refresh);
        expect(rotatedToken.token_type).toBe('Bearer');
        expect(rotatedToken.refresh_token).not.toBe(firstRefreshToken);
        expect(typeof rotatedToken.access_token).toBe('string');

        const oldRefreshReplay = await client.fetch('/oauth/token', {
            method: 'POST',
            headers: {
                'content-type': 'application/x-www-form-urlencoded',
                'CF-Connecting-IP': nextRequestIp(),
            },
            body: new URLSearchParams({
                grant_type: 'refresh_token',
                client_id: SEEDED_OAUTH_CLIENT_ID,
                refresh_token: firstRefreshToken,
            }),
        });
        expect(oldRefreshReplay.status).toBe(400);
        expect(await expectJson(oldRefreshReplay)).toEqual({ error: 'invalid_grant' });

        const beforeRevoke = await client.fetch('/oauth/userinfo', {
            headers: { authorization: `Bearer ${rotatedToken.access_token}` },
        });
        expect(beforeRevoke.status).toBe(200);

        const revoke = await client.fetch('/oauth/revoke', {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                token: rotatedToken.access_token as string,
                token_type_hint: 'access_token',
            }),
        });
        expect(revoke.status).toBe(200);
        expect(await revoke.text()).toBe('');

        const afterRevoke = await client.fetch('/oauth/userinfo', {
            headers: { authorization: `Bearer ${rotatedToken.access_token}` },
        });
        expect(afterRevoke.status).toBe(401);
        expect(await expectJson(afterRevoke)).toEqual({ error: 'invalid_token' });
    });

    it('keeps internal userinfo claims and internal resource endpoints behind platform-owned first-party clients', async () => {
        if (!expectStatefulContractsAvailable()) return;

        const nonPlatformToken = await issueOAuthTokens({
            clientId: SEEDED_NON_PLATFORM_CLIENT_ID,
            scope: 'openid profile email workspace quotas',
        });

        const userinfo = await client.fetch('/oauth/userinfo', {
            headers: { authorization: `Bearer ${nonPlatformToken.access_token}` },
        });
        expect(userinfo.status).toBe(200);
        const userinfoBody = await expectJson(userinfo);
        expect(userinfoBody).toMatchObject({
            sub: SEEDED_USER_ID,
            email: SEEDED_USER_EMAIL,
            email_verified: true,
            name: 'Verified Contract User',
            login: 'verified-github',
            orcid_id: '0000-0002-1234-5678',
        });
        expect(userinfoBody).not.toHaveProperty('workspace');
        expect(userinfoBody).not.toHaveProperty('workspaces');
        expect(userinfoBody).not.toHaveProperty('quotas');
        expect(userinfoBody).not.toHaveProperty('tier');

        for (const path of ['/oauth/subscription', '/oauth/app-quotas']) {
            const response = await client.fetch(path, {
                headers: { authorization: `Bearer ${nonPlatformToken.access_token}` },
            });
            expect(response.status, path).toBe(403);
            expect(await expectJson(response), path).toEqual({
                error: 'forbidden',
                error_description: 'Platform first-party client required',
            });
        }
    });

    it('returns documented first-party subscription, app quota, and identity resources', async () => {
        if (!expectStatefulContractsAvailable()) return;

        const token = await issueOAuthTokens({
            scope: 'openid profile email workspace quotas',
        });
        const authorization = `Bearer ${token.access_token}`;

        const subscription = await client.fetch('/oauth/subscription', {
            headers: { authorization },
        });
        expect(subscription.status).toBe(200);
        expect(await expectJson(subscription)).toMatchObject({
            user_id: SEEDED_USER_ID,
            tier: 'free',
            workspace: {
                id: SEEDED_WORKSPACE_ID,
                name: 'verified-contract',
                type: 'personal',
                tier: 'free',
            },
            limits: {
                api_calls: 1000,
                oauth_clients: 1,
            },
            all_workspaces: [
                {
                    id: SEEDED_WORKSPACE_ID,
                    name: 'verified-contract',
                    type: 'personal',
                    tier: 'free',
                },
            ],
        });

        const allAppQuotas = await client.fetch('/oauth/app-quotas', {
            headers: { authorization },
        });
        expect(allAppQuotas.status).toBe(200);
        expect(await expectJson(allAppQuotas)).toEqual({
            workspace_id: SEEDED_WORKSPACE_ID,
            tier: 'free',
            app_quotas: {},
        });

        const clientAppQuotas = await client.fetch(`/oauth/app-quotas?client_id=${SEEDED_OAUTH_CLIENT_ID}`, {
            headers: { authorization },
        });
        expect(clientAppQuotas.status).toBe(200);
        expect(await expectJson(clientAppQuotas)).toEqual({
            workspace_id: SEEDED_WORKSPACE_ID,
            client_id: SEEDED_OAUTH_CLIENT_ID,
            tier: 'free',
            quotas: {},
        });

        const identities = await client.fetch('/oauth/identities', {
            headers: { authorization },
        });
        expect(identities.status).toBe(200);
        expect(await expectJson(identities)).toMatchObject({
            user_id: SEEDED_USER_ID,
            email: SEEDED_USER_EMAIL,
            primary_username: 'verified-contract',
            github_login: 'verified-github',
            orcid_id: '0000-0002-1234-5678',
            identities: expect.arrayContaining([
                expect.objectContaining({
                    provider: 'github',
                    provider_user_id: '12345678',
                    username: 'verified-github',
                    avatar_url: 'https://avatars.example.test/verified.png',
                }),
                expect.objectContaining({
                    provider: 'orcid',
                    provider_user_id: '0000-0002-1234-5678',
                    username: '0000-0002-1234-5678',
                    avatar_url: null,
                }),
            ]),
        });
    });

    it('validates logout redirects and destroys the active cookie session', async () => {
        if (!expectStatefulContractsAvailable()) return;

        const missingClient = await client.fetch('/oauth/logout?post_logout_redirect_uri=https://app.example.test/callback', {
            redirect: 'manual',
        });
        expect(missingClient.status).toBe(400);
        expect(await expectJson(missingClient)).toEqual({
            error: 'invalid_request',
            error_description: 'post_logout_redirect_uri requires client_id',
        });

        const unregistered = await client.fetch(
            `/oauth/logout?client_id=${SEEDED_OAUTH_CLIENT_ID}&post_logout_redirect_uri=https://app.example.test/other`,
            { redirect: 'manual' },
        );
        expect(unregistered.status).toBe(400);
        expect(await expectJson(unregistered)).toEqual({
            error: 'invalid_request',
            error_description: 'post_logout_redirect_uri is not registered for client_id',
        });

        const cookie = await loginSeededUser('/profile');
        const beforeLogout = await client.fetch('/auth/me', {
            headers: { cookie },
        });
        expect(beforeLogout.status).toBe(200);

        const logout = await client.fetch(
            `/oauth/logout?client_id=${SEEDED_OAUTH_CLIENT_ID}&post_logout_redirect_uri=${encodeURIComponent(SEEDED_REDIRECT_URI)}`,
            {
                redirect: 'manual',
                headers: { cookie },
            },
        );
        expect(logout.status).toBe(302);
        expect(logout.headers.get('location')).toBe(SEEDED_REDIRECT_URI);
        expect(logout.headers.get('set-cookie')).toContain('session_id=');
        expect(logout.headers.get('set-cookie')).toContain('Max-Age=0');

        const afterLogout = await client.fetch('/auth/me', {
            headers: { cookie },
        });
        expect(afterLogout.status).toBe(401);
        expect(await expectJson(afterLogout)).toEqual({ authenticated: false });
    });

    it('supports the documented bearer-token workspace API for list, create, invite, and invitation cancellation', async () => {
        if (!expectStatefulContractsAvailable()) return;

        const token = await issueOAuthTokens({
            scope: 'openid profile email workspace',
        });
        const authorization = `Bearer ${token.access_token}`;

        const list = await client.fetch('/api/workspaces', {
            headers: { authorization },
        });
        expect(list.status).toBe(200);
        expect(await expectJson(list)).toMatchObject({
            workspaces: expect.arrayContaining([
                expect.objectContaining({
                    id: SEEDED_WORKSPACE_ID,
                    name: 'verified-contract',
                    type: 'personal',
                    role: 'owner',
                    tier: 'free',
                }),
            ]),
        });

        const personal = await client.fetch('/api/workspaces/personal', {
            headers: { authorization },
        });
        expect(personal.status).toBe(200);
        expect(await expectJson(personal)).toMatchObject({
            workspace: {
                id: SEEDED_WORKSPACE_ID,
                name: 'verified-contract',
                type: 'personal',
                role: 'owner',
                tier: 'free',
            },
            quotas: expect.any(Object),
        });

        const slug = `contract-team-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const create = await client.fetch('/api/workspaces', {
            method: 'POST',
            headers: {
                authorization,
                'content-type': 'application/json',
            },
            body: JSON.stringify({
                name: 'Contract Team',
                slug,
            }),
        });
        expect(create.status).toBe(201);
        const createBody = await expectJson(create);
        expect(createBody.workspace).toMatchObject({
            name: 'Contract Team',
            slug,
            type: 'team',
        });
        const workspaceId = (createBody.workspace as Record<string, unknown>).id as string;
        expect(workspaceId).toBeTruthy();

        const getCreated = await client.fetch(`/api/workspaces/${workspaceId}`, {
            headers: { authorization },
        });
        expect(getCreated.status).toBe(200);
        expect(await expectJson(getCreated)).toMatchObject({
            workspace: {
                id: workspaceId,
                name: 'Contract Team',
                slug,
                type: 'team',
            },
            tier: 'free',
            members: expect.arrayContaining([
                expect.objectContaining({
                    userId: SEEDED_USER_ID,
                    role: 'owner',
                    status: 'active',
                }),
            ]),
        });

        const inviteEmail = uniqueContractEmail('workspace-invite');
        const invite = await client.fetch(`/api/workspaces/${workspaceId}/invitations`, {
            method: 'POST',
            headers: {
                authorization,
                'content-type': 'application/json',
            },
            body: JSON.stringify({
                email: inviteEmail,
                role: 'member',
            }),
        });
        expect(invite.status).toBe(201);
        const inviteBody = await expectJson(invite);
        expect(inviteBody).toMatchObject({
            email: inviteEmail,
            role: 'member',
            expiresIn: '7 days',
        });
        const invitationId = inviteBody.id as string;
        expect(invitationId).toBeTruthy();

        const invitations = await client.fetch(`/api/workspaces/${workspaceId}/invitations`, {
            headers: { authorization },
        });
        expect(invitations.status).toBe(200);
        expect(await expectJson(invitations)).toMatchObject({
            invitations: expect.arrayContaining([
                expect.objectContaining({
                    id: invitationId,
                    email: inviteEmail,
                    role: 'member',
                    status: 'pending',
                }),
            ]),
        });

        const cancel = await client.fetch(`/api/workspaces/${workspaceId}/invitations/${invitationId}`, {
            method: 'DELETE',
            headers: { authorization },
        });
        expect(cancel.status).toBe(200);
        expect(await expectJson(cancel)).toEqual({ success: true });

        const afterCancel = await client.fetch(`/api/workspaces/${workspaceId}/invitations`, {
            headers: { authorization },
        });
        expect(afterCancel.status).toBe(200);
        const afterCancelBody = await expectJson(afterCancel);
        expect(afterCancelBody.invitations).toEqual([]);
    });

    it('enforces documented Mail API bearer authentication and OAuth mail scopes', async () => {
        if (!expectStatefulContractsAvailable()) return;

        const noToken = await client.fetch('/api/mail/threads');
        expect(noToken.status).toBe(401);
        expect(await expectJson(noToken)).toEqual({
            error: 'Unauthorized. Use Authorization: Bearer <api_key|access_token> or session cookie.',
        });

        const profileOnlyToken = await issueOAuthTokens({
            scope: 'openid profile email workspace',
        });
        const missingScope = await client.fetch('/api/mail/threads', {
            headers: { authorization: `Bearer ${profileOnlyToken.access_token}` },
        });
        expect(missingScope.status).toBe(403);
        expect(await expectJson(missingScope)).toEqual({
            error: 'invalid_scope',
            message: 'The OAuth token is missing the required mail scope for this operation.',
            requiredScopes: ['mail.read', 'mail.reply', 'mail.manage'],
        });

        const mailReadToken = await issueOAuthTokens({
            scope: 'openid profile email workspace mail.read',
        });
        const authorization = `Bearer ${mailReadToken.access_token}`;

        const threads = await client.fetch('/api/mail/threads', {
            headers: { authorization },
        });
        expect(threads.status).toBe(200);
        expect(await expectJson(threads)).toEqual({
            threads: [],
            pagination: { page: 1, limit: 50 },
        });

        const missingThread = await client.fetch('/api/mail/threads/missing-thread', {
            headers: { authorization },
        });
        expect(missingThread.status).toBe(404);
        expect(await expectJson(missingThread)).toEqual({
            error: 'not_found',
            message: 'Mail thread not found in this workspace.',
            resource: 'thread',
        });

        const sendWithoutScope = await client.fetch('/api/mail/send', {
            method: 'POST',
            headers: {
                authorization,
                'content-type': 'application/json',
            },
            body: JSON.stringify({
                to: 'recipient@example.test',
                subject: 'Contract mail',
                text: 'Hello',
            }),
        });
        expect(sendWithoutScope.status).toBe(403);
        expect(await expectJson(sendWithoutScope)).toEqual({
            error: 'invalid_scope',
            message: 'The OAuth token is missing the required mail scope for this operation.',
            requiredScopes: ['mail.send', 'mail.manage'],
        });
    });

    it('allows documented Mail API read endpoints when the token has the matching mail scopes', async () => {
        if (!expectStatefulContractsAvailable()) return;

        const token = await issueOAuthTokens({
            scope: 'openid profile email workspace mail.delivery.read mail.settings.read',
        });
        const authorization = `Bearer ${token.access_token}`;

        const deliveries = await client.fetch('/api/mail/deliveries', {
            headers: { authorization },
        });
        expect(deliveries.status).toBe(200);
        expect(await expectJson(deliveries)).toEqual({
            deliveries: [],
            pagination: { page: 1, limit: 50 },
        });

        const missingDelivery = await client.fetch('/api/mail/deliveries/missing-delivery', {
            headers: { authorization },
        });
        expect(missingDelivery.status).toBe(404);
        expect(await expectJson(missingDelivery)).toEqual({
            error: 'not_found',
            message: 'Mail delivery job not found in this workspace.',
            resource: 'delivery',
        });

        const domains = await client.fetch('/api/mail/domains', {
            headers: { authorization },
        });
        expect(domains.status).toBe(200);
        expect(await expectJson(domains)).toEqual({ domains: [] });

        const addresses = await client.fetch('/api/mail/addresses', {
            headers: { authorization },
        });
        expect(addresses.status).toBe(200);
        expect(await expectJson(addresses)).toEqual({ addresses: [] });
    });

    it('returns documented Mail API send and reply errors without leaking provider internals', async () => {
        if (!expectStatefulContractsAvailable()) return;

        const sendToken = await issueOAuthTokens({
            scope: 'openid profile email workspace mail.send',
        });
        const send = await client.fetch('/api/mail/send', {
            method: 'POST',
            headers: {
                authorization: `Bearer ${sendToken.access_token}`,
                'content-type': 'application/json',
                'Idempotency-Key': 'contract-mail-send-1',
            },
            body: JSON.stringify({
                to: ['recipient@example.test'],
                cc: 'observer@example.test',
                bcc: ['audit@example.test'],
                reply_to: 'support@example.test',
                subject: 'Contract mail',
                text: 'Hello from the contract suite',
                headers: {
                    'X-Entity-Ref-ID': 'contract-mail-send',
                },
                tags: {
                    environment: 'contract',
                },
                source: 'contract.mail.send',
            }),
        });
        expect(send.status).toBe(502);
        expect(await expectJson(send)).toEqual({
            error: 'mail_send_failed',
            message: 'Mail delivery could not be queued or sent with the current provider configuration.',
            details: 'No email provider configured for tenant default',
        });

        const replyToken = await issueOAuthTokens({
            scope: 'openid profile email workspace mail.reply',
        });
        const missingThreadReply = await client.fetch('/api/mail/threads/missing-thread/reply', {
            method: 'POST',
            headers: {
                authorization: `Bearer ${replyToken.access_token}`,
                'content-type': 'application/json',
            },
            body: JSON.stringify({
                text: 'Reply body',
                source: 'contract.mail.reply',
            }),
        });
        expect(missingThreadReply.status).toBe(404);
        expect(await expectJson(missingThreadReply)).toEqual({
            error: 'not_found',
            message: 'Mail thread not found in this workspace.',
            resource: 'thread',
        });
    });

    it('exposes documented Publications API unauthenticated and public validation boundaries', async () => {
        const me = await client.fetch('/api/publications/me');
        expect(me.status).toBe(401);
        expect(await expectJson(me)).toEqual({
            error: 'Unauthorized',
            message: 'Please log in to view publications',
        });

        const invalidPublicId = await client.fetch('/api/publications/not-an-orcid');
        expect(invalidPublicId.status).toBe(400);
        expect(await expectJson(invalidPublicId)).toEqual({
            error: 'Invalid ORCID ID format. Expected: 0000-0000-0000-0000',
        });
    });

    it('starts GitHub login by redirecting to the provider with state and an Obscura callback URL', async () => {
        const response = await client.fetch('/auth/github/login?redirect=/profile', {
            redirect: 'manual',
        });
        expect(response.status).toBe(302);

        const location = response.headers.get('location');
        expect(location).toBeTruthy();
        const redirectUrl = new URL(location!);
        expect(`${redirectUrl.origin}${redirectUrl.pathname}`).toBe('https://github.com/login/oauth/authorize');
        expect(redirectUrl.searchParams.get('redirect_uri')).toBe(`${client.issuer}/auth/github/callback`);
        expect(redirectUrl.searchParams.get('state')).toBeTruthy();
        expect(redirectUrl.searchParams.get('scope')).toContain('read:user');
        expect(redirectUrl.searchParams.get('scope')).toContain('user:email');
        expect(redirectUrl.searchParams.get('allow_signup')).toBe('true');
    });

    it('rejects unsupported provider logins at the identity boundary', async () => {
        const response = await client.fetch('/auth/google/login?redirect=/profile');
        expect(response.status).toBe(400);
        expect(await expectJson(response)).toEqual({ error: 'Unsupported provider: google' });
    });

    it('returns a structured OAuth callback error when the provider callback is missing code or state', async () => {
        const response = await client.fetch('/auth/github/callback');
        expect(response.status).toBe(400);

        const body = await expectJson(response);
        expect(body).toMatchObject({
            error: 'Missing code or state',
            debug: {
                code: 'missing',
                state: 'missing',
            },
        });
    });

    it('rejects malformed magic-link send requests before persistence or delivery', async () => {
        const response = await client.fetch('/magic/send', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ email: 'not-an-email', redirectTo: '/profile' }),
        });
        expect(response.status).toBe(400);
        expect(await expectJson(response)).toEqual({ error: 'Valid email required' });
    });

    it('renders the password recovery request page without exposing account existence', async () => {
        const response = await client.fetch('/login/forgot', {
            headers: { 'CF-Connecting-IP': '198.51.100.20' },
        });
        expect(response.status).toBe(200);
        expect(response.headers.get('content-type') ?? '').toContain('text/html');

        const html = await response.text();
        expect(html).toContain('<title>Reset Password - W-ID</title>');
        expect(html).toContain('action="/login/forgot"');
        expect(html).toContain('name="email"');
        expect(html).toContain('Send Reset Link');
        expect(html).toContain('/login');
    });

    it('accepts malformed forgot-password submissions with the same success redirect used for enumeration resistance', async () => {
        const response = await client.fetch('/login/forgot', {
            method: 'POST',
            redirect: 'manual',
            headers: {
                'content-type': 'application/x-www-form-urlencoded',
                'CF-Connecting-IP': '198.51.100.21',
            },
            body: new URLSearchParams({ email: 'not-an-email' }),
        });
        expect(response.status).toBe(302);
        expect(response.headers.get('location')).toBe('/login/forgot?success=1');
    });

    it('redirects password reset page requests without a token back to forgot-password', async () => {
        const response = await client.fetch('/login/reset', {
            redirect: 'manual',
            headers: { 'CF-Connecting-IP': '198.51.100.22' },
        });
        expect(response.status).toBe(302);
        expect(response.headers.get('location')).toBe('/login/forgot');
    });

    it('renders the password reset form when a reset token is present', async () => {
        const response = await client.fetch('/login/reset?token=reset-token-1', {
            headers: { 'CF-Connecting-IP': '198.51.100.23' },
        });
        expect(response.status).toBe(200);
        expect(response.headers.get('content-type') ?? '').toContain('text/html');

        const html = await response.text();
        expect(html).toContain('Set a new password');
        expect(html).toContain('action="/login/reset"');
        expect(html).toContain('name="token" value="reset-token-1"');
        expect(html).toContain('name="password"');
        expect(html).toContain('name="confirmPassword"');
    });

    it('rejects password reset submissions with mismatched confirmation before token lookup', async () => {
        const response = await client.fetch('/login/reset', {
            method: 'POST',
            redirect: 'manual',
            headers: {
                'content-type': 'application/x-www-form-urlencoded',
                'CF-Connecting-IP': '198.51.100.24',
            },
            body: new URLSearchParams({
                token: 'reset-token-1',
                password: 'correct horse battery staple',
                confirmPassword: 'different horse battery staple',
            }),
        });
        expect(response.status).toBe(302);
        expect(response.headers.get('location')).toContain('/login/reset?token=reset-token-1');
        expect(response.headers.get('location')).toContain('Passwords%20do%20not%20match');
    });

    it('resets a password with a valid token, consumes existing sessions, and accepts only the new password', async () => {
        if (!expectStatefulContractsAvailable()) return;

        const oldCookie = await loginSeededUser('/profile');
        const beforeReset = await client.fetch('/auth/me', {
            headers: { cookie: oldCookie },
        });
        expect(beforeReset.status).toBe(200);

        const reset = await client.fetch('/login/reset', {
            method: 'POST',
            redirect: 'manual',
            headers: {
                'content-type': 'application/x-www-form-urlencoded',
                'CF-Connecting-IP': nextRequestIp(),
            },
            body: new URLSearchParams({
                token: SEEDED_RESET_TOKEN,
                password: SEEDED_RESET_PASSWORD,
                confirmPassword: SEEDED_RESET_PASSWORD,
            }),
        });
        expect(reset.status).toBe(302);
        expect(reset.headers.get('location')).toBe('/login/reset?success=1');

        const oldSession = await client.fetch('/auth/me', {
            headers: { cookie: oldCookie },
        });
        expect(oldSession.status).toBe(401);
        expect(await expectJson(oldSession)).toEqual({ authenticated: false });

        const oldPasswordLogin = await client.fetch('/login', {
            method: 'POST',
            redirect: 'manual',
            headers: {
                'content-type': 'application/x-www-form-urlencoded',
                'CF-Connecting-IP': nextRequestIp(),
            },
            body: new URLSearchParams({
                next: '/profile',
                email: SEEDED_USER_EMAIL,
                password: SEEDED_USER_PASSWORD,
            }),
        });
        expect(oldPasswordLogin.status).toBe(302);
        expect(oldPasswordLogin.headers.get('location')).toContain('/login?next=%2Fprofile');
        expect(oldPasswordLogin.headers.get('location')).toContain('Invalid%20email%20or%20password');

        const newPasswordLogin = await client.fetch('/login', {
            method: 'POST',
            redirect: 'manual',
            headers: {
                'content-type': 'application/x-www-form-urlencoded',
                'CF-Connecting-IP': nextRequestIp(),
            },
            body: new URLSearchParams({
                next: '/profile',
                email: SEEDED_USER_EMAIL,
                password: SEEDED_RESET_PASSWORD,
            }),
        });
        expect(newPasswordLogin.status).toBe(302);
        expect(newPasswordLogin.headers.get('location')).toBe('/profile');
        const newCookie = extractCookieHeader(newPasswordLogin);
        expect(newCookie).toContain('session_id=');

        const newSession = await client.fetch('/auth/me', {
            headers: { cookie: newCookie },
        });
        expect(newSession.status).toBe(200);
        expect(await expectJson(newSession)).toMatchObject({
            authenticated: true,
            user: {
                id: SEEDED_USER_ID,
                email: SEEDED_USER_EMAIL,
            },
        });
    });

    it('renders hosted magic-link login and rejects invalid magic-link form emails before provider lookup', async () => {
        const page = await client.fetch('/login/magic?next=/profile', {
            headers: { 'CF-Connecting-IP': '198.51.100.25' },
        });
        expect(page.status).toBe(200);
        const html = await page.text();
        expect(html).toContain('Sign in with Magic Link');
        expect(html).toContain('action="/login/magic"');
        expect(html).toContain('name="next" value="/profile"');
        expect(html).toContain('name="email"');
        expect(html).toContain('/login?next=%2Fprofile');

        const invalidSubmit = await client.fetch('/login/magic', {
            method: 'POST',
            redirect: 'manual',
            headers: {
                'content-type': 'application/x-www-form-urlencoded',
                'CF-Connecting-IP': '198.51.100.26',
            },
            body: new URLSearchParams({ email: 'not-an-email', next: '/profile' }),
        });
        expect(invalidSubmit.status).toBe(302);
        expect(invalidSubmit.headers.get('location')).toBe('/login/magic?next=%2Fprofile&error=invalid');
    });

    it('requires an authenticated session before MFA setup or challenge pages are shown', async () => {
        const setup = await client.fetch('/mfa/setup', {
            redirect: 'manual',
            headers: { 'CF-Connecting-IP': '198.51.100.27' },
        });
        expect(setup.status).toBe(302);
        expect(setup.headers.get('location')).toBe('/login?next=/mfa/setup');

        const challenge = await client.fetch('/mfa/challenge', {
            redirect: 'manual',
            headers: { 'CF-Connecting-IP': '198.51.100.28' },
        });
        expect(challenge.status).toBe(302);
        expect(challenge.headers.get('location')).toBe('/login');
    });

    it('requires MFA after password verification and creates a session only after a valid TOTP code', async () => {
        if (!expectStatefulContractsAvailable()) return;

        const passwordStep = await client.fetch('/login', {
            method: 'POST',
            redirect: 'manual',
            headers: {
                'content-type': 'application/x-www-form-urlencoded',
                'CF-Connecting-IP': nextRequestIp(),
            },
            body: new URLSearchParams({
                next: '/profile',
                email: SEEDED_MFA_USER_EMAIL,
                password: SEEDED_MFA_USER_PASSWORD,
            }),
        });
        expect(passwordStep.status).toBe(302);
        const mfaLocation = passwordStep.headers.get('location');
        expect(mfaLocation).toBeTruthy();
        const mfaUrl = new URL(mfaLocation!, client.issuer);
        expect(mfaUrl.pathname).toBe('/login/mfa');
        const mfaToken = mfaUrl.searchParams.get('token');
        expect(mfaToken).toBeTruthy();
        expect(extractCookieHeader(passwordStep)).toBe('');

        const challengePage = await client.fetch(mfaLocation!, {
            headers: { 'CF-Connecting-IP': nextRequestIp() },
        });
        expect(challengePage.status).toBe(200);
        const challengeHtml = await challengePage.text();
        expect(challengeHtml).toContain('<title>Two-Factor Authentication - W-ID</title>');
        expect(challengeHtml).toContain('action="/login/mfa"');
        expect(challengeHtml).toContain(`name="token" value="${mfaToken}"`);
        expect(challengeHtml).toContain('name="code"');
        expect(challengeHtml).toContain('mfa-context-panel');
        expect(challengeHtml).toContain('Authenticator app or backup code');

        const now = Math.floor(Date.now() / 1000);
        const validCodes = new Set(await Promise.all(
            [-30, 0, 30].map((offset) => generateTotp(SEEDED_MFA_SECRET, now + offset)),
        ));
        let invalidCode = '000000';
        while (validCodes.has(invalidCode)) {
            invalidCode = (Number(invalidCode) + 1).toString().padStart(6, '0');
        }

        const invalidMfa = await client.fetch('/login/mfa', {
            method: 'POST',
            redirect: 'manual',
            headers: {
                'content-type': 'application/x-www-form-urlencoded',
                'CF-Connecting-IP': nextRequestIp(),
            },
            body: new URLSearchParams({
                token: mfaToken!,
                code: invalidCode,
            }),
        });
        expect(invalidMfa.status).toBe(302);
        const invalidMfaUrl = new URL(invalidMfa.headers.get('location')!, client.issuer);
        expect(invalidMfaUrl.pathname).toBe('/login/mfa');
        expect(invalidMfaUrl.searchParams.get('token')).toBe(mfaToken);
        expect(invalidMfaUrl.searchParams.get('error')).toBe('Invalid or expired code');
        expect(extractCookieHeader(invalidMfa)).toBe('');

        const validCode = await generateTotp(SEEDED_MFA_SECRET);
        const validMfa = await client.fetch('/login/mfa', {
            method: 'POST',
            redirect: 'manual',
            headers: {
                'content-type': 'application/x-www-form-urlencoded',
                'CF-Connecting-IP': nextRequestIp(),
            },
            body: new URLSearchParams({
                token: mfaToken!,
                code: validCode,
            }),
        });
        expect(validMfa.status).toBe(302);
        expect(validMfa.headers.get('location')).toBe('/profile');
        const cookie = extractCookieHeader(validMfa);
        expect(cookie).toContain('session_id=');
        expect(cookie).toContain('token=');

        const me = await client.fetch('/auth/me', {
            headers: { cookie },
        });
        expect(me.status).toBe(200);
        expect(await expectJson(me)).toEqual({
            authenticated: true,
            user: {
                id: SEEDED_MFA_USER_ID,
                email: SEEDED_MFA_USER_EMAIL,
                displayName: 'MFA Contract User',
                avatarUrl: null,
            },
        });
    });

    it('issues a passkey authentication challenge without requiring an existing session', async () => {
        const response = await client.fetch('/passkeys/login-options?redirect=/profile');
        expect(response.status).toBe(200);

        const body = await expectJson(response);
        expect(typeof body.challenge).toBe('string');
        expect((body.challenge as string).length).toBeGreaterThan(20);
        expect(body.rpId).toBe('id.example.test');
        expect(body.userVerification).toBe('preferred');
        expect(body).not.toHaveProperty('allowCredentials');
    });

    it('rejects malformed passkey login submissions before creating a session', async () => {
        const response = await client.fetch('/passkeys/login', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({}),
        });
        expect(response.status).toBe(400);
        expect(await expectJson(response)).toEqual({ error: 'missing_fields' });
    });
});
