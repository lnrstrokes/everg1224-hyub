import { Mention, SavedReport } from '../types';
import {
  sanitizeBrandLabel,
  sanitizePromoCode,
  normalizeSignalType,
  isCommercialSignal,
  isBrandOwnedAiChannel,
  computeBrandSanitizationAudit,
  detectCrossNicheArbitrage,
  TEXT_ONLY_CLEAN_DISCLAIMER,
  EARLY_LAUNCH_GUARDRAIL,
  BrandSanitizationAudit,
} from './intelligence';
import { reclassifyExcludedToUnsponsored } from './exclusionList';

export type VisualTemplateId =
  | 'market_overview'
  | 'commercial_comparison'
  | 'creator_evidence'
  | 'opportunity_spotlight'
  | 'evidence_spotlight';

export type VisualAspectRatio = '4:5' | '1:1' | '16:9';

export interface VisualRenderOptions {
  report: SavedReport;
  template: VisualTemplateId;
  aspectRatio: VisualAspectRatio;
  selectedMention?: Mention | null;
  includeWatermark?: boolean;
  creatorCredit?: string;
}

export interface CommercialBreakdownStats {
  sponsoredCount: number;
  sponsoredViews: number;
  adReadCount: number;
  adReadViews: number;
  affiliateCount: number;
  affiliateViews: number;
  donationCount: number;
  donationViews: number;
  cleanCount: number;
  cleanViews: number;
  cleanInMonetizedCount: number;
  cleanInMonetizedViews: number;
  cleanInUntappedCount: number;
  cleanInUntappedViews: number;
  /** Unique channels behind the clean videos, so "12 monetized" is never read as 12 channels. */
  cleanInMonetizedChannels: number;
  cleanInUntappedChannels: number;
  promoCount: number;
  promoViews: number;
  // Backward-compatible aggregate aliases for any callers
  sponsorshipCount: number;
  sponsorshipViews: number;
  noLinksCount: number;
  noLinksViews: number;
  totalVideos: number;
  totalViews: number;
  totalChannels: number;
}

export function formatApiTimestampUtc(rawCreatedAt?: string): string {
  const raw = (rawCreatedAt || '').trim();
  if (/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(raw)) {
    return `${raw.slice(0, 16)} UTC`;
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(raw)) {
    return `${raw.slice(0, 10)} ${raw.slice(11, 16)} UTC`;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return `${raw} 00:00 UTC`;
  }
  const now = new Date().toISOString();
  return `${now.slice(0, 10)} ${now.slice(11, 16)} UTC`;
}

export function isHistoricalSnapshot(rawCreatedAt?: string): boolean {
  const raw = (rawCreatedAt || '').trim();
  if (!raw) return false;
  const isoCandidate = raw.includes('T')
    ? raw
    : /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(raw)
    ? `${raw.replace(' ', 'T')}Z`
    : `${raw}T00:00:00Z`;
  const parsed = Date.parse(isoCandidate);
  if (Number.isNaN(parsed)) return false;
  return Date.now() - parsed > 14 * 86400000;
}

export function buildApiFreshnessDisclaimer(rawCreatedAt?: string): string {
  return `Snapshot captured via YouTube API on ${formatApiTimestampUtc(rawCreatedAt)}. Views and metadata are dynamic and will change.`;
}

export function computeMentionLifetimeAvgDailyViews(mention?: Mention | null): number | null {
  if (!mention) return null;
  if (typeof mention.dailyViews === 'number' && mention.dailyViews > 0) {
    return Math.round(mention.dailyViews);
  }
  const views = mention.viewCount || 0;
  if (typeof mention.daysSincePublished === 'number' && mention.daysSincePublished > 0) {
    return Math.round(views / Math.max(1, mention.daysSincePublished));
  }
  const parsed = mention.verifiedAt ? Date.parse(mention.verifiedAt) : NaN;
  if (Number.isNaN(parsed)) return null;
  const daysSince = Math.max(1, Math.floor((Date.now() - parsed) / 86400000));
  return Math.round(views / daysSince);
}

export const BENCHMARK_AI_TOOLS_ID = 'benchmark_ai_tools_2026_competitor_spend';

export const BENCHMARK_AI_TOOLS_REPORT: SavedReport = {
  id: BENCHMARK_AI_TOOLS_ID,
  title: 'best AI tools 2026 — competitor commercial activity',
  category: 'Best AI Tools 2026',
  reportType: 'competitor_spend',
  reportCategory: 'Commercial Activity',
  reportId: 'rep_bench_001',
  parentDatasetId: 'ds_bench_2026',
  generationTimestampUtc: '2026-12-04 00:00:00 UTC',
  sourceSnapshotTimestamp: '2026-12-04 00:00:00 UTC',
  searchCategory: 'Best AI Tools 2026',
  uniqueChannels: 60,
  uniqueVideos: 67,
  totalSnapshotViews: 7830000,
  classificationMethodologyVersion: 'v1',
  createdAt: '2026-12-04 00:00:00',
  channelsCount: 60,
  videosCount: 67,
  totalViews: 7830000,
  estMonthlyReach: 0,
  markdown: `# Best AI Tools 2026 — Competitor Commercial Activity

*Snapshot captured via YouTube API on 2026-12-04 00:00 UTC. Views and metadata are dynamic and will change.*

## 1. Executive Summary
- **Scope Boundary**: This report covers "best AI tools 2026", 2026-12-04 snapshot, top 67 results across 60 channels (7.83M snapshot views). Not representative of entire YouTube.
- **Monetized Channel Definition**: A **Monetized Channel** is any channel with ≥ 1 commercial signal (\`sponsored_video\`, \`ad_read\`, or \`affiliate\`) detected across any audited video.
- **Commercial Signal Coverage**: 67 of 67 audited videos (100%) carried a commercial signal across scanned descriptions and comments.

## 2. Signal Breakdown (Mutually Exclusive — Zero Double-Counting)
- **Paid Placement (\`sponsored_video\`) / Ad Read (\`ad_read\`) / Affiliate (\`affiliate\`)**: Priority order enforced (\`sponsored_video\` > \`ad_read\` > \`affiliate\` > \`unsponsored\`).
- **Aggregate Preset Distribution**: 67 commercial-signal videos (7.83M snapshot views); 0 Clean Videos in this top-67 keyword slice.

## 3. Top Brands & Sanitization Precision
- Domain prefixes stripped (\`get-ryze\` → \`Ryze\`, \`clickhubspot\` → \`HubSpot\`), parsing artifacts (\`Go\`, \`Play\`, \`Guide\`, non-IBM \`Ibm\`, \`antihost\`) removed, and self-promotions excluded.
- Single common words are filtered as parsing artifacts and never counted as brands.

## 4. Clean Video Spotlight
- Zero Clean Videos appeared in this saturated AI keyword slice. ${TEXT_ONLY_CLEAN_DISCLAIMER}

## 5. Cross-Niche Arbitrage Opportunities
- Because saturated AI tool keywords show 100% commercial density, AI brands can acquire attention in unsaturated verticals (Real Estate, Finance, Education, Productivity, Design) with less saturated placement inventory than saturated AI-niche videos.

## 6. Data QA Log
- Reframed all financial terms to **Competitor Commercial Activity** / **Monetization Effort** (Rule 2).
- Enforced mutually exclusive signal priority, separated creator donation/tip links, and removed dictionary promo stopwords (Rules 4 & 6).`,
  leads: [],
  mentions: [],
};

const ASPECT_DIMENSIONS: Record<VisualAspectRatio, { width: number; height: number }> = {
  '4:5': { width: 1080, height: 1350 },
  '1:1': { width: 1200, height: 1200 },
  '16:9': { width: 1600, height: 900 },
};

export function formatCompactNumber(n: number): string {
  if (n >= 1000000) return `${(n / 1000000).toFixed(2)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}K`;
  return n.toLocaleString();
}

export function formatExactSharePct(part: number, total: number): string {
  if (total <= 0 || part <= 0) return '0%';
  const pct = (part / total) * 100;
  if (pct < 0.05) return '<0.1%';
  if (pct < 1) return `${pct.toFixed(1)}%`;
  return `${Math.floor(pct)}%`;
}

