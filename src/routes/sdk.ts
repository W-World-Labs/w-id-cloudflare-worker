/**
 * SDK Distribution Route — serves the hosted W-ID browser SDK from the Worker CDN.
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { APP_VERSION } from '../version';

const sdk = new Hono<{ Bindings: Env }>();

const sdkSource = (baseUrl: string, appVersion: string) => `/**
 * W-ID — JavaScript SDK v${appVersion}
 * ${baseUrl}/docs/sdk
 *
 * Usage:
 *   const auth = WID.init({ clientId: 'xxx', redirectUri: '/callback' });
 *   auth.login();
 *
 * @license MIT
 */
(function(global) {
  'use strict';

  // ── Helpers ──────────────────────────────────────────────
  function generateRandomString(length) {
    var arr = new Uint8Array(length);
    crypto.getRandomValues(arr);
    return Array.from(arr, function(b) { return b.toString(16).padStart(2, '0'); }).join('').slice(0, length);
  }

  function base64urlEncode(buffer) {
    var bytes = new Uint8Array(buffer);
    var str = '';
    for (var i = 0; i < bytes.length; i++) str += String.fromCharCode(bytes[i]);
    return btoa(str).replace(/[+]/g, '-').replace(/[/]/g, '_').replace(/=+$/, '');
  }

  async function sha256(plain) {
    var encoder = new TextEncoder();
    var data = encoder.encode(plain);
    return await crypto.subtle.digest('SHA-256', data);
  }

  async function generatePKCE() {
    var verifier = generateRandomString(64);
    var hashed = await sha256(verifier);
    var challenge = base64urlEncode(hashed);
    return { verifier: verifier, challenge: challenge };
  }

  // ── Storage ──────────────────────────────────────────────
  var STORAGE_PREFIX = 'obscura_id_';

  function store(key, value) {
    try { localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value)); } catch(e) {}
  }
  function load(key) {
    try { var v = localStorage.getItem(STORAGE_PREFIX + key); return v ? JSON.parse(v) : null; } catch(e) { return null; }
  }
  function remove(key) {
    try { localStorage.removeItem(STORAGE_PREFIX + key); } catch(e) {}
  }

  // ── W-ID Class ───────────────────────────────────────────
  function WIDClient(config) {
    this.clientId = config.clientId;
    this.baseUrl = config.baseUrl || '${baseUrl}';
    this.redirectUri = config.redirectUri || (location.origin + '/callback');
    this.scope = config.scope || 'openid email profile';
    this._listeners = [];
    this._user = null;
    this._initialized = false;

    // Auto-restore session
    var tokens = load('tokens');
    if (tokens && tokens.access_token) {
      this._tokens = tokens;
      this._initialized = true;
    }
  }

  WIDClient.prototype = {
    // ── login() — Start OAuth flow with PKCE ──
    login: async function(options) {
      options = options || {};
      var pkce = await generatePKCE();
      var state = generateRandomString(32);

      // Store PKCE verifier + state for callback
      store('pkce_verifier', pkce.verifier);
      store('oauth_state', state);

      var params = new URLSearchParams({
        response_type: 'code',
        client_id: this.clientId,
        redirect_uri: options.redirectUri || this.redirectUri,
        scope: options.scope || this.scope,
        state: state,
        code_challenge: pkce.challenge,
        code_challenge_method: 'S256'
      });

      var url = this.baseUrl + '/oauth/authorize?' + params.toString();
      window.location.href = url;
    },

    // ── handleCallback() — Exchange code for tokens ──
    handleCallback: async function() {
      var params = new URLSearchParams(window.location.search);
      var code = params.get('code');
      var state = params.get('state');
      var error = params.get('error');

      if (error) {
        throw new Error('OAuth error: ' + error + ' — ' + (params.get('error_description') || ''));
      }
      if (!code) {
        throw new Error('No authorization code in callback URL');
      }

      // Verify state
      var savedState = load('oauth_state');
      if (state !== savedState) {
        throw new Error('State mismatch — possible CSRF attack');
      }

      // Get PKCE verifier
      var verifier = load('pkce_verifier');
      if (!verifier) {
        throw new Error('PKCE verifier not found — login flow was not started');
      }

      // Exchange code for tokens
      var res = await fetch(this.baseUrl + '/oauth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: this.clientId,
          code: code,
          redirect_uri: this.redirectUri,
          code_verifier: verifier
        })
      });

      if (!res.ok) {
        var errBody = await res.json().catch(function() { return {}; });
        throw new Error('Token exchange failed: ' + (errBody.error_description || errBody.error || res.status));
      }

      var tokens = await res.json();
      this._tokens = tokens;
      store('tokens', tokens);

      // Schedule refresh
      if (tokens.expires_in) {
        this._scheduleRefresh(tokens.expires_in);
      }

      // Clean up
      remove('pkce_verifier');
      remove('oauth_state');

      // Notify listeners
      this._notifyListeners({ type: 'login', user: await this.getUser() });

      return tokens;
    },

    // ── getUser() — Fetch current user info ──
    getUser: async function(forceRefresh) {
      if (this._user && !forceRefresh) return this._user;

      var token = this.getToken();
      if (!token) return null;

      var res = await fetch(this.baseUrl + '/oauth/userinfo', {
        headers: { 'Authorization': 'Bearer ' + token }
      });

      if (!res.ok) {
        if (res.status === 401) {
          // Try refresh
          var refreshed = await this._refreshTokens();
          if (!refreshed) { this._clearSession(); return null; }
          return await this.getUser(true);
        }
        return null;
      }

      this._user = await res.json();
      return this._user;
    },

    // ── getToken() — Get current access token ──
    getToken: function() {
      var tokens = this._tokens || load('tokens');
      return tokens ? tokens.access_token : null;
    },

    // ── getSubscription() — Get user subscription info ──
    getSubscription: async function() {
      var token = this.getToken();
      if (!token) return null;

      var res = await fetch(this.baseUrl + '/oauth/subscription', {
        headers: { 'Authorization': 'Bearer ' + token }
      });
      if (!res.ok) return null;
      return await res.json();
    },

    // ── logout() — Clear session and redirect ──
    logout: function(options) {
      options = options || {};
      this._clearSession();
      this._notifyListeners({ type: 'logout' });

      if (options.redirect !== false) {
        var logoutUrl = this.baseUrl + '/oauth/logout';
        if (options.returnTo) {
          logoutUrl += '?post_logout_redirect_uri=' + encodeURIComponent(options.returnTo);
        }
        window.location.href = logoutUrl;
      }
    },

    // ── isAuthenticated() — Quick check ──
    isAuthenticated: function() {
      return !!this.getToken();
    },

    // ── onAuthChange(callback) — Subscribe to auth state changes ──
    onAuthChange: function(callback) {
      this._listeners.push(callback);
      // Return unsubscribe function
      var listeners = this._listeners;
      return function() {
        var idx = listeners.indexOf(callback);
        if (idx > -1) listeners.splice(idx, 1);
      };
    },

    // ── Internal: Refresh tokens ──
    _refreshTokens: async function() {
      var tokens = this._tokens || load('tokens');
      if (!tokens || !tokens.refresh_token) return false;

      try {
        var res = await fetch(this.baseUrl + '/oauth/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: 'refresh_token',
            client_id: this.clientId,
            refresh_token: tokens.refresh_token
          })
        });

        if (!res.ok) return false;

        var newTokens = await res.json();
        this._tokens = newTokens;
        store('tokens', newTokens);
        this._user = null; // Invalidate cached user

        if (newTokens.expires_in) {
          this._scheduleRefresh(newTokens.expires_in);
        }
        return true;
      } catch(e) {
        return false;
      }
    },

    _scheduleRefresh: function(expiresIn) {
      var self = this;
      // Refresh 60 seconds before expiry (min 10s)
      var delay = Math.max((expiresIn - 60) * 1000, 10000);
      if (this._refreshTimer) clearTimeout(this._refreshTimer);
      this._refreshTimer = setTimeout(function() { self._refreshTokens(); }, delay);
    },

    _clearSession: function() {
      this._tokens = null;
      this._user = null;
      remove('tokens');
      remove('pkce_verifier');
      remove('oauth_state');
      if (this._refreshTimer) clearTimeout(this._refreshTimer);
    },

    _notifyListeners: function(event) {
      for (var i = 0; i < this._listeners.length; i++) {
        try { this._listeners[i](event); } catch(e) { console.error('[W-ID] Listener error:', e); }
      }
    }
  };

  // ── Factory ──────────────────────────────────────────────
  var WID = {
    _instance: null,

    /**
     * Initialize the SDK
     * @param {Object} config
     * @param {string} config.clientId — Your OAuth Client ID
     * @param {string} [config.baseUrl] — W-ID server URL (default: ${baseUrl})
     * @param {string} [config.redirectUri] — OAuth callback URL (default: origin/callback)
     * @param {string} [config.scope] — OAuth scopes (default: 'openid email profile')
     * @returns {WIDClient}
     */
    init: function(config) {
      if (!config || !config.clientId) {
        throw new Error('[W-ID] clientId is required. Get one at ${baseUrl}/admin/clients');
      }
      this._instance = new WIDClient(config);
      return this._instance;
    },

    /** Get the current instance */
    getInstance: function() {
      if (!this._instance) throw new Error('[W-ID] Call WID.init() first');
      return this._instance;
    },

    /** Version */
    version: '${appVersion}'
  };

  // ── Export ───────────────────────────────────────────────
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = WID;
  } else {
    global.WID = WID;
  }

})(typeof window !== 'undefined' ? window : this);
`;

/**
 * GET /sdk/w-id.js — Full SDK
 */
sdk.get('/w-id.js', (c) => {
    const js = sdkSource(c.env.BASE_URL, APP_VERSION);
    return new Response(js, {
        headers: {
            'Content-Type': 'application/javascript; charset=utf-8',
            'Cache-Control': 'public, max-age=3600',
            'Access-Control-Allow-Origin': '*',
            'X-Content-Type-Options': 'nosniff',
        },
    });
});

/**
 * GET /sdk/w-id.min.js — Minified (basic whitespace removal)
 */
sdk.get('/w-id.min.js', (c) => {
    const js = sdkSource(c.env.BASE_URL, APP_VERSION)
        .replace(/\/\*\*[\s\S]*?\*\//g, '')  // Remove block comments
        .replace(/\n\s*\n/g, '\n')            // Remove blank lines
        .trim();
    return new Response(js, {
        headers: {
            'Content-Type': 'application/javascript; charset=utf-8',
            'Cache-Control': 'public, max-age=86400',
            'Access-Control-Allow-Origin': '*',
            'X-Content-Type-Options': 'nosniff',
        },
    });
});

export { sdk };
