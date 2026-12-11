/**
 * CANONICAL REPORT MODEL — the single source of truth for every report.
 *
 * The bug this file exists to kill: the report card was computed in the browser
 * (src/utils/visualGenerator.ts) from SavedReport.mentions, while the executive
 * summary and body sections were computed independently on the server
 * (api/index.ts). Two derivations of the same numbers, run at different times,
 * from different inputs — so they contradicted each other.
 *
 * From here on: buildCanonicalReport() runs ONCE per report. The card, the
 * executive summary, the body sections, the consistency table, the appendix and
 * the outreach lead list are ALL rendered from the object it returns. No layer
 * recomputes a count. assertCanonicalConsistency() runs before a report is
 * emitted and throws if any figure disagrees with any other.
 */

export type SignalKey =
  | 'sponsored_video'
  | 'ad_read'
  | 'affiliate'
  | 'donation'
  | 'unverified_commercial'
  | 'unsponsored';

export type ReportVersion = 'v1' | 'v2' | 'v3';

export interface CanonicalMention {
  videoId: string;
  channelId?: string;
  channelName: string;
  videoTitle?: string;
  viewCount: number | null;
  daysSincePublished?: number | null;
  publishedAt?: string | null;
  signal: SignalKey;
  brand?: string;
  code?: string;
  qaNote?: string;
  verifiedAt?: string;
  /**
   * Whether the description/comments text for this video was actually
   * retrieved. `false` means the scan had no text to read, so the video is
   * UNKNOWN rather than clean. `undefined` is treated as retrieved for
   * backwards compatibility with stored reports that predate this field.
   */
  textRetrieved?: boolean;
  /**
   * Comment-derived signals. INFERRED, not measured — a keyword classifier over
   * the top comments only. Absent when no comments were retrievable.
   */
  commentIntent?: {
    demandLevel: 'none' | 'low' | 'medium' | 'high' | 'unknown';
    intentCount: number;
    commentsScanned: number;
    intentPhrases: string[];
    intentExamples: string[];
    insufficientData: boolean;
  };
  commentSentiment?: {
    positive: number;
    negative: number;
    neutral: number;
    commentsScanned: number;
    positiveSharePct: number | null;
    polarity: number | null;
    insufficientData: boolean;
    positiveExamples: string[];
    negativeExamples: string[];
  };
}

export interface CanonicalBucket {
  key: SignalKey;
  videos: number;
  views: number;
  channels: number;
}

export interface CanonicalCleanSplitSide {
  videos: number;
  views: number;
  channels: number;
  channelNames: string[];
}

export interface CanonicalConsistencyRow {
  channelName: string;
  consistency: string;
  videosAboveThreshold: number;
  returned: number;
  thresholdViews: number | null;
  topVideoSharePct: number | null;
  scoreAdjustment: number;
}

export interface CanonicalAppendixRow {
  channelName: string;
  videoId: string;
  videoTitle: string;
  /** The mutually-exclusive signal this row was classified as. */
  signal: SignalKey;
  views: number | null;
  published: string;
  ageDays: number | null;
  evergreen: boolean;
  source: string;
}

export interface CanonicalBrandRow {
  brand: string;
  count: number;
  views: number;
  signals: string[];
  verification: 'verified' | 'unverified';
  evidence?: string;
}

export interface CanonicalOutreachLead {
  channelName: string;
  channelId?: string;
  videoId: string;
  videoTitle: string;
  views: number;
  isInstitutional: boolean;
  clean: boolean;
  /** Derived from the same buckets as the report — never a separate query. */
  classification: 'clean_non_institutional' | 'institutional' | 'monetized';
}

export interface CanonicalCardCopy {
  label: string;
  badge: string;
  headline: string;
  subhead: string;
  precisionNote: string;
  takeaway: string;
  footerDisclaimer: string;
  /** Card figures, copied from the canonical buckets — asserted equal to body. */
  cleanVideos: number;
  cleanMonetizedVideos: number;
  cleanMonetizedChannels: number;
  cleanUntappedVideos: number;
  cleanUntappedChannels: number;
  totalVideos: number;
  totalChannels: number;
  totalViews: number;
}

export interface CanonicalReport {
  schemaVersion: 1;
  reportVersion: ReportVersion;
  /** The exact video IDs this report is built from. "Full market" means THIS list. */
  pinnedVideoIds: string[];
  capturedAtUtc: string;
  scope: {
    query: string;
    title: string;
    searchConfigLine: string;
    disclaimer: string;
    isHistorical: boolean;
  };
  totals: {
    videos: number;
    views: number;
    channels: number;
    distinctChannels: number;
  };
  /**
   * Detection coverage. Makes the residual gap a measured number instead of a
   * caveat: how many videos actually had text to scan, and how many did not.
   */
  coverage: {
    /** Videos whose description/comments were retrieved and scanned. */
    textScanned: number;
    /** Videos with no retrievable text — reported UNKNOWN, never clean. */
    textUnavailable: number;
    /** textScanned / totals.videos, 0–100, one decimal. */
    textCoveragePct: number;
  };
  /**
   * Comment-derived aggregates. INFERRED, not measured. Computed once here so
   * the renderer never recomputes a count (the rule this file exists to keep).
   */
  commentSignals: {
    videosWithComments: number;
    videosInferable: number;
    commentsScanned: number;
    intentComments: number;
    intentVideos: number;
    byLevel: { high: number; medium: number; low: number; none: number; unknown: number };
    meanPositiveSharePct: number | null;
    sentimentVideos: number;
    examples: Array<{ channel: string; text: string }>;
  };
  buckets: CanonicalBucket[];
  cleanSplit: {
    monetized: CanonicalCleanSplitSide;
    untapped: CanonicalCleanSplitSide;
  };
  concentration: {
    topChannel: string | null;
    topChannelPct: number;
    topCleanChannel: string | null;
    /** null when no clean video returned a view count — never a fabricated 0%. */
    topCleanChannelPct: number | null;
    /** Printed inline next to the figure, so the reader can check the arithmetic. */
    formula: string;
    cleanFormula: string;
  };
  consistency: {
    rows: CanonicalConsistencyRow[];
    /** Channels in the sample that were actually scanned for last-three data. */
    analysed: number;
    /** Channels in the sample that were NOT scanned (per-run cap, not a quality verdict). */
    notScanned: number;
    /** Distinct channels in the sample. analysed + notScanned === totalChannels. */
    totalChannels: number;
    /** analysed / totalChannels, 0-100, one decimal. */
    coveragePct: number;
    consistent: number;
    singleVideoDependent: number;
    insufficient: number;
  };
  brands: {
    verified: CanonicalBrandRow[];
    unverified: CanonicalBrandRow[];
  };
  /**
   * Brands whose affiliate signal was DEMOTED to clean because the registry
   * records no documented program. They are not commercial signals, but they
   * must stay visible: a reader who sees "0 affiliate signals" is entitled to
   * know a link WAS found and why it was rejected. Erasing them silently is
   * the same class of failure as a silent zero.
   */
  demotedBrands: {
    brand: string;
    channelName: string;
    videoId: string;
    views: number | null;
    reason: string;
  }[];
  velocityCorrections: string[];
  filterLog: { item: string; reason: string }[];
  /** Channels present in the sample but not analysed, disclosed rather than hidden. */
  dataGaps: {
    channelsInSample: number;
    channelsAnalysed: number;
    unanalysed: { channelName: string; views: number | null; reason: string }[];
  };
  /** Per-channel ledger so the velocity rule is checkable inside the report. */
  channelLedger: {
    channelName: string;
    videos: number;
    views: number;
    subscribers: number | null;
    avgDailyViews: number | null;
    institutional: boolean;
  }[];
  /** Fresh vs evergreen examples for §4, so the age label is actually used. */
  spotlight: {
    fresh: { channelName: string; videoTitle: string; views: number | null; ageDays: number | null }[];
    evergreen: { channelName: string; videoTitle: string; views: number | null; ageDays: number | null }[];
  };
  /** Sponsored rows whose brand could not be attributed — NOT an affiliate gate. */
  sponsoredUnattributed: { channelName: string; videoId: string; views: number | null }[];
  /** What the pin actually did this run. */
  pinAudit: {
    version: ReportVersion;
    ids: string[];
    changed: boolean;
    dropped: string[];
    added: string[];
    recaptured: boolean;
  };
  qaLog: { rule: string; change: string; reason: string }[];
  appendix: CanonicalAppendixRow[];
  outreachLeads: CanonicalOutreachLead[];
  card: CanonicalCardCopy;
  executiveSummary: string;
}

// ---------------------------------------------------------------------------
// Institutional domains — hardcoded, per spec.
// ---------------------------------------------------------------------------
export const INSTITUTIONAL_DOMAINS = [
  'stanford.edu',
  'ibm.com',
  'google.com',
  'microsoft.com',
] as const;

// The brand registry lives in its own module so the signal classifier, the
// client sanitizer and this report table all read ONE list. Re-exported here so
// existing imports keep working.
export {
  BRAND_REGISTRY,
  AFFILIATE_PROGRAM_EVIDENCE,
  NO_AFFILIATE_PROGRAM_BRANDS,
  brandKey,
  lookupBrand,
  isAffiliateBrand,
  isKnownNoProgramBrand,
  verifyBrandAffiliate,
  canonicalBrandName,
} from './brand-registry.js';

import {
  isAffiliateBrand,
  isKnownNoProgramBrand,
  brandKey,
  canonicalBrandName,
  verifyBrandAffiliate,
  registryCoverageStats,
} from './brand-registry.js';
import { isExcludedBrandSignal } from '../utils/exclusionList.js';
import { DETECTION_SCOPE_RATIONALE } from '../utils/intelligence.js';

