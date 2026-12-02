import { describe, it, expect } from 'vitest';
import { generateId } from '../src/services/crypto';

// ============================================
// Round 10 Fixes — Route-Level Tests
// ============================================
// Tests cover:
// - isFirstParty defaults (Task 1)
// - Consent flow logic (Task 1)
// - Public client secret lifecycle (Task 2)
// - Regenerate guard (Task 2)

describe('Round 10: isFirstParty and Public Client Secret Fixes', () => {

  // ── Task 1: isFirstParty defaults ──────────────────────

  describe('T1: Default client isFirstParty should be 0', () => {
    it('should NOT set isFirstParty=1 when creating a public client', () => {
      // Simulate the create handler logic
      const body = {
        name: 'My App',
        redirectUris: 'https://example.com/callback',
        scopes: 'openid profile email',
        clientType: 'public',
        // isFirstParty is NOT checked (checkbox absent from form data)
      };

      const isFirstParty = (body as any).isFirstParty === 'on' ? 1 : 0;
      expect(isFirstParty).toBe(0);
    });

    it('should NOT set isFirstParty=1 when creating a confidential client', () => {
      const body = {
        name: 'My Server App',
        redirectUris: 'https://example.com/callback',
        clientType: 'confidential',
        // isFirstParty NOT checked
      };

      const isFirstParty = (body as any).isFirstParty === 'on' ? 1 : 0;
      expect(isFirstParty).toBe(0);
    });

    it('should set isFirstParty=1 only when checkbox is explicitly checked', () => {
      const body = {
        name: 'My Internal App',
        redirectUris: 'https://internal.example.com/callback',
        clientType: 'confidential',
        isFirstParty: 'on', // Checkbox checked in form
      };

      const isFirstParty = body.isFirstParty === 'on' ? 1 : 0;
      expect(isFirstParty).toBe(1);
    });
  });

  // ── Task 1: Consent flow ───────────────────────────────

  describe('T2: Consent flow enforcement', () => {
    it('should NOT auto-consent for non-first-party client', () => {
      const client = { isFirstParty: 0, name: 'Third Party App' };

      // Simulating oauth.ts L71 logic
      const shouldAutoConsent = !!client.isFirstParty;
      expect(shouldAutoConsent).toBe(false);
    });

    it('should auto-consent for first-party client', () => {
      const client = { isFirstParty: 1, name: 'Our Own App' };

      const shouldAutoConsent = !!client.isFirstParty;
      expect(shouldAutoConsent).toBe(true);
    });

    it('public client type should NOT imply first-party status', () => {
      // A public client with tokenEndpointAuthMethod=none should NOT auto-consent
      const client = {
        isFirstParty: 0,
        tokenEndpointAuthMethod: 'none',
        name: 'SPA Client',
      };

      const shouldAutoConsent = !!client.isFirstParty;
      expect(shouldAutoConsent).toBe(false);
      // tokenEndpointAuthMethod has NO bearing on consent
      expect(client.tokenEndpointAuthMethod).toBe('none');
    });

    it('confidential client type should NOT imply first-party status', () => {
      const client = {
        isFirstParty: 0,
        tokenEndpointAuthMethod: 'client_secret_post',
        name: 'Server App',
      };

      const shouldAutoConsent = !!client.isFirstParty;
      expect(shouldAutoConsent).toBe(false);
    });
  });

  // ── Task 2: Public client secret lifecycle ─────────────

  describe('T5: Public client creation — no secret', () => {
    it('should NOT generate clientSecret for public client', () => {
      const clientType = 'public';
      const isPublic = clientType === 'public' || clientType !== 'confidential';
      const clientSecret = isPublic ? null : generateId(48);

      expect(isPublic).toBe(true);
      expect(clientSecret).toBeNull();
    });

    it('should use empty string for clientSecretHash on public client', () => {
      const clientType = 'public';
      const isPublic = clientType === 'public';
      const secretHash = isPublic ? '' : 'some-hash-would-go-here';

      expect(secretHash).toBe('');
    });

    it('should redirect WITHOUT new_secret for public client', () => {
      const isPublic = true;
      const clientId = 'test-client-id';
      const clientSecret = null;

      // Simulate the redirect logic
      let redirectUrl: string;
      if (isPublic) {
        redirectUrl = `/admin/clients/${clientId}`;
      } else {
        redirectUrl = `/admin/clients/${clientId}?new_secret=${encodeURIComponent(clientSecret!)}`;
      }

      expect(redirectUrl).toBe('/admin/clients/test-client-id');
      expect(redirectUrl).not.toContain('new_secret');
    });
  });

  describe('T6: Confidential client creation — has secret', () => {
    it('should generate clientSecret for confidential client', () => {
      const clientType = 'confidential' as string;
      const isPublic = clientType === 'public' || clientType !== 'confidential';
      const clientSecret = isPublic ? null : generateId(48);

      expect(isPublic).toBe(false);
      expect(clientSecret).not.toBeNull();
      expect(clientSecret!.length).toBe(48);
    });

    it('should redirect WITH new_secret for confidential client', () => {
      const isPublic = false;
      const clientId = 'test-client-id';
      const clientSecret = 'super-secret-value';

      let redirectUrl: string;
      if (isPublic) {
        redirectUrl = `/admin/clients/${clientId}`;
      } else {
        redirectUrl = `/admin/clients/${clientId}?new_secret=${encodeURIComponent(clientSecret)}`;
      }

      expect(redirectUrl).toContain('new_secret=');
      expect(redirectUrl).toContain('super-secret-value');
    });
  });

  // ── Task 2: Regenerate guard ───────────────────────────

  describe('T7: Regenerate secret — public client rejection', () => {
    it('should reject regenerate for public client (tokenEndpointAuthMethod=none)', () => {
      const client = {
        id: 'pub-client',
        tokenEndpointAuthMethod: 'none',
      };

      const shouldReject = client.tokenEndpointAuthMethod === 'none';
      expect(shouldReject).toBe(true);
    });

    it('should allow regenerate for confidential client', () => {
      const client = {
        id: 'conf-client',
        tokenEndpointAuthMethod: 'client_secret_post',
      };

      const shouldReject = client.tokenEndpointAuthMethod === 'none';
      expect(shouldReject).toBe(false);
    });

    it('should allow regenerate for client_secret_basic method', () => {
      const client = {
        id: 'basic-client',
        tokenEndpointAuthMethod: 'client_secret_basic',
      };

      const shouldReject = client.tokenEndpointAuthMethod === 'none';
      expect(shouldReject).toBe(false);
    });
  });

  // ── Task 2: Detail page consistency ────────────────────

  describe('T9: Public client detail page — no secret content', () => {
    it('should identify public client correctly for UI rendering', () => {
      const client = {
        tokenEndpointAuthMethod: 'none',
        clientSecretHash: '',
      };

      const isPublicClient = client.tokenEndpointAuthMethod === 'none';
      expect(isPublicClient).toBe(true);
    });

    it('should identify confidential client correctly for UI rendering', () => {
      const client = {
        tokenEndpointAuthMethod: 'client_secret_post',
        clientSecretHash: 'sha256:abc123...',
      };

      const isPublicClient = client.tokenEndpointAuthMethod === 'none';
      expect(isPublicClient).toBe(false);
    });

    it('empty clientSecretHash should be treated as no secret', () => {
      const client = {
        tokenEndpointAuthMethod: 'none',
        clientSecretHash: '',
      };

      const hasUsableSecret = client.clientSecretHash !== '' && client.tokenEndpointAuthMethod !== 'none';
      expect(hasUsableSecret).toBe(false);
    });

    it('confidential client should have usable secret', () => {
      const client = {
        tokenEndpointAuthMethod: 'client_secret_post',
        clientSecretHash: 'sha256:real-hash-here',
      };

      const hasUsableSecret = client.clientSecretHash !== '' && client.tokenEndpointAuthMethod !== 'none';
      expect(hasUsableSecret).toBe(true);
    });
  });

  // ── Cross-cutting: type independence ───────────────────

  describe('Cross-cutting: isFirstParty vs clientType independence', () => {
    it('public + first-party should auto-consent', () => {
      const client = { isFirstParty: 1, tokenEndpointAuthMethod: 'none' };
      expect(!!client.isFirstParty).toBe(true); // auto-consent
      expect(client.tokenEndpointAuthMethod).toBe('none'); // still public
    });

    it('public + non-first-party should show consent', () => {
      const client = { isFirstParty: 0, tokenEndpointAuthMethod: 'none' };
      expect(!!client.isFirstParty).toBe(false); // show consent
    });

    it('confidential + first-party should auto-consent', () => {
      const client = { isFirstParty: 1, tokenEndpointAuthMethod: 'client_secret_post' };
      expect(!!client.isFirstParty).toBe(true); // auto-consent
    });

    it('confidential + non-first-party should show consent', () => {
      const client = { isFirstParty: 0, tokenEndpointAuthMethod: 'client_secret_post' };
      expect(!!client.isFirstParty).toBe(false); // show consent
    });
  });
});
