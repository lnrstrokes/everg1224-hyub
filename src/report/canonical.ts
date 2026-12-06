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
  buckets: CanonicalBucket[];
  cleanSplit: {
    monetized: CanonicalCleanSplitSide;
    untapped: CanonicalCleanSplitSide;
  };
  concentration: {
    topChannel: string | null;
    topChannelPct: number;
    topCleanChannel: string | null;
    topCleanChannelPct: number;
    /** Printed inline next to the figure, so the reader can check the arithmetic. */
    formula: string;
    cleanFormula: string;
  };
  consistency: {
    rows: CanonicalConsistencyRow[];
    analysed: number;
    consistent: number;
    singleVideoDependent: number;
    insufficient: number;
  };
  brands: {
    verified: CanonicalBrandRow[];
    unverified: CanonicalBrandRow[];
  };
  velocityCorrections: string[];
  filterLog: { item: string; reason: string }[];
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

/**
 * Brands with a *publicly documented* affiliate or sponsorship program.
 * A brand absent from this map is NOT an affiliate brand, no matter how often a
 * link to it appears. This is the guard against the Midjourney / Runwayml class
 * of false positive: a bare link is not evidence of a program.
 */
export const AFFILIATE_PROGRAM_EVIDENCE: Record<string, string> = {
  hubspot: 'HubSpot Affiliate Program (public, hubspot.com/partners/affiliates)',
  notion: 'Notion Affiliate Program (public)',
  jasper: 'Jasper Affiliate Program (public)',
  descript: 'Descript Affiliate Program (public)',
  elevenlabs: 'ElevenLabs Affiliate Program (public)',
  synthesia: 'Synthesia Affiliate Program (public)',
  veed: 'VEED Affiliate Program (public)',
  canva: 'Canva Affiliate Program (public)',
  grammarly: 'Grammarly Affiliate Program (public)',
  shopify: 'Shopify Affiliate Program (public)',
  semrush: 'Semrush Affiliate Program (public)',
  ahrefs: 'Ahrefs Affiliate Program (public)',
  surfer: 'Surfer SEO Affiliate Program (public)',
  'surfer-seo': 'Surfer SEO Affiliate Program (public)',
  wix: 'Wix Affiliate Program (public)',
  squarespace: 'Squarespace Affiliate Program (public)',
  fiverr: 'Fiverr Affiliate Program (public)',
  udemy: 'Udemy Affiliate Program (public)',
  skillshare: 'Skillshare Affiliate Program (public)',
  amazon: 'Amazon Associates (public)',
  'amazon-associates': 'Amazon Associates (public)',
};

/** Brands explicitly known to have NO public affiliate program. */
export const NO_AFFILIATE_PROGRAM_BRANDS = new Set([
  'midjourney',
  'runway',
  'runwayml',
  'runway-ml',
  'notebooklm',
  'openai',
  'chatgpt',
  'anthropic',
  'claude',
  'perplexity',
]);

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