export function isInstitutionalChannel(channelName: string, channelId?: string): boolean {
  const hay = `${channelName || ''} ${channelId || ''}`.toLowerCase();
  return INSTITUTIONAL_DOMAINS.some((d) => {
    const root = d.split('.')[0];
    // Word-boundary match on the root so "google.com.evil.io" and "Googler"
    // do not false-positive, but "Google DeepMind" and "IBM Research" do.
    return new RegExp(`(^|[^a-z0-9])${root}([^a-z0-9]|$)`).test(hay);
  });
}

/**
 * The ONE classification function. The report's outreach list and the
 * /api/outreach/leads endpoint both call this, so a creator cannot be "clean"
 * in the report and "monetized" in the outreach queue.
 */
/**
 * Resolve a stored sheet signal against the brand registry.
 *
 * The sheet stores whatever the scan wrote. If it says `affiliate` for a brand
 * with no documented program, that row is NOT monetized — and the outreach list
 * must agree with the report. This is the same decision the report builder
 * makes, exposed so the outreach endpoint cannot run its own classification.
 */
export function resolveStoredSignal(
  signal: string | undefined | null,
  brand: string | undefined | null
): SignalKey {
  const sig = String(signal || 'unsponsored') as SignalKey;
  if (sig !== 'affiliate') return sig;
  const b = String(brand || '').trim();
  if (!b || b.startsWith('None')) return 'unsponsored';
  return isAffiliateBrand(b) ? 'affiliate' : 'unsponsored';
}