export function computeCommercialBreakdown(report: SavedReport): CommercialBreakdownStats {
  // When the report carries its canonical object, the card reads THAT — the
  // same numbers the body was rendered from. Recomputing here is what let the
  // card and the body disagree.
  if (report.canonical) {
    const c = report.canonical;
    const b = (k: string) => c.buckets.find((x) => x.key === k) || { videos: 0, views: 0, channels: 0 };
    const sp = b('sponsored_video');
    const ar = b('ad_read');
    const af = b('affiliate');
    const dn = b('donation');
    const cl = b('unsponsored');
    return {
      sponsoredCount: sp.videos,
      sponsoredViews: sp.views,
      adReadCount: ar.videos,
      adReadViews: ar.views,
      affiliateCount: af.videos,
      affiliateViews: af.views,
      donationCount: dn.videos,
      donationViews: dn.views,
      cleanCount: cl.videos,
      cleanViews: cl.views,
      cleanInMonetizedCount: c.cleanSplit.monetized.videos,
      cleanInMonetizedViews: c.cleanSplit.monetized.views,
      cleanInUntappedCount: c.cleanSplit.untapped.videos,
      cleanInUntappedViews: c.cleanSplit.untapped.views,
      cleanInMonetizedChannels: c.cleanSplit.monetized.channels,
      cleanInUntappedChannels: c.cleanSplit.untapped.channels,
      promoCount: 0,
      promoViews: 0,
      sponsorshipCount: sp.videos + ar.videos,
      sponsorshipViews: sp.views + ar.views,
      noLinksCount: cl.videos,
      noLinksViews: cl.views,
      totalVideos: c.totals.videos,
      totalViews: c.totals.views,
      totalChannels: c.totals.distinctChannels,
    };
  }
  if (report.id === BENCHMARK_AI_TOOLS_ID) {
    return {
      sponsoredCount: 67,
      sponsoredViews: 7830000,
      adReadCount: 0,
      adReadViews: 0,
      affiliateCount: 0,
      affiliateViews: 0,
      donationCount: 0,
      donationViews: 0,
      cleanCount: 0,
      cleanViews: 0,
      cleanInMonetizedCount: 0,
      cleanInMonetizedViews: 0,
      cleanInUntappedCount: 0,
      cleanInUntappedViews: 0,
      cleanInMonetizedChannels: 0,
      cleanInUntappedChannels: 0,
      promoCount: 0,
      promoViews: 0,
      sponsorshipCount: 67,
      sponsorshipViews: 7830000,
      noLinksCount: 0,
      noLinksViews: 0,
      totalVideos: 67,
      totalViews: 7830000,
      totalChannels: 60,
    };
  }

  const mentions = report.mentions || [];
  // Channel-level monetization is derived from the same mentions this card shows.
  // A lead-level fallback would keep a channel "monetized" on evidence the card
  // does not display, which is exactly how the headline stopped agreeing with
  // the body.
  const channelKeyOf = (m: Mention) =>
    String(m.channelId || m.channelName || '').trim().toLowerCase();
  const monetizedChannelKeys = new Set<string>();
  for (const m of mentions) {
    if (isCommercialSignal(m.type, m.hasAdsOrMonetization, m.snippet, m.brand)) {
      if (m.channelId) monetizedChannelKeys.add(`id:${m.channelId}`);
      if (m.channelName) monetizedChannelKeys.add(`name:${m.channelName.trim().toLowerCase()}`);
    }
  }

  let sponsoredCount = 0;
  let sponsoredViews = 0;
  let adReadCount = 0;
  let adReadViews = 0;
  let affiliateCount = 0;
  let affiliateViews = 0;
  let donationCount = 0;
  let donationViews = 0;
  let cleanCount = 0;
  let cleanViews = 0;
  let cleanInMonetizedCount = 0;
  let cleanInMonetizedViews = 0;
  let cleanInUntappedCount = 0;
  let cleanInUntappedViews = 0;
  let promoCount = 0;
  let promoViews = 0;

  const cleanInMonetizedChannelKeys = new Set<string>();
  const cleanInUntappedChannelKeys = new Set<string>();

  for (const m of mentions) {
    const views = m.viewCount || 0;
    const reclassified = reclassifyExcludedToUnsponsored(m.brand, m.type, m.hasAdsOrMonetization);
    const cleanedType = reclassified.isExcluded ? reclassified.type : m.type;
    const cleanedHasAds = reclassified.isExcluded ? reclassified.hasAdsOrMonetization : m.hasAdsOrMonetization;
    const signal = normalizeSignalType(cleanedType, cleanedHasAds ?? m.hasAdsOrMonetization, m.snippet, m.brand);
    if (signal === 'unsponsored') {
      cleanCount += 1;
      cleanViews += views;
      const inMonetized =
        (m.channelId && monetizedChannelKeys.has(`id:${m.channelId}`)) ||
        (m.channelName && monetizedChannelKeys.has(`name:${m.channelName.trim().toLowerCase()}`));
      if (inMonetized) {
        cleanInMonetizedCount += 1;
        cleanInMonetizedViews += views;
        cleanInMonetizedChannelKeys.add(channelKeyOf(m));
      } else {
        cleanInUntappedCount += 1;
        cleanInUntappedViews += views;
        cleanInUntappedChannelKeys.add(channelKeyOf(m));
      }
    } else if (signal === 'donation') {
      donationCount += 1;
      donationViews += views;
    } else if (signal === 'sponsored_video') {
      sponsoredCount += 1;
      sponsoredViews += views;
    } else if (signal === 'ad_read') {
      adReadCount += 1;
      adReadViews += views;
    } else {
      affiliateCount += 1;
      affiliateViews += views;
    }

    if (signal !== 'donation' && signal !== 'unsponsored' && sanitizePromoCode(m.code)) {
      promoCount += 1;
      promoViews += views;
    }
  }

  const sponsorshipCount = sponsoredCount + adReadCount;
  const sponsorshipViews = sponsoredViews + adReadViews;

  return {
    sponsoredCount,
    sponsoredViews,
    adReadCount,
    adReadViews,
    affiliateCount,
    affiliateViews,
    donationCount,
    donationViews,
    cleanCount,
    cleanViews,
    cleanInMonetizedCount,
    cleanInMonetizedViews,
    cleanInUntappedCount,
    cleanInUntappedViews,
    cleanInMonetizedChannels: cleanInMonetizedChannelKeys.size,
    cleanInUntappedChannels: cleanInUntappedChannelKeys.size,
    promoCount,
    promoViews,
    sponsorshipCount,
    sponsorshipViews,
    noLinksCount: cleanCount,
    noLinksViews: cleanViews,
    totalVideos: report.videosCount || mentions.length,
    totalViews: report.totalViews || mentions.reduce((s, m) => s + (m.viewCount || 0), 0),
    totalChannels: report.channelsCount || new Set(mentions.map((m) => m.channelName)).size,
  };
}

export function pickSpotlightMentions(report: SavedReport) {
  const mentions = [...(report.mentions || [])];

  // E6: Exclude AI brand-owned vendor channels (e.g. Cluely, TestMu AI) from clean placement spotlights
  const cleanSorted = mentions
    .filter(
      (m) =>
        normalizeSignalType(m.type, m.hasAdsOrMonetization, m.snippet, m.brand) === 'unsponsored' &&
        !isBrandOwnedAiChannel(m.channelName)
    )
    .sort((a, b) => (b.viewCount || 0) - (a.viewCount || 0));

  // E2: Only spotlight commercial signals (never donation/tip links) with verified external brands present in report clusters
  const evidenceSorted = mentions
    .filter((m) => {
      const sig = normalizeSignalType(m.type, m.hasAdsOrMonetization, m.snippet, m.brand);
      if (sig === 'unsponsored' || sig === 'donation') return false;
      const checked = sanitizeBrandLabel(m.brand, m.channelName, sig);
      return checked.isExternalBrand && !checked.isSelfPromotion;
    })
    .sort((a, b) => {
      const aScore = (sanitizePromoCode(a.code) ? 1000000 : 0) + (a.hasExplicitTimestamp ? 500000 : 0) + (a.viewCount || 0);
      const bScore = (sanitizePromoCode(b.code) ? 1000000 : 0) + (b.hasExplicitTimestamp ? 500000 : 0) + (b.viewCount || 0);
      return bScore - aScore;
    });

  return {
    topUntapped: cleanSorted[0] || null,
    secondUntapped: cleanSorted[1] || cleanSorted[0] || null,
    topEvidence: evidenceSorted[0] || null,
  };
}

export interface MarketOverviewInsight {
  label: string;
  headlineLines: [string, string];
  heroValue: string;
  heroSubtitle: string;
  signalPrecisionNote: string;
  stat1Value: string;
  stat1Label: string;
  stat2Value: string;
  stat2Label: string;
  takeaway: string;
  footerLine: string;
  oneLineCaption: string;
  isHistorical: boolean;
}

