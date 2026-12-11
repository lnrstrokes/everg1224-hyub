import { Lead, Mention, CpmSettings } from '../types.js';
import { reclassifyExcludedToUnsponsored } from './exclusionList.js';
import { isKnownNoProgramBrand, isAffiliateBrand, lookupBrand } from '../report/brand-registry.js';

export { reclassifyExcludedToUnsponsored } from './exclusionList.js';
export { isKnownNoProgramBrand } from '../report/brand-registry.js';

export interface AgencyNetwork {
  agencyEmail: string;
  domain: string;
  channels: Lead[];
  totalSubscribers: number;
  combinedDailyViews: number;
  primaryNiche: string;
  pitchRecommendation: string;
}

export interface VelocityClassification {
  ratio: number | null;
  ratioDisplay: string;
  label: 'Viral / Rising' | 'Healthy' | 'Declining' | 'Dead / Low Reach' | 'Viral / Hidden Subs' | 'Emerging' | 'Early Launch (<7d)';
  badgeClass: string;
  isUnderSevenDays?: boolean;
  guardrailNote?: string;
}

export interface BrandCluster {
  brand: string;
  isAttributed: boolean;
  mentionCount: number;
  totalViews: number;
  avgViews: number;
  adTypes: Record<string, number>;
  codes: string[];
  channels: string[];
  placements: Mention[];
}

export interface AdFormatMetric {
  type: 'sponsored_video' | 'ad_read' | 'affiliate';
  label: string;
  count: number;
  totalViews: number;
  sharePct: number;
  colorClass: string;
}

export interface PromoCodeIntel {
  brand: string;
  codes: string[];
  placementCount: number;
  totalViews: number;
  spendTier: 'High-Frequency Activity' | 'Multi-Creator Activity' | 'Single-Creator Testing';
  counterStrategy: string;
  sampleUrl: string;
}

export interface BrandSanitizationAudit {
  rawDetections: number;
  filteredOut: number;
  verifiedCount: number;
  needsVerificationCount: number;
  selfPromotionCount: number;
  precisionPct: number;
  requiresManualReviewWarning: boolean;
  precisionStatus: string;
  filteredBreakdown: string;
  summaryLine: string;
  actions: string[];
}

export interface CrossNicheArbitrageInfo {
  isCrossNiche: boolean;
  vertical: string;
  audienceOverlapReason: string;
  framedSummary: string;
  pitchAngle: string;
}

/**
 * Detection-scope statement (short form, for inline UI use).
 *
 * The engine scans video description, top comments and channel description.
 * That is the *appropriate* detection channel rather than a compromise:
 * sponsorship is link-bearing by nature — a paid placement has to surface a
 * link, promo code or disclosure somewhere the viewer can act on it, and on
 * YouTube that surface is the description or a pinned/top comment. A text scan
 * therefore covers the class of sponsorship that is actionable for a buyer.
 *
 * It is not absolute. The residual gaps are stated explicitly so a reader can
 * judge coverage rather than trust a blanket hedge.
 */
export const TEXT_ONLY_CLEAN_DISCLAIMER =
  'Link-bearing sponsorship detected via description, top comments and channel description. Residual gaps: unretrieved text, link-free verbal mentions, undisclosed placements.';

/**
 * Full detection-scope rationale (long form, for the generated report).
 * Kept separate from the inline constant so the report can argue the premise
 * while the UI stays terse.
 */
export const DETECTION_SCOPE_RATIONALE = {
  premise:
    'Sponsorship is link-bearing by nature. A paid placement must give the viewer somewhere to act — a tracked URL, an affiliate link, a promo code, or an explicit disclosure — and on YouTube that surface is the video description or a top/pinned comment. Scanning description, top comments and channel description therefore targets the class of sponsorship that is commercially actionable, rather than sampling an arbitrary subset of it.',
  covered: [
    'Affiliate and tracked links in the description or comments',
    'Promo and discount codes',
    'Explicit disclosure language ("sponsored by", "thanks to", "brought to you by", "paid promotion")',
    'Brand mentions in top comments, including viewers naming a sponsor',
    'The YouTube paid-product-placement API flag, where the uploader set it',
  ],
  residual: [
    'Videos whose description or comments could not be retrieved (comments disabled, API quota exhausted, or the video removed between search and fetch) — these are reported as UNKNOWN, never as clean',
    'Link-free verbal mentions with no description or comment trace',
    'Undisclosed placements that carry no link, code or disclosure anywhere in text',
    'On-screen visual placements (pinned logos, lower-thirds, product shots) with no textual trace',
  ],
} as const;

export const EARLY_LAUNCH_GUARDRAIL =
  'Day-1 spike; sustained rate unknown (<7d old)';

export type EvidenceStatus = NonNullable<Mention['evidenceStatus']>;

export const EVIDENCE_STATUS_HINT: Record<EvidenceStatus, string> = {
  OBSERVED: 'Found directly in scanned text: title, description or top comments.',
  INFERRED: 'Suggested by weak or indirect text signals; needs a human check before pitching.',
  VERIFIED: 'Manually checked by a person. Automated detection is never counted here.',
  UNKNOWN: 'Not scanned. No description/comments were available for this video.',
  'NOT DETECTED':
    'No link-bearing commercial signal found in the description, top comments or channel description. Link-free verbal mentions, undisclosed placements and on-screen visuals leave no textual trace — this does not prove the video is unmonetized.',
  'NEEDS REVIEW': 'Flagged for a human check. Automated detection alone is not enough to classify this item.',
};

/**
 * Derives an evidence status from the signals actually available.
 * Auto-detection can never produce VERIFIED; only a human check counts as verified.
 */
export function deriveEvidenceStatus(
  m: Pick<Mention, 'type' | 'hasAdsOrMonetization' | 'snippet' | 'brand' | 'code' | 'source' | 'evidenceStatus'>
): EvidenceStatus {
  if (m.evidenceStatus) return m.evidenceStatus;
  const brand = m.brand || '';
  const snippet = m.snippet || '';
  const unscanned =
    /oembed/i.test(m.source || '') ||
    /needs youtube key|needs youtube api|add a youtube api key/i.test(`${brand} ${snippet}`);
  const signal = normalizeSignalType(m.type, m.hasAdsOrMonetization, snippet, brand);
  if (unscanned) return 'UNKNOWN';
  if (signal === 'unsponsored' || signal === 'donation') return 'NOT DETECTED';
  if (/needs manual verification/i.test(brand)) return 'INFERRED';
  if (m.type === 'product_placement' || m.type === 'co_branding') return 'INFERRED';
  if (signal === 'sponsored_video' && !m.code && !/sponsor|brought to you|in partnership|paid promotion/i.test(snippet)) {
    return 'INFERRED';
  }
  return 'OBSERVED';
}

/** Resolves the stored status, falling back to a derived one for older saved data. */
export function getEvidenceStatus(m: Mention): EvidenceStatus {
  return m.evidenceStatus || deriveEvidenceStatus(m);
}

/** Stamps a derived evidence status onto mentions that do not carry one yet. */
export function normalizeMentionEvidence(m: Mention): Mention {
  return m.evidenceStatus ? m : { ...m, evidenceStatus: deriveEvidenceStatus(m) };
}

const KNOWN_SHORT_BRANDS = new Set([
  'ibm', 'hp', 'lg', 'aws', 'sap', 'wix', 'amd', 'arm', 'dji', 'obs', 'n8n', 'arc', 'hey',
]);

