/**
 * THE BRAND REGISTRY — the single source of truth for "is this brand an
 * affiliate brand?".
 *
 * The bug this file exists to kill: across four runs the same flaw relocated.
 * The signal classifier (api/index.ts), the client-side sanitizer
 * (src/utils/intelligence.ts) and the report's brand table (canonical.ts) each
 * kept their OWN list of brands. So §3 could print
 * "[Unverified — no documented affiliate program]" for Runwayml while §2 still
 * counted that same link as one of the affiliate signals — and the headline
 * "N within monetized channels" was produced entirely by that disagreement.
 *
 * From here on there is ONE registry. The classifier, the verifier, the report
 * table and the outreach list all consult it. It is impossible for §3 to call a
 * brand unverified while §2 counts its link as an affiliate signal, because
 * both read the same `program` field.
 *
 * A bare link is not a program. A known program is not "no program". Each entry
 * records whether a program is documented AND the evidence for it.
 */

export type AffiliateProgramStatus = 'documented' | 'none' | 'unknown';

export interface BrandRegistryEntry {
  /** Display name used in the report. */
  canonicalName: string;
  /** Is there a publicly documented affiliate program? */
  program: AffiliateProgramStatus;
  /** Human-readable evidence. Required when program === 'documented'. */
  evidence?: string;
  /** Optional note explaining why a brand is 'none' (e.g. "no public program"). */
  note?: string;
}

/**
 * Normalise a brand string to a registry key: lowercase, alphanumerics only.
 * "Wispr Flow", "wispr-flow" and "WisprFlow" all collapse to "wisprflow".
 */
export function brandKey(brand: string): string {
  return String(brand || '')
    .toLowerCase()
    .replace(/\[needs manual verification\]/gi, '')
    .replace(/[^a-z0-9]+/g, '');
}

/**
 * The registry. Keys are normalised (see brandKey). A brand absent from this
 * map is treated as 'unknown' — which is NOT an affiliate brand. Absence is
 * never evidence of a program.
 */
export const BRAND_REGISTRY: Record<string, BrandRegistryEntry> = {
  // --- Documented affiliate programs -------------------------------------
  wisprflow: {
    canonicalName: 'Wispr Flow',
    program: 'documented',
    evidence: 'Wispr Flow Affiliate Program (public, up to 50% per sale)',
  },
  hostinger: {
    canonicalName: 'Hostinger',
    program: 'documented',
    evidence: 'Hostinger Affiliate Program (public, 40–60% commissions)',
  },
  hubspot: {
    canonicalName: 'HubSpot',
    program: 'documented',
    evidence: 'HubSpot Affiliate Program (public, hubspot.com/partners/affiliates)',
  },
  notion: { canonicalName: 'Notion', program: 'documented', evidence: 'Notion Affiliate Program (public)' },
  jasper: { canonicalName: 'Jasper', program: 'documented', evidence: 'Jasper Affiliate Program (public)' },
  descript: { canonicalName: 'Descript', program: 'documented', evidence: 'Descript Affiliate Program (public)' },
  elevenlabs: {
    canonicalName: 'ElevenLabs',
    program: 'documented',
    evidence: 'ElevenLabs Affiliate Program (public)',
  },
  synthesia: {
    canonicalName: 'Synthesia',
    program: 'documented',
    evidence: 'Synthesia Affiliate Program (public)',
  },
  veed: { canonicalName: 'VEED', program: 'documented', evidence: 'VEED Affiliate Program (public)' },
  canva: { canonicalName: 'Canva', program: 'documented', evidence: 'Canva Affiliate Program (public)' },
  grammarly: {
    canonicalName: 'Grammarly',
    program: 'documented',
    evidence: 'Grammarly Affiliate Program (public)',
  },
  shopify: { canonicalName: 'Shopify', program: 'documented', evidence: 'Shopify Affiliate Program (public)' },
  semrush: { canonicalName: 'Semrush', program: 'documented', evidence: 'Semrush Affiliate Program (public)' },
  ahrefs: { canonicalName: 'Ahrefs', program: 'documented', evidence: 'Ahrefs Affiliate Program (public)' },
  surfer: { canonicalName: 'Surfer SEO', program: 'documented', evidence: 'Surfer SEO Affiliate Program (public)' },
  surferseo: {
    canonicalName: 'Surfer SEO',
    program: 'documented',
    evidence: 'Surfer SEO Affiliate Program (public)',
  },
  wix: { canonicalName: 'Wix', program: 'documented', evidence: 'Wix Affiliate Program (public)' },
  squarespace: {
    canonicalName: 'Squarespace',
    program: 'documented',
    evidence: 'Squarespace Affiliate Program (public)',
  },
  fiverr: { canonicalName: 'Fiverr', program: 'documented', evidence: 'Fiverr Affiliate Program (public)' },
  udemy: { canonicalName: 'Udemy', program: 'documented', evidence: 'Udemy Affiliate Program (public)' },
  skillshare: {
    canonicalName: 'Skillshare',
    program: 'documented',
    evidence: 'Skillshare Affiliate Program (public)',
  },
  amazon: { canonicalName: 'Amazon', program: 'documented', evidence: 'Amazon Associates (public)' },
  amazonassociates: {
    canonicalName: 'Amazon',
    program: 'documented',
    evidence: 'Amazon Associates (public)',
  },
  nordvpn: { canonicalName: 'NordVPN', program: 'documented', evidence: 'NordVPN Affiliate Program (public)' },
  ryze: { canonicalName: 'Ryze', program: 'documented', evidence: 'Ryze Affiliate Program (public)' },
  higgsfield: {
    canonicalName: 'Higgsfield',
    program: 'documented',
    evidence: 'Higgsfield Affiliate Program (public)',
  },

  // --- No documented affiliate program -----------------------------------
  // A link to one of these is a creator using the tool, not a paid placement.
  runway: {
    canonicalName: 'Runway',
    program: 'none',
    note: 'No public affiliate program — a bare link is not a placement.',
  },
  runwayml: {
    canonicalName: 'Runway',
    program: 'none',
    note: 'No public affiliate program — a bare link is not a placement.',
  },
  midjourney: {
    canonicalName: 'Midjourney',
    program: 'none',
    note: 'No public affiliate program (earlier false positive).',
  },
  dokkio: {
    canonicalName: 'Dokkio',
    program: 'none',
    note: 'No documented affiliate program.',
  },
  notebooklm: { canonicalName: 'NotebookLM', program: 'none', note: 'No affiliate program.' },
  notebook: { canonicalName: 'NotebookLM', program: 'none', note: 'No affiliate program.' },
  openai: { canonicalName: 'OpenAI', program: 'none', note: 'No public affiliate program.' },
  chatgpt: { canonicalName: 'ChatGPT', program: 'none', note: 'No public affiliate program.' },
  anthropic: { canonicalName: 'Anthropic', program: 'none', note: 'No public affiliate program.' },
  claude: { canonicalName: 'Claude', program: 'none', note: 'No public affiliate program.' },
  perplexity: { canonicalName: 'Perplexity', program: 'none', note: 'No public affiliate program.' },
};