export function deriveMarketOverviewInsight(report: SavedReport): MarketOverviewInsight {
  // The card copy is authored once, in the canonical object, so the label and
  // the figures cannot drift from the body.
  if (report.canonical) {
    const c = report.canonical;
    return {
      label: c.card.label,
      headlineLines: [c.card.headline, ''],
      heroValue: `${c.card.cleanVideos}/${c.card.totalVideos}`,
      heroSubtitle: c.card.subhead,
      signalPrecisionNote: c.card.precisionNote,
      stat1Value: c.card.totalChannels.toLocaleString(),
      stat1Label: 'channels audited',
      stat2Value: formatCompactNumber(c.card.totalViews),
      stat2Label: 'snapshot views',
      takeaway: c.card.takeaway,
      footerLine: c.card.footerDisclaimer,
      oneLineCaption: c.card.headline,
      isHistorical: c.scope.isHistorical,
    };
  }
  const stats = computeCommercialBreakdown(report);
  const disclaimer = buildApiFreshnessDisclaimer(report.createdAt);
  const isHistorical = isHistoricalSnapshot(report.createdAt);

  if (report.id === BENCHMARK_AI_TOOLS_ID) {
    return {
      label: 'BEST AI TOOLS 2026 · COMPETITOR COMMERCIAL ACTIVITY',
      headlineLines: ['Every top AI tools video', 'carried a commercial signal.'],
      heroValue: '67/67',
      heroSubtitle: 'videos carried commercial signals',
      signalPrecisionNote: 'Mutually exclusive priority: sponsored_video > ad_read > affiliate',
      stat1Value: '60',
      stat1Label: 'channels audited',
      stat2Value: '7.83M',
      stat2Label: 'snapshot views',
      takeaway: 'Scan adjacent unsaturated verticals for less saturated placement inventory.',
      footerLine: disclaimer,
      oneLineCaption: `67 of 67 audited AI tools videos across 60 channels (7.83M snapshot views) carried commercial signals — mutually exclusive classification (${formatApiTimestampUtc(
        report.createdAt
      )}).`,
      isHistorical,
    };
  }

  const topicRaw = (report.category && report.category !== 'All Categories' ? report.category : report.title || 'YouTube')
    .replace(/\s*—.*$/, '')
    .trim();
  const topicUpper = topicRaw.toUpperCase();
  const topicShort = topicRaw.length > 22 ? `${topicRaw.slice(0, 20).trim()}` : topicRaw;

  const commercialCount = stats.sponsoredCount + stats.adReadCount + stats.affiliateCount;
  const commPct = stats.totalVideos > 0 ? Math.round((commercialCount / stats.totalVideos) * 100) : 0;
  const cleanPct = stats.totalVideos > 0 ? Math.round((stats.cleanCount / stats.totalVideos) * 100) : 0;
  const viewsFormatted = formatCompactNumber(stats.totalViews);
  // "12 monetized ch" read as twelve monetized channels. Name the unit and the
  // real channel count so the card cannot be read as a 12-channel list.
  const channelWord = (n: number) => `${n} channel${n === 1 ? '' : 's'}`;

  if (commPct === 100 && stats.totalVideos > 0) {
    return {
      label: `${topicUpper} · COMPETITOR COMMERCIAL ACTIVITY`,
      headlineLines: [`Every top ${topicShort} video`, 'carried a commercial signal.'],
      heroValue: `${commercialCount}/${stats.totalVideos}`,
      heroSubtitle: 'videos carried commercial signals',
      signalPrecisionNote: `sponsored_video: ${stats.sponsoredCount} · ad_read: ${stats.adReadCount} · affiliate: ${stats.affiliateCount}`,
      stat1Value: stats.totalChannels.toLocaleString(),
      stat1Label: 'channels audited',
      stat2Value: viewsFormatted,
      stat2Label: 'snapshot views',
      takeaway: 'Saturated signal density — explore adjacent verticals with less saturated inventory.',
      footerLine: disclaimer,
      oneLineCaption: `${commercialCount} of ${stats.totalVideos} ${topicShort} videos across ${stats.totalChannels.toLocaleString()} channels (${viewsFormatted} snapshot views) carried commercial signals (${formatApiTimestampUtc(
        report.createdAt
      )}).`,
      isHistorical,
    };
  }

  if (cleanPct >= 70 && stats.totalVideos > 0) {
    return {
      label: `${topicUpper} · CROSS-NICHE ARBITRAGE AUDIT`,
      headlineLines: [`${stats.cleanCount} of ${stats.totalVideos} ${topicShort}`, 'videos showed zero text signals.'],
      heroValue: `${stats.cleanCount}/${stats.totalVideos}`,
      heroSubtitle: `clean videos (${stats.cleanInMonetizedCount} on ${channelWord(
        stats.cleanInMonetizedChannels
      )} · ${stats.cleanInUntappedCount} on ${channelWord(stats.cleanInUntappedChannels)})`,
      signalPrecisionNote: `Clean Videos: ${stats.cleanCount} · Commercial Signals: ${commercialCount} · Visual/verbal ads not scanned`,
      stat1Value: stats.totalChannels.toLocaleString(),
      stat1Label: 'channels audited',
      stat2Value: viewsFormatted,
      stat2Label: 'snapshot views',
      takeaway: 'Less saturated placement inventory for AI brands across clean cross-niche videos.',
      footerLine: disclaimer,
      oneLineCaption: `${stats.cleanCount} of ${stats.totalVideos} ${topicShort} videos across ${stats.totalChannels.toLocaleString()} channels (${viewsFormatted} snapshot views) showed zero detected text signals (${formatApiTimestampUtc(
        report.createdAt
      )}).`,
      isHistorical,
    };
  }

  return {
    label: `${topicUpper} · COMPETITOR COMMERCIAL ACTIVITY`,
    headlineLines: [`${commercialCount} of ${stats.totalVideos} ${topicShort}`, 'videos carried a commercial signal.'],
    heroValue: `${commercialCount}/${stats.totalVideos}`,
    heroSubtitle: 'videos carried commercial signals',
    signalPrecisionNote: `sponsored: ${stats.sponsoredCount} · ad_read: ${stats.adReadCount} · affiliate: ${stats.affiliateCount} · clean: ${stats.cleanCount}`,
    stat1Value: stats.totalChannels.toLocaleString(),
    stat1Label: 'channels audited',
    stat2Value: viewsFormatted,
    stat2Label: 'snapshot views',
    takeaway:
      stats.cleanCount > 0
        ? `${stats.cleanCount} clean videos: ${stats.cleanInMonetizedCount} on ${channelWord(
            stats.cleanInMonetizedChannels
          )}, ${stats.cleanInUntappedCount} on ${channelWord(stats.cleanInUntappedChannels)}.`
        : 'Commercial activity audited across scanned creators.',
    footerLine: disclaimer,
          oneLineCaption: `${commercialCount} of ${stats.totalVideos} ${topicShort} videos across ${stats.totalChannels.toLocaleString()} channels (${viewsFormatted} snapshot views) carried commercial signals while ${stats.cleanCount} clean videos (${stats.cleanInMonetizedCount} on monetized channels and ${stats.cleanInUntappedCount} on fully untapped channels) showed none (${formatApiTimestampUtc(
        report.createdAt
      )}).`,
    isHistorical,
  };
}

export interface HardenedQaPackage {
  executiveSummary: string;
  signalBreakdown: string;
  topBrandsAndPrecision: string;
  cleanVideoSpotlight: string;
  crossNicheOpportunities: string;
  sanitizationAudit: BrandSanitizationAudit;
  isHistoricalSnapshot: boolean;
  visualCardCopy: {
    label: string;
    badge: string;
    headline: string;
    subhead: string;
    precisionNote: string;
    takeaway: string;
    footerDisclaimer: string;
    credit: string;
  };
  dataQaLog: { rule: string; change: string; reason: string }[];
}