const BRAND_OWNED_CHANNEL_PATTERNS = [
  /\bcluely\b/i,
  /\btestmu\b/i,
  /\bsynthesia\b/i,
  /\bopenai\b/i,
  /\banthropic\b/i,
  /\belevenlabs\b/i,
  /\brunway\b/i,
  /\bmidjourney\b/i,
  /\breplit\b/i,
  /\blovable\b/i,
  /\bhostinger\b/i,
  /\bhubspot\b/i,
  /\bhiggsfield\b/i,
  /\bperplexity\b/i,
  /\bjasper\s*ai\b/i,
  /\bnotion\b/i,
  /\bfigma\b/i,
];

export function isBrandOwnedAiChannel(channelName = ''): boolean {
  const clean = channelName.trim();
  if (!clean) return false;
  return BRAND_OWNED_CHANNEL_PATTERNS.some((rx) => rx.test(clean));
}

const DONATION_DOMAIN_RX = /(?:buymeacoffee\.com|ko-fi\.com|patreon\.com|paypal\.me|gofundme\.com|buy me a coffee)/i;

const HIGH_RISK_KEYWORDS = [
  'scam',
  'expose',
  'critique',
  'fake',
  'warning',
  'avoid',
  'danger',
  'accident'
] as const;

export function hasHighRiskKeyword(text: string): boolean {
  if (!text) return false;
  const lower = text.toLowerCase();
  return HIGH_RISK_KEYWORDS.some((kw) => lower.includes(kw));
}

const CLIENT_ARTIFACT_BLOCKLIST = new Set([
  'go', 'play', 'guide', 'click', 'watch', 'join', 'try', 'get', 'free', 'learn',
  'docs', 'blog', 'shop', 'store', 'tool', 'tools', 'app', 'course', 'courses',
  'start', 'here', 'this', 'more', 'check', 'best', 'top', 'new', 'news', 'code',
  'deal', 'link', 'links', 'video', 'channel', 'subscribe', 'follow', 'share',
  'download', 'sign', 'read', 'test', 'demo', 'live', 'home', 'info', 'page',
  'site', 'web', 'forms', 'drive', 'github', 'gist', 'medium', 'substack',
  'bit', 'linktr', 'geni', 'amzn', 'tinyurl', 'rebrand', 't', 'x', 'goo', 'lnkd',
  'antihost', 'resea', 'shareasale', 'impact', 'partnerstack', 'cj', 'awin',
  'nas', 'help', 'support', 'buy', 'coffee', 'donate', 'tip', 'tips',
  'buymeacoffee', 'kofi', 'patreon',
]);

const CLIENT_COMMON_SINGLE_WORDS = new Set([
  'walter', 'fellow', 'tracking', 'resea',
  'notion', 'gamma', 'jasper', 'clay', 'linear', 'pulse', 'spark', 'boost', 'flow',
  'scale', 'orbit', 'nova', 'atlas', 'peak', 'edge', 'core', 'prime', 'mint',
  'aura', 'leap', 'forge', 'wave', 'sync', 'beam', 'craft', 'frame', 'bridge',
  'vault', 'radar', 'pilot', 'shift', 'matrix', 'nexus', 'vision', 'echo', 'helix',
  'prism', 'beacon', 'compass', 'anchor', 'shield', 'crown', 'flame', 'bolt',
  'flash', 'swift', 'rapid', 'smart', 'bright', 'clear', 'open', 'deep', 'fast',
  'next', 'now', 'one', 'pro', 'plus', 'box', 'hub', 'lab', 'labs', 'studio',
  'cloud', 'space', 'stack', 'base', 'desk', 'grid', 'list', 'plan', 'track',
  'path', 'step', 'zone', 'spot', 'card', 'key', 'tag', 'mark', 'note', 'book',
  'cast', 'mail', 'send', 'chat', 'talk', 'meet', 'call', 'work', 'team', 'club',
  'camp', 'guild', 'pack', 'kit', 'art', 'snap', 'clip', 'zoom', 'loop', 'mind',
  'brain', 'logic', 'sense', 'form', 'type', 'font', 'icon', 'logo', 'post',
  'feed', 'port', 'gate', 'dock', 'node', 'mesh', 'root', 'seed', 'tree', 'leaf',
  'rock', 'gold', 'star', 'moon', 'sun', 'sky', 'air', 'sea', 'fire', 'ice',
  'snow', 'wind', 'rain', 'blue', 'red', 'green', 'black', 'white', 'silver',
  'alpha', 'beta', 'delta', 'omega', 'sigma', 'ultra', 'mega', 'meta', 'omni',
  'auto', 'flex', 'easy', 'simple', 'true', 'real', 'pure', 'solid', 'safe',
  'trust', 'fair', 'wise', 'bold', 'keen', 'fresh', 'clean', 'focus', 'grow',
  'rise', 'aim', 'win', 'ace', 'hero', 'champ', 'guru', 'sage', 'expert',
  'master', 'mentor', 'coach', 'tutor', 'buddy', 'ally', 'partner',
]);

// Derived from the ONE brand registry so the client card can never disagree
// with the server report about a brand's affiliate status.
const CLIENT_NO_AFFILIATE_PROGRAM_BRANDS = new Set(
  ['chatgpt', 'midjourney', 'notebooklm', 'notebook', 'runway', 'runwayml', 'dokkio'].filter((b) =>
    isKnownNoProgramBrand(b)
  )
);

const BRAND_NORMALIZATION_MAP: Record<string, string> = {
  'get-ryze': 'Ryze',
  'getryze': 'Ryze',
  'clickhubspot': 'HubSpot',
  'click-hubspot': 'HubSpot',
  'hubspot': 'HubSpot',
  'hostinger': 'Hostinger',
  'higgsfield': 'Higgsfield',
  'nordvpn': 'NordVPN',
};

const DICTIONARY_PROMO_STOPWORDS = new Set([
  'FOR', 'AND', 'IMAGE', 'CHANGES', 'HEADS', 'PLATFORMS', 'NEEDS', 'SMARTER',
  'BELOW', 'HERE', 'THIS', 'THAT', 'WITH', 'FROM', 'YOUR', 'MORE', 'FREE',
  'BEST', 'SAVE', 'DEAL', 'OFFER', 'LINK', 'CODE', 'PROMO', 'COUPON', 'TRIAL',
  'CLICK', 'JOIN', 'START', 'WATCH', 'LEARN', 'TODAY', 'VIDEOS', 'TOOLS',
]);

/**
 * Rule 6 Promo Code filter:
 * Valid patterns: [A-Z]+\d{2,} (e.g., DCTECH15, KRIPESH15, EUGENE20).
 * Rejects pure dictionary words and URL query parameters (?ref=, ?aff=).
 */