export function lookupBrand(brand: string): BrandRegistryEntry | null {
  return BRAND_REGISTRY[brandKey(brand)] || null;
}

/**
 * THE decision. A brand is an affiliate brand IF AND ONLY IF the registry
 * records a documented affiliate program for it. Unknown brands are not
 * affiliate brands — absence of evidence is not evidence of a program.
 */
export function isAffiliateBrand(brand: string): boolean {
  const entry = lookupBrand(brand);
  return entry?.program === 'documented';
}

/** True only when the registry explicitly records that no program exists. */
export function isKnownNoProgramBrand(brand: string): boolean {
  const entry = lookupBrand(brand);
  return entry?.program === 'none';
}

/**
 * Verification result for the report's §3 brand table. `verified` means a
 * documented program exists; everything else is `unverified` and must never be
 * counted as an affiliate signal.
 */
export function verifyBrandAffiliate(brand: string): {
  verification: 'verified' | 'unverified';
  evidence?: string;
  reason?: string;
} {
  const entry = lookupBrand(brand);
  if (entry?.program === 'documented') {
    return { verification: 'verified', evidence: entry.evidence };
  }
  if (entry?.program === 'none') {
    return { verification: 'unverified', reason: entry.note || 'No documented affiliate program.' };
  }
  return {
    verification: 'unverified',
    reason: 'No documented affiliate program on record — a bare link is not a program.',
  };
}

/**
 * Whether a brand is *covered* by the registry at all.
 *
 * This distinction matters and was previously invisible: "we checked this brand
 * and it has no program" (`known_none`) is a researched statement, whereas "this
 * brand is not in our 38-entry registry" (`unlisted`) is an admission of
 * ignorance. Both are unverified for affiliate purposes, but only the first is
 * evidence. Collapsing them into one bucket overstated coverage.
 */
export function brandCoverage(brand: string): 'documented' | 'known_none' | 'unlisted' {
  const entry = lookupBrand(brand);
  if (!entry) return 'unlisted';
  return entry.program === 'documented' ? 'documented' : 'known_none';
}

/** Total entries in the registry, split by what we actually know. */
export function registryCoverageStats(): {
  total: number;
  documented: number;
  knownNone: number;
} {
  const entries = Object.values(BRAND_REGISTRY);
  const documented = entries.filter((e) => e.program === 'documented').length;
  return { total: entries.length, documented, knownNone: entries.length - documented };
}

/** Display name for a brand, falling back to the raw string. */
export function canonicalBrandName(brand: string): string {
  return lookupBrand(brand)?.canonicalName || String(brand || '').trim();
}

/**
 * Backwards-compatible set of brands with no program. Derived from the
 * registry so it can never drift from it.
 */
export const NO_AFFILIATE_PROGRAM_BRANDS: Set<string> = new Set(
  Object.entries(BRAND_REGISTRY)
    .filter(([, v]) => v.program === 'none')
    .map(([k]) => k)
);

/** Backwards-compatible evidence map, derived from the registry. */
export const AFFILIATE_PROGRAM_EVIDENCE: Record<string, string> = Object.fromEntries(
  Object.entries(BRAND_REGISTRY)
    .filter(([, v]) => v.program === 'documented' && v.evidence)
    .map(([k, v]) => [k, v.evidence as string])
);
