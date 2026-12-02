import { describe, it, expect } from 'vitest';
import { generateId, generateState, generateCodeVerifier, generateCodeChallenge, verifyCodeChallenge, base64UrlEncode, hashSecret, verifySecret } from '../src/services/crypto';

describe('crypto', () => {
    describe('generateId', () => {
        it('should generate a string of default length 24', () => {
            const id = generateId();
            expect(id).toHaveLength(24);
        });

        it('should generate a string of custom length', () => {
            const id = generateId(16);
            expect(id).toHaveLength(16);
        });

        it('should generate unique IDs', () => {
            const ids = new Set(Array.from({ length: 100 }, () => generateId()));
            expect(ids.size).toBe(100);
        });

        it('should only contain hex characters', () => {
            const id = generateId();
            expect(id).toMatch(/^[0-9a-f]+$/);
        });
    });

    describe('generateState', () => {
        it('should generate a 32-char hex string', () => {
            const state = generateState();
            expect(state).toHaveLength(32);
            expect(state).toMatch(/^[0-9a-f]+$/);
        });
    });

    describe('PKCE', () => {
        it('should generate a valid code verifier', () => {
            const verifier = generateCodeVerifier();
            expect(verifier.length).toBeGreaterThan(0);
            // Base64URL should not contain +, /, or =
            expect(verifier).not.toMatch(/[+/=]/);
        });

        it('should generate code challenge from verifier (S256)', async () => {
            const verifier = generateCodeVerifier();
            const challenge = await generateCodeChallenge(verifier);

            expect(challenge.length).toBeGreaterThan(0);
            expect(challenge).not.toMatch(/[+/=]/);
        });

        it('should verify correct code challenge (S256)', async () => {
            const verifier = generateCodeVerifier();
            const challenge = await generateCodeChallenge(verifier);

            const isValid = await verifyCodeChallenge(verifier, challenge, 'S256');
            expect(isValid).toBe(true);
        });

        it('should reject wrong verifier', async () => {
            const verifier1 = generateCodeVerifier();
            const verifier2 = generateCodeVerifier();
            const challenge = await generateCodeChallenge(verifier1);

            const isValid = await verifyCodeChallenge(verifier2, challenge, 'S256');
            expect(isValid).toBe(false);
        });

        it('should support plain method', async () => {
            const verifier = 'plain-test-verifier';
            const isValid = await verifyCodeChallenge(verifier, verifier, 'plain');
            expect(isValid).toBe(true);
        });
    });

    describe('base64UrlEncode', () => {
        it('should encode without padding or special chars', () => {
            const data = new Uint8Array([72, 101, 108, 108, 111]); // "Hello"
            const encoded = base64UrlEncode(data);

            expect(encoded).not.toContain('+');
            expect(encoded).not.toContain('/');
            expect(encoded).not.toContain('=');
        });
    });

    describe('encrypt / decrypt', () => {
        const testKey = 'test-encryption-key-for-aes-gcm';

        it('should encrypt and decrypt a string round trip', async () => {
            const { encrypt, decrypt } = await import('../src/services/crypto');
            const plaintext = 'my-secret-provider-client-secret';
            const encrypted = await encrypt(plaintext, testKey);
            const decrypted = await decrypt(encrypted, testKey);
            expect(decrypted).toBe(plaintext);
        });

        it('should produce different ciphertexts for same plaintext (random IV)', async () => {
            const { encrypt } = await import('../src/services/crypto');
            const plaintext = 'same-plaintext';
            const enc1 = await encrypt(plaintext, testKey);
            const enc2 = await encrypt(plaintext, testKey);
            expect(enc1).not.toBe(enc2);
        });

        it('should fail to decrypt with wrong key', async () => {
            const { encrypt, decrypt } = await import('../src/services/crypto');
            const encrypted = await encrypt('secret', testKey);
            await expect(decrypt(encrypted, 'wrong-key')).rejects.toThrow();
        });

        it('should handle empty string', async () => {
            const { encrypt, decrypt } = await import('../src/services/crypto');
            const encrypted = await encrypt('', testKey);
            const decrypted = await decrypt(encrypted, testKey);
            expect(decrypted).toBe('');
        });

        it('should handle unicode content', async () => {
            const { encrypt, decrypt } = await import('../src/services/crypto');
            const plaintext = '你好世界 🌍 émojis';
            const encrypted = await encrypt(plaintext, testKey);
            const decrypted = await decrypt(encrypted, testKey);
            expect(decrypted).toBe(plaintext);
        });
    });

    describe('signJWT / verifyJWT', () => {
        const jwtSecret = 'test-jwt-secret-key-for-testing';

        it('should sign and verify a JWT token', async () => {
            const { signJWT, verifyJWT } = await import('../src/services/crypto');
            const payload = { sub: 'user-123', email: 'test@example.com' };
            const token = await signJWT(payload, jwtSecret, '1h');

            expect(token).toBeTruthy();
            expect(token.split('.')).toHaveLength(3); // header.payload.signature

            const verified = await verifyJWT(token, jwtSecret);
            expect(verified).not.toBeNull();
            expect(verified!.sub).toBe('user-123');
            expect(verified!.email).toBe('test@example.com');
        });

        it('should return null for invalid token', async () => {
            const { verifyJWT } = await import('../src/services/crypto');
            const result = await verifyJWT('invalid.token.here', jwtSecret);
            expect(result).toBeNull();
        });

        it('should return null for token signed with different secret', async () => {
            const { signJWT, verifyJWT } = await import('../src/services/crypto');
            const token = await signJWT({ sub: 'user-1' }, 'secret-a', '1h');
            const result = await verifyJWT(token, 'secret-b');
            expect(result).toBeNull();
        });

        it('should return null for expired token', async () => {
            const { signJWT, verifyJWT } = await import('../src/services/crypto');
            // Sign with 0 seconds expiry (already expired)
            const token = await signJWT({ sub: 'user-1' }, jwtSecret, '0s');
            // Wait a tiny bit to ensure expiry
            await new Promise(r => setTimeout(r, 50));
            const result = await verifyJWT(token, jwtSecret);
            expect(result).toBeNull();
        });

        it('should include iat and exp claims', async () => {
            const { signJWT, verifyJWT } = await import('../src/services/crypto');
            const token = await signJWT({ sub: 'user-1' }, jwtSecret, '1h');
            const claims = await verifyJWT(token, jwtSecret);
            expect(claims).not.toBeNull();
            expect(claims!.iat).toBeDefined();
            expect(claims!.exp).toBeDefined();
            expect(claims!.exp).toBeGreaterThan(claims!.iat as number);
        });
    });

    describe('verifyCodeChallenge edge cases', () => {
        it('should return false for unknown method', async () => {
            const isValid = await verifyCodeChallenge('verifier', 'challenge', 'unknown');
            expect(isValid).toBe(false);
        });
    });

    describe('hashSecret / verifySecret', () => {
        it('should hash and verify a secret', async () => {
            const secret = 'test-client-secret-12345';
            const hash = await hashSecret(secret);

            const isValid = await verifySecret(secret, hash);
            expect(isValid).toBe(true);
        });

        it('should reject wrong secret', async () => {
            const hash = await hashSecret('correct-secret');
            const isValid = await verifySecret('wrong-secret', hash);
            expect(isValid).toBe(false);
        });

        it('should produce different hashes for different secrets', async () => {
            const hash1 = await hashSecret('secret-a');
            const hash2 = await hashSecret('secret-b');
            expect(hash1).not.toBe(hash2);
        });

        it('should produce consistent hash for same secret', async () => {
            const hash1 = await hashSecret('same-secret');
            const hash2 = await hashSecret('same-secret');
            expect(hash1).toBe(hash2);
        });
    });
});