export function sanitizePromoCode(rawCode?: string | null): string | null {
  const cleaned = (rawCode || '').trim().toUpperCase().replace(/^["']|["']$/g, '');
  if (!cleaned) return null;
  if (cleaned.includes('REF=') || cleaned.includes('AFF=') || cleaned.includes('UTM_') || cleaned.includes('?') || cleaned.includes('=')) {
    return null;
  }
  if (DICTIONARY_PROMO_STOPWORDS.has(cleaned)) {
    return null;
  }
  if (!/^[A-Z]{2,}[A-Z0-9_-]*\d{2,}$/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

/**
 * Rule 4 mutually exclusive primary signal normalizer:
 * Precedence: sponsored_video > ad_read > affiliate > donation > unsponsored
 * Donation/tip links (buymeacoffee, ko-fi, patreon) are kept separate from commercial signals.
 */
export function normalizeSignalType(
  rawType: string | undefined,
  hasAdsOrMonetization: boolean | undefined,
  snippet?: string,
  brand?: string
): 'sponsored_video' | 'ad_read' | 'affiliate' | 'donation' | 'unverified_commercial' | 'unsponsored' {
  if (rawType === 'donation') return 'donation';
  const combinedText = `${snippet || ''} ${brand || ''}`;
  const hasDonationMarker = DONATION_DOMAIN_RX.test(combinedText);
  const hasExplicitPaidClause = /\b(sponsored by|paid promotion|in partnership with|brought to you by|use code|promo code|affiliate)\b/i.test(snippet || '');
  if (hasDonationMarker && !hasExplicitPaidClause && rawType !== 'ad_read') {
    return 'donation';
  }
  // An explicit paid type wins over the boolean. This check used to run first,
  // so a row typed `sponsored_video` that arrived with `hasAdsOrMonetization:
  // false` was classified `unsponsored` — the dashboard showed a detected paid
  // placement as clean inventory, and it disagreed with the server report for
  // the same row. The type is the stronger evidence; the boolean is a hint.
  if (rawType === 'sponsored_video' || rawType === 'product_placement' || rawType === 'co_branding') {
    return 'sponsored_video';
  }
  if (rawType === 'ad_read') return 'ad_read';
  if (hasAdsOrMonetization === false || rawType === 'unsponsored') return 'unsponsored';
  if (rawType === 'affiliate') {
    // THE registry gate, applied on the client too.
    //
    // The server's canonical builder demotes an affiliate signal whose brand has
    // no documented program. This client classifier did not, so the dashboard
    // counted a Runwayml link as a commercial signal while the report for the
    // same data demoted it to clean — the dashboard and the report disagreed
    // about the same video. Both now read the same registry.
    //
    // A demoted link is NOT 'unsponsored': it is commercial evidence without a
    // documented program, and it must not inflate clean/untapped inventory.
    //
    // The gate is `!isAffiliateBrand`, not just `isKnownNoProgramBrand`: a brand
    // that is simply absent from the registry has no documented program either,
    // and the server demotes it. Checking only the known-none list left every
    // unlisted brand counted as a real affiliate signal on the client.
    if (brand && !isAffiliateBrand(brand)) return 'unverified_commercial';
    return 'affiliate';
  }
  return hasAdsOrMonetization ? 'sponsored_video' : 'unsponsored';
}

export function isCommercialSignal(
  rawType: string | undefined,
  hasAdsOrMonetization: boolean | undefined,
  snippet?: string,
  brand?: string
): boolean {
  const sig = normalizeSignalType(rawType, hasAdsOrMonetization, snippet, brand);
  return sig === 'sponsored_video' || sig === 'ad_read' || sig === 'affiliate';
}

export function normalizeBrandCandidate(rawBrand: string): { normalized: string; strippedPrefix: boolean } {
  const base = rawBrand.replace(/\s*\[Needs Manual Verification\]$/i, '').trim();
  const lower = base.toLowerCase();
  if (BRAND_NORMALIZATION_MAP[lower]) {
    return { normalized: BRAND_NORMALIZATION_MAP[lower], strippedPrefix: lower !== BRAND_NORMALIZATION_MAP[lower].toLowerCase() };
  }
  const prefixMatch = base.match(/^(?:get-|try-|use-|go-|click-|click)([a-zA-Z0-9]{3,})$/i);
  if (prefixMatch) {
    const rest = prefixMatch[1];
    const mapped = BRAND_NORMALIZATION_MAP[rest.toLowerCase()] || rest.charAt(0).toUpperCase() + rest.slice(1);
    return { normalized: mapped, strippedPrefix: true };
  }
  return { normalized: base, strippedPrefix: false };
}

export function sanitizeBrandLabel(
  rawBrand: string | undefined,
  channelName = '',
  mentionType = ''
): { label: string; isExternalBrand: boolean; isSelfPromotion: boolean; needsManualVerification: boolean; qaReason?: string } {
  const trimmedRaw = (rawBrand || '').replace(/\s*\[Needs Manual Verification\]$/i, '').trim();
  if (
    !trimmedRaw ||
    trimmedRaw.includes('Needs YOUTUBE_API_KEY') ||
    trimmedRaw.includes('Needs YouTube Key') ||
    trimmedRaw === 'Sponsor / Affiliate Detected' ||
    trimmedRaw === 'Unattributed Commercial Signal' ||
    trimmedRaw === 'None (No Ads)' ||
    trimmedRaw === 'None (No Commercial Links Detected)' ||
    trimmedRaw === 'None (Clean Video)' ||
    trimmedRaw === 'Self-Promotion (Excluded)'
  ) {
    return {
      label: trimmedRaw === 'Self-Promotion (Excluded)' ? 'Self-Promotion (Excluded)' : 'Unattributed Commercial Signal',
      isExternalBrand: false,
      isSelfPromotion: trimmedRaw === 'Self-Promotion (Excluded)',
      needsManualVerification: false,
    };
  }

  const { normalized: trimmed, strippedPrefix } = normalizeBrandCandidate(trimmedRaw);
  const lower = trimmed.toLowerCase();
  const alphaOnly = lower.replace(/[^a-z0-9]/g, '');

  if (
    CLIENT_ARTIFACT_BLOCKLIST.has(lower) ||
    alphaOnly.length <= 1 ||
    (alphaOnly.length <= 2 && !KNOWN_SHORT_BRANDS.has(alphaOnly)) ||
    (alphaOnly.length === 3 && !KNOWN_SHORT_BRANDS.has(alphaOnly) && mentionType !== 'sponsored_video')
  ) {
    return {
      label: 'Unattributed Commercial Signal',
      isExternalBrand: false,
      isSelfPromotion: false,
      needsManualVerification: false,
      qaReason: `Filtered parsing artifact "${trimmedRaw}"`,
    };
  }

  // Creator-owned products read like sponsors but are self-promotion.
  if (alphaOnly === 'buybackyourtime' || lower === 'buybackyourtime') {
    return {
      label: 'Self-Promotion (Excluded)',
      isExternalBrand: false,
      isSelfPromotion: true,
      needsManualVerification: false,
      qaReason: `Excluded self-promotion "${trimmed}" (creator-owned product)`,
    };
  }

  // No affiliate program: an affiliate-class detection is a plain mention, not a
  // placement. Mirrors the report generator so a card can never disagree with it.
  if (CLIENT_NO_AFFILIATE_PROGRAM_BRANDS.has(lower)) {
    if (mentionType === 'affiliate') {
      return {
        label: 'Unattributed Commercial Signal',
        isExternalBrand: false,
        isSelfPromotion: false,
        needsManualVerification: false,
        qaReason: `Filtered "${trimmed}" from affiliate detections (no affiliate program)`,
      };
    }
    return {
      label: `${trimmed} [Needs Manual Verification]`,
      isExternalBrand: true,
      isSelfPromotion: false,
      needsManualVerification: true,
      qaReason: `Flagged "${trimmed}" [Needs Manual Verification] (no affiliate program)`,
    };
  }

  if (lower === 'chatgpt' || lower === 'chatgpt.com') {
    if (mentionType === 'affiliate') {
      return {
        label: 'Unattributed Commercial Signal',
        isExternalBrand: false,
        isSelfPromotion: false,
        needsManualVerification: false,
        qaReason: 'Filtered non-affiliate reference "Chatgpt" (ChatGPT has no affiliate program)',
      };
    }
    return {
      label: 'ChatGPT [Needs Manual Verification]',
      isExternalBrand: true,
      isSelfPromotion: false,
      needsManualVerification: true,
      qaReason: 'Flagged "Chatgpt" with [Needs Manual Verification] (verify paid placement vs tutorial reference)',
    };
  }

  const normChan = channelName.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (lower === 'ibm' && (!normChan.includes('ibm') || mentionType === 'affiliate')) {
    return {
      label: 'Unattributed Commercial Signal',
      isExternalBrand: false,
      isSelfPromotion: false,
      needsManualVerification: false,
      qaReason: 'Filtered false-positive "Ibm" (channel is not IBM Technology)',
    };
  }

  if (normChan && alphaOnly.length >= 3 && (normChan.includes(alphaOnly) || alphaOnly.includes(normChan))) {
    return {
      label: 'Self-Promotion (Excluded)',
      isExternalBrand: false,
      isSelfPromotion: true,
      needsManualVerification: false,
      qaReason: `Excluded self-promotion "${trimmed}" on channel "${channelName}"`,
    };
  }

  // A single common word is a parsing artifact, not a brand: filter it outright
  // so common-word artifacts never reach a card as a sponsor.
  //
  // BUT a word that is a real, registered brand is not an artifact. "Notion",
  // "Linear", "Figma" and "Clay" are all in the common-word list above because
  // they are also ordinary English words — and that list was silently deleting
  // genuine sponsorships, reporting a Notion ad read as "Unattributed". The
  // registry is the authority on what is a brand, so it wins over the word list.
  const isSingleWord = !/\s/.test(trimmed);
  if (isSingleWord && CLIENT_COMMON_SINGLE_WORDS.has(lower) && !lookupBrand(trimmed)) {
    return {
      label: 'Unattributed Commercial Signal',
      isExternalBrand: false,
      isSelfPromotion: false,
      needsManualVerification: false,
      qaReason: `Filtered common-word detection "${trimmed}" (not a verifiable brand)`,
    };
  }

  return {
    label: trimmed,
    isExternalBrand: true,
    isSelfPromotion: false,
    needsManualVerification: false,
    qaReason: strippedPrefix ? `Normalized domain prefix "${trimmedRaw}" → "${trimmed}"` : undefined,
  };
}

export function computeBrandSanitizationAudit(mentions: Mention[]): BrandSanitizationAudit {
  let rawDetections = 0;
  let filteredOut = 0;
  let verifiedCount = 0;
  let needsVerificationCount = 0;
  let selfPromotionCount = 0;
  const filteredTokenCounts = new Map<string, number>();
  const actionsSet = new Set<string>();

  for (const m of mentions) {
    const reclassified = reclassifyExcludedToUnsponsored(m.brand, m.type, m.hasAdsOrMonetization);
    const cleanedType = reclassified.isExcluded ? reclassified.type : m.type;
    const cleanedHasAds = reclassified.isExcluded ? reclassified.hasAdsOrMonetization : m.hasAdsOrMonetization;
    const signal = normalizeSignalType(cleanedType, cleanedHasAds ?? m.hasAdsOrMonetization, m.snippet, m.brand);
    if (signal === 'unsponsored' || signal === 'donation' || signal === 'unverified_commercial') continue;

    const raw = (m.brand || '').trim();
    if (
      !raw ||
      raw.startsWith('None') ||
      raw.includes('Needs YOUTUBE_API_KEY') ||
      raw.includes('Needs YouTube Key') ||
      raw === 'Unattributed Commercial Signal' ||
      raw === 'Creator Donation / Tip Link'
    ) {
      continue;
    }

    rawDetections += 1;
    const res = sanitizeBrandLabel(raw, m.channelName, signal);
    if (res.qaReason) actionsSet.add(res.qaReason);

    if (res.isSelfPromotion) {
      filteredOut += 1;
      selfPromotionCount += 1;
      const key = `${raw.replace(/\s*\[Needs Manual Verification\]$/i, '').trim()} (self-promo)`;
      filteredTokenCounts.set(key, (filteredTokenCounts.get(key) || 0) + 1);
    } else if (!res.isExternalBrand) {
      filteredOut += 1;
      const key = raw.replace(/\s*\[Needs Manual Verification\]$/i, '').trim();
      filteredTokenCounts.set(key, (filteredTokenCounts.get(key) || 0) + 1);
    } else if (res.needsManualVerification) {
      needsVerificationCount += 1;
    } else {
      verifiedCount += 1;
    }

    if (m.code && !sanitizePromoCode(m.code)) {
      actionsSet.add(`Excluded invalid/dictionary promo token "${m.code}"`);
    }
  }

  const autoVerifiedRate = rawDetections > 0 ? Math.round((verifiedCount / rawDetections) * 100) : 100;
  const requiresManualReviewWarning = rawDetections > 0 && (autoVerifiedRate < 80 || needsVerificationCount > 0);
  const filteredBreakdown = Array.from(filteredTokenCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([tok, cnt]) => (cnt > 1 ? `${tok}×${cnt}` : tok))
    .join(', ');
  const filterNote = filteredOut > 0 && filteredBreakdown ? ` (${filteredBreakdown})` : '';
  const precisionStatus =
    rawDetections > 0
      ? 'Precision: not yet manually audited (spot-check 20 detections before external send).'
      : 'Precision: not applicable (no external brand tokens extracted).';

  const summaryLine =
    rawDetections > 0
      ? `${rawDetections} raw brand detections → ${filteredOut} filtered${filterNote} → ${needsVerificationCount} flagged [Needs Manual Verification] → ${verifiedCount} auto-verified. ${precisionStatus}`
      : `0 raw external brand detections extracted across ${mentions.length} videos. ${precisionStatus}`;

  return {
    rawDetections,
    filteredOut,
    verifiedCount,
    needsVerificationCount,
    selfPromotionCount,
    precisionPct: autoVerifiedRate,
    requiresManualReviewWarning,
    precisionStatus,
    filteredBreakdown,
    summaryLine,
    actions: Array.from(actionsSet),
  };
}

/**
 * Rule 1 & Rule 9 Cross-Niche Opportunity Classifier:
 * Frames adjacent verticals without claiming non-AI videos are "about AI".
 */
export function detectCrossNicheArbitrage(categoryOrNiche = '', videoTitle = ''): CrossNicheArbitrageInfo {
  const combined = `${categoryOrNiche} ${videoTitle}`.toLowerCase();
  const pitchAngle =
    'AI brands can acquire attention in unsaturated verticals with less saturated placement inventory than AI-niche videos.';

  const verticals: Array<{ match: RegExp; vertical: string; reason: string }> = [
    {
      match: /real estate|property|realtor|mortgage|airbnb|landlord|housing/,
      vertical: 'Real Estate',
      reason: 'real estate investors and agents actively adopt AI CRM, lead-scoring, and property-analysis tools',
    },
    {
      match: /finance|invest|stock|crypto|wealth|budget|tax|accounting|trading|index fund|credit card/,
      vertical: 'Personal Finance & Investing',
      reason: 'finance-focused viewers convert strongly on AI research, portfolio, and bookkeeping SaaS tools',
    },
    {
      match: /education|study|scholarship|ielts|university|course|student|exam|edtech|tutoring/,
      vertical: 'Education & EdTech',
      reason: 'students and educators represent high-volume adopters of AI writing, research, and study assistants',
    },
    {
      match: /design|figma|photoshop|ui\/ux|ux|graphic|video edit|blender|3d/,
      vertical: 'Design & Creative Workflows',
      reason: 'designers and editors frequently evaluate AI copilot plugins, generative assets, and workflow accelerators',
    },
    {
      match: /productivity|notion|obsidian|excel|spreadsheet|project management|workflow|time management|desk setup/,
      vertical: 'Productivity & Operations',
      reason: 'productivity audiences actively purchase AI workspace, note-taking, and workflow automation software',
    },
  ];

  for (const v of verticals) {
    if (v.match.test(combined)) {
      return {
        isCrossNiche: true,
        vertical: v.vertical,
        audienceOverlapReason: v.reason,
        framedSummary: `High-traffic ${v.vertical} video with zero commercial signals. Audience overlap with AI buyers: ${v.reason}.`,
        pitchAngle,
      };
    }
  }

  const cleanVertical = categoryOrNiche && categoryOrNiche !== 'All Categories' ? categoryOrNiche : 'Tech / Creator';
  const isAiCore = /\b(ai|artificial intelligence|llm|chatgpt|claude|gemini|gpt|agent|automation|saas)\b/i.test(combined);
  return {
    isCrossNiche: !isAiCore,
    vertical: cleanVertical,
    audienceOverlapReason: isAiCore
      ? 'direct AI buyer intent across tool comparison and workflow tutorials'
      : 'adjacent knowledge-worker audience that adopts AI SaaS and automation software',
    framedSummary: isAiCore
      ? `High-traffic ${cleanVertical} video with zero commercial signals detected in text sources.`
      : `High-traffic ${cleanVertical} video with zero commercial signals. Audience overlap with AI buyers: adjacent knowledge-worker audience evaluating software workflows.`,
    pitchAngle,
  };
}

export function detectAgencyNetworks(leads: Lead[]): AgencyNetwork[] {
  const emailGroups = new Map<string, Lead[]>();

  for (const lead of leads) {
    const rawEmail = (lead.email || '').trim().toLowerCase();
    if (!rawEmail || !rawEmail.includes('@')) continue;
    const list = emailGroups.get(rawEmail) || [];
    list.push(lead);
    emailGroups.set(rawEmail, list);
  }

  return Array.from(emailGroups.entries())
    .filter(([, channels]) => channels.length >= 2)
    .map(([email, channels]) => {
      const domain = email.split('@')[1] || 'agency';
      const totalSubscribers = channels.reduce((s, c) => s + (c.subscribers || 0), 0);
      const combinedDailyViews = channels.reduce((s, c) => s + (c.dailyViews || 0), 0);
      return {
        agencyEmail: email,
        domain,
        channels,
        totalSubscribers,
        combinedDailyViews,
        primaryNiche: channels[0]?.niche || 'Multi-Niche',
        pitchRecommendation: `Bundled ${channels.length}-channel package (${combinedDailyViews.toLocaleString()} Avg Daily Views Lifetime)`,
      };
    })
    .sort((a, b) => b.channels.length - a.channels.length || b.combinedDailyViews - a.combinedDailyViews);
}

export function getVelocityGuardrail(daysSincePublished?: number): {
  isUnderSevenDays: boolean;
  note?: string;
} {
  if (typeof daysSincePublished === 'number' && daysSincePublished > 0 && daysSincePublished < 7) {
    return { isUnderSevenDays: true, note: EARLY_LAUNCH_GUARDRAIL };
  }
  return { isUnderSevenDays: false };
}

export function calculateVelocityRatio(lead: Lead): VelocityClassification {
  const subs = lead.subscribers || 0;
  const daily = lead.dailyViews || 0;
  const isUnderSevenDays =
    typeof lead.daysSincePublished === 'number' && lead.daysSincePublished >= 0 && lead.daysSincePublished < 7;

  if (isUnderSevenDays) {
    const ratio = subs > 0 ? daily / subs : null;
    return {
      ratio,
      ratioDisplay: ratio !== null ? `${(ratio * 100).toFixed(2)}%` : `${daily.toLocaleString()}/d`,
      label: 'Early Launch (<7d)',
      badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
      isUnderSevenDays: true,
      guardrailNote: EARLY_LAUNCH_GUARDRAIL,
    };
  }

  if (subs <= 0) {
    if (daily >= 2000) {
      return {
        ratio: null,
        ratioDisplay: `${daily.toLocaleString()}/d`,
        label: 'Viral / Hidden Subs',
        badgeClass: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
      };
    }
    return {
      ratio: null,
      ratioDisplay: 'N/A',
      label: 'Emerging',
      badgeClass: 'bg-slate-800 text-slate-300 border-slate-700',
    };
  }

  const ratio = daily / subs;
  const ratioPct = `${(ratio * 100).toFixed(2)}%`;

  if (ratio >= 0.05) {
    return {
      ratio,
      ratioDisplay: ratioPct,
      label: 'Viral / Rising',
      badgeClass: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
    };
  }
  if (ratio >= 0.01) {
    return {
      ratio,
      ratioDisplay: ratioPct,
      label: 'Healthy',
      badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    };
  }
  if (ratio >= 0.001) {
    return {
      ratio,
      ratioDisplay: ratioPct,
      label: 'Declining',
      badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    };
  }
  return {
    ratio,
    ratioDisplay: ratioPct,
    label: 'Dead / Low Reach',
    badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  };


/**
 * Creator Opportunity Score - configurable scoring using available evidence only.
 * Missing information is marked UNKNOWN, not automatically scored as zero or positive.
 * Dimensions: recent activity, lifetime attention, publishing consistency,
 * category relevance, commercial activity history, contact availability, brand suitability.
 */
function calculateCreatorOpportunityScore(lead: Lead) {
  const subs = lead.subscribers || 0;
  const daily = lead.dailyViews || 0;
  const days = lead.daysSincePublished;
  const niche = lead.niche || 'Unknown';
  const verified = lead.verifiedMentions;
  const sponsors = lead.activeSponsors.length;
  const hasEmail = !!lead.email;
  const hasAds = lead.hasAdsOrMonetization;

  // Recent audience activity (last 30 days proxy via daily views / subs)
  let recentActivity: 'ACTIVE' | 'ACTIVE_LOW' | 'INACTIVE' | 'UNKNOWN' = 'UNKNOWN';
  if (days !== undefined && typeof days === 'number') {
    if (days <= 7) recentActivity = 'ACTIVE';
    else if (days <= 30) recentActivity = 'ACTIVE_LOW';
    else if (days > 30) recentActivity = 'INACTIVE';
  } else if (daily > 0 && subs > 0) {
    const ratio = daily / subs;
    if (ratio >= 0.03) recentActivity = 'ACTIVE';
    else if (ratio >= 0.01) recentActivity = 'ACTIVE_LOW';
    else recentActivity = 'INACTIVE';
  } else if (daily > 0 || subs > 0) {
    recentActivity = 'ACTIVE_LOW';
  }

  // Lifetime audience attention (proxy: subs + lifetime daily avg)
  let lifetimeAttention: 'HIGH' | 'MODERATE' | 'LOW' | 'UNKNOWN' = 'UNKNOWN';
  const totalMonthly = (daily || 0) * 30;
  if (subs >= 50000 && totalMonthly >= 1000000) lifetimeAttention = 'HIGH';
  else if (subs >= 10000 && totalMonthly >= 200000) lifetimeAttention = 'MODERATE';
  else if (subs > 0 || totalMonthly > 0) lifetimeAttention = 'LOW';

  // Publishing consistency
  let publishingConsistency: 'CONSISTENT' | 'IRREGULAR' | 'UNKNOWN' = 'UNKNOWN';
  if (days !== undefined && typeof days === 'number') {
    if (days > 90) publishingConsistency = 'CONSISTENT';
    else if (days > 30) publishingConsistency = 'IRREGULAR';
    else if (days > 0) publishingConsistency = 'IRREGULAR';
  } else if (subs > 0 && daily > 0) {
    publishingConsistency = 'IRREGULAR';
  }

  // Category relevance (based on niche keywords)
  let categoryRelevance: 'HIGH' | 'MODERATE' | 'LOW' | 'UNKNOWN' = 'UNKNOWN';
  const lowerNiche = (niche || '').toLowerCase();
  const highReNiches = ['ai', 'artificial intelligence', 'saas', 'automation', 'digital marketing', 'creator', 'online business'];
  const modReNiches = ['finance', 'education', 'design', 'productivity', 'lifestyle'];
  if (highReNiches.some((k) => lowerNiche.includes(k))) categoryRelevance = 'HIGH';
  else if (modReNiches.some((k) => lowerNiche.includes(k))) categoryRelevance = 'MODERATE';
  else if (lowerNiche) categoryRelevance = 'LOW';

  // Commercial activity history
  let commercialHistory: 'ACTIVE' | 'NONE' | 'UNKNOWN' = 'UNKNOWN';
  if (hasAds !== undefined) {
    if (hasAds) commercialHistory = 'ACTIVE';
    else commercialHistory = 'NONE';
  }

  // Contact availability
  let contactAvailability: 'EMAIL' | 'LINKEDIN' | 'NONE' | 'UNKNOWN' = 'UNKNOWN';
  if (hasEmail) contactAvailability = 'EMAIL';
  else if (sponsors > 0) contactAvailability = 'LINKEDIN';
  else contactAvailability = 'NONE';

  // Brand suitability
  let brandSuitability: 'SUITABLE' | 'PARTIAL' | 'UNSUITABLE' | 'UNKNOWN' = 'UNKNOWN';
  if (sponsors > 2) brandSuitability = 'SUITABLE';
  else if (sponsors === 1) brandSuitability = 'PARTIAL';
  else if (hasAds === false && sponsors === 0) brandSuitability = 'UNSUITABLE';

  // Score: weighted sum of available dimensions (0-100)
  const weights = {
    recentActivity: recentActivity === 'ACTIVE' ? 25 : recentActivity === 'ACTIVE_LOW' ? 15 : 5,
    lifetimeAttention: lifetimeAttention === 'HIGH' ? 20 : lifetimeAttention === 'MODERATE' ? 10 : 3,
    publishingConsistency: publishingConsistency === 'CONSISTENT' ? 15 : publishingConsistency === 'IRREGULAR' ? 8 : 3,
    categoryRelevance: categoryRelevance === 'HIGH' ? 15 : categoryRelevance === 'MODERATE' ? 8 : 3,
    commercialHistory: commercialHistory === 'ACTIVE' ? 10 : commercialHistory === 'NONE' ? 3 : 1,
    contactAvailability: contactAvailability === 'EMAIL' ? 5 : contactAvailability === 'LINKEDIN' ? 4 : 1,
    brandSuitability: brandSuitability === 'SUITABLE' ? 10 : brandSuitability === 'PARTIAL' ? 6 : 2,
  };
  const rawScore = Object.values(weights).reduce((s, w) => s + w, 0);
  const score = Math.min(100, Math.round((rawScore / 140) * 100));

  // Categorize
  let categories: 'Established commercial' | 'Affiliate-active' | 'Potential new sponsorship prospect' | 'Emerging' | 'Insufficient evidence';
  if (score >= 70 && commercialHistory === 'ACTIVE' && contactAvailability !== 'NONE') {
    categories = 'Established commercial';
  } else if (score >= 50 && commercialHistory === 'ACTIVE') {
    categories = 'Affiliate-active';
  } else if (score >= 30) {
    categories = 'Potential new sponsorship prospect';
  } else if (score > 0) {
    categories = 'Emerging';
  } else {
    categories = 'Insufficient evidence';
  }

  return { score, breakdown: { recentActivity, lifetimeAttention, publishingConsistency, categoryRelevance, commercialHistory, contactAvailability, brandSuitability }, categories };
}
}

// --- Last-three-uploads consistency (advisory signal, never a filter) -------
// Mirrors the server rule so the UI can explain a score without a round trip:
// a video "carries" the channel when it reaches >= 25% of the channel's MEAN
// views across the sampled uploads, and a single video holding > 70% of the
// sampled views is single-video dependent regardless of the count.

export const LAST_THREE_THRESHOLD_RATIO = 0.25;
export const LAST_THREE_TOP_SHARE_CEILING_PCT = 70;

export interface LastThreeBadge {
  label: string;
  badgeClass: string;
  /** Short, audit-friendly explanation shown on hover / in the detail row. */
  detail: string;
  /** True when the sample is too small or stats are hidden — no judgement made. */
  isInsufficient: boolean;
}

export function describeLastThree(lead: Lead): LastThreeBadge | null {
  const lt = lead.lastThree;
  if (!lt) return null;

  if (lt.consistency === 'insufficient_data' || lt.status !== 'ok') {
    return {
      label: 'Insufficient data',
      badgeClass: 'bg-slate-800 text-slate-300 border-slate-700',
      detail:
        lt.reason ||
        lt.consistencyNote ||
        'Fewer than three public uploads or hidden statistics — consistency not assessed, and the channel is not penalised for it.',
      isInsufficient: true,
    };
  }

  if (lt.consistency === 'consistent') {
    return {
      label: 'Consistent',
      badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
      detail: lt.consistencyNote,
      isInsufficient: false,
    };
  }

  if (lt.consistency === 'mixed') {
    return {
      label: 'Mixed',
      badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
      detail: lt.consistencyNote,
      isInsufficient: false,
    };
  }

  return {
    label: 'Single-video dependent',
    badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    detail: lt.consistencyNote,
    isInsufficient: false,
  };
}

/** Formats a possibly-missing metric. Never renders a silent zero. */
export function formatMetric(value: number | null | undefined, suffix = ''): string {
  if (value === null || value === undefined || Number.isNaN(value)) return 'n/a';
  return `${value.toLocaleString()}${suffix}`;
}

export function clusterMentionsByBrand(mentions: Mention[]): BrandCluster[] {
  const paidMentions = mentions.filter((m) =>
    isCommercialSignal(m.type, m.hasAdsOrMonetization, m.snippet, m.brand)
  );
  const map = new Map<string, BrandCluster>();

  for (const m of paidMentions) {
    const reclassified = reclassifyExcludedToUnsponsored(m.brand, m.type, m.hasAdsOrMonetization);
    const cleanedType = reclassified.isExcluded ? reclassified.type : m.type;
    const cleanedHasAds = reclassified.isExcluded ? reclassified.hasAdsOrMonetization : m.hasAdsOrMonetization;
    const signal = normalizeSignalType(cleanedType, cleanedHasAds ?? m.hasAdsOrMonetization, m.snippet, m.brand);
    if (signal === 'unsponsored' || signal === 'donation' || signal === 'unverified_commercial') continue;
    const sanitized = sanitizeBrandLabel(m.brand, m.channelName, signal);
    if (sanitized.isSelfPromotion) {
      continue;
    }
    const isAttributed = sanitized.isExternalBrand;
    const brandName = isAttributed ? sanitized.label : 'Unattributed Commercial Signal';

    if (!map.has(brandName)) {
      map.set(brandName, {
        brand: brandName,
        isAttributed,
        mentionCount: 0,
        totalViews: 0,
        avgViews: 0,
        adTypes: {},
        codes: [],
        channels: [],
        placements: [],
      });
    }

    const entry = map.get(brandName)!;
    entry.mentionCount += 1;
    entry.totalViews += m.viewCount || 0;
    entry.adTypes[signal] = (entry.adTypes[signal] || 0) + 1;
    const validCode = sanitizePromoCode(m.code);
    if (validCode && !entry.codes.includes(validCode)) entry.codes.push(validCode);
    if (!entry.channels.includes(m.channelName)) entry.channels.push(m.channelName);
    entry.placements.push({ ...m, type: signal, code: validCode });
  }

  return Array.from(map.values())
    .map((cluster) => ({
      ...cluster,
      avgViews: cluster.mentionCount > 0 ? Math.round(cluster.totalViews / cluster.mentionCount) : 0,
      placements: [...cluster.placements].sort((a, b) => (b.viewCount || 0) - (a.viewCount || 0)),
    }))
    .sort((a, b) => b.totalViews - a.totalViews || b.mentionCount - a.mentionCount);
}

const FORMAT_META: Record<'sponsored_video' | 'ad_read' | 'affiliate', { label: string; colorClass: string }> = {
  sponsored_video: { label: 'Paid Placement (sponsored_video)', colorClass: 'bg-blue-500' },
  ad_read: { label: 'Ad Read Mention (ad_read)', colorClass: 'bg-cyan-500' },
  affiliate: { label: 'Affiliate URL (affiliate)', colorClass: 'bg-emerald-500' },
};

export function computeAdFormatBreakdown(mentions: Mention[]): AdFormatMetric[] {
  const commercial = mentions.filter((m) =>
    isCommercialSignal(m.type, m.hasAdsOrMonetization, m.snippet, m.brand)
  );
  const totalsByType = new Map<'sponsored_video' | 'ad_read' | 'affiliate', { count: number; totalViews: number }>();

  for (const m of commercial) {
    const reclassified = reclassifyExcludedToUnsponsored(m.brand, m.type, m.hasAdsOrMonetization);
    const cleanedType = reclassified.isExcluded ? reclassified.type : m.type;
    const cleanedHasAds = reclassified.isExcluded ? reclassified.hasAdsOrMonetization : m.hasAdsOrMonetization;
    const signal = normalizeSignalType(cleanedType, cleanedHasAds ?? m.hasAdsOrMonetization, m.snippet, m.brand);
    if (signal === 'unsponsored' || signal === 'donation' || signal === 'unverified_commercial') continue;
    const cur = totalsByType.get(signal) || { count: 0, totalViews: 0 };
    cur.count += 1;
    cur.totalViews += m.viewCount || 0;
    totalsByType.set(signal, cur);
  }

  const grandViews = Math.max(
    1,
    Array.from(totalsByType.values()).reduce((s, v) => s + v.totalViews, 0)
  );

  return Array.from(totalsByType.entries())
    .map(([type, data]) => ({
      type,
      label: FORMAT_META[type].label,
      colorClass: FORMAT_META[type].colorClass,
      count: data.count,
      totalViews: data.totalViews,
      sharePct: Number(((data.totalViews / grandViews) * 100).toFixed(1)),
    }))
    .sort((a, b) => b.totalViews - a.totalViews || b.count - a.count);
}

export function analyzePromoCodes(mentions: Mention[]): PromoCodeIntel[] {
  const byBrand = new Map<string, { codes: Set<string>; count: number; views: number; url: string }>();

  for (const m of mentions) {
    const validCode = sanitizePromoCode(m.code);
    if (!validCode) continue;
    const reclassified = reclassifyExcludedToUnsponsored(m.brand, m.type, m.hasAdsOrMonetization);
    const cleanedType = reclassified.isExcluded ? reclassified.type : m.type;
    const cleanedHasAds = reclassified.isExcluded ? reclassified.hasAdsOrMonetization : m.hasAdsOrMonetization;
    const signal = normalizeSignalType(cleanedType, cleanedHasAds ?? m.hasAdsOrMonetization, m.snippet, m.brand);
    if (signal === 'donation' || signal === 'unsponsored') continue;
    const sanitized = sanitizeBrandLabel(m.brand, m.channelName, signal);
    if (sanitized.isSelfPromotion) continue;
    const brandName = sanitized.isExternalBrand ? sanitized.label : `${m.channelName} Commercial Signal`;
    const cur = byBrand.get(brandName) || { codes: new Set<string>(), count: 0, views: 0, url: m.videoUrl };
    cur.codes.add(validCode);
    cur.count += 1;
    cur.views += m.viewCount || 0;
    byBrand.set(brandName, cur);
  }

  return Array.from(byBrand.entries())
    .map(([brand, info]) => {
      const codes = Array.from(info.codes);
      const spendTier: PromoCodeIntel['spendTier'] =
        codes.length >= 2 || info.count >= 3
          ? 'High-Frequency Activity'
          : info.count === 2
          ? 'Multi-Creator Activity'
          : 'Single-Creator Testing';
      const counterStrategy =
        spendTier === 'High-Frequency Activity'
          ? 'Offer competing brand priority placement across clean videos on monetized & untapped channels'
          : spendTier === 'Multi-Creator Activity'
          ? 'Pair clean adjacent-niche videos with dedicated affiliate or vanity code testing'
          : 'Position cross-niche clean videos as less saturated placement inventory';
      return {
        brand,
        codes,
        placementCount: info.count,
        totalViews: info.views,
        spendTier,
        counterStrategy,
        sampleUrl: info.url,
      };
    })
    .sort((a, b) => b.codes.length - a.codes.length || b.totalViews - a.totalViews);
}

export function computeGeographicArbitrage(leads: Lead[], cpmSettings: CpmSettings) {
  const tiers = [
    {
      tier: 1,
      name: 'Tier 1 (US/UK/CA/AU)',
      minCpm: cpmSettings.tier1Min,
      maxCpm: cpmSettings.tier1Max,
      channels: 0,
      dailyViews: 0,
    },
    {
      tier: 2,
      name: 'Tier 2 (EU/JP/KR/SG)',
      minCpm: cpmSettings.tier2Min,
      maxCpm: cpmSettings.tier2Max,
      channels: 0,
      dailyViews: 0,
    },
    {
      tier: 3,
      name: 'Tier 3 (IN/PK/Emerging)',
      minCpm: cpmSettings.tier3Min,
      maxCpm: cpmSettings.tier3Max,
      channels: 0,
      dailyViews: 0,
    },
  ];

  for (const l of leads) {
    const idx = l.regionTier === 2 ? 1 : l.regionTier === 3 ? 2 : 0;
    tiers[idx].channels += 1;
    tiers[idx].dailyViews += l.dailyViews || 0;
  }

  return tiers.map((t) => ({
    ...t,
    avgCpm: Number(((t.minCpm + t.maxCpm) / 2).toFixed(2)),
  }));
}

export type OpportunitySegment = 'overlapping_hybrid' | 'no_detected_ads' | 'established_commercial';

export interface ProductMetricsSummary {
  label: string;
  channelsCount: number;
  videosCount: number;
  totalViews: number;
  avgViewsPerVideo: number;
}

export interface ChannelOpportunityRow {
  channelKey: string;
  channelName: string;
  handle: string;
  channelId: string;
  country: string;
  regionTier: number;
  subscribers: number;
  dailyViews: number;
  email: string | null;
  segment: OpportunitySegment;
  adSpendVideos: number;
  adSpendViews: number;
  untappedVideos: number;
  untappedViews: number;
  totalCapturedViews: number;
  avgViewsPerVideo: number;
  detectedBrands: string[];
  topAdVideoUrl?: string;
  topUntappedVideoUrl?: string;
  topVideoTitle?: string;
  topVideoUrl?: string;
  matchedLead?: Lead;
}

export interface DualProductComparison {
  product1: ProductMetricsSummary;
  product2: ProductMetricsSummary;
  channelMultiplier: number;
  videoMultiplier: number;
  reachPerVideoRatio: number;
  overlappingCount: number;
  pureUntappedCount: number;
  establishedOnlyCount: number;
  cleanInMonetizedVideos: number;
  cleanInMonetizedViews: number;
  cleanInUntappedVideos: number;
  cleanInUntappedViews: number;
  opportunityMap: ChannelOpportunityRow[];
}

function getCanonicalChannelKey(channelId?: string, channelName?: string): string {
  const id = (channelId || '').trim();
  if (id && id.startsWith('UC') && id.length >= 16) {
    return `id:${id}`;
  }
  const cleanName = (channelName || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return cleanName ? `name:${cleanName}` : `id:${id}`;
}

export function computeDualProductComparison(
  adSpendMentions: Mention[],
  untappedMentions: Mention[],
  leads: Lead[],
  labels: { product1Label?: string; product2Label?: string } = {}
): DualProductComparison {
  const leadByKey = new Map<string, Lead>();
  for (const l of leads) {
    leadByKey.set(getCanonicalChannelKey(l.id, l.channelName), l);
    if (l.channelName) {
      leadByKey.set(`name:${l.channelName.trim().toLowerCase().replace(/\s+/g, ' ')}`, l);
    }
  }

  interface Accumulator {
    channelKey: string;
    channelName: string;
    channelId: string;
    adSpendVideos: number;
    adSpendViews: number;
    untappedVideos: number;
    untappedViews: number;
    detectedBrands: Set<string>;
    topAdVideoUrl?: string;
    topAdViews: number;
    topUntappedVideoUrl?: string;
    topUntappedViews: number;
    topVideoTitle?: string;
    topVideoUrl?: string;
    topAnyViews: number;
  }

  const accMap = new Map<string, Accumulator>();
  const p1Channels = new Set<string>();
  const p2Channels = new Set<string>();
  let p1Views = 0;
  let p2Views = 0;

  const ensureEntry = (m: Mention): Accumulator => {
    const key = getCanonicalChannelKey(m.channelId, m.channelName);
    let entry = accMap.get(key);
    if (!entry) {
      entry = {
        channelKey: key,
        channelName: m.channelName || 'Unknown Channel',
        channelId: m.channelId || '',
        adSpendVideos: 0,
        adSpendViews: 0,
        untappedVideos: 0,
        untappedViews: 0,
        detectedBrands: new Set<string>(),
        topAdViews: -1,
        topUntappedViews: -1,
        topAnyViews: -1,
      };
      accMap.set(key, entry);
    }
    return entry;
  };

  for (const m of adSpendMentions) {
    const entry = ensureEntry(m);
    const views = m.viewCount || 0;
    const signal = normalizeSignalType(m.type, m.hasAdsOrMonetization);
    p1Channels.add(entry.channelKey);
    p1Views += views;
    entry.adSpendVideos += 1;
    entry.adSpendViews += views;
    const checked = sanitizeBrandLabel(m.brand, m.channelName, signal);
    if (checked.isExternalBrand && !checked.isSelfPromotion) {
      entry.detectedBrands.add(checked.label);
    }
    if (views > entry.topAdViews) {
      entry.topAdViews = views;
      entry.topAdVideoUrl = m.videoUrl;
    }
    if (views > entry.topAnyViews) {
      entry.topAnyViews = views;
      entry.topVideoTitle = m.videoTitle;
      entry.topVideoUrl = m.videoUrl;
    }
  }

  for (const m of untappedMentions) {
    const entry = ensureEntry(m);
    const views = m.viewCount || 0;
    p2Channels.add(entry.channelKey);
    p2Views += views;
    entry.untappedVideos += 1;
    entry.untappedViews += views;
    if (views > entry.topUntappedViews) {
      entry.topUntappedViews = views;
      entry.topUntappedVideoUrl = m.videoUrl;
    }
    if (views > entry.topAnyViews) {
      entry.topAnyViews = views;
      entry.topVideoTitle = m.videoTitle;
      entry.topVideoUrl = m.videoUrl;
    }
  }

  const opportunityMap: ChannelOpportunityRow[] = [];
  let overlappingCount = 0;
  let pureUntappedCount = 0;
  let establishedOnlyCount = 0;

  for (const entry of accMap.values()) {
    const hasAd = entry.adSpendVideos > 0;
    const hasUntapped = entry.untappedVideos > 0;
    const segment: OpportunitySegment =
      hasAd && hasUntapped
        ? 'overlapping_hybrid'
        : hasUntapped
        ? 'no_detected_ads'
        : 'established_commercial';

    if (segment === 'overlapping_hybrid') overlappingCount += 1;
    else if (segment === 'no_detected_ads') pureUntappedCount += 1;
    else establishedOnlyCount += 1;

    const matchedLead =
      leadByKey.get(entry.channelKey) ||
      leadByKey.get(`name:${entry.channelName.trim().toLowerCase().replace(/\s+/g, ' ')}`);

    const totalVideos = entry.adSpendVideos + entry.untappedVideos;
    const totalCapturedViews = entry.adSpendViews + entry.untappedViews;

    opportunityMap.push({
      channelKey: entry.channelKey,
      channelName: entry.channelName,
      handle: matchedLead?.handle || `@${entry.channelName.replace(/\s+/g, '').toLowerCase()}`,
      channelId: matchedLead?.id || entry.channelId || entry.channelKey,
      country: matchedLead?.country || 'Unknown',
      regionTier: matchedLead?.regionTier || 1,
      subscribers: matchedLead?.subscribers || 0,
      dailyViews: matchedLead?.dailyViews || Math.round(totalCapturedViews / Math.max(1, totalVideos * 30)),
      email: matchedLead?.email || null,
      segment,
      adSpendVideos: entry.adSpendVideos,
      adSpendViews: entry.adSpendViews,
      untappedVideos: entry.untappedVideos,
      untappedViews: entry.untappedViews,
      totalCapturedViews,
      avgViewsPerVideo: totalVideos > 0 ? Math.round(totalCapturedViews / totalVideos) : 0,
      detectedBrands: Array.from(entry.detectedBrands),
      topAdVideoUrl: entry.topAdVideoUrl,
      topUntappedVideoUrl: entry.topUntappedVideoUrl,
      topVideoTitle: entry.topVideoTitle || matchedLead?.topVideoTitle,
      topVideoUrl: entry.topVideoUrl || matchedLead?.topVideoUrl,
      matchedLead,
    });
  }

  const segmentWeight: Record<OpportunitySegment, number> = {
    overlapping_hybrid: 0,
    no_detected_ads: 1,
    established_commercial: 2,
  };

  opportunityMap.sort(
    (a, b) => segmentWeight[a.segment] - segmentWeight[b.segment] || b.totalCapturedViews - a.totalCapturedViews
  );

  let cleanInMonetizedVideos = 0;
  let cleanInMonetizedViews = 0;
  let cleanInUntappedVideos = 0;
  let cleanInUntappedViews = 0;

  for (const row of opportunityMap) {
    if (row.untappedVideos > 0) {
      if (row.adSpendVideos > 0) {
        cleanInMonetizedVideos += row.untappedVideos;
        cleanInMonetizedViews += row.untappedViews;
      } else {
        cleanInUntappedVideos += row.untappedVideos;
        cleanInUntappedViews += row.untappedViews;
      }
    }
  }

  const p1Avg = adSpendMentions.length > 0 ? Math.round(p1Views / adSpendMentions.length) : 0;
  const p2Avg = untappedMentions.length > 0 ? Math.round(p2Views / untappedMentions.length) : 0;

  return {
    product1: {
      label: labels.product1Label || 'Competitor Commercial Activity',
      channelsCount: p1Channels.size,
      videosCount: adSpendMentions.length,
      totalViews: p1Views,
      avgViewsPerVideo: p1Avg,
    },
    product2: {
      label: labels.product2Label || 'Clean Videos (Monetized & Untapped Channels)',
      channelsCount: p2Channels.size,
      videosCount: untappedMentions.length,
      totalViews: p2Views,
      avgViewsPerVideo: p2Avg,
    },
    channelMultiplier: p1Channels.size > 0 ? Number((p2Channels.size / p1Channels.size).toFixed(1)) : 0,
    videoMultiplier: adSpendMentions.length > 0 ? Number((untappedMentions.length / adSpendMentions.length).toFixed(1)) : 0,
    reachPerVideoRatio: p2Avg > 0 ? Number((p1Avg / p2Avg).toFixed(1)) : 0,
    overlappingCount,
    pureUntappedCount,
    establishedOnlyCount,
    cleanInMonetizedVideos,
    cleanInMonetizedViews,
    cleanInUntappedVideos,
    cleanInUntappedViews,
    opportunityMap,
  };
}