export function buildHardenedQaReportPackage(
  report: SavedReport,
  creatorCredit = 'Olanrewaju Sodiq'
): HardenedQaPackage {
  const stats = computeCommercialBreakdown(report);
  const insight = deriveMarketOverviewInsight(report);
  const disclaimer = buildApiFreshnessDisclaimer(report.createdAt);
  const isHistorical = isHistoricalSnapshot(report.createdAt);
  const credit = `${(creatorCredit || 'Olanrewaju Sodiq').trim() || 'Olanrewaju Sodiq'} · Intel Engine Author`;
  const mentions = report.mentions || [];
  const audit = computeBrandSanitizationAudit(mentions);
  const spotlights = pickSpotlightMentions(report);

  const scopeKeyword = report.category && report.category !== 'All Categories' ? report.category : report.title;
  const scopeBoundary = `This report covers "${scopeKeyword}", ${formatApiTimestampUtc(report.createdAt)}${
    isHistorical ? ' (Historical Snapshot > 14 days old)' : ''
  }, top ${stats.totalVideos.toLocaleString()} audited videos across ${stats.totalChannels.toLocaleString()} channels (${formatCompactNumber(
    stats.totalViews
  )} snapshot views). Not representative of entire YouTube.`;
  const monetizedDef =
    'A "Monetized Channel" is defined as any channel with ≥ 1 commercial signal (sponsored_video, ad_read, or affiliate) detected across any audited video.';

  const executiveSummary =
    report.id === BENCHMARK_AI_TOOLS_ID
      ? `${scopeBoundary} ${monetizedDef} 67 of 67 audited videos (100%) carried a commercial signal combining sponsored_video, ad_read, and affiliate detections. All metrics reflect observed Competitor Commercial Activity without advertiser budget claims. ${disclaimer}`
      : `${scopeBoundary} ${monetizedDef} Mutually exclusive signal counts: ${stats.sponsoredCount} sponsored_video, ${stats.adReadCount} ad_read, ${stats.affiliateCount} affiliate${
          stats.donationCount > 0 ? `, ${stats.donationCount} donation/tip links (non-commercial)` : ''
        }, and ${stats.cleanCount} Clean Videos (${stats.cleanInMonetizedCount} within monetized channels, ${
          stats.cleanInUntappedCount
        } on unmonetized/fully untapped channels). Actionable Clean Inventory excludes institutional channels and high-risk critique videos. ${disclaimer}`;

  const signalBreakdown = `Mutually exclusive primary signal per video (sponsored_video > ad_read > affiliate > donation > unsponsored; zero double-counting): sponsored_video = ${stats.sponsoredCount} videos (${formatCompactNumber(
    stats.sponsoredViews
  )} snapshot views, ${formatExactSharePct(stats.sponsoredViews, stats.totalViews)}); ad_read = ${stats.adReadCount} videos (${formatCompactNumber(
    stats.adReadViews
  )} snapshot views, ${formatExactSharePct(stats.adReadViews, stats.totalViews)}); affiliate = ${stats.affiliateCount} videos (${formatCompactNumber(
    stats.affiliateViews
  )} snapshot views, ${formatExactSharePct(stats.affiliateViews, stats.totalViews)})${
    stats.donationCount > 0
      ? `; donation = ${stats.donationCount} videos (${formatCompactNumber(
          stats.donationViews
        )} snapshot views, ${formatExactSharePct(stats.donationViews, stats.totalViews)})`
      : ''
  }; Clean Videos = ${stats.cleanCount} videos (${formatCompactNumber(stats.cleanViews)} snapshot views, ${formatExactSharePct(
    stats.cleanViews,
    stats.totalViews
  )} — split into ${stats.cleanInMonetizedCount} within monetized channels and ${stats.cleanInUntappedCount} on unmonetized/fully untapped channels).`;

  const topBrandsAndPrecision = `${audit.verifiedCount} auto-verified external brand detections${
    audit.needsVerificationCount > 0
      ? ` and ${audit.needsVerificationCount} flagged [Needs Manual Verification]`
      : ''
  } (${audit.filteredOut} non-brand/artifact/self-promo tokens excluded; donation links separated). See Section 7 Data QA Log for the full detection audit and manual-verification status.`;

  const topClean = spotlights.topUntapped;
  const topCleanAvgDaily = computeMentionLifetimeAvgDailyViews(topClean);
  const topCleanEarly = Boolean(
    topClean && typeof topClean.daysSincePublished === 'number' && topClean.daysSincePublished < 7
  );
  const cleanVideoSpotlight = topClean
    ? `Featured Clean Video: "${topClean.videoTitle}" on ${topClean.channelName} (${(
        topClean.viewCount || 0
      ).toLocaleString()} snapshot views${
        topCleanAvgDaily !== null
          ? `, ${topCleanAvgDaily.toLocaleString()} Avg Daily Views (Lifetime)${
              topCleanEarly ? ` — ${EARLY_LAUNCH_GUARDRAIL}` : ''
            }`
          : ''
      }). Brand-owned AI vendor channels excluded. ${TEXT_ONLY_CLEAN_DISCLAIMER}`
    : `No third-party Clean Videos isolated in this dataset (brand-owned vendor channels excluded). ${TEXT_ONLY_CLEAN_DISCLAIMER}`;

  const crossSample = detectCrossNicheArbitrage(
    report.category,
    topClean?.videoTitle || report.title
  );
  const crossNicheOpportunities = `${crossSample.framedSummary} Pitch angle: ${crossSample.pitchAngle}`;

  const dataQaLog: { rule: string; change: string; reason: string }[] = [
    {
      rule: '1. Cross-Niche Framing',
      change: 'Framed adjacent verticals (Real Estate, Finance, Education, Productivity, Design) via audience overlap and excluded AI vendor-owned channels.',
      reason: 'Prevents mislabeling non-AI videos as AI tutorials and avoids pitching competitors onto their own brand channels.',
    },
    {
      rule: '2. Zero Financial Claims',
      change: 'Removed "spend", "budget", "lower CPM", and "$X" rate guesses; standardized on Commercial Activity and placement inventory saturation.',
      reason: 'Public YouTube metadata does not disclose advertiser dollar budgets, CPMs, or creator fees.',
    },
    {
      rule: '3. API Freshness & Historical Tag',
      change: `Attached "${disclaimer}"${isHistorical ? ' + Historical Snapshot (>14d) tag' : ''}.`,
      reason: 'YouTube view counts and metadata change dynamically over time.',
    },
    {
      rule: '4. Mutually Exclusive Signals & Donation Class',
      change: 'Enforced single primary label per video: sponsored_video > ad_read > affiliate > donation > unsponsored.',
      reason: 'Separates creator tip/donation links (Buy Me a Coffee, Ko-fi, Patreon) from paid brand placements and prevents double-counting.',
    },
    {
      rule: '5. Exact Metric Definitions & <7d Guardrail',
      change: 'Standardized Snapshot Views, Avg Daily Views (Lifetime), Monetized vs Untapped channel split, and <7-day Day-1 spike guardrail.',
      reason: 'Prevents short-lived Day-1 launch spikes from being narrated as sustained channel velocity.',
    },
    {
      rule: '6. Sanitization & Honest Audit Log',
      change: audit.summaryLine + (audit.actions.length > 0 ? ` Actions: ${audit.actions.slice(0, 3).join('; ')}` : ''),
      reason: 'Reconciles raw detections, artifact filters (e.g., Help, Support, Nas, non-affiliate Chatgpt), and honest manual-audit status.',
    },
    {
      rule: '7. Visual Readability & Single-Metric Charts',
      change: 'Enforced #38BDF8 eyebrows, #7DD3FC sans-serif URLs, legible #64748B watermark, #16203A bar tracks, and exact <1% labels (e.g. 0.2%).',
      reason: 'Prevents dual-metric chart confusion and ensures accurate visual proportion and WCAG legibility on dark #0B1220 cards.',
    },
  ];

  return {
    executiveSummary,
    signalBreakdown,
    topBrandsAndPrecision,
    cleanVideoSpotlight,
    crossNicheOpportunities,
    sanitizationAudit: audit,
    isHistoricalSnapshot: isHistorical,
    visualCardCopy: {
      label: insight.label,
      badge: isHistorical ? 'API SNAPSHOT · HISTORICAL' : 'API SNAPSHOT',
      headline: `${insight.headlineLines[0]} ${insight.headlineLines[1]}`,
      subhead: `${insight.heroValue} ${insight.heroSubtitle}`,
      precisionNote: insight.signalPrecisionNote,
      takeaway: insight.takeaway,
      footerDisclaimer: disclaimer,
      credit,
    },
    dataQaLog,
  };
}

function loadSafeThumbnail(videoId?: string): Promise<HTMLImageElement | null> {
  if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 3500);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = `/api/proxy/thumbnail?videoId=${encodeURIComponent(videoId)}`;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const words = (text || '').replace(/\s+/g, ' ').trim().split(' ');
  const lines: string[] = [];
  let current = '';

  for (let idx = 0; idx < words.length; idx++) {
    const word = words[idx];
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) {
        const remaining = words.slice(idx).join(' ');
        if (ctx.measureText(remaining).width <= maxWidth) {
          current = remaining;
        } else {
          let trimmed = remaining;
          while (trimmed.length > 4 && ctx.measureText(`${trimmed}...`).width > maxWidth) {
            trimmed = trimmed.slice(0, -1).trimEnd();
          }
          current = `${trimmed}...`;
        }
        break;
      }
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

function drawFittedSingleLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number
) {
  const measured = ctx.measureText(text).width;
  if (measured <= maxWidth || measured === 0) {
    ctx.fillText(text, x, y);
    return;
  }
  const scaleX = maxWidth / measured;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scaleX, 1);
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

/**
 * Rule 7 Eyebrow Label: #38BDF8, 22px, weight 700, +0.08em letter-spacing
 */
function drawEyebrowLabel(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number
) {
  const fontStack = 'Inter, Roboto, system-ui, -apple-system, sans-serif';
  ctx.save();
  ctx.fillStyle = '#38BDF8';
  ctx.font = `700 22px ${fontStack}`;
  const supportsLetterSpacing = 'letterSpacing' in ctx;
  if (supportsLetterSpacing) {
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '1.76px';
  }
  drawFittedSingleLine(ctx, text.toUpperCase(), x, y, maxWidth);
  ctx.restore();
}

/**
 * Rule 3 & Rule 7 Badge: Top-right "API SNAPSHOT" (#38BDF8 border, 22px bold)
 * + optional adjacent "HISTORICAL SNAPSHOT" pill when > 14 days old.
 */
function drawApiSnapshotBadge(
  ctx: CanvasRenderingContext2D,
  rightEdgeX: number,
  topY: number,
  isHistorical: boolean
): number {
  const fontStack = 'Inter, Roboto, system-ui, -apple-system, sans-serif';
  const badgeText = 'API SNAPSHOT';
  ctx.save();
  ctx.font = `700 22px ${fontStack}`;
  const textW = ctx.measureText(badgeText).width;
  const padX = 16;
  const badgeW = Math.round(textW + padX * 2);
  const badgeH = 38;
  const bx = rightEdgeX - badgeW;
  const by = topY - 4;

  ctx.fillStyle = '#16203A';
  drawRoundedRect(ctx, bx, by, badgeW, badgeH, 8);
  ctx.fill();

  ctx.strokeStyle = '#38BDF8';
  ctx.lineWidth = 1.5;
  drawRoundedRect(ctx, bx, by, badgeW, badgeH, 8);
  ctx.stroke();

  ctx.fillStyle = '#F1F5F9';
  ctx.textAlign = 'center';
  ctx.fillText(badgeText, bx + badgeW / 2, by + 26);

  let totalW = badgeW;
  if (isHistorical) {
    const histText = 'HISTORICAL (>14D)';
    ctx.font = `700 18px ${fontStack}`;
    const histW = Math.round(ctx.measureText(histText).width + 22);
    const histH = 30;
    const hx = rightEdgeX - histW;
    const hy = by + badgeH + 8;

    ctx.fillStyle = '#1E293B';
    drawRoundedRect(ctx, hx, hy, histW, histH, 6);
    ctx.fill();

    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = 1.2;
    drawRoundedRect(ctx, hx, hy, histW, histH, 6);
    ctx.stroke();

    ctx.fillStyle = '#FCD34D';
    ctx.fillText(histText, hx + histW / 2, hy + 21);
    totalW = Math.max(badgeW, histW);
  }

  ctx.restore();
  return totalW;
}

function drawCleanCanvasBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  includeWatermark: boolean,
  creatorCredit: string
) {
  // Rule 7 Palette: #0B1220 solid dark canvas
  ctx.fillStyle = '#0B1220';
  ctx.fillRect(0, 0, width, height);

  // Rule 7 Watermark: legible Slate #64748B inside 80px safe margin (non-overlapping right-aligned label)
  if (includeWatermark) {
    ctx.save();
    ctx.textAlign = 'right';
    ctx.fillStyle = '#64748B';
    ctx.font = '700 24px Inter, Roboto, system-ui, -apple-system, sans-serif';
    ctx.fillText('EVERGREEN INTEL ENGINE', width - 80, height - 80);
    ctx.restore();
  }
}

function drawThumbnailCard(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  x: number,
  y: number,
  w: number,
  h: number,
  fallbackVideoId: string,
  fallbackChannel: string
) {
  const fontStack = 'Inter, Roboto, system-ui, -apple-system, sans-serif';
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, 16);
  ctx.clip();

  if (img) {
    const imgRatio = img.width / img.height;
    const boxRatio = w / h;
    let drawW = w;
    let drawH = h;
    let offsetX = x;
    let offsetY = y;
    if (imgRatio > boxRatio) {
      drawW = h * imgRatio;
      offsetX = x - (drawW - w) / 2;
    } else {
      drawH = w / imgRatio;
      offsetY = y - (drawH - h) / 2;
    }
    ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
  } else {
    ctx.fillStyle = '#16203A';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#F1F5F9';
    ctx.font = `700 28px ${fontStack}`;
    ctx.fillText(fallbackChannel, x + 28, y + h / 2 - 14);
    ctx.fillStyle = '#7DD3FC';
    ctx.font = `600 26px ${fontStack}`;
    ctx.fillText(`youtube.com/watch?v=${fallbackVideoId}`, x + 28, y + h / 2 + 28);
  }
  ctx.restore();

  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.5;
  drawRoundedRect(ctx, x, y, w, h, 16);
  ctx.stroke();
}

function renderMarketOverviewCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  report: SavedReport,
  includeWatermark: boolean,
  creatorCredit: string
) {
  drawCleanCanvasBackground(ctx, width, height, includeWatermark, creatorCredit);

  const insight = deriveMarketOverviewInsight(report);
  const pad = 80;
  const contentW = width - pad * 2;
  const isPortrait = height > width;
  const isLandscape = width > height;

  const fontStack = 'Inter, Roboto, system-ui, -apple-system, sans-serif';
  const primaryText = '#F1F5F9';
  const secondaryText = '#CBD5E1';
  const electricBlue = '#3B82F6';

  const badgeW = drawApiSnapshotBadge(ctx, width - pad, pad, insight.isHistorical);
  const labelMaxW = contentW - badgeW - 24;

  if (isLandscape) {
    ctx.textAlign = 'left';
    drawEyebrowLabel(ctx, insight.label, pad, pad + 24, labelMaxW);

    ctx.fillStyle = primaryText;
    ctx.font = `800 58px ${fontStack}`;
    drawFittedSingleLine(ctx, insight.headlineLines[0], pad, pad + 96, contentW);
    drawFittedSingleLine(ctx, insight.headlineLines[1], pad, pad + 162, contentW);

    ctx.fillStyle = electricBlue;
    ctx.font = `900 172px ${fontStack}`;
    ctx.fillText(insight.heroValue, pad, 464);

    ctx.fillStyle = primaryText;
    ctx.font = `700 32px ${fontStack}`;
    drawFittedSingleLine(ctx, insight.heroSubtitle, pad, 516, 740);

    ctx.fillStyle = secondaryText;
    ctx.font = `500 24px ${fontStack}`;
    drawFittedSingleLine(ctx, insight.signalPrecisionNote, pad, 554, 740);

    const rightX = pad + 780;
    ctx.fillStyle = primaryText;
    ctx.font = `800 84px ${fontStack}`;
    ctx.fillText(insight.stat1Value, rightX, 455);
    ctx.fillStyle = secondaryText;
    ctx.font = `600 24px ${fontStack}`;
    ctx.fillText(insight.stat1Label, rightX, 495);

    ctx.fillStyle = primaryText;
    ctx.font = `800 84px ${fontStack}`;
    ctx.fillText(insight.stat2Value, rightX + 320, 455);
    ctx.fillStyle = secondaryText;
    ctx.font = `600 24px ${fontStack}`;
    ctx.fillText(insight.stat2Label, rightX + 320, 495);

    ctx.fillStyle = primaryText;
    ctx.font = `700 32px ${fontStack}`;
    drawFittedSingleLine(ctx, insight.takeaway, pad, 646, contentW);

    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(pad, 682);
    ctx.lineTo(width - pad, 682);
    ctx.stroke();

    ctx.fillStyle = secondaryText;
    ctx.font = `500 24px ${fontStack}`;
    drawFittedSingleLine(ctx, insight.footerLine, pad, 732, contentW);

    ctx.fillStyle = primaryText;
    ctx.font = `700 28px ${fontStack}`;
    ctx.fillText(`${creatorCredit} · Intel Engine Author`, pad, height - pad);
    return;
  }

  // 4:5 (1080x1350) & 1:1 (1200x1200)
  ctx.textAlign = 'left';
  drawEyebrowLabel(ctx, insight.label, pad, pad + 24, labelMaxW);

  const headlineSize = isPortrait ? 78 : 72;
  const headlineStep = isPortrait ? 88 : 82;
  ctx.fillStyle = primaryText;
  ctx.font = `800 ${headlineSize}px ${fontStack}`;
  drawFittedSingleLine(ctx, insight.headlineLines[0], pad, pad + 114, contentW);
  drawFittedSingleLine(ctx, insight.headlineLines[1], pad, pad + 114 + headlineStep, contentW);

  const heroSize = isPortrait ? 260 : 216;
  const heroY = isPortrait ? 574 : 496;
  ctx.fillStyle = electricBlue;
  ctx.font = `900 ${heroSize}px ${fontStack}`;
  drawFittedSingleLine(ctx, insight.heroValue, pad, heroY, contentW);

  const subSize = isPortrait ? 38 : 34;
  const subY = heroY + (isPortrait ? 68 : 56);
  ctx.fillStyle = primaryText;
  ctx.font = `700 ${subSize}px ${fontStack}`;
  drawFittedSingleLine(ctx, insight.heroSubtitle, pad, subY, contentW);

  ctx.fillStyle = secondaryText;
  ctx.font = `500 24px ${fontStack}`;
  drawFittedSingleLine(ctx, insight.signalPrecisionNote, pad, subY + 40, contentW);

  const statNumSize = isPortrait ? 86 : 78;
  const statLabelSize = 24;
  const statY = isPortrait ? 848 : 732;
  const col2X = pad + Math.round(contentW * 0.48);

  ctx.fillStyle = primaryText;
  ctx.font = `800 ${statNumSize}px ${fontStack}`;
  ctx.fillText(insight.stat1Value, pad, statY);
  ctx.fillStyle = secondaryText;
  ctx.font = `600 ${statLabelSize}px ${fontStack}`;
  ctx.fillText(insight.stat1Label, pad, statY + 38);

  ctx.fillStyle = primaryText;
  ctx.font = `800 ${statNumSize}px ${fontStack}`;
  ctx.fillText(insight.stat2Value, col2X, statY);
  ctx.fillStyle = secondaryText;
  ctx.font = `600 ${statLabelSize}px ${fontStack}`;
  ctx.fillText(insight.stat2Label, col2X, statY + 38);

  const creditY = height - pad;
  ctx.fillStyle = secondaryText;
  ctx.font = `500 24px ${fontStack}`;
  const disclaimerLines = wrapLines(ctx, insight.footerLine, contentW, 2);
  const disclaimerLineH = 32;
  const footerStartY = creditY - 52 - (disclaimerLines.length - 1) * disclaimerLineH;
  const dividerY = footerStartY - 40;
  const takeawayY = dividerY - 36;

  ctx.fillStyle = primaryText;
  ctx.font = `700 32px ${fontStack}`;
  drawFittedSingleLine(ctx, insight.takeaway, pad, takeawayY, contentW);

  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(pad, dividerY);
  ctx.lineTo(width - pad, dividerY);
  ctx.stroke();

  ctx.fillStyle = secondaryText;
  ctx.font = `500 24px ${fontStack}`;
  disclaimerLines.forEach((line, idx) => {
    ctx.fillText(line, pad, footerStartY + idx * disclaimerLineH);
  });

  ctx.fillStyle = primaryText;
  ctx.font = `700 28px ${fontStack}`;
  ctx.fillText(`${creatorCredit} · Intel Engine Author`, pad, creditY);
}

/**
 * Rule 4 & Rule 7 Bar Chart:
 * - Strictly mutually exclusive 4 partitions (sponsored_video, ad_read, affiliate, Clean Video)
 * - ONE metric per chart: % of Snapshot Views (never mix video-count % inside view-share bars)
 * - Unfilled track: #16203A with 1px #334155 stroke
 */
function renderCommercialComparisonCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  report: SavedReport,
  includeWatermark: boolean,
  creatorCredit: string
) {
  drawCleanCanvasBackground(ctx, width, height, includeWatermark, creatorCredit);

  const stats = computeCommercialBreakdown(report);
  const disclaimer = buildApiFreshnessDisclaimer(report.createdAt);
  const isHistorical = isHistoricalSnapshot(report.createdAt);
  const pad = 80;
  const contentW = width - pad * 2;
  const isLandscape = width > height;
  const fontStack = 'Inter, Roboto, system-ui, -apple-system, sans-serif';

  const badgeW = drawApiSnapshotBadge(ctx, width - pad, pad, isHistorical);
  const labelMaxW = contentW - badgeW - 24;

  ctx.textAlign = 'left';
  drawEyebrowLabel(ctx, 'SIGNAL BREAKDOWN · MUTUALLY EXCLUSIVE', pad, pad + 24, labelMaxW);

  ctx.fillStyle = '#F1F5F9';
  ctx.font = `800 ${isLandscape ? 46 : 54}px ${fontStack}`;
  const titleLines = wrapLines(ctx, `${report.title}`, contentW, 2);
  titleLines.forEach((line, idx) => {
    ctx.fillText(line, pad, pad + 88 + idx * (isLandscape ? 54 : 62));
  });

  const captionY = pad + 88 + titleLines.length * (isLandscape ? 54 : 62) + 8;
  const viewsScaleCaption = `Bar = % of ${formatCompactNumber(stats.totalViews)} snapshot views (one signal per video; zero double-counting).`;
  ctx.fillStyle = '#CBD5E1';
  ctx.font = `500 24px ${fontStack}`;
  drawFittedSingleLine(ctx, viewsScaleCaption, pad, captionY, contentW);

  // Footer
  const authorY = height - pad;
  ctx.font = `500 24px ${fontStack}`;
  const disclaimerLines = wrapLines(ctx, disclaimer, contentW, 2);
  const footerStartY = authorY - 50 - (disclaimerLines.length - 1) * 32;
  const dividerY = footerStartY - 38;

  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(pad, dividerY);
  ctx.lineTo(width - pad, dividerY);
  ctx.stroke();

  ctx.fillStyle = '#CBD5E1';
  ctx.font = `500 24px ${fontStack}`;
  disclaimerLines.forEach((line, idx) => {
    ctx.fillText(line, pad, footerStartY + idx * 32);
  });
  ctx.fillStyle = '#F1F5F9';
  ctx.font = `700 28px ${fontStack}`;
  ctx.fillText(`${creatorCredit} · Intel Engine Author`, pad, authorY);

  const midTop = captionY + 34;
  const midBottom = dividerY - 24;

  const categories = [
    {
      label: 'Paid Placement (sponsored_video)',
      count: stats.sponsoredCount,
      views: stats.sponsoredViews,
      color: '#3B82F6',
    },
    {
      label: 'Ad Read Mention (ad_read)',
      count: stats.adReadCount,
      views: stats.adReadViews,
      color: '#38BDF8',
    },
    {
      label: 'Affiliate URL (affiliate)',
      count: stats.affiliateCount,
      views: stats.affiliateViews,
      color: '#10B981',
    },
    ...(stats.donationCount > 0
      ? [
          {
            label: 'Creator Donation Link (donation)',
            count: stats.donationCount,
            views: stats.donationViews,
            color: '#F59E0B',
          },
        ]
      : []),
    {
      label: 'Clean Videos (Text-only scan)',
      count: stats.cleanCount,
      views: stats.cleanViews,
      color: '#CBD5E1',
    },
  ].filter((c) => c.count > 0 || stats.totalVideos === 0);

  const listToRender =
    categories.length > 0
      ? categories
      : [
          {
            label: 'Paid Placement (sponsored_video)',
            count: stats.sponsoredCount,
            views: stats.sponsoredViews,
            color: '#3B82F6',
          },
        ];

  const grandViews = Math.max(1, stats.totalViews);
  const rowGap = 20;
  const rowH = Math.min(
    180,
    Math.floor((midBottom - midTop - rowGap * (listToRender.length - 1)) / listToRender.length)
  );

  listToRender.forEach((row, idx) => {
    const ry = midTop + idx * (rowH + rowGap);
    const viewShareLabel = formatExactSharePct(row.views, grandViews);

    ctx.fillStyle = '#F1F5F9';
    ctx.font = `700 ${isLandscape ? 28 : 28}px ${fontStack}`;
    drawFittedSingleLine(ctx, row.label, pad, ry + 32, contentW * 0.56);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#CBD5E1';
    ctx.font = `600 24px ${fontStack}`;
    ctx.fillText(
      `${row.count} videos · ${formatCompactNumber(row.views)} snapshot views`,
      width - pad,
      ry + 32
    );
    ctx.textAlign = 'left';

    const barY = ry + 48;
    const barH = Math.min(54, Math.max(38, rowH - 64));

    // Rule 7: unfilled track #16203A with 1px #334155 stroke
    ctx.fillStyle = '#16203A';
    drawRoundedRect(ctx, pad, barY, contentW, barH, 12);
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1;
    drawRoundedRect(ctx, pad, barY, contentW, barH, 12);
    ctx.stroke();

    const fillRatio = row.views / grandViews;
    const fillW = row.views <= 0 ? 0 : Math.max(10, Math.round(contentW * fillRatio));
    if (fillW > 0) {
      ctx.fillStyle = row.color;
      drawRoundedRect(ctx, pad, barY, fillW, barH, 12);
      ctx.fill();
    }

    ctx.font = `800 ${isLandscape ? 24 : 26}px ${fontStack}`;
    if (fillW >= 110) {
      ctx.fillStyle = '#0B1220';
      ctx.fillText(viewShareLabel, pad + 18, barY + barH / 2 + 9);
    } else {
      ctx.fillStyle = '#F1F5F9';
      ctx.fillText(viewShareLabel, pad + fillW + 14, barY + barH / 2 + 9);
    }
  });
}

