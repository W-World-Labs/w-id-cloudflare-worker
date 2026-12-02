/**
 * ORCID Publications Service
 * Fetches works from the ORCID Public API and caches in KV
 */

const ORCID_API_BASE = 'https://pub.orcid.org/v3.0';
const CACHE_TTL = 3600; // 1 hour
const FETCH_TIMEOUT_MS = 10_000; // 10s timeout for ORCID API calls
const ORCID_ID_REGEX = /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/;

export interface Publication {
    title: string;
    type: string;
    year: number | null;
    journal: string | null;
    doi: string | null;
    doiUrl: string | null;
    putCode: number;
}

interface OrcidWorkGroup {
    'work-summary': OrcidWorkSummary[];
}

interface OrcidWorkSummary {
    'put-code': number;
    title: { title: { value: string } };
    type: string;
    'publication-date'?: {
        year?: { value: string };
        month?: { value: string };
    };
    'journal-title'?: { value: string };
    'external-ids'?: {
        'external-id'?: Array<{
            'external-id-type': string;
            'external-id-value': string;
            'external-id-url'?: { value: string };
            'external-id-relationship': string;
        }>;
    };
}

interface OrcidWorksResponse {
    'last-modified-date'?: { value: number };
    group: OrcidWorkGroup[];
}

/**
 * Fetch publications from ORCID Public API
 */
async function fetchFromOrcid(orcidId: string): Promise<Publication[]> {
    // Validate ORCID ID format to prevent URL injection
    if (!ORCID_ID_REGEX.test(orcidId)) {
        throw new Error('Invalid ORCID ID format');
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
        const res = await fetch(`${ORCID_API_BASE}/${orcidId}/works`, {
            headers: { 'Accept': 'application/json' },
            signal: controller.signal,
        });

        if (!res.ok) {
            throw new Error(`ORCID API error: ${res.status}`);
        }

        const data = await res.json() as OrcidWorksResponse;

        return (data.group || []).map(group => {
            const summary = group['work-summary']?.[0];
            if (!summary) return null;

            // Extract DOI
            const externalIds = summary['external-ids']?.['external-id'] || [];
            const doiEntry = externalIds.find(
                e => e['external-id-type'] === 'doi' && e['external-id-relationship'] === 'self'
            );

            return {
                title: summary.title?.title?.value || 'Untitled',
                type: summary.type || 'other',
                year: summary['publication-date']?.year?.value
                    ? parseInt(summary['publication-date'].year.value, 10)
                    : null,
                journal: summary['journal-title']?.value || null,
                doi: doiEntry?.['external-id-value'] || null,
                doiUrl: doiEntry?.['external-id-url']?.value || (doiEntry ? `https://doi.org/${doiEntry['external-id-value']}` : null),
                putCode: summary['put-code'],
            };
        }).filter((p): p is Publication => p !== null)
            .sort((a, b) => (b.year ?? 0) - (a.year ?? 0)); // newest first
    } finally {
        clearTimeout(timeoutId);
    }
}

/**
 * Get publications with KV caching
 */
export async function getPublications(
    orcidId: string,
    kv: KVNamespace,
    forceRefresh = false,
): Promise<{ publications: Publication[]; cached: boolean; orcidId: string }> {
    // Validate ORCID ID format early to prevent KV cache pollution
    if (!ORCID_ID_REGEX.test(orcidId)) {
        throw new Error('Invalid ORCID ID format');
    }

    const cacheKey = `orcid_works:${orcidId}`;

    if (!forceRefresh) {
        const cached = await kv.get(cacheKey, 'json') as Publication[] | null;
        if (cached) {
            return { publications: cached, cached: true, orcidId };
        }
    }

    const publications = await fetchFromOrcid(orcidId);
    await kv.put(cacheKey, JSON.stringify(publications), { expirationTtl: CACHE_TTL });

    return { publications, cached: false, orcidId };
}