export function classifyLead(input: {
  channelName: string;
  channelId?: string;
  signal?: SignalKey | string;
  isInstitutionalFlag?: boolean | string;
}): 'clean_non_institutional' | 'institutional' | 'monetized' {
  const flag =
    input.isInstitutionalFlag === true ||
    String(input.isInstitutionalFlag || '').toUpperCase() === 'TRUE';
  if (flag || isInstitutionalChannel(input.channelName, input.channelId)) {
    return 'institutional';
  }
  const sig = String(input.signal || 'unsponsored');
  if (sig === 'sponsored_video' || sig === 'ad_read' || sig === 'affiliate') {
    return 'monetized';
  }
  return 'clean_non_institutional';
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const channelKey = (m: { channelId?: string; channelName?: string }) =>
  String(m.channelId || m.channelName || '')
    .trim()
    .toLowerCase();

const sum = (arr: number[]) => arr.reduce((a, b) => a + b, 0);

/** Escape pipes so a channel name cannot break a Markdown table column. */
export function escapeMarkdownCell(value: string): string {
  return String(value ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Pseudo-brands that are not brands at all. They describe the *shape* of a
 * signal, not a sponsor, so they must never enter the §3 brand table or the
 * affiliate verification gate.
 */
export const PLACEHOLDER_BRANDS = new Set([
  'Unattributed Commercial Signal',
  'Sponsor / Affiliate Detected',
  'Creator Donation / Tip Link',
  'Self-Promotion (Excluded)',
  'None (Clean Video)',
  'None (No Commercial Links Detected)',
  'None (No Ads)',
]);

export const EVERGREEN_AGE_DAYS = 180;

export function ageInDays(publishedAt?: string | null, daysSince?: number | null): number | null {
  if (typeof daysSince === 'number' && daysSince >= 0) return Math.round(daysSince);
  if (!publishedAt) return null;
  const t = Date.parse(publishedAt);
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.floor((Date.now() - t) / 86400000));
}

// ---------------------------------------------------------------------------
// Builder — runs ONCE per report.
// ---------------------------------------------------------------------------
export interface BuildCanonicalInput {
  mentions: CanonicalMention[];
  leads?: any[];
  query?: string;
  reportTitle?: string;
  capturedAtUtc: string;
  searchConfig?: any;
  reportVersion?: ReportVersion;
  /** Reuse a pinned list on re-run; only re-capture when explicitly asked. */
  pinnedVideoIds?: string[];
  recapture?: boolean;
}

export function buildCanonicalReport(input: BuildCanonicalInput): CanonicalReport {
  const {
    mentions,
    leads = [],
    query = '',
    reportTitle = '',
    capturedAtUtc,
    searchConfig = null,
    reportVersion = 'v1',
    pinnedVideoIds,
    recapture = false,
  } = input;

  // --- Pin the video-ID list ------------------------------------------------
  // A re-run reuses the pinned list unless explicitly asked to re-capture, so
  // "full market" always means the same 50 videos rather than a fresh
  // relevance search that quietly returns a different sample.
  const incomingIds = mentions.map((m) => m.videoId).filter(Boolean);
  const pinned =
    !recapture && Array.isArray(pinnedVideoIds) && pinnedVideoIds.length > 0
      ? pinnedVideoIds
      : incomingIds;

  const pinnedSet = new Set(pinned);
  const scoped = recapture || !pinnedVideoIds?.length
    ? mentions
    : mentions.filter((m) => pinnedSet.has(m.videoId));

  // A pinned list cannot silently change between runs. If the incoming IDs
  // differ from the stored pin, that is a re-capture and must be recorded.
  // A first capture has no prior pin to change: every ID is "new" only because
  // nothing was pinned before. Treating that as a silent change made the very
  // first report fail its own consistency check and refuse to publish.
  const hasPriorPin = Array.isArray(pinnedVideoIds) && pinnedVideoIds.length > 0;
  const incomingSet = new Set(incomingIds);
  const pinDropped = hasPriorPin ? pinnedVideoIds!.filter((id) => !incomingSet.has(id)) : [];
  const pinAdded = hasPriorPin
    ? incomingIds.filter((id) => !new Set(pinnedVideoIds!).has(id))
    : [];
  const pinChanged = hasPriorPin && (pinDropped.length > 0 || pinAdded.length > 0);

  // --- Velocity reconciliation (must actually execute) ----------------------
  const velocityCorrections: string[] = [];
  const reconciled = scoped.map((m) => {
    const days = Number(m.daysSincePublished || 0);
    const views = Number(m.viewCount || 0);
    if (!(days > 0) || !(views > 0)) return m;
    const expected = Math.max(1, Math.round(views / days));
    const stored = Number((m as any).dailyViews || 0);
    if (stored > 0) {
      const drift = Math.abs(stored - expected) / expected;
      if (drift <= 0.02) return m;
      velocityCorrections.push(
        `Replaced stored Avg Daily Views for ${m.channelName} (${m.videoId}): ${stored.toLocaleString()} → ${expected.toLocaleString()}/day (${views.toLocaleString()} views ÷ ${days} days, drift ${(drift * 100).toFixed(1)}%).`
      );
    }
    return { ...m, dailyViews: expected } as CanonicalMention;
  });

  // --- SIGNAL RE-DERIVATION FROM THE REGISTRY ------------------------------
  // THE fix for the meta-pattern. An `affiliate` signal is only real if the
  // brand behind it has a documented affiliate program. Before this step, §2
  // counted a link as an affiliate signal while §3 called the same brand
  // unverified — and the headline "N within monetized channels" was produced
  // entirely by that disagreement. Now the classifier reads the registry, so
  // §2 and §3 cannot disagree: they are the same decision.
  const registryDemotions: string[] = [];
  const demotedBrands: {
    brand: string;
    channelName: string;
    videoId: string;
    views: number | null;
    reason: string;
  }[] = [];
  const sponsoredUnattributed: { channelName: string; videoId: string; views: number | null }[] = [];
  // A demoted affiliate link is NOT an affiliate signal, but its brand must
  // still be disclosed in §3 as "unverified". Dropping the brand entirely hid
  // it from the verification table, which is the opposite of what that table is
  // for: the reader could no longer see WHY the link was not counted.
  const demotedBrandSignals = new Map<string, { count: number; views: number }>();

  const classified = reconciled.map((m) => {
    const brand = String(m.brand || '').trim();

    // --- A sponsored_video row is a sponsorship, whatever its brand says. ---
    // This MUST run before the exclusion rule below. `Unattributed Commercial
    // Signal` is in EXCLUSION_LIST (it is a parsing artifact when it appears as
    // a *brand*), so a sponsored video whose sponsor could not be named was
    // being reclassified to `unsponsored` — a detected paid placement reported
    // as clean inventory, which is the single most damaging error this report
    // can make. The signal, not the brand string, decides that it is paid.
    if (m.signal === 'sponsored_video') {
      const unattributed =
        !brand ||
        brand.startsWith('None') ||
        brand === 'Unattributed Commercial Signal' ||
        brand === 'Sponsor / Affiliate Detected';
      if (unattributed) {
        sponsoredUnattributed.push({
          channelName: m.channelName,
          videoId: m.videoId,
          views: m.viewCount,
        });
      }
      return m;
    }

    // --- Exclusion Rule: reclassify excluded brand signals to unsponsored ---
    // If the brand is in the exclusion list (self-promotion, parsing artifacts),
    // reclassify its signal to 'unsponsored' before computing commercial totals.
    if (isExcludedBrandSignal(brand)) {
      return { ...m, signal: 'unsponsored' as SignalKey, brand: undefined };
    }

    // A row the upstream sanitizer already demoted to unverified_commercial:
    // commercial evidence was found, but no documented program backs it. Record
    // it so §3 discloses it instead of the reader seeing a silent zero.
    if (m.signal === 'unverified_commercial') {
      const b = String(m.brand || '').trim();
      const named = b && !b.startsWith('None') && !PLACEHOLDER_BRANDS.has(b);
      demotedBrands.push({
        brand: named ? b : 'Unattributed',
        channelName: m.channelName,
        videoId: m.videoId,
        views: m.viewCount,
        reason: named
          ? isKnownNoProgramBrand(b)
            ? 'registry records no documented affiliate program'
            : 'brand not in registry — no documented affiliate program'
          : 'affiliate evidence rejected — no attributable brand with a documented program',
      });
      return m;
    }

    // An affiliate signal whose brand has no documented program is not a
    // commercial signal at all. Demote it and log the demotion.
    if (m.signal === 'affiliate') {
      if (!brand || brand.startsWith('None')) {
        registryDemotions.push(
          `Demoted ${m.channelName} (${m.videoId}) affiliate → unsponsored: no brand attributed.`
        );
        return { ...m, signal: 'unsponsored' as SignalKey, brand: undefined };
      }
      if (!isAffiliateBrand(brand)) {
        const why = isKnownNoProgramBrand(brand)
          ? 'registry records no documented affiliate program'
          : 'brand not in registry — no documented affiliate program';
        registryDemotions.push(
          `Demoted ${m.channelName} (${m.videoId}) affiliate → unsponsored: "${brand}" — ${why}.`
        );
        const prev = demotedBrandSignals.get(brand) || { count: 0, views: 0 };
        demotedBrandSignals.set(brand, {
          count: prev.count + 1,
          views: prev.views + Number(m.viewCount || 0),
        });
        // NOT clean: the link is commercial-looking but its brand has no
        // documented program. It gets its own bucket so §2 totals still
        // reconcile, and it is never counted as an affiliate signal.
        return { ...m, signal: 'unverified_commercial' as SignalKey, brand };
      }
    }
    return m;
  });

  // --- Buckets (mutually exclusive) ----------------------------------------
  const bucketKeys: SignalKey[] = [
    'sponsored_video',
    'ad_read',
    'affiliate',
    'donation',
    'unverified_commercial',
    'unsponsored',
  ];
  const buckets: CanonicalBucket[] = bucketKeys.map((key) => {
    const rows = classified.filter((m) => m.signal === key);
    return {
      key,
      videos: rows.length,
      views: sum(rows.map((m) => Number(m.viewCount || 0))),
      channels: new Set(rows.map(channelKey)).size,
    };
  });
  const bucketOf = (k: SignalKey) => buckets.find((b) => b.key === k)!;

  const totalVideos = classified.length;
  const totalViews = sum(classified.map((m) => Number(m.viewCount || 0)));
  const distinctChannels = new Set(classified.map(channelKey)).size;

  // --- Clean split, derived from the SAME buckets --------------------------
  const monetizedChannelKeys = new Set<string>();
  for (const m of classified) {
    if (m.signal === 'sponsored_video' || m.signal === 'ad_read' || m.signal === 'affiliate') {
      monetizedChannelKeys.add(channelKey(m));
    }
  }
  const cleanRows = classified.filter((m) => m.signal === 'unsponsored');
  const cleanMonetized = cleanRows.filter((m) => monetizedChannelKeys.has(channelKey(m)));
  const cleanUntapped = cleanRows.filter((m) => !monetizedChannelKeys.has(channelKey(m)));

  const side = (rows: CanonicalMention[]): CanonicalCleanSplitSide => ({
    videos: rows.length,
    views: sum(rows.map((m) => Number(m.viewCount || 0))),
    channels: new Set(rows.map(channelKey)).size,
    channelNames: Array.from(new Set(rows.map((m) => m.channelName))),
  });

  const cleanSplit = { monetized: side(cleanMonetized), untapped: side(cleanUntapped) };

  // --- Concentration, with the formula printed inline ----------------------
  const channelTotals = new Map<string, { name: string; views: number }>();
  for (const m of classified) {
    const k = channelKey(m);
    const cur = channelTotals.get(k) || { name: m.channelName, views: 0 };
    cur.views += Number(m.viewCount || 0);
    channelTotals.set(k, cur);
  }
  const topChannel = Array.from(channelTotals.values()).sort((a, b) => b.views - a.views)[0] || null;
  const topChannelPct = topChannel && totalViews > 0 ? Math.round((topChannel.views / totalViews) * 100) : 0;

  const cleanChannelTotals = new Map<string, { name: string; views: number }>();
  for (const m of cleanRows) {
    const k = channelKey(m);
    const cur = cleanChannelTotals.get(k) || { name: m.channelName, views: 0 };
    cur.views += Number(m.viewCount || 0);
    cleanChannelTotals.set(k, cur);
  }
  const topClean = Array.from(cleanChannelTotals.values()).sort((a, b) => b.views - a.views)[0] || null;
  const cleanViewsTotal = sum(cleanRows.map((m) => Number(m.viewCount || 0)));
  // A clean-video concentration of "0 ÷ 0 = 0%" is a silent zero: it reads as
  // "no clean channel dominates" when the truth is "no clean video had a view
  // count at all". With no measurable clean views there is no percentage, so we
  // report n/a and say why.
  const topCleanChannelPct =
    topClean && cleanViewsTotal > 0 ? Math.round((topClean.views / cleanViewsTotal) * 100) : null;

  const concentration = {
    topChannel: topChannel?.name || null,
    topChannelPct,
    topCleanChannel: topClean?.name || null,
    topCleanChannelPct,
    formula: topChannel
      ? `${topChannel.name} = ${topChannel.views.toLocaleString()} ÷ ${totalViews.toLocaleString()} total snapshot views = ${topChannelPct}%`
      : 'n/a',
    cleanFormula:
      topClean && cleanViewsTotal > 0
        ? `${topClean.name} = ${topClean.views.toLocaleString()} ÷ ${cleanViewsTotal.toLocaleString()} clean-video views = ${topCleanChannelPct}%`
        : 'n/a — no clean video in this sample returned a view count, so no clean-video share can be computed',
  };

  // --- Consistency table ---------------------------------------------------
  // `leads` is one row per channel, so its length is the sample size. Channels
  // without `lastThree` were not scanned (the per-run scan cap), which is a
  // coverage fact, not a quality judgement — it is counted and disclosed rather
  // than silently dropped from the table.
  const withLastThree = leads.filter((l: any) => l?.lastThree);
  const consistencyTotalChannels = leads.length;
  const consistencyNotScanned = Math.max(0, consistencyTotalChannels - withLastThree.length);
  const consistencyCoveragePct =
    consistencyTotalChannels > 0
      ? Number(((withLastThree.length / consistencyTotalChannels) * 100).toFixed(1))
      : 0;
  const consistencyRows: CanonicalConsistencyRow[] = withLastThree.map((l: any) => ({
    channelName: l.channelName,
    consistency: l.lastThree.consistency,
    videosAboveThreshold: l.lastThree.videosAboveThreshold,
    returned: l.lastThree.returned,
    thresholdViews: l.lastThree.thresholdViews,
    topVideoSharePct: l.lastThree.topVideoSharePct,
    scoreAdjustment: l.lastThree.scoreAdjustment,
  }));

  // --- Brands, with verification ------------------------------------------
  const brandMap = new Map<string, { count: number; views: number; signals: Set<string> }>();
  for (const m of classified) {
    if (m.signal === 'unsponsored' || m.signal === 'donation') continue;
    const brand = String(m.brand || '').trim();
    if (!brand || brand.startsWith('None')) continue;
    // Placeholder pseudo-brands are not brands. "Unattributed Commercial Signal"
    // is a sponsored row whose sponsor could not be named — it is disclosed in
    // §2's "sponsored, brand unattributed" line, and must NOT sit in the
    // affiliate verification table, because a sponsorship does not need an
    // affiliate program.
    if (PLACEHOLDER_BRANDS.has(brand)) continue;
    const cur = brandMap.get(brand) || { count: 0, views: 0, signals: new Set<string>() };
    cur.count += 1;
    cur.views += Number(m.viewCount || 0);
    cur.signals.add(m.signal);
    brandMap.set(brand, cur);
  }
  const brandRows: CanonicalBrandRow[] = Array.from(brandMap.entries())
    .map(([brand, v]) => {
      const check = verifyBrandAffiliate(brand);
      return {
        brand,
        count: v.count,
        views: v.views,
        signals: Array.from(v.signals),
        verification: check.verification,
        evidence: check.evidence,
      };
    })
    .sort((a, b) => b.views - a.views);

  // Brands whose affiliate link was demoted are disclosed here as unverified so
  // the reader can see the decision, even though §2 counts them in their own
  // unverified_commercial bucket rather than as affiliate signals.
  for (const [brand, v] of demotedBrandSignals) {
    if (brandRows.some((r) => r.brand.toLowerCase() === brand.toLowerCase())) continue;
    const check = verifyBrandAffiliate(brand);
    brandRows.push({
      brand,
      count: v.count,
      views: v.views,
      signals: ['unverified_commercial'],
      verification: check.verification,
      evidence: check.evidence,
    });
  }
  brandRows.sort((a, b) => b.views - a.views);

  const brands = {
    verified: brandRows.filter((b) => b.verification === 'verified'),
    unverified: brandRows.filter((b) => b.verification === 'unverified'),
  };

  // --- Filter log (every filter that actually fires) -----------------------
  const filterLog: { item: string; reason: string }[] = [];
  for (const m of classified) {
    if (m.qaNote) filterLog.push({ item: `${m.channelName} (${m.videoId})`, reason: m.qaNote });
  }

  // --- Appendix, with escaped pipes and age-based evergreen label ----------
  const appendix: CanonicalAppendixRow[] = classified.map((m) => {
    const age = ageInDays(m.publishedAt, m.daysSincePublished);
    return {
      channelName: m.channelName,
      videoId: m.videoId,
      videoTitle: m.videoTitle || '',
      signal: m.signal,
      views: m.viewCount,
      published: m.publishedAt || 'n/a',
      ageDays: age,
      evergreen: age !== null && age >= EVERGREEN_AGE_DAYS,
      source: 'YouTube Data API v3 · videos.list',
    };
  });

  // --- Outreach leads, from the SAME buckets ------------------------------
  const outreachLeads: CanonicalOutreachLead[] = cleanRows.map((m) => {
    const classification = classifyLead({
      channelName: m.channelName,
      channelId: m.channelId,
      signal: m.signal,
    });
    return {
      channelName: m.channelName,
      channelId: m.channelId,
      videoId: m.videoId,
      videoTitle: m.videoTitle || '',
      views: Number(m.viewCount || 0),
      isInstitutional: classification === 'institutional',
      clean: classification === 'clean_non_institutional',
      classification,
    };
  });

  // --- Data gaps: channels in the sample that were not analysed ------------
  // A channel that appears in the sample but has no analysed video is disclosed
  // here rather than silently dropped from the count.
  const analysedChannelKeys = new Set(classified.map(channelKey));
  const sampleChannelKeys = new Set(mentions.map(channelKey));
  const unanalysed: { channelName: string; views: number | null; reason: string }[] = [];
  for (const m of mentions) {
    const k = channelKey(m);
    if (!analysedChannelKeys.has(k) && !unanalysed.some((u) => u.channelName === m.channelName)) {
      unanalysed.push({
        channelName: m.channelName,
        views: m.viewCount,
        reason: 'In sample but no analysed video in this snapshot (not in the pinned list).',
      });
    }
  }
  const dataGaps = {
    channelsInSample: sampleChannelKeys.size,
    channelsAnalysed: analysedChannelKeys.size,
    unanalysed,
  };

  // --- Per-channel ledger: makes the velocity rule checkable in the report --
  const ledgerMap = new Map<
    string,
    { name: string; videos: number; views: number; daily: number[]; subs: number | null }
  >();
  for (const m of classified) {
    const k = channelKey(m);
    const cur =
      ledgerMap.get(k) || { name: m.channelName, videos: 0, views: 0, daily: [], subs: null };
    cur.videos += 1;
    cur.views += Number(m.viewCount || 0);
    const d = Number((m as any).dailyViews || 0);
    if (d > 0) cur.daily.push(d);
    // A hidden subscriber count arrives as 0 from the API. Storing that 0 would
    // print "0 subscribers" — a claim the API never made. Only a positive value
    // is a measurement; anything else stays null and renders as n/a.
    const subs = Number((m as any).subscribers || 0);
    if (subs > 0) cur.subs = subs;
    ledgerMap.set(k, cur);
  }
  const channelLedger = Array.from(ledgerMap.values())
    .map((v) => ({
      channelName: v.name,
      videos: v.videos,
      views: v.views,
      subscribers: v.subs,
      avgDailyViews: v.daily.length ? Math.round(sum(v.daily) / v.daily.length) : null,
      institutional: isInstitutionalChannel(v.name),
    }))
    .sort((a, b) => b.views - a.views);

  // --- §4 spotlight: fresh vs evergreen, so the age label is actually used --
  // §4 is the CLEAN VIDEO spotlight. It must draw from cleanRows only — the
  // previous version drew from every classified video, so a sponsored placement
  // and a rejected affiliate link were both listed as "Fresh inventory". That is
  // the single most damaging error a brand could catch: being shown a paid
  // placement as untapped clean inventory.
  const spotlightRows = cleanRows
    .map((m) => ({
      channelName: m.channelName,
      videoTitle: m.videoTitle || '(untitled)',
      views: m.viewCount,
      ageDays: ageInDays(m.publishedAt, m.daysSincePublished),
    }))
    .filter((r) => r.ageDays !== null);
  const spotlight = {
    fresh: spotlightRows
      .filter((r) => (r.ageDays as number) < EVERGREEN_AGE_DAYS)
      .sort((a, b) => Number(b.views || 0) - Number(a.views || 0))
      .slice(0, 3),
    evergreen: spotlightRows
      .filter((r) => (r.ageDays as number) >= EVERGREEN_AGE_DAYS)
      .sort((a, b) => Number(b.views || 0) - Number(a.views || 0))
      .slice(0, 3),
  };

  // --- Scope ---------------------------------------------------------------
  const searchConfigLine =
    searchConfig && typeof searchConfig === 'object'
      ? `Originating search: q="${String(searchConfig.query || query || '').slice(0, 200)}", order=${String(searchConfig.order || 'relevance')}, regionCode=${searchConfig.regionCode ? String(searchConfig.regionCode).toUpperCase() : 'any'}, dateWindow=${String(searchConfig.dateWindow || 'all')}, maxResults=${searchConfig.maxResults ? Number(searchConfig.maxResults) : 'n/a'}.`
      : 'Originating search parameters were not supplied with this report, so this slice is not reproducible as-is.';

  const disclaimer = `Snapshot captured via YouTube API on ${capturedAtUtc}. Views and metadata are dynamic and will change.`;
  const isHistorical = (() => {
    const t = Date.parse(capturedAtUtc.replace(' UTC', 'Z').replace(' ', 'T'));
    return !Number.isNaN(t) && Date.now() - t > 14 * 86400000;
  })();

  // --- Card copy, from the canonical buckets ------------------------------
  const commercialCount =
    bucketOf('sponsored_video').videos + bucketOf('ad_read').videos + bucketOf('affiliate').videos;
  const cleanPct = totalVideos > 0 ? Math.round((bucketOf('unsponsored').videos / totalVideos) * 100) : 0;
  const commPct = totalVideos > 0 ? Math.round((commercialCount / totalVideos) * 100) : 0;
  const topic = (query || reportTitle || 'YouTube').replace(/\s*—.*$/, '').trim();

  // The label must match what the body actually measures. The body explicitly
  // disclaims cross-niche measurement, so the card may not claim it.
  const label =
    cleanPct >= 70
      ? `${topic.toUpperCase()} · CLEAN VIDEO AUDIT`
      : `${topic.toUpperCase()} · COMPETITOR COMMERCIAL ACTIVITY`;

  const card: CanonicalCardCopy = {
    label,
    badge: isHistorical ? 'API SNAPSHOT · HISTORICAL' : 'API SNAPSHOT',
    headline:
      cleanPct >= 70
        ? `${bucketOf('unsponsored').videos} of ${totalVideos} ${topic} videos showed zero text signals.`
        : `${commercialCount} of ${totalVideos} ${topic} videos carried a commercial signal.`,
    subhead: `${bucketOf('unsponsored').videos} clean videos (${cleanSplit.monetized.videos} on ${cleanSplit.monetized.channels} channel${cleanSplit.monetized.channels === 1 ? '' : 's'} · ${cleanSplit.untapped.videos} on ${cleanSplit.untapped.channels} channel${cleanSplit.untapped.channels === 1 ? '' : 's'})`,
    precisionNote: `sponsored_video: ${bucketOf('sponsored_video').videos} · ad_read: ${bucketOf('ad_read').videos} · affiliate: ${bucketOf('affiliate').videos} · clean: ${bucketOf('unsponsored').videos}`,
    takeaway:
      cleanPct >= 70
        ? 'Less saturated placement inventory across clean videos.'
        : 'Saturated signal density — explore adjacent verticals with less saturated inventory.',
    footerDisclaimer: disclaimer,
    cleanVideos: bucketOf('unsponsored').videos,
    cleanMonetizedVideos: cleanSplit.monetized.videos,
    cleanMonetizedChannels: cleanSplit.monetized.channels,
    cleanUntappedVideos: cleanSplit.untapped.videos,
    cleanUntappedChannels: cleanSplit.untapped.channels,
    totalVideos,
    totalChannels: distinctChannels,
    totalViews,
  };

  // --- Executive summary, from the same object ----------------------------
  const executiveSummary =
    `This report covers "${query || reportTitle || 'YouTube Search'}", ${capturedAtUtc}${isHistorical ? ' (Historical Snapshot > 14 days old)' : ''}, ${totalVideos} audited videos across ${distinctChannels} distinct channels (${totalViews.toLocaleString()} snapshot views). Not representative of entire YouTube. ` +
    `A "Monetized Channel" is any channel with ≥ 1 commercial signal (sponsored_video, ad_read, or affiliate) detected across any audited video. ` +
    `Mutually exclusive signal counts: ${bucketOf('sponsored_video').videos} sponsored_video, ${bucketOf('ad_read').videos} ad_read, ${bucketOf('affiliate').videos} affiliate` +
    (bucketOf('donation').videos > 0 ? `, ${bucketOf('donation').videos} donation/tip links (non-commercial)` : '') +
    `, and ${bucketOf('unsponsored').videos} Clean Videos (${cleanSplit.monetized.videos} within monetized channels, ${cleanSplit.untapped.videos} on unmonetized/fully untapped channels). ` +
    // The sentence must name the bucket the demotion actually landed in. It
    // used to say "demoted to clean", while the code demotes to
    // `unverified_commercial` — so the summary claimed clean inventory that §2
    // then reported as 0 clean videos added, and the reader was told a paid
    // link had become a clean one. It did not.
    (registryDemotions.length > 0
      ? `${registryDemotions.length} affiliate signal(s) were demoted to "unverified commercial" — not to clean — because their brand has no documented affiliate program, so the monetized-channel count reflects only verified programs and those videos are NOT counted as clean inventory. `
      : '') +
    `Pinned video list: ${pinned.length} IDs (report ${reportVersion}${pinChanged ? ', re-captured this run' : ', unchanged'}). ${disclaimer}`;

  const qaLog: { rule: string; change: string; reason: string }[] = [
    {
      rule: '1. Single Source of Truth',
      change: `Card, executive summary, body, consistency table, appendix and outreach list all rendered from one canonical object (report ${reportVersion}, ${pinned.length} pinned video IDs).`,
      reason: 'Prevents the card and the body from being computed at different times from different data.',
    },
    {
      rule: '2. Velocity Reconciliation',
      change:
        velocityCorrections.length > 0
          ? `${velocityCorrections.length} stored daily figure(s) replaced where they disagreed with snapshot ÷ days by more than 2%.`
          : 'No stored daily figure disagreed with snapshot ÷ days by more than 2%.',
      reason: 'A row must never show a velocity its own numbers contradict.',
    },
    {
      rule: '3. Filter Log',
      change:
        filterLog.length > 0
          ? `${filterLog.length} filter action(s) logged with item and reason.`
          : 'No filters fired in this snapshot.',
      reason: 'A QA log that claims "0 filtered" while filters fired is a false audit trail.',
    },
    {
      rule: '4. Brand Verification',
      change: `${brands.verified.length} brand(s) verified against a documented affiliate program; ${brands.unverified.length} marked unverified and excluded from affiliate counts.`,
      reason: 'A bare link is not evidence of an affiliate program (Midjourney / Runwayml false-positive class).',
    },
    {
      rule: '5. Brand Registry (single source of truth)',
      change:
        registryDemotions.length > 0
          ? `${registryDemotions.length} affiliate signal(s) demoted to "unverified commercial" (not clean) because the brand has no documented affiliate program. §2 and §3 both read the registry, so they cannot disagree.`
          : 'Every affiliate signal maps to a brand with a documented affiliate program in the registry.',
      reason: 'A link is an affiliate signal if and only if its brand has a documented program.',
    },
    {
      rule: '6. Pin Integrity',
      change: pinChanged
        ? `Pinned list changed: ${pinDropped.length} dropped, ${pinAdded.length} added. Recorded as a re-capture.`
        : `Pinned list unchanged (${pinned.length} IDs, report ${reportVersion}).`,
      reason: 'A pinned list cannot silently change between runs.',
    },
    {
      rule: '7. Data Gaps',
      change:
        unanalysed.length > 0
          ? `${dataGaps.channelsInSample} channels in sample, ${dataGaps.channelsAnalysed} analysed; ${unanalysed.length} disclosed as unanalysed.`
          : `${dataGaps.channelsAnalysed} channels analysed, none unanalysed.`,
      reason: 'A channel in the sample that is not analysed must be disclosed, not hidden.',
    },
    {
      rule: '8. Appendix Formatting',
      change: 'Pipe characters escaped in channel names; trailing whitespace stripped; evergreen/stale label applied by age (≥ 180 days).',
      reason: 'Multi-word channel names must not break Markdown columns.',
    },
  ];

  return {
    schemaVersion: 1,
    reportVersion,
    pinnedVideoIds: pinned,
    capturedAtUtc,
    scope: { query, title: reportTitle, searchConfigLine, disclaimer, isHistorical },
    totals: { videos: totalVideos, views: totalViews, channels: distinctChannels, distinctChannels },
    coverage: (() => {
      // A video counts as scanned unless it is explicitly flagged as having no
      // retrievable text. `undefined` means "not flagged" (older stored
      // reports), which we treat as scanned rather than inventing a gap.
      const textUnavailable = mentions.filter((m) => m.textRetrieved === false).length;
      const textScanned = Math.max(0, totalVideos - textUnavailable);
      const textCoveragePct = totalVideos > 0 ? Number(((textScanned / totalVideos) * 100).toFixed(1)) : 0;
      return { textScanned, textUnavailable, textCoveragePct };
    })(),
    commentSignals: (() => {
      const withComments = mentions.filter((m) => m.commentIntent && m.commentIntent.commentsScanned > 0);
      const usable = withComments.filter((m) => !m.commentIntent!.insufficientData);
      const intentVideos = usable.filter((m) => m.commentIntent!.intentCount > 0);
      const commentsScanned = withComments.reduce((a, m) => a + m.commentIntent!.commentsScanned, 0);
      const intentComments = withComments.reduce((a, m) => a + m.commentIntent!.intentCount, 0);
      const byLevel = (lvl: string) => usable.filter((m) => m.commentIntent!.demandLevel === lvl).length;

      const sentimentScored = withComments.filter(
        (m) => m.commentSentiment && m.commentSentiment.positiveSharePct !== null
      );
      const meanPositiveSharePct =
        sentimentScored.length > 0
          ? Number(
              (
                sentimentScored.reduce((a, m) => a + (m.commentSentiment!.positiveSharePct || 0), 0) /
                sentimentScored.length
              ).toFixed(1)
            )
          : null;

      const examples = intentVideos
        .flatMap((m) => (m.commentIntent!.intentExamples || []).map((text) => ({ channel: m.channelName, text })))
        .slice(0, 5);

      return {
        videosWithComments: withComments.length,
        videosInferable: usable.length,
        commentsScanned,
        intentComments,
        intentVideos: intentVideos.length,
        byLevel: {
          high: byLevel('high'),
          medium: byLevel('medium'),
          low: byLevel('low'),
          none: byLevel('none'),
          unknown: withComments.length - usable.length,
        },
        meanPositiveSharePct,
        sentimentVideos: sentimentScored.length,
        examples,
      };
    })(),
    buckets,
    cleanSplit,
    concentration,
    consistency: {
      rows: consistencyRows,
      analysed: withLastThree.length,
      notScanned: consistencyNotScanned,
      totalChannels: consistencyTotalChannels,
      coveragePct: consistencyCoveragePct,
      consistent: consistencyRows.filter((r) => r.consistency === 'consistent').length,
      singleVideoDependent: consistencyRows.filter((r) => r.consistency === 'single_video_dependent').length,
      insufficient: consistencyRows.filter((r) => r.consistency === 'insufficient_data').length,
    },
    brands,
    demotedBrands,
    velocityCorrections,
    filterLog,
    dataGaps,
    channelLedger,
    spotlight,
    sponsoredUnattributed,
    pinAudit: {
      version: reportVersion,
      ids: pinned,
      changed: pinChanged,
      dropped: pinDropped,
      added: pinAdded,
      recaptured: Boolean(recapture),
    },
    qaLog,
    appendix,
    outreachLeads,
    card,
    executiveSummary,
  };
}

// ---------------------------------------------------------------------------
// Consistency assertion pass — runs BEFORE a report is emitted.
// ---------------------------------------------------------------------------
export class ReportConsistencyError extends Error {
  constructor(public failures: string[]) {
    super(`Report consistency check failed:\n- ${failures.join('\n- ')}`);
    this.name = 'ReportConsistencyError';
  }
}

export function assertCanonicalConsistency(c: CanonicalReport): void {
  const failures: string[] = [];

  const bucketVideos = sum(c.buckets.map((b) => b.videos));
  const bucketViews = sum(c.buckets.map((b) => b.views));

  if (bucketVideos !== c.totals.videos) {
    failures.push(`Bucket video sum ${bucketVideos} ≠ stated total ${c.totals.videos}.`);
  }
  if (bucketViews !== c.totals.views) {
    failures.push(`Bucket view sum ${bucketViews} ≠ stated total ${c.totals.views}.`);
  }

  const cleanBucket = c.buckets.find((b) => b.key === 'unsponsored');
  const cleanVideos = cleanBucket?.videos ?? 0;
  const splitVideos = c.cleanSplit.monetized.videos + c.cleanSplit.untapped.videos;
  if (splitVideos !== cleanVideos) {
    failures.push(
      `Clean split ${c.cleanSplit.monetized.videos} + ${c.cleanSplit.untapped.videos} = ${splitVideos} ≠ clean bucket ${cleanVideos}.`
    );
  }

  const splitViews = c.cleanSplit.monetized.views + c.cleanSplit.untapped.views;
  if (splitViews !== (cleanBucket?.views ?? 0)) {
    failures.push(`Clean split views ${splitViews} ≠ clean bucket views ${cleanBucket?.views ?? 0}.`);
  }

  // Channel counts must equal the real distinct count of the names behind them.
  if (c.cleanSplit.monetized.channels !== c.cleanSplit.monetized.channelNames.length) {
    failures.push(
      `Monetized clean channel count ${c.cleanSplit.monetized.channels} ≠ distinct names ${c.cleanSplit.monetized.channelNames.length}.`
    );
  }
  if (c.cleanSplit.untapped.channels !== c.cleanSplit.untapped.channelNames.length) {
    failures.push(
      `Untapped clean channel count ${c.cleanSplit.untapped.channels} ≠ distinct names ${c.cleanSplit.untapped.channelNames.length}.`
    );
  }

  // Card must agree with the body, figure for figure.
  const cardChecks: [string, number, number][] = [
    ['card.cleanVideos', c.card.cleanVideos, cleanVideos],
    ['card.cleanMonetizedVideos', c.card.cleanMonetizedVideos, c.cleanSplit.monetized.videos],
    ['card.cleanMonetizedChannels', c.card.cleanMonetizedChannels, c.cleanSplit.monetized.channels],
    ['card.cleanUntappedVideos', c.card.cleanUntappedVideos, c.cleanSplit.untapped.videos],
    ['card.cleanUntappedChannels', c.card.cleanUntappedChannels, c.cleanSplit.untapped.channels],
    ['card.totalVideos', c.card.totalVideos, c.totals.videos],
    ['card.totalChannels', c.card.totalChannels, c.totals.distinctChannels],
    ['card.totalViews', c.card.totalViews, c.totals.views],
  ];
  for (const [name, cardVal, bodyVal] of cardChecks) {
    if (cardVal !== bodyVal) failures.push(`${name} = ${cardVal} ≠ body ${bodyVal}.`);
  }

  // The card label may not claim a measurement the body disclaims.
  if (/cross-niche/i.test(c.card.label)) {
    failures.push(`Card label "${c.card.label}" claims cross-niche measurement, which the body disclaims.`);
  }

  // Outreach must agree with the report's own clean classification.
  const outreachClean = c.outreachLeads.filter((l) => l.clean).length;
  if (outreachClean !== cleanVideos) {
    failures.push(`Outreach clean leads ${outreachClean} ≠ report clean videos ${cleanVideos}.`);
  }

  // Pinned list must be non-empty and match the appendix.
  if (c.pinnedVideoIds.length === 0) {
    failures.push('Pinned video ID list is empty — the report is not reproducible.');
  }
  if (c.appendix.length !== c.totals.videos) {
    failures.push(`Appendix rows ${c.appendix.length} ≠ total videos ${c.totals.videos}.`);
  }

  // --- §2 ↔ §3: a brand may not be counted as an affiliate signal while the
  // brand table calls it unverified. This is the exact contradiction that
  // produced four runs of a wrong headline.
  const unverifiedNames = new Set(c.brands.unverified.map((b) => brandKey(b.brand)));
  for (const b of c.brands.verified) {
    if (unverifiedNames.has(brandKey(b.brand))) {
      failures.push(
        `Brand "${b.brand}" appears in BOTH verified and unverified brand tables — §2 and §3 disagree.`
      );
    }
  }
  // Every brand carrying an affiliate signal must be verified.
  for (const b of c.brands.unverified) {
    if (b.signals.includes('affiliate')) {
      failures.push(
        `Brand "${b.brand}" carries an affiliate signal in §2 but is unverified in §3 — the classifier is not reading the registry.`
      );
    }
  }

  // --- A sponsored row must never sit in the affiliate gate.
  const sponsoredIds = new Set(c.sponsoredUnattributed.map((r) => r.videoId));
  for (const b of [...c.brands.verified, ...c.brands.unverified]) {
    if (b.signals.includes('sponsored_video') && b.signals.includes('affiliate')) {
      failures.push(
        `Brand "${b.brand}" mixes sponsored_video and affiliate signals — a sponsorship does not need an affiliate program.`
      );
    }
  }
  if (sponsoredIds.size > 0) {
    const affiliateBrandNames = new Set(
      [...c.brands.verified, ...c.brands.unverified].map((b) => brandKey(b.brand))
    );
    for (const r of c.sponsoredUnattributed) {
      if (affiliateBrandNames.has(brandKey(r.channelName))) {
        failures.push(
          `Sponsored-unattributed row ${r.videoId} (${r.channelName}) also appears in the affiliate brand table.`
        );
      }
    }
  }

  // --- Pin integrity: the pinned list must match the appendix exactly, and a
  // changed pin must be recorded as a re-capture.
  const appendixIds = new Set(c.appendix.map((r) => r.videoId));
  const pinnedIds = new Set(c.pinnedVideoIds);
  if (appendixIds.size !== pinnedIds.size) {
    failures.push(
      `Appendix has ${appendixIds.size} distinct video IDs but the pin holds ${pinnedIds.size}.`
    );
  }
  for (const id of c.pinnedVideoIds) {
    if (!appendixIds.has(id)) {
      failures.push(`Pinned video ${id} is missing from the appendix — the pin was not honoured.`);
    }
  }
  if (c.pinAudit.changed && !c.pinAudit.recaptured) {
    failures.push(
      `Pinned list changed (${c.pinAudit.dropped.length} dropped, ${c.pinAudit.added.length} added) without a re-capture flag — a pin cannot change silently.`
    );
  }
  if (c.pinAudit.ids.length !== c.pinnedVideoIds.length) {
    failures.push('pinAudit.ids disagrees with pinnedVideoIds.');
  }

  // --- Consistency coverage must reconcile: analysed + notScanned = total.
  if (c.consistency.analysed + c.consistency.notScanned !== c.consistency.totalChannels) {
    failures.push(
      `Consistency coverage does not reconcile: ${c.consistency.analysed} analysed + ${c.consistency.notScanned} not scanned ≠ ${c.consistency.totalChannels} total channels.`
    );
  }
  if (c.consistency.rows.length !== c.consistency.analysed) {
    failures.push(
      `Consistency table has ${c.consistency.rows.length} row(s) but ${c.consistency.analysed} channel(s) are reported as analysed.`
    );
  }

  // --- Data gaps must reconcile: analysed + unanalysed = in sample.
  if (c.dataGaps.channelsAnalysed + c.dataGaps.unanalysed.length !== c.dataGaps.channelsInSample) {
    failures.push(
      `Data gaps do not reconcile: ${c.dataGaps.channelsAnalysed} analysed + ${c.dataGaps.unanalysed.length} unanalysed ≠ ${c.dataGaps.channelsInSample} in sample.`
    );
  }

  // --- A demoted brand must be disclosed, never silently erased. Every demoted
  // row must carry a brand and a reason, and no demoted brand may also appear in
  // the verified table.
  for (const d of c.demotedBrands) {
    if (!d.brand || !d.reason) {
      failures.push(`Demoted brand row is missing a brand or reason: ${JSON.stringify(d)}.`);
    }
  }

  // --- The summary must not claim a demotion that §2 does not show. A demoted
  // affiliate link lands in `unverified_commercial`; if the summary says N were
  // demoted, that bucket must hold at least N videos. This is the check that
  // would have caught "1 affiliate signal(s) were demoted to clean" printed
  // beside a §2 that reported 0 affiliate and 0 unverified.
  const demotionClaim = c.executiveSummary.match(/(\d+) affiliate signal\(s\) were demoted/);
  if (demotionClaim) {
    const claimed = Number(demotionClaim[1]);
    const unverified = c.buckets.find((b) => b.key === 'unverified_commercial');
    const actual = unverified ? unverified.videos : 0;
    if (claimed > actual) {
      failures.push(
        `Executive summary claims ${claimed} affiliate signal(s) were demoted, but §2 reports only ${actual} unverified_commercial video(s) — the summary and the body disagree.`
      );
    }
  }
  // A demotion must never be described as producing clean inventory.
  if (/demoted to clean/i.test(c.executiveSummary)) {
    failures.push(
      'Executive summary says an affiliate signal was "demoted to clean" — a demoted link is unverified_commercial, never clean inventory.'
    );
  }

  // --- A paid placement must never be counted as clean inventory. Every
  // sponsored_video row must appear in the sponsored bucket, and the clean
  // bucket must not contain a video that the appendix classifies as paid. This
  // catches any path that reclassified a sponsorship to `unsponsored` (the
  // exclusion-list ordering bug did exactly that for unattributed sponsors).
  const sponsoredAppendixIds = new Set(
    c.appendix.filter((r) => r.signal === 'sponsored_video').map((r) => r.videoId)
  );
  const cleanIds = new Set(
    c.appendix.filter((r) => r.signal === 'unsponsored').map((r) => r.videoId)
  );
  for (const id of sponsoredAppendixIds) {
    if (cleanIds.has(id)) {
      failures.push(
        `Video ${id} is classified both sponsored_video and unsponsored — a paid placement cannot be clean inventory.`
      );
    }
  }
  const sponsoredBucket = c.buckets.find((b) => b.key === 'sponsored_video');
  if (sponsoredAppendixIds.size > 0 && (!sponsoredBucket || sponsoredBucket.videos < sponsoredAppendixIds.size)) {
    failures.push(
      `Appendix lists ${sponsoredAppendixIds.size} sponsored video(s) but §2 reports ${sponsoredBucket ? sponsoredBucket.videos : 0} — a sponsorship was dropped from the totals.`
    );
  }
  const verifiedKeys = new Set(c.brands.verified.map((b) => brandKey(b.brand)));
  for (const d of c.demotedBrands) {
    if (verifiedKeys.has(brandKey(d.brand))) {
      failures.push(
        `Brand "${d.brand}" is demoted to clean but also appears in the verified table — §2 and §3 disagree.`
      );
    }
  }

  // --- §4 must never show a non-clean video as clean inventory.
  // Derived from the appendix + the clean bucket, so it holds even when the
  // builder's local `cleanRows` is out of scope here.
  const cleanVideoIds = new Set(
    c.appendix.filter((r) => r.signal === 'unsponsored').map((r) => r.videoId)
  );
  const cleanTitles = new Set(
    c.appendix
      .filter((r) => r.signal === 'unsponsored')
      .map((r) => `${r.channelName}|${r.videoTitle || '(untitled)'}`)
  );
  for (const r of [...c.spotlight.fresh, ...c.spotlight.evergreen]) {
    if (!cleanTitles.has(`${r.channelName}|${r.videoTitle}`)) {
      failures.push(
        `§4 spotlight lists "${r.videoTitle}" (${r.channelName}) which is not a clean video — a paid placement must never appear as clean inventory.`
      );
    }
  }

  if (failures.length > 0) throw new ReportConsistencyError(failures);
}

// ---------------------------------------------------------------------------
// Renderers — every one reads the canonical object, none recomputes.
// ---------------------------------------------------------------------------
export function renderReportMarkdown(c: CanonicalReport): string {
  const b = (k: SignalKey) => c.buckets.find((x) => x.key === k)!;
  const fmt = (n: number | null | undefined) =>
    n === null || n === undefined || Number.isNaN(n) ? 'n/a' : n.toLocaleString();

  const consistencyTable = c.consistency.rows
    .map(
      (r) =>
        `| ${escapeMarkdownCell(r.channelName)} | ${r.consistency} | ${r.videosAboveThreshold}/${r.returned} | ${fmt(r.thresholdViews)} | ${r.topVideoSharePct ?? 'n/a'}% | ${r.scoreAdjustment > 0 ? '+' : ''}${r.scoreAdjustment} |`
    )
    .join('\n');

  const appendixRows = c.appendix
    .map(
      (r) =>
        `| ${escapeMarkdownCell(r.channelName)} | ${r.videoId} | ${escapeMarkdownCell(r.videoTitle || '')} | ${r.signal} | ${fmt(r.views)} | ${r.published} | ${r.evergreen ? 'Evergreen/Stale (≥180d)' : 'Fresh'} | ${r.source} |`
    )
    .join('\n');

  const brandLines = c.brands.verified
    .map((x) => `- **${x.brand}**: ${x.count} signal(s) · ${x.views.toLocaleString()} views · ${x.signals.join(', ')} · *${x.evidence}*`)
    .join('\n');

  const unverifiedLines = c.brands.unverified
    .map((x) => `- **${x.brand}**: ${x.count} signal(s) · ${x.views.toLocaleString()} views · **[Unverified — no documented affiliate program]**`)
    .join('\n');

  // A link that was found and REJECTED must stay visible. Printing "0 affiliate
  // signals" while silently dropping a detected link is a silent zero by another
  // name, and it is exactly what a brand's auditor would catch.
  const demotedLines = c.demotedBrands
    .map(
      (x) =>
        `- **${x.brand}** — ${escapeMarkdownCell(x.channelName)} (${x.videoId}) · ${fmt(x.views)} views · *${x.reason}*`
    )
    .join('\n');

  // --- §7 Data Gaps: the missing values, listed rather than zeroed ----------
  // A row whose view count is null is a MEASUREMENT GAP. It must appear here by
  // name, so a reader can see exactly which figures are absent and why, instead
  // of reading a 0 that was never returned by the API.
  const missingRows = c.appendix.filter((r) => r.views === null);
  const missingValueRows = missingRows
    .map((r) => `| ${escapeMarkdownCell(r.channelName)} | ${r.videoId} | n/a |`)
    .join('\n');

  const gapNotes: string[] = [];
  if (missingRows.length > 0) {
    gapNotes.push(
      `- ${missingRows.length} video(s) had no view count returned by the API (hidden or unavailable statistics); their Snapshot Views are shown as n/a, not 0.`
    );
  }
  const hiddenSubs = c.channelLedger.filter((r) => r.subscribers === null);
  if (hiddenSubs.length > 0) {
    gapNotes.push(
      `- ${hiddenSubs.length} channel(s) returned no subscriber count (hidden by the creator); Subscribers is shown as n/a, not 0.`
    );
  }
  if (c.consistency.insufficient > 0) {
    gapNotes.push(
      `- ${c.consistency.insufficient} channel(s) had fewer than three usable uploads; their last-three consistency is marked insufficient and they are not penalised.`
    );
  }
  const gapNotesText = gapNotes.join('\n');

  // Every figure block names its endpoint and capture time, so a reader can
  // trace it back without trusting the report's word for it.
  const src = `[source: YouTube Data API v3 · videos.list @ ${c.capturedAtUtc}]`;

  return `# ${c.scope.title || `Intel Engine Audit: ${c.scope.query || 'YouTube Intelligence'}`}

*${c.scope.disclaimer}*

## 1. Executive Summary
${c.executiveSummary}

- **Scope Boundary**: ${c.scope.searchConfigLine}
- **Channels Audited**: ${c.totals.distinctChannels} · **Videos Analyzed**: ${c.totals.videos} · **Snapshot Views**: ${fmt(c.totals.views)} [source: YouTube Data API v3 · videos.list @ ${c.capturedAtUtc}]
- **Concentration**: ${c.concentration.topChannel ? `${c.concentration.topChannel} alone = ${c.concentration.topChannelPct}% of snapshot views` : 'n/a'}. Formula: ${c.concentration.formula}. Clean-video concentration: ${c.concentration.cleanFormula}. Count videos, not independent placements.

## 2. Signal Breakdown (Mutually Exclusive)
- **Paid Placement (\`sponsored_video\`)**: ${b('sponsored_video').videos} videos · ${b('sponsored_video').views.toLocaleString()} Snapshot Views
- **Ad Read Mention (\`ad_read\`)**: ${b('ad_read').videos} videos · ${b('ad_read').views.toLocaleString()} Snapshot Views
- **Affiliate URL (\`affiliate\`)**: ${b('affiliate').videos} videos · ${b('affiliate').views.toLocaleString()} Snapshot Views${b('donation').videos > 0 ? `\n- **Creator Support (\`donation\` — Non-Commercial)**: ${b('donation').videos} videos · ${b('donation').views.toLocaleString()} Snapshot Views` : ''}
${c.sponsoredUnattributed.length > 0 ? `- **Sponsored, brand unattributed**: ${c.sponsoredUnattributed.length} video(s) · ${c.sponsoredUnattributed.reduce((a, r) => a + Number(r.views || 0), 0).toLocaleString()} Snapshot Views — a sponsorship does not need an affiliate program, so these are NOT in the affiliate gate.\n` : ''}${b('unverified_commercial').videos > 0 ? `- **Unverified Commercial (\`unverified_commercial\`)**: ${b('unverified_commercial').videos} videos · ${b('unverified_commercial').views.toLocaleString()} Snapshot Views — a commercial-looking link whose brand has no documented affiliate program. Counted separately, never as an affiliate signal, and never as clean.\n` : ''}- **Clean Video (\`unsponsored\`)**: ${b('unsponsored').videos} videos · ${b('unsponsored').views.toLocaleString()} Snapshot Views — split into **${c.cleanSplit.monetized.videos} videos on ${c.cleanSplit.monetized.channels} monetized channel(s)** (${c.cleanSplit.monetized.views.toLocaleString()} views) and **${c.cleanSplit.untapped.videos} videos on ${c.cleanSplit.untapped.channels} untapped channel(s)** (${c.cleanSplit.untapped.views.toLocaleString()} views). *(Detection scope: link-bearing sponsorship via description, top comments and channel description \u2014 see \u00a79 Methodology for the residual gaps.)*

## 3. Top Brands (Sanitized & Verified)
*Only brands with a documented affiliate/sponsorship program are counted as affiliate brands.*
${(() => {
  // Registry coverage is stated so a reader can judge the ceiling on this
  // section rather than assume it is exhaustive. A brand that is absent from
  // the registry is UNLISTED (we have not researched it), which is a different
  // and weaker claim than KNOWN NONE (we checked and there is no program).
  const rc = registryCoverageStats();
  return `*Registry coverage: ${rc.total} brands audited (${rc.documented} with a documented program, ${rc.knownNone} confirmed to have none). A brand outside this set is reported as unlisted — no claim is made either way.*`;
})()}
${brandLines || '- No verified external brand names extracted in this sample.'}${unverifiedLines ? `\n\n*Held as unverified (never counted as affiliate):*\n${unverifiedLines}` : ''}

## 4. Clean Video Spotlight
*Detection scope: a sponsorship is link-bearing by nature, so description, top comments and channel description are the appropriate detection surface rather than a sample of it. Brand-owned SaaS vendor channels excluded. Residual gaps are listed in \u00a79.*
*Concentration & age: ${c.cleanSplit.untapped.videos} clean videos on ${c.cleanSplit.untapped.channels} untapped channel(s). ${c.concentration.cleanFormula}. Videos published 180+ days ago are labelled evergreen/stale — they are not fresh inventory.*

**Fresh inventory (< 180 days):**
${c.spotlight.fresh.length ? c.spotlight.fresh.map((r) => `- ${escapeMarkdownCell(r.channelName)} — ${escapeMarkdownCell(r.videoTitle)} · ${fmt(r.views)} views · ${r.ageDays}d old`).join('\n') : '- None in this snapshot.'}

**Evergreen / stale (≥ 180 days):**
${c.spotlight.evergreen.length ? c.spotlight.evergreen.map((r) => `- ${escapeMarkdownCell(r.channelName)} — ${escapeMarkdownCell(r.videoTitle)} · ${fmt(r.views)} views · ${r.ageDays}d old`).join('\n') : '- None in this snapshot.'}

## 5. Comment Signals (Inferred — Not Measured)
*This section is a keyword classifier over the top comments retrieved per video. It is **inference**, not measurement: it counts matched phrases and lexicon hits, and it produces no probability. Treat it as a lead-generation hint, never as a fact about demand.*

${(() => {
  const cs = c.commentSignals;
  if (cs.videosWithComments === 0) {
    return '- No comments were retrievable in this snapshot, so no intent or sentiment is reported. This is a data gap, not a finding of zero demand.';
  }
  const lines: string[] = [];
  lines.push(
    `- **Coverage:** ${cs.videosWithComments} of ${c.totals.videos} videos had comments to analyse (${cs.commentsScanned} comments total). ${cs.videosInferable} had enough comments (≥3) to infer from; the rest are reported as insufficient rather than scored.`
  );
  lines.push(
    `- **Purchase intent:** ${cs.intentComments} of ${cs.commentsScanned} comments matched a purchase-intent pattern, across ${cs.intentVideos} video(s).`
  );
  lines.push(
    `- **Demand level (inferred):** high ${cs.byLevel.high} · medium ${cs.byLevel.medium} · low ${cs.byLevel.low} · none ${cs.byLevel.none} · unknown ${cs.byLevel.unknown}.`
  );
  if (cs.meanPositiveSharePct !== null) {
    lines.push(
      `- **Sentiment (inferred):** mean positive share ${cs.meanPositiveSharePct}% across ${cs.sentimentVideos} video(s) with opinionated comments. Neutral comments are excluded from the denominator.`
    );
  }
  if (cs.examples.length > 0) {
    lines.push(`\n*Verbatim examples (unverified, quoted as retrieved):*`);
    for (const { channel, text } of cs.examples) lines.push(`- "${text}" — ${escapeMarkdownCell(channel)}`);
  }
  lines.push(
    `\n*Limitations: top comments only (up to 5 per video, ordered by relevance, not recency); a keyword lexicon, not a language model; sarcasm, non-English comments and brand-name misspellings are not handled. A high intent count means viewers asked buying questions — it does not prove they bought, or that the channel sells placements.*`
  );
  return lines.join('\n');
})()}

## 6. Cross-Niche Opportunities (Hypothesis — Not Measured Here)
- **Not measured in this snapshot**: the audited sample covers only "${c.scope.query || c.scope.title || 'this query'}". No adjacent-vertical videos were captured, so this report claims no cross-niche inventory, view volume, or arbitrage value.
- **Before it can be pitched**: run a separate search in the target vertical, audit it with these same rules, and report its own counts.

## 7. Last-Three-Upload Consistency
*Advisory signal. Adjusts ranking by at most ±6 points and never removes a channel from the results.*

**Scan coverage: ${c.consistency.analysed} of ${c.consistency.totalChannels} channels scanned (${c.consistency.coveragePct}%).** ${c.consistency.notScanned} channel(s) were not scanned — this is a per-run scan cap, not a quality verdict, and it is stated here rather than hidden.

- **Channels analysed**: ${c.consistency.analysed}
- **Channels not scanned**: ${c.consistency.notScanned}
- **Consistent across all three uploads**: ${c.consistency.consistent}
- **Single-video dependent**: ${c.consistency.singleVideoDependent}
- **Insufficient data (not penalised)**: ${c.consistency.insufficient}

*${c.consistency.rows.length} channel(s) with last-three data shown below, out of ${c.consistency.totalChannels} distinct channels in the sample. The remaining ${c.consistency.notScanned} were not scanned and are counted above, not silently omitted.*

| Channel | Consistency | Videos above threshold | Threshold (views) | Top video share | Score adj. |
|---|---|---|---|---|---|
${consistencyTable || '| — | n/a | n/a | n/a | n/a | n/a |'}

## 8. Data Gaps & Missing Values
A missing value is reported as a gap, never rendered as a zero. A 0 is a claim
that the value IS zero, which the API did not make.

**Missing values in this snapshot** (rendered as n/a, never 0):

| Channel | Video ID | Snapshot Views |
|---|---|---|
${c.appendix.filter((r) => r.views === null).map((r) => `| ${escapeMarkdownCell(r.channelName)} | ${r.videoId} | n/a |`).join('\n') || '| — | — | — |'}

${c.channelLedger.filter((r) => r.subscribers === null).map((r) => `- **${escapeMarkdownCell(r.channelName)}**: no subscriber count returned by the API (hidden or unavailable) — shown as n/a, not 0.`).join('\n')}
${c.appendix.filter((r) => r.views === null).map((r) => `- **${escapeMarkdownCell(r.channelName)}** (${r.videoId}): no view count returned by the API — shown as n/a, not 0.`).join('\n')}
${c.dataGaps.unanalysed.length ? c.dataGaps.unanalysed.map((u) => `- **${escapeMarkdownCell(u.channelName)}** (${fmt(u.views)} views): ${u.reason}`).join('\n') : ''}
- **Channels in sample**: ${c.dataGaps.channelsInSample} · **analysed**: ${c.dataGaps.channelsAnalysed} · **unanalysed**: ${c.dataGaps.unanalysed.length}

## 8b. Data QA Log
${c.qaLog.map((q) => `- **${q.rule}**: ${q.change} *(${q.reason})*`).join('\n')}
${c.velocityCorrections.length > 0 ? `\n**Velocity replacements:**\n${c.velocityCorrections.map((v) => `- ${v}`).join('\n')}` : ''}
${c.filterLog.length > 0 ? `\n**Filter actions:**\n${c.filterLog.map((f) => `- ${f.item}: ${f.reason}`).join('\n')}` : ''}

**Data gaps:** ${c.dataGaps.channelsInSample} channel(s) in the sample, ${c.dataGaps.channelsAnalysed} analysed.${c.dataGaps.unanalysed.length ? `\n${c.dataGaps.unanalysed.map((u) => `- ${escapeMarkdownCell(u.channelName)} (${fmt(u.views)} views): ${u.reason}`).join('\n')}` : ' None unanalysed.'}

**Per-channel ledger (subs + daily velocity):**
| Channel | Videos | Snapshot Views | Subscribers | Avg Daily Views | Institutional |
|---|---|---|---|---|---|
${c.channelLedger.map((r) => `| ${escapeMarkdownCell(r.channelName)} | ${r.videos} | ${fmt(r.views)} | ${r.subscribers === null ? 'n/a' : r.subscribers.toLocaleString()} | ${r.avgDailyViews === null ? 'n/a' : r.avgDailyViews.toLocaleString()} | ${r.institutional ? 'TRUE' : 'FALSE'} |`).join('\n')}

## 9. Methodology & Definitions
**Data source.** YouTube Data API v3. Snapshot captured ${c.capturedAtUtc}. Views and metadata are dynamic and will change after capture.

**Pinned dataset.** This report is built from ${c.pinnedVideoIds.length} pinned video IDs (report ${c.reportVersion}). A re-run reuses this list unless explicitly asked to re-capture, so "full market" means this exact list.${c.pinAudit.changed ? ` **This run re-captured the list:** ${c.pinAudit.dropped.length} ID(s) dropped, ${c.pinAudit.added.length} added.` : ' The list is unchanged from the stored pin.'}

**Metric definitions.**
- **Snapshot Views** = \`statistics.viewCount\` at capture time.
- **Avg Daily Views (Lifetime)** = Snapshot Views ÷ days since publication.
- **Velocity reconciliation** = recomputed from this snapshot's own views ÷ days. A stored figure disagreeing by more than 2% is replaced and logged above.
- **Monetized Channel** = channel with ≥1 commercial signal detected across any audited video in this snapshot.
- **Clean Video** = no link-bearing commercial signal detected in the description, top comments or channel description.

**Detection scope \u2014 why a text scan is the right channel, not a fallback.** ${DETECTION_SCOPE_RATIONALE.premise}

*What the scan covers:*
${DETECTION_SCOPE_RATIONALE.covered.map((x) => `- ${x}`).join('\n')}

**Residual gaps \u2014 stated, not hidden.** ${c.coverage.textUnavailable === 0 ? `All ${c.totals.videos} videos in this snapshot had description and comment text available, so the gap below is not one of data retrieval.` : `${c.coverage.textUnavailable} of ${c.totals.videos} videos (${(100 - c.coverage.textCoveragePct).toFixed(1)}%) had no retrievable text and are reported as UNKNOWN \u2014 they are not counted as clean.`} Text coverage in this snapshot: **${c.coverage.textScanned} of ${c.totals.videos} videos (${c.coverage.textCoveragePct}%)**.
${DETECTION_SCOPE_RATIONALE.residual.map((x) => `- ${x}`).join('\n')}

**What this means for a buyer.** Every video in the Clean Video bucket is a video where no sponsor link, code or disclosure was present in text at capture time. A verbal-only or on-screen-only placement would not be caught, so treat the clean count as an upper bound on unmonetised inventory rather than a guarantee. The direction of the error is known and conservative: it can only *overstate* clean inventory, never understate it.

**Last-three-upload rule.** A video "carries" a channel when it reaches at least 25% of the channel's **mean** views across the sampled uploads. A channel is single-video dependent when one video holds more than 70% of the sampled views, regardless of how many videos cleared the threshold. The resulting score adjustment is bounded to ±6 points and is advisory only — it never removes a channel from the results.

**Known limitations.**
- Views are a point-in-time snapshot; a video's trajectory after capture is not modelled.
- Last-three consistency needs at least three public uploads with visible statistics; channels below that are marked insufficient and are not penalised.
- No financial figures (CPM, spend, budget) are estimated anywhere in this report.

**Sample size: ${c.totals.videos} videos** across ${c.totals.distinctChannels} channels.${c.totals.videos < 10 ? ' This is a small sample — treat every rate and share below as indicative, not representative of the wider market.' : ''}

## 10. Provenance Appendix
All ${c.totals.videos} analysed videos are listed below — not a truncated sample — each traceable to its video ID and API endpoint.

| Channel | Video ID | Title | Signal | Snapshot Views | Published | Age Label | Source |
|---|---|---|---|---|---|---|---|
${appendixRows || '| — | — | — | n/a | n/a | n/a | n/a | n/a |'}
`;
}

// ---------------------------------------------------------------------------
// Bridge to the fact-checker: Groq audits the SAME object the report shows.
// ---------------------------------------------------------------------------
export interface CanonicalFactsShape {
  tab: string;
  channels: {
    channelId: string;
    channelName: string;
    subscribers: number;
    channelTotalViews: number;
    lastThreeTotalViews: number;
    lastThreeMedianViews: number;
    videoViews: number[];
    institutional: boolean;
    actionableClean: boolean;
  }[];
  channelCount: number;
  institutionalCount: number;
  actionableCleanCount: number;
  actionableCleanViews: number;
  totalSnapshotViews: number;
  medianOfMedians: number;
}

/**
 * Convert the canonical report into the fact-checker's facts shape. The auditor
 * then checks the report against the numbers the report itself was built from —
 * not a fresh sheet read that could have moved on since.
 */
export function canonicalToFacts(c: CanonicalReport, tab = 'Analytics'): CanonicalFactsShape {
  const byChannel = new Map<string, { name: string; views: number[]; institutional: boolean; clean: boolean }>();
  for (const m of c.appendix) {
    const key = m.channelName.trim().toLowerCase();
    const cur = byChannel.get(key) || {
      name: m.channelName,
      views: [],
      institutional: isInstitutionalChannel(m.channelName),
      clean: false,
    };
    cur.views.push(Number(m.views || 0));
    byChannel.set(key, cur);
  }
  for (const l of c.outreachLeads) {
    const key = l.channelName.trim().toLowerCase();
    const cur = byChannel.get(key);
    if (cur) cur.clean = l.clean;
  }

  const channels = Array.from(byChannel.values()).map((v) => {
    const sorted = [...v.views].sort((a, b) => a - b);
    const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
    return {
      channelId: '',
      channelName: v.name,
      subscribers: 0,
      channelTotalViews: v.views.reduce((a, b) => a + b, 0),
      lastThreeTotalViews: v.views.reduce((a, b) => a + b, 0),
      lastThreeMedianViews: median,
      videoViews: v.views,
      institutional: v.institutional,
      actionableClean: v.clean && !v.institutional,
    };
  });

  const clean = channels.filter((x) => x.actionableClean);
  const medians = channels.map((x) => x.lastThreeMedianViews).sort((a, b) => a - b);

  return {
    tab,
    channels,
    channelCount: channels.length,
    institutionalCount: channels.filter((x) => x.institutional).length,
    actionableCleanCount: clean.length,
    actionableCleanViews: clean.reduce((a, b) => a + b.channelTotalViews, 0),
    totalSnapshotViews: c.totals.views,
    medianOfMedians: medians.length ? medians[Math.floor(medians.length / 2)] : 0,
  };
}