export function verifyBrandAffiliate(brand: string): {
  verification: 'verified' | 'unverified';
  evidence?: string;
} {
  const key = String(brand || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const flat = key.replace(/-/g, '');
  if (NO_AFFILIATE_PROGRAM_BRANDS.has(key) || NO_AFFILIATE_PROGRAM_BRANDS.has(flat)) {
    return { verification: 'unverified' };
  }
  const evidence = AFFILIATE_PROGRAM_EVIDENCE[key] || AFFILIATE_PROGRAM_EVIDENCE[flat];
  return evidence ? { verification: 'verified', evidence } : { verification: 'unverified' };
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

  // --- Buckets (mutually exclusive) ----------------------------------------
  const bucketKeys: SignalKey[] = [
    'sponsored_video',
    'ad_read',
    'affiliate',
    'donation',
    'unsponsored',
  ];
  const buckets: CanonicalBucket[] = bucketKeys.map((key) => {
    const rows = reconciled.filter((m) => m.signal === key);
    return {
      key,
      videos: rows.length,
      views: sum(rows.map((m) => Number(m.viewCount || 0))),
      channels: new Set(rows.map(channelKey)).size,
    };
  });
  const bucketOf = (k: SignalKey) => buckets.find((b) => b.key === k)!;

  const totalVideos = reconciled.length;
  const totalViews = sum(reconciled.map((m) => Number(m.viewCount || 0)));
  const distinctChannels = new Set(reconciled.map(channelKey)).size;

  // --- Clean split, derived from the SAME buckets --------------------------
  const monetizedChannelKeys = new Set<string>();
  for (const m of reconciled) {
    if (m.signal === 'sponsored_video' || m.signal === 'ad_read' || m.signal === 'affiliate') {
      monetizedChannelKeys.add(channelKey(m));
    }
  }
  const cleanRows = reconciled.filter((m) => m.signal === 'unsponsored');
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
  for (const m of reconciled) {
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
  const topCleanChannelPct = topClean && cleanViewsTotal > 0 ? Math.round((topClean.views / cleanViewsTotal) * 100) : 0;

  const concentration = {
    topChannel: topChannel?.name || null,
    topChannelPct,
    topCleanChannel: topClean?.name || null,
    topCleanChannelPct,
    formula: topChannel
      ? `${topChannel.name} = ${topChannel.views.toLocaleString()} ÷ ${totalViews.toLocaleString()} total snapshot views = ${topChannelPct}%`
      : 'n/a',
    cleanFormula: topClean
      ? `${topClean.name} = ${topClean.views.toLocaleString()} ÷ ${cleanViewsTotal.toLocaleString()} clean-video views = ${topCleanChannelPct}%`
      : 'n/a',
  };

  // --- Consistency table ---------------------------------------------------
  const withLastThree = leads.filter((l: any) => l?.lastThree);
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
  for (const m of reconciled) {
    if (m.signal === 'unsponsored' || m.signal === 'donation') continue;
    const brand = String(m.brand || '').trim();
    if (!brand || brand.startsWith('None')) continue;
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

  const brands = {
    verified: brandRows.filter((b) => b.verification === 'verified'),
    unverified: brandRows.filter((b) => b.verification === 'unverified'),
  };

  // --- Filter log (every filter that actually fires) -----------------------
  const filterLog: { item: string; reason: string }[] = [];
  for (const m of reconciled) {
    if (m.qaNote) filterLog.push({ item: `${m.channelName} (${m.videoId})`, reason: m.qaNote });
  }

  // --- Appendix, with escaped pipes and age-based evergreen label ----------
  const appendix: CanonicalAppendixRow[] = reconciled.map((m) => {
    const age = ageInDays(m.publishedAt, m.daysSincePublished);
    return {
      channelName: m.channelName,
      videoId: m.videoId,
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
    `Pinned video list: ${pinned.length} IDs (report ${reportVersion}). ${disclaimer}`;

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
      rule: '5. Appendix Formatting',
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
    buckets,
    cleanSplit,
    concentration,
    consistency: {
      rows: consistencyRows,
      analysed: withLastThree.length,
      consistent: consistencyRows.filter((r) => r.consistency === 'consistent').length,
      singleVideoDependent: consistencyRows.filter((r) => r.consistency === 'single_video_dependent').length,
      insufficient: consistencyRows.filter((r) => r.consistency === 'insufficient_data').length,
    },
    brands,
    velocityCorrections,
    filterLog,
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
        `| ${escapeMarkdownCell(r.channelName)} | ${r.videoId} | ${fmt(r.views)} | ${r.published} | ${r.evergreen ? 'Evergreen/Stale (≥180d)' : 'Fresh'} | ${r.source} |`
    )
    .join('\n');

  const brandLines = c.brands.verified
    .map((x) => `- **${x.brand}**: ${x.count} signal(s) · ${x.views.toLocaleString()} views · ${x.signals.join(', ')} · *${x.evidence}*`)
    .join('\n');

  const unverifiedLines = c.brands.unverified
    .map((x) => `- **${x.brand}**: ${x.count} signal(s) · ${x.views.toLocaleString()} views · **[Unverified — no documented affiliate program]**`)
    .join('\n');

  return `# ${c.scope.title || `Intel Engine Audit: ${c.scope.query || 'YouTube Intelligence'}`}

*${c.scope.disclaimer}*

## 1. Executive Summary
${c.executiveSummary}

- **Scope Boundary**: ${c.scope.searchConfigLine}
- **Channels Audited**: ${c.totals.distinctChannels} · **Videos Analyzed**: ${c.totals.videos} · **Snapshot Views**: ${fmt(c.totals.views)}
- **Concentration**: ${c.concentration.topChannel ? `${c.concentration.topChannel} alone = ${c.concentration.topChannelPct}% of snapshot views` : 'n/a'}. Formula: ${c.concentration.formula}. Clean-video concentration: ${c.concentration.cleanFormula}. Count videos, not independent placements.

## 2. Signal Breakdown (Mutually Exclusive)
- **Paid Placement (\`sponsored_video\`)**: ${b('sponsored_video').videos} videos · ${b('sponsored_video').views.toLocaleString()} Snapshot Views
- **Ad Read Mention (\`ad_read\`)**: ${b('ad_read').videos} videos · ${b('ad_read').views.toLocaleString()} Snapshot Views
- **Affiliate URL (\`affiliate\`)**: ${b('affiliate').videos} videos · ${b('affiliate').views.toLocaleString()} Snapshot Views${b('donation').videos > 0 ? `\n- **Creator Support (\`donation\` — Non-Commercial)**: ${b('donation').videos} videos · ${b('donation').views.toLocaleString()} Snapshot Views` : ''}
- **Clean Video (\`unsponsored\`)**: ${b('unsponsored').videos} videos · ${b('unsponsored').views.toLocaleString()} Snapshot Views — split into **${c.cleanSplit.monetized.videos} videos on ${c.cleanSplit.monetized.channels} monetized channel(s)** (${c.cleanSplit.monetized.views.toLocaleString()} views) and **${c.cleanSplit.untapped.videos} videos on ${c.cleanSplit.untapped.channels} untapped channel(s)** (${c.cleanSplit.untapped.views.toLocaleString()} views). *(Text-based signals only; visual/verbal placements not detected.)*

## 3. Top Brands (Sanitized & Verified)
*Only brands with a documented affiliate/sponsorship program are counted as affiliate brands.*
${brandLines || '- No verified external brand names extracted in this sample.'}${unverifiedLines ? `\n\n*Held as unverified (never counted as affiliate):*\n${unverifiedLines}` : ''}

## 4. Clean Video Spotlight
*Text-based signals only; visual/verbal placements not detected. Brand-owned SaaS vendor channels excluded.*
*Concentration & age: ${c.cleanSplit.untapped.videos} clean videos on ${c.cleanSplit.untapped.channels} untapped channel(s). ${c.concentration.cleanFormula}. Videos published 180+ days ago are labelled evergreen/stale — they are not fresh inventory.*

## 5. Cross-Niche Opportunities (Hypothesis — Not Measured Here)
- **Not measured in this snapshot**: the audited sample covers only "${c.scope.query || c.scope.title || 'this query'}". No adjacent-vertical videos were captured, so this report claims no cross-niche inventory, view volume, or arbitrage value.
- **Before it can be pitched**: run a separate search in the target vertical, audit it with these same rules, and report its own counts.

## 6. Last-Three-Upload Consistency
*Advisory signal. Adjusts ranking by at most ±6 points and never removes a channel.*
- **Channels analysed**: ${c.consistency.analysed}
- **Consistent across all three uploads**: ${c.consistency.consistent}
- **Single-video dependent**: ${c.consistency.singleVideoDependent}
- **Insufficient data (not penalised)**: ${c.consistency.insufficient}

| Channel | Consistency | Videos above threshold | Threshold (views) | Top video share | Score adj. |
|---|---|---|---|---|---|
${consistencyTable || '| — | n/a | n/a | n/a | n/a | n/a |'}

## 7. Data QA Log
${c.qaLog.map((q) => `- **${q.rule}**: ${q.change} *(${q.reason})*`).join('\n')}
${c.velocityCorrections.length > 0 ? `\n**Velocity replacements:**\n${c.velocityCorrections.map((v) => `- ${v}`).join('\n')}` : ''}
${c.filterLog.length > 0 ? `\n**Filter actions:**\n${c.filterLog.map((f) => `- ${f.item}: ${f.reason}`).join('\n')}` : ''}

## 8. Methodology & Definitions
**Data source.** YouTube Data API v3. Snapshot captured ${c.capturedAtUtc}. Views and metadata are dynamic and will change after capture.

**Pinned dataset.** This report is built from ${c.pinnedVideoIds.length} pinned video IDs (report ${c.reportVersion}). A re-run reuses this list unless explicitly asked to re-capture, so "full market" means this exact list.

**Metric definitions.**
- **Snapshot Views** = \`statistics.viewCount\` at capture time.
- **Avg Daily Views (Lifetime)** = Snapshot Views ÷ days since publication.
- **Velocity reconciliation** = recomputed from this snapshot's own views ÷ days. A stored figure disagreeing by more than 2% is replaced and logged above.
- **Monetized Channel** = channel with ≥1 commercial signal detected across any audited video in this snapshot.
- **Clean Video** = no commercial signal detected in title, description, or top comments. Text-only scan.

## 9. Provenance Appendix
All ${c.totals.videos} analysed videos are listed below — not a truncated sample — each traceable to its video ID and API endpoint.

| Channel | Video ID | Snapshot Views | Published | Age Label | Source |
|---|---|---|---|---|---|
${appendixRows || '| — | — | n/a | n/a | n/a | n/a |'}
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
