export const CLOUDFLARE_EMAIL_SENDER_DOMAIN = 'platform.example';

export const CLOUDFLARE_EMAIL_FROM_OPTIONS: Array<{ value: string; label: string }> = [
    { value: 'noreply@platform.example', label: 'noreply@platform.example' },
    { value: 'auth@platform.example', label: 'auth@platform.example' },
    { value: 'support@platform.example', label: 'support@platform.example' },
    { value: 'billing@platform.example', label: 'billing@platform.example' },
    { value: 'hello@platform.example', label: 'hello@platform.example' },
    { value: 'contact@platform.example', label: 'contact@platform.example' },
    { value: 'admin@platform.example', label: 'admin@platform.example' },
    { value: 'team@platform.example', label: 'team@platform.example' },
];

export const DEFAULT_CLOUDFLARE_FROM_EMAIL = CLOUDFLARE_EMAIL_FROM_OPTIONS[0].value;

export function isAllowedCloudflareFromEmail(email: string | null | undefined): boolean {
    if (!email) {
        return false;
    }

    const normalized = email.trim().toLowerCase();
    return CLOUDFLARE_EMAIL_FROM_OPTIONS.some((option) => option.value === normalized);
}

export function normalizeCloudflareFromEmail(email: string | null | undefined): string {
    if (isAllowedCloudflareFromEmail(email)) {
        return email!.trim().toLowerCase();
    }

    return DEFAULT_CLOUDFLARE_FROM_EMAIL;
}