async function renderCreatorSpotlightCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  options: VisualRenderOptions
) {
  const creatorCredit = options.creatorCredit || 'Olanrewaju Sodiq';
  const includeWatermark = options.includeWatermark !== false;
  drawCleanCanvasBackground(ctx, width, height, includeWatermark, creatorCredit);

  const report = options.report;
  const spotlights = pickSpotlightMentions(report);
  const targetMention =
    options.selectedMention ||
    (options.template === 'opportunity_spotlight'
      ? spotlights.topUntapped
      : options.template === 'evidence_spotlight'
      ? spotlights.topEvidence
      : spotlights.topEvidence || spotlights.topUntapped || null);

  const pad = 80;
  const contentW = width - pad * 2;
  const isLandscape = width > height;
  const fontStack = 'Inter, Roboto, system-ui, -apple-system, sans-serif';
  const disclaimer = buildApiFreshnessDisclaimer(report.createdAt);
  const isHistorical = isHistoricalSnapshot(report.createdAt);

  const signal = normalizeSignalType(
    targetMention?.type,
    targetMention?.hasAdsOrMonetization,
    targetMention?.snippet,
    targetMention?.brand
  );
  const isClean = !targetMention || signal === 'unsponsored';
  const isDonation = signal === 'donation';
  const accent = isClean ? '#10B981' : isDonation ? '#F59E0B' : '#3B82F6';
  const kicker =
    options.template === 'opportunity_spotlight' || isClean
      ? 'CLEAN VIDEO SPOTLIGHT · ZERO TEXT SIGNALS'
      : isDonation
      ? 'CREATOR DONATION LINK · NON-COMMERCIAL'
      : options.template === 'evidence_spotlight'
      ? `COMMERCIAL SIGNAL · ${signal.toUpperCase()}`
      : 'CREATOR EVIDENCE CARD';

  const badgeW = drawApiSnapshotBadge(ctx, width - pad, pad, isHistorical);
  const labelMaxW = contentW - badgeW - 24;

  ctx.textAlign = 'left';
  drawEyebrowLabel(ctx, kicker, pad, pad + 24, labelMaxW);

  // Footer
  const authorY = height - pad;
  ctx.font = `500 24px ${fontStack}`;
  const disclaimerLines = wrapLines(ctx, disclaimer, contentW, 2);
  const footerStartY = authorY - 50 - (disclaimerLines.length - 1) * 32;
  const dividerY = footerStartY - 38;

  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(pad, dividerY);
  ctx.lineTo(width - pad, dividerY);
  ctx.stroke();

  ctx.fillStyle = '#CBD5E1';
  ctx.font = `500 24px ${fontStack}`;
  disclaimerLines.forEach((line, idx) => {
    ctx.fillText(line, pad, footerStartY + idx * 32);
  });

  ctx.fillStyle = '#F1F5F9';
  ctx.font = `700 28px ${fontStack}`;
  ctx.fillText(`${creatorCredit} · Intel Engine Author`, pad, authorY);

  if (!targetMention) {
    ctx.fillStyle = '#F1F5F9';
    ctx.font = `700 34px ${fontStack}`;
    ctx.fillText('No verified external-brand or eligible clean records in this slice.', pad, pad + 140);
    return;
  }

  const sanitized = sanitizeBrandLabel(targetMention.brand, targetMention.channelName, signal);
  const displayBrand = isDonation
    ? 'Creator Donation / Tip Link (Excluded from Brands)'
    : sanitized.isSelfPromotion
    ? 'Self-Promotion (Excluded from External Brands)'
    : sanitized.isExternalBrand
    ? sanitized.label
    : 'Unattributed Commercial Signal';
  const validCode = isDonation ? null : sanitizePromoCode(targetMention.code);
  const avgDailyLifetime = computeMentionLifetimeAvgDailyViews(targetMention);
  const isEarlyVideo =
    typeof targetMention.daysSincePublished === 'number' && targetMention.daysSincePublished < 7;
  const crossNiche = detectCrossNicheArbitrage(report.category, targetMention.videoTitle);

  const thumbImg = await loadSafeThumbnail(targetMention.videoId);
  const topY = pad + 56;

  if (isLandscape) {
    const thumbW = 520;
    const thumbH = 292;
    drawThumbnailCard(ctx, thumbImg, pad, topY, thumbW, thumbH, targetMention.videoId, targetMention.channelName);

    const infoX = pad + thumbW + 40;
    const infoW = contentW - thumbW - 40;

    ctx.fillStyle = '#F1F5F9';
    ctx.font = `800 42px ${fontStack}`;
    drawFittedSingleLine(ctx, targetMention.channelName, infoX, topY + 40, infoW);

    ctx.fillStyle = '#CBD5E1';
    ctx.font = `600 26px ${fontStack}`;
    const vLines = wrapLines(ctx, targetMention.videoTitle, infoW, 2);
    vLines.forEach((l, i) => ctx.fillText(l, infoX, topY + 88 + i * 34));

    ctx.fillStyle = accent;
    ctx.font = `900 62px ${fontStack}`;
    drawFittedSingleLine(
      ctx,
      `${(targetMention.viewCount || 0).toLocaleString()} snapshot views`,
      infoX,
      topY + 216,
      infoW
    );

    ctx.fillStyle = '#CBD5E1';
    ctx.font = `600 24px ${fontStack}`;
    const signalSummary = isClean
      ? `${
          avgDailyLifetime !== null
            ? `${avgDailyLifetime.toLocaleString()} Avg Daily Views (Lifetime)${isEarlyVideo ? ' · Day-1 spike (<7d)' : ''} · `
            : ''
        }Clean Video`
      : `Signal (${signal}): ${displayBrand}${validCode ? ` · Code: ${validCode}` : ''}`;
    drawFittedSingleLine(ctx, signalSummary, infoX, topY + 266, infoW);

    const exY = topY + thumbH + 34;
    const excerpt = isClean
      ? `${crossNiche.framedSummary} ${TEXT_ONLY_CLEAN_DISCLAIMER}`
      : targetMention.snippet || '';
    ctx.fillStyle = '#F1F5F9';
    ctx.font = `500 26px ${fontStack}`;
    const exLines = wrapLines(ctx, excerpt, contentW, 2);
    exLines.forEach((l, i) => ctx.fillText(l, pad, exY + 24 + i * 34));

    const watchUrl =
      targetMention.hasExplicitTimestamp && targetMention.timestampSeconds > 0
        ? `youtube.com/watch?v=${targetMention.videoId}&t=${targetMention.timestampSeconds}s`
        : `youtube.com/watch?v=${targetMention.videoId}`;
    ctx.fillStyle = '#7DD3FC';
    ctx.font = `600 26px ${fontStack}`;
    drawFittedSingleLine(ctx, watchUrl, pad, dividerY - 24, contentW);
  } else {
    const thumbW = contentW;
    const thumbH = Math.round(contentW * 0.42);
    drawThumbnailCard(ctx, thumbImg, pad, topY, thumbW, thumbH, targetMention.videoId, targetMention.channelName);

    let curY = topY + thumbH + 50;
    ctx.fillStyle = '#F1F5F9';
    ctx.font = `800 44px ${fontStack}`;
    drawFittedSingleLine(ctx, targetMention.channelName, pad, curY, contentW);

    curY += 42;
    ctx.fillStyle = '#CBD5E1';
    ctx.font = `600 28px ${fontStack}`;
    const vLines = wrapLines(ctx, targetMention.videoTitle, contentW, 2);
    vLines.forEach((l, i) => ctx.fillText(l, pad, curY + i * 36));
    curY += vLines.length * 36 + 32;

    ctx.fillStyle = accent;
    ctx.font = `900 72px ${fontStack}`;
    drawFittedSingleLine(
      ctx,
      `${formatCompactNumber(targetMention.viewCount || 0)} snapshot views`,
      pad,
      curY,
      contentW
    );

    curY += 42;
    ctx.fillStyle = '#F1F5F9';
    ctx.font = `700 28px ${fontStack}`;
    const statusLine = isClean
      ? `${
          avgDailyLifetime !== null
            ? `${avgDailyLifetime.toLocaleString()} Avg Daily Views (Lifetime)${isEarlyVideo ? ' · Day-1 spike (<7d)' : ''} · `
            : ''
        }Clean Video`
      : `Signal (${signal}): ${displayBrand}${validCode ? ` · Code: ${validCode}` : ''}`;
    drawFittedSingleLine(ctx, statusLine, pad, curY, contentW);

    curY += 40;
    const excerpt = isClean
      ? `${crossNiche.framedSummary} ${TEXT_ONLY_CLEAN_DISCLAIMER}`
      : targetMention.snippet || '';
    if (excerpt && curY + 66 < dividerY - 56) {
      ctx.fillStyle = '#CBD5E1';
      ctx.font = `500 24px ${fontStack}`;
      const exLines = wrapLines(ctx, excerpt, contentW, 2);
      exLines.forEach((l, i) => ctx.fillText(l, pad, curY + i * 32));
    }

    const watchUrl =
      targetMention.hasExplicitTimestamp && targetMention.timestampSeconds > 0
        ? `youtube.com/watch?v=${targetMention.videoId}&t=${targetMention.timestampSeconds}s`
        : `youtube.com/watch?v=${targetMention.videoId}`;
    // Rule 7: Source URL 26px, #7DD3FC, plain sans-serif text
    ctx.fillStyle = '#7DD3FC';
    ctx.font = `600 26px ${fontStack}`;
    drawFittedSingleLine(ctx, watchUrl, pad, dividerY - 24, contentW);
  }
}

