/**
 * Institutional detection, shared by the UI.
 *
 * This mirrors lib/youtube-pipeline.ts so the browser and the server agree on
 * what "institutional" means. Kept as a small pure module (no imports) so it
 * can be used in any component without pulling in the backend.
 */

export const INSTITUTIONAL_DOMAINS = ['stanford.edu', 'ibm.com', 'google.com', 'microsoft.com'] as const;

export interface InstitutionalMatch {
  isInstitutional: boolean;
  matchedDomain: string | null;
}

/**
 * Matches on the registrable domain with a boundary guard, so "google.com"
 * matches "about.google.com" but not "google.com.evil.io", and the bare brand
 * only matches as its own token.
 */
export function detectInstitutional(fields: Array<string | null | undefined>): InstitutionalMatch {
  for (const raw of fields) {
    if (!raw) continue;
    const haystack = String(raw).toLowerCase();

    for (const domain of INSTITUTIONAL_DOMAINS) {
      // Hostname-suffix match: preceded by start, a non-hostname char, or a dot
      // (subdomain); not followed by another label. "www.stanford.edu/x" matches,
      // "google.com.evil.io" does not.
      const domainRe = new RegExp(
        `(^|[^a-z0-9-])${domain.replace(/\./g, '\\.')}(?![a-z0-9-])(?!\\.[a-z])`,
        'i'
      );
      if (domainRe.test(haystack)) {
        return { isInstitutional: true, matchedDomain: domain };
      }
      const brand = domain.split('.')[0];
      // The negative lookahead on a following dot stops "google.com.evil.io"
      // from matching on the "google" label alone.
      const brandRe = new RegExp(`(^|[^a-z0-9])${brand}(?![a-z0-9])(?!\\.[a-z])`, 'i');
      if (brand.length >= 3 && brandRe.test(haystack)) {
        return { isInstitutional: true, matchedDomain: domain };
      }
    }
  }
  return { isInstitutional: false, matchedDomain: null };
}

/** Convenience wrapper for a mention/lead-shaped object. */
export function isInstitutionalMention(m: {
  channelName?: string;
  brand?: string;
  snippet?: string;
  channelId?: string;
}): boolean {
  return detectInstitutional([m.channelName, m.brand, m.snippet, m.channelId]).isInstitutional;
}
