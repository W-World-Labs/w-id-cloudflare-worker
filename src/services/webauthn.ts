/**
 * WebAuthn / Passkeys Service
 * 
 * Wraps @simplewebauthn/server for Cloudflare Workers compatibility.
 * Handles registration and authentication ceremony options/verification.
 */
import {
    generateRegistrationOptions,
    verifyRegistrationResponse,
    generateAuthenticationOptions,
    verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import type {
    GenerateRegistrationOptionsOpts,
    VerifyRegistrationResponseOpts,
    GenerateAuthenticationOptionsOpts,
    VerifyAuthenticationResponseOpts,
    VerifiedRegistrationResponse,
    VerifiedAuthenticationResponse,
} from '@simplewebauthn/server';
import type {
    AuthenticatorTransportFuture,
    RegistrationResponseJSON,
    AuthenticationResponseJSON,
    PublicKeyCredentialDescriptorJSON,
} from '@simplewebauthn/server';

// ── Types ──

export interface StoredCredential {
    credentialId: string;       // base64url
    publicKey: string;          // base64url
    counter: number;
    transports?: AuthenticatorTransportFuture[];
}

export interface WebAuthnConfig {
    rpName: string;
    rpID: string;
    origin: string;
}

// ── Helpers ──

/** Extract RP config from BASE_URL environment variable */
export function getWebAuthnConfig(baseUrl: string): WebAuthnConfig {
    const url = new URL(baseUrl);
    return {
        rpName: 'W-ID',
        rpID: url.hostname,
        origin: url.origin,
    };
}

// ── Registration ──

export async function getRegistrationOptions(
    user: { id: string; email: string; displayName?: string | null },
    existingCredentials: StoredCredential[],
    config: WebAuthnConfig,
): Promise<ReturnType<typeof generateRegistrationOptions>> {
    const opts: GenerateRegistrationOptionsOpts = {
        rpName: config.rpName,
        rpID: config.rpID,
        userName: user.email,
        userDisplayName: user.displayName || user.email,
        // Prevent re-registering existing credentials
        excludeCredentials: existingCredentials.map((c) => ({
            id: c.credentialId,
            type: 'public-key' as const,
            transports: c.transports,
        })),
        // Prefer platform authenticators (Touch ID, Face ID, Windows Hello)
        authenticatorSelection: {
            residentKey: 'preferred',
            userVerification: 'preferred',
        },
        attestationType: 'none', // We don't need attestation for most use cases
    };

    return generateRegistrationOptions(opts);
}

export async function verifyRegistration(
    response: RegistrationResponseJSON,
    expectedChallenge: string,
    config: WebAuthnConfig,
): Promise<VerifiedRegistrationResponse> {
    const opts: VerifyRegistrationResponseOpts = {
        response,
        expectedChallenge,
        expectedOrigin: config.origin,
        expectedRPID: config.rpID,
        requireUserVerification: false, // Allow devices that skip UV
    };

    return verifyRegistrationResponse(opts);
}

// ── Authentication ──

export async function getAuthenticationOptions(
    credentials: StoredCredential[],
    config: WebAuthnConfig,
): Promise<ReturnType<typeof generateAuthenticationOptions>> {
    const allowCredentials: PublicKeyCredentialDescriptorJSON[] = credentials.map((c) => ({
        id: c.credentialId,
        type: 'public-key' as const,
        transports: c.transports,
    }));

    const opts: GenerateAuthenticationOptionsOpts = {
        rpID: config.rpID,
        allowCredentials: allowCredentials.length > 0 ? allowCredentials : undefined,
        userVerification: 'preferred',
    };

    return generateAuthenticationOptions(opts);
}

export async function verifyAuthentication(
    response: AuthenticationResponseJSON,
    credential: StoredCredential,
    expectedChallenge: string,
    config: WebAuthnConfig,
): Promise<VerifiedAuthenticationResponse> {
    // Decode base64url public key to Uint8Array
    const publicKeyBytes = base64UrlToUint8Array(credential.publicKey) as Uint8Array<ArrayBuffer>;

    const opts: VerifyAuthenticationResponseOpts = {
        response,
        expectedChallenge,
        expectedOrigin: config.origin,
        expectedRPID: config.rpID,
        credential: {
            id: credential.credentialId,
            publicKey: publicKeyBytes,
            counter: credential.counter,
            transports: credential.transports,
        },
        requireUserVerification: false,
    };

    return verifyAuthenticationResponse(opts);
}

// ── Base64URL Utilities ──

export function uint8ArrayToBase64Url(bytes: Uint8Array): string {
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlToUint8Array(base64url: string): Uint8Array {
    const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
}