export async function renderReportVisualToPng(options: VisualRenderOptions): Promise<string> {
  const { width, height } = ASPECT_DIMENSIONS[options.aspectRatio];
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not acquire 2D canvas context');
  }

  const creatorCredit = (options.creatorCredit || 'Olanrewaju Sodiq').trim() || 'Olanrewaju Sodiq';
  const includeWatermark = options.includeWatermark !== false;

  if (options.template === 'market_overview') {
    renderMarketOverviewCanvas(ctx, width, height, options.report, includeWatermark, creatorCredit);
  } else if (options.template === 'commercial_comparison') {
    renderCommercialComparisonCanvas(ctx, width, height, options.report, includeWatermark, creatorCredit);
  } else {
    await renderCreatorSpotlightCanvas(ctx, width, height, {
      ...options,
      creatorCredit,
      includeWatermark,
    });
  }

  return canvas.toDataURL('image/png');
}

export interface XThreadSlide {
  tweetNumber: number;
  title: string;
  template: VisualTemplateId;
  mention?: Mention | null;
  caption: string;
}

export function buildXThreadVisualPack(report: SavedReport): XThreadSlide[] {
  const stats = computeCommercialBreakdown(report);
  const { topUntapped, secondUntapped, topEvidence } = pickSpotlightMentions(report);
  const disclaimer = buildApiFreshnessDisclaimer(report.createdAt);

  const topCross = topUntapped
    ? detectCrossNicheArbitrage(report.category, topUntapped.videoTitle)
    : null;

  return [
    {
      tweetNumber: 1,
      title: 'Market Overview Cover',
      template: 'market_overview',
      caption: `1/ API Snapshot: We audited ${stats.totalChannels.toLocaleString()} YouTube channels and ${stats.totalVideos.toLocaleString()} videos in ${
        report.category
      } (${formatCompactNumber(stats.totalViews)} snapshot views).\n\nMutually exclusive signals (sponsored_video > ad_read > affiliate > unsponsored):\n\n${disclaimer}`,
    },
    {
      tweetNumber: 2,
      title: topUntapped ? `Clean Video Spotlight: ${topUntapped.channelName}` : 'Clean Video Spotlight #1',
      template: 'opportunity_spotlight',
      mention: topUntapped,
      caption: topUntapped
        ? `2/ Clean Video Spotlight: ${topUntapped.channelName}\n\n"${topUntapped.videoTitle}" (${(
            topUntapped.viewCount || 0
          ).toLocaleString()} snapshot views).\n${topCross?.framedSummary || ''}\n${TEXT_ONLY_CLEAN_DISCLAIMER}\n\nVerify: https://youtube.com/watch?v=${topUntapped.videoId}`
        : `2/ Clean video spotlight. ${TEXT_ONLY_CLEAN_DISCLAIMER}`,
    },
    {
      tweetNumber: 3,
      title: secondUntapped ? `Creator Evidence: ${secondUntapped.channelName}` : 'Clean Video Spotlight #2',
      template: 'creator_evidence',
      mention: secondUntapped,
      caption: secondUntapped
        ? `3/ Creator snapshot: ${secondUntapped.channelName} (${(
            secondUntapped.viewCount || 0
          ).toLocaleString()} snapshot views on "${secondUntapped.videoTitle}").\n\nSource: https://youtube.com/watch?v=${secondUntapped.videoId}`
        : '3/ Second creator verified in the audit dataset.',
    },
    {
      tweetNumber: 4,
      title: 'Signal Breakdown Comparison',
      template: 'commercial_comparison',
      caption: `4/ Mutually exclusive signal breakdown across ${stats.totalVideos} audited videos:\n• sponsored_video: ${stats.sponsoredCount} (${formatCompactNumber(stats.sponsoredViews)} snapshot views)\n• ad_read: ${stats.adReadCount} (${formatCompactNumber(stats.adReadViews)} snapshot views)\n• affiliate: ${stats.affiliateCount} (${formatCompactNumber(stats.affiliateViews)} snapshot views)\n• Clean Videos (text-only scan): ${stats.cleanCount} (${formatCompactNumber(stats.cleanViews)} snapshot views)`,
    },
    {
      tweetNumber: 5,
      title: topEvidence ? `Evidence Spotlight: ${topEvidence.channelName}` : 'Evidence Spotlight',
      template: 'evidence_spotlight',
      mention: topEvidence,
      caption: topEvidence
        ? (() => {
                          const reclassified = reclassifyExcludedToUnsponsored(topEvidence.brand, topEvidence.type, topEvidence.hasAdsOrMonetization);
              const cleanedType = reclassified.isExcluded ? reclassified.type : topEvidence.type;
              const cleanedHasAds = reclassified.isExcluded ? reclassified.hasAdsOrMonetization : topEvidence.hasAdsOrMonetization;
              const sig = normalizeSignalType(topEvidence.type, topEvidence.hasAdsOrMonetization);
            const code = sanitizePromoCode(topEvidence.code);
            return `5/ Verifiable commercial evidence: ${topEvidence.channelName} (${(
              topEvidence.viewCount || 0
            ).toLocaleString()} snapshot views).\nSignal (${sig}): ${
              sanitizeBrandLabel(topEvidence.brand, topEvidence.channelName, sig).label
            }${code ? ` · Promo code: ${code}` : ''}\nSource: https://youtube.com/watch?v=${topEvidence.videoId}`;
          })()
        : '5/ Primary affiliate URL and paid placement evidence inspected from public descriptions.',
    },
    {
      tweetNumber: 6,
      title: 'Cross-Niche Arbitrage & Briefing CTA',
      template: 'market_overview',
      caption: `6/ AI brands can acquire attention in unsaturated verticals with less saturated placement inventory than saturated AI-niche videos.\n\nWant the sanitized CSV of verified YouTube links, external brands, and Clean Videos from "${report.title}"? Reply "REPORT".\n${disclaimer}\n\nCompiled by Olanrewaju Sodiq · Evergreen Intel Engine`,
    },
  ];
}
