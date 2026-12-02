export function parseScopes(scopeValue: string | null | undefined): string[] {
    if (!scopeValue) return [];

    const trimmed = scopeValue.trim();
    if (!trimmed) return [];

    try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
            return parsed
                .filter((scope): scope is string => typeof scope === 'string')
                .map((scope) => scope.trim())
                .filter(Boolean);
        }
    } catch {
        // Historical rows may store a space-delimited string; fall through.
    }

    return trimmed.split(/\s+/).filter(Boolean);
}

export function normalizeScopeString(scopeValue: string | null | undefined): string {
    return Array.from(new Set(parseScopes(scopeValue))).join(' ');
}

export function formatScopesForInput(scopeValue: string | null | undefined): string {
    return normalizeScopeString(scopeValue);
}

export function serializeAllowedScopes(scopeValue: string | null | undefined): string {
    const scopes = parseScopes(scopeValue);
    const normalized = scopes.length > 0 ? scopes : ['openid', 'profile', 'email'];
    return JSON.stringify(Array.from(new Set(normalized)));
}
