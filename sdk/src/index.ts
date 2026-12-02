/**
 * W-ID JavaScript client
 * 
 * Usage:
 * ```typescript
 * import { createClient } from '@w-id/sdk';
 * 
 * const obscura = createClient('https://auth.platform.example', 'your-anon-key');
 * 
 * // Sign in with OAuth
 * await obscura.auth.signInWithOAuth({ provider: 'github' });
 * 
 * // Get current session
 * const session = await obscura.auth.getSession();
 * 
 * // Listen for auth changes
 * obscura.auth.onAuthStateChange((event, session) => {
 *   console.log(event, session);
 * });
 * ```
 */

export interface SSOAuthClientOptions {
    /** Storage mechanism for session persistence */
    storage?: Storage;
    /** Auto-refresh session before expiry */
    autoRefreshToken?: boolean;
    /** Persist session across browser tabs */
    persistSession?: boolean;
}

export type WIDClientOptions = SSOAuthClientOptions;

export interface User {
    id: string;
    email: string;
    displayName?: string | null;
    avatarUrl?: string | null;
}

export type WIDUser = User;

export interface Session {
    authenticated: true;
    user: User;
}

export type WIDSession = Session;

export type AuthChangeEvent = 'SIGNED_IN' | 'SIGNED_OUT' | 'TOKEN_REFRESHED' | 'USER_UPDATED';
export type WIDAuthChangeEvent = AuthChangeEvent;

export type AuthChangeCallback = (event: AuthChangeEvent, session: Session | null) => void;
export type WIDAuthChangeCallback = AuthChangeCallback;

export interface SignInWithOAuthOptions {
    provider: 'github' | 'google' | 'microsoft';
    redirectTo?: string;
    scopes?: string;
}

export interface SignInWithOtpOptions {
    email: string;
    redirectTo?: string;
}

const STORAGE_KEY = 'ssoauth.session';

class SSOAuthClient {
    private baseUrl: string;
    private anonKey: string;
    private storage: Storage;
    private listeners: Set<AuthChangeCallback> = new Set();

    constructor(url: string, anonKey: string, options: SSOAuthClientOptions = {}) {
        this.baseUrl = url.replace(/\/$/, '');
        this.anonKey = anonKey;
        this.storage = options.storage ?? (typeof localStorage !== 'undefined' ? localStorage : new MemoryStorage());

        if (options.persistSession !== false) {
            this.initSession();
        }
    }

    private async initSession() {
        const session = this.getStoredSession();
        if (session?.authenticated) {
            this.notifyListeners('SIGNED_IN', session);
        }
    }

    private getStoredSession(): Session | null {
        try {
            const data = this.storage.getItem(STORAGE_KEY);
            return data ? JSON.parse(data) : null;
        } catch {
            return null;
        }
    }

    private setStoredSession(session: Session | null) {
        if (session) {
            this.storage.setItem(STORAGE_KEY, JSON.stringify(session));
        } else {
            this.storage.removeItem(STORAGE_KEY);
        }
    }

    private notifyListeners(event: AuthChangeEvent, session: Session | null) {
        this.listeners.forEach((callback) => callback(event, session));
    }

    private async fetch<T>(path: string, options: RequestInit = {}): Promise<T> {
        const response = await fetch(`${this.baseUrl}${path}`, {
            ...options,
            credentials: 'include',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${this.anonKey}`,
                ...options.headers,
            },
        });

        if (!response.ok) {
            const error = await response.json().catch(() => ({ error: 'Unknown error' }));
            throw new Error(error.error || 'Request failed');
        }

        return response.json();
    }

    // ========================================
    // Auth Methods
    // ========================================

    auth = {
        /**
         * Sign in with OAuth provider (redirect-based)
         */
        signInWithOAuth: async (options: SignInWithOAuthOptions): Promise<void> => {
            const params = new URLSearchParams({
                provider: options.provider,
                redirect: options.redirectTo ?? window.location.href,
            });
            if (options.scopes) params.set('scopes', options.scopes);

            window.location.href = `${this.baseUrl}/auth/${options.provider}/login?${params}`;
        },

        /**
         * Sign in with Magic Link (email OTP)
         */
        signInWithOtp: async (options: SignInWithOtpOptions): Promise<{ success: boolean }> => {
            return this.fetch('/magic/send', {
                method: 'POST',
                body: JSON.stringify({
                    email: options.email,
                    redirectTo: options.redirectTo,
                }),
            });
        },

        /**
         * Get current session
         */
        getSession: async (): Promise<Session | null> => {
            const stored = this.getStoredSession();
            if (stored?.authenticated) {
                return stored;
            }

            try {
                const session = await this.fetch<{ authenticated: boolean; user?: User }>('/auth/me');
                if (!session.authenticated || !session.user) {
                    this.setStoredSession(null);
                    return null;
                }
                const normalizedSession: Session = {
                    authenticated: true,
                    user: session.user,
                };
                this.setStoredSession(normalizedSession);
                this.notifyListeners('SIGNED_IN', normalizedSession);
                return normalizedSession;
            } catch {
                this.setStoredSession(null);
                return null;
            }
        },

        /**
         * Get current user
         */
        getUser: async (): Promise<User | null> => {
            const session = await this.auth.getSession();
            return session?.user ?? null;
        },

        /**
         * Refresh the session snapshot from the cookie-based server contract
         */
        refreshSession: async (): Promise<Session | null> => {
            const session = await this.auth.getSession();
            if (session) {
                this.notifyListeners('TOKEN_REFRESHED', session);
            } else {
                this.notifyListeners('SIGNED_OUT', null);
            }
            return session;
        },

        /**
         * Sign out
         */
        signOut: async (): Promise<void> => {
            await this.fetch('/auth/logout', { method: 'POST' }).catch(() => { });
            this.setStoredSession(null);
            this.notifyListeners('SIGNED_OUT', null);
        },

        /**
         * Listen for auth state changes
         */
        onAuthStateChange: (callback: AuthChangeCallback): { unsubscribe: () => void } => {
            this.listeners.add(callback);

            const session = this.getStoredSession();
            if (session?.authenticated) {
                callback('SIGNED_IN', session);
            }

            return {
                unsubscribe: () => {
                    this.listeners.delete(callback);
                },
            };
        },
    };

}

/**
 * In-memory storage fallback for SSR
 */
class MemoryStorage implements Storage {
    private data: Map<string, string> = new Map();

    get length() {
        return this.data.size;
    }

    key(index: number): string | null {
        return Array.from(this.data.keys())[index] ?? null;
    }

    getItem(key: string): string | null {
        return this.data.get(key) ?? null;
    }

    setItem(key: string, value: string): void {
        this.data.set(key, value);
    }

    removeItem(key: string): void {
        this.data.delete(key);
    }

    clear(): void {
        this.data.clear();
    }
}

/**
 * Create an W-ID client instance
 * 
 * @param url - Your W-ID base URL (e.g., https://auth.platform.example)
 * @param anonKey - Your anonymous API key
 * @param options - Client options
 */
export function createClient(
    url: string,
    anonKey: string,
    options?: SSOAuthClientOptions
): SSOAuthClient {
    return new SSOAuthClient(url, anonKey, options);
}

export function createWIDClient(
    url: string,
    anonKey: string,
    options?: WIDClientOptions
): SSOAuthClient {
    return createClient(url, anonKey, options);
}

export { SSOAuthClient, SSOAuthClient as WIDClient };
export default { createClient, createWIDClient };
