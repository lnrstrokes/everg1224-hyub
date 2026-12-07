/**
 * AUDIENCE INTELLIGENCE REPORT — one scan, two readers.
 *
 * The same captured videos are read from both sides of the marketplace:
 *  - CREATORS: which videos are still unsold, and which brands are already
 *    buying in that space (so the pitch is grounded in observed activity).
 *  - BRANDS: which channels have unsold inventory, which are proven placement
 *    partners, and where a format or category is under-used.
 *
 * Every figure comes from the captured dataset. Nothing is estimated, no money
 * is projected, and a "clean" result means "no text commercial signal found",
 * never "this video is unmonetized".
 */

import { Lead, Mention } from '../types';
import {
  BrandCluster,
  ChannelOpportunityRow,
  TEXT_ONLY_CLEAN_DISCLAIMER,
  clusterMentionsByBrand,
  computeDualProductComparison,
  normalizeSignalType,
  reclassifyExcludedToUnsponsored,
} from './intelligence';

export type OpportunityAudience = 'creator' | 'brand';
export type OpportunityStrength = 'high' | 'medium' | 'watch';

export interface OpportunityHighlight {
  id: string;
  audience: OpportunityAudience;
  kind: string;
  subject: string;
  headline: string;
  evidence: string;
  action: string;
  strength: OpportunityStrength;
  url?: string;
}

export interface BrandDemandRow {
  brand: string;
  placements: number;
  channels: number;
  views: number;
  categories: string[];
  codes: string[];
  sampleUrl: string;
}

export interface CategoryStat {
  category: string;
  videos: number;
  cleanVideos: number;
  commercialVideos: number;
  affiliateVideos: number;
  sponsoredVideos: number;
  adReadVideos: number;
  views: number;
}

export interface ChannelShortlistRow {
  channelName: string;
  handle: string;
  segment: ChannelOpportunityRow['segment'];
  category: string;
  country: string;
  subscribers: number;
  cleanVideos: number;
  cleanViews: number;
  commercialVideos: number;
  avgViewsPerVideo: number;
  detectedBrands: string[];
  hasEmail: boolean;
  topVideoUrl?: string;
}

export interface AudienceIntelligenceReport {
  generatedAtUtc: string;
  scopeLabel: string;
  totals: {
    videos: number;
    channels: number;
    snapshotViews: number;
    externalBrands: number;
  };
  creators: {
    cleanVideos: number;
    cleanViews: number;
    channelsWithCleanInventory: number;
    brandsBuying: number;
    highlights: OpportunityHighlight[];
    brandDemand: BrandDemandRow[];
    categories: CategoryStat[];
  };
  brands: {
    cleanInventoryChannels: number;
    provenPartnerChannels: number;
    hybridChannels: number;
    activeBrands: number;
    highlights: OpportunityHighlight[];
    shortlist: ChannelShortlistRow[];
    categories: CategoryStat[];
  };
  caveats: string[];
}

function classifySignal(m: Mention) {
  const reclassified = reclassifyExcludedToUnsponsored(m.brand, m.type, m.hasAdsOrMonetization);
  const type = reclassified.isExcluded ? reclassified.type : m.type;
  const hasAds = reclassified.isExcluded ? reclassified.hasAdsOrMonetization : m.hasAdsOrMonetization;
  return normalizeSignalType(type, hasAds ?? m.hasAdsOrMonetization, m.snippet, m.brand);
}

function channelKey(m: Mention): string {
  return (m.channelId || m.channelName || '').trim().toLowerCase();
}

function formatCount(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

function formatCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(Math.round(n));
}

function strengthFromViews(views: number): OpportunityStrength {
  if (views >= 250_000) return 'high';
  if (views >= 25_000) return 'medium';
  return 'watch';
}

function categoryOf(m: Mention): string {
  return (m.category || '').trim() || 'Uncategorised';
}

export function buildAudienceIntelligenceReport(
  leads: Lead[],
  mentions: Mention[],
  options: { scopeLabel?: string; generatedAt?: Date } = {}
): AudienceIntelligenceReport {
  const generatedAt = options.generatedAt || new Date();

  const commercialMentions = mentions.filter((m) => {
    const signal = classifySignal(m);
    return signal === 'sponsored_video' || signal === 'ad_read' || signal === 'affiliate';
  });
  const cleanMentions = mentions.filter((m) => classifySignal(m) === 'unsponsored');

  const comparison = computeDualProductComparison(commercialMentions, cleanMentions, leads);

  // Channel metadata: category, top video, email availability.
  interface ChannelMeta {
    category: string;
    topVideoUrl?: string;
    topViews: number;
  }
  const channelMeta = new Map<string, ChannelMeta>();
  const categoryCountByChannel = new Map<string, Map<string, number>>();
  for (const m of mentions) {
    const key = channelKey(m);
    if (!key) continue;
    const views = m.viewCount || 0;
    const existing = channelMeta.get(key);
    if (!existing || views > existing.topViews) {
      channelMeta.set(key, { category: categoryOf(m), topVideoUrl: m.videoUrl, topViews: views });
    }
    const perChannel = categoryCountByChannel.get(key) || new Map<string, number>();
    const cat = categoryOf(m);
    perChannel.set(cat, (perChannel.get(cat) || 0) + 1);
    categoryCountByChannel.set(key, perChannel);
  }
  const dominantCategory = (key: string): string => {
    const perChannel = categoryCountByChannel.get(key);
    if (!perChannel) return 'Uncategorised';
    return Array.from(perChannel.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || 'Uncategorised';
  };

  // Category table.
  const categoryMap = new Map<string, CategoryStat>();
  for (const m of mentions) {
    const cat = categoryOf(m);
    const entry =
      categoryMap.get(cat) ||
      {
        category: cat,
        videos: 0,
        cleanVideos: 0,
        commercialVideos: 0,
        affiliateVideos: 0,
        sponsoredVideos: 0,
        adReadVideos: 0,
        views: 0,
      };
    const signal = classifySignal(m);
    entry.videos += 1;
    entry.views += m.viewCount || 0;
    if (signal === 'unsponsored') entry.cleanVideos += 1;
    if (signal === 'affiliate') entry.affiliateVideos += 1;
    if (signal === 'sponsored_video') entry.sponsoredVideos += 1;
    if (signal === 'ad_read') entry.adReadVideos += 1;
    if (signal !== 'unsponsored' && signal !== 'donation') entry.commercialVideos += 1;
    categoryMap.set(cat, entry);
  }
  const categories = Array.from(categoryMap.values()).sort((a, b) => b.videos - a.videos);
  const topCategory = categories[0];

  // Brand clusters (external brands only).
  const brandClusters = clusterMentionsByBrand(mentions).filter(
    (cluster) => cluster.isAttributed && cluster.brand !== 'Unattributed Commercial Signal'
  );

  const brandDemand: BrandDemandRow[] = brandClusters.map((cluster: BrandCluster) => ({
    brand: cluster.brand,
    placements: cluster.mentionCount,
    channels: cluster.channels.length,
    views: cluster.totalViews,
    categories: Array.from(
      new Set(cluster.placements.map((p) => (p.category || '').trim()).filter(Boolean))
    ),
    codes: cluster.codes,
    sampleUrl: cluster.placements[0]?.videoUrl || '',
  }));

  const brandByCategory = new Map<string, BrandCluster[]>();
  for (const cluster of brandClusters) {
    const cats = new Set(
      cluster.placements.map((p) => (p.category || '').trim()).filter(Boolean) as string[]
    );
    for (const cat of cats) {
      const list = brandByCategory.get(cat) || [];
      list.push(cluster);
      brandByCategory.set(cat, list);
    }
  }
  for (const list of brandByCategory.values()) {
    list.sort((a, b) => b.mentionCount - a.mentionCount || b.totalViews - a.totalViews);
  }

  const overallTopBrand = brandClusters[0];
  const categoryLabels = Array.from(
    new Set(mentions.map((m) => (m.category || '').trim()).filter(Boolean))
  ) as string[];

  // ---------------- CREATOR OPPORTUNITIES ----------------
  const creatorHighlights: OpportunityHighlight[] = [];

  const inventoryRows = comparison.opportunityMap
    .filter((row) => row.untappedVideos > 0)
    .sort((a, b) => b.untappedViews - a.untappedViews);

  for (const row of inventoryRows.slice(0, 5)) {
    const cat = dominantCategory(row.channelKey);
    const categoryTopBrand = brandByCategory.get(cat)?.[0];
    const brand = categoryTopBrand || overallTopBrand;
    const brandLine = brand
      ? ` ${brand.brand} already shows ${formatCount(brand.mentionCount)} placement(s) across ${
          brand.channels.length
        } channel(s) in this scan.`
      : '';
    creatorHighlights.push({
      id: `creator-inventory-${row.channelKey}`,
      audience: 'creator',
      kind: row.segment === 'overlapping_hybrid' ? 'Unsold slots on a monetized channel' : 'Unsold clean video',
      subject: row.channelName,
      headline: `${row.untappedVideos} clean video(s) · ${formatCompact(row.untappedViews)} snapshot views`,
      evidence: `No text commercial signal found in ${row.untappedVideos} of ${
        row.untappedVideos + row.adSpendVideos
      } captured video(s). Category: ${cat}.${brandLine} ${TEXT_ONLY_CLEAN_DISCLAIMER}`,
      action: brand
        ? `Pitch ${brand.brand} for a placement on this video — its existing buys prove budget in this space.`
        : `Add to your approved-contact list and pitch a brand that already appears in the ${cat} category.`,
      strength: strengthFromViews(row.untappedViews),
      url: row.topUntappedVideoUrl || row.topVideoUrl,
    });
  }

  // Affiliate-only channels: an affiliate mention proves the audience buys, but
  // no paid placement was detected in text — an upgrade conversation.
  const affiliateByChannel = new Map<string, { name: string; category: string; count: number; views: number; url?: string }>();
  for (const m of commercialMentions) {
    if (classifySignal(m) !== 'affiliate') continue;
    const key = channelKey(m);
    if (!key) continue;
    const existing = affiliateByChannel.get(key) || {
      name: m.channelName,
      category: categoryOf(m),
      count: 0,
      views: 0,
      url: m.videoUrl,
    };
    existing.count += 1;
    existing.views += m.viewCount || 0;
    affiliateByChannel.set(key, existing);
  }
  for (const [key, info] of Array.from(affiliateByChannel.entries()).slice(0, 3)) {
    creatorHighlights.push({
      id: `creator-affiliate-upgrade-${key}`,
      audience: 'creator',
      kind: 'Affiliate → sponsored upgrade',
      subject: info.name,
      headline: `${info.count} affiliate mention(s) · ${formatCompact(info.views)} snapshot views`,
      evidence: `Affiliate links/codes were detected, but no paid sponsored read or dedicated placement was found in text for this channel. Category: ${info.category}.`,
      action: `Offer a dedicated sponsored read alongside the affiliate link, so ${info.category} brands can buy the same audience directly.`,
      strength: strengthFromViews(info.views),
      url: info.url,
    });
  }

  // Brand demand in the category most represented in this scan.
  if (overallTopBrand && topCategory) {
    creatorHighlights.push({
      id: 'creator-brand-demand',
      audience: 'creator',
      kind: 'Brand demand in this niche',
      subject: overallTopBrand.brand,
      headline: `${formatCount(overallTopBrand.mentionCount)} placement(s) across ${
        overallTopBrand.channels.length
      } channel(s) in this scan`,
      evidence: `${overallTopBrand.brand} is the most frequent external brand detected, with ${formatCompact(
        overallTopBrand.totalViews
      )} snapshot views attached.${
        overallTopBrand.codes.length > 0
          ? ` Promo codes observed: ${overallTopBrand.codes.join(', ')}.`
          : ''
      } ${TEXT_ONLY_CLEAN_DISCLAIMER}`,
      action: `Use ${overallTopBrand.brand}'s existing reads as the reference format for your pitch, then propose the clean videos above as the next slot.`,
      strength: overallTopBrand.mentionCount >= 3 ? 'high' : 'medium',
      url: overallTopBrand.placements[0]?.videoUrl,
    });
  }

  // Category with the highest clean share = least saturated inventory in this scan.
  const cleanShareCandidates = categories.filter((c) => c.videos >= 3);
  const leastSaturated = cleanShareCandidates.sort(
    (a, b) => b.cleanVideos / b.videos - a.cleanVideos / a.videos
  )[0];
  if (leastSaturated && leastSaturated.cleanVideos > 0) {
    const share = Math.round((leastSaturated.cleanVideos / leastSaturated.videos) * 100);
    creatorHighlights.push({
      id: 'creator-category-gap',
      audience: 'creator',
      kind: 'Less saturated category',
      subject: leastSaturated.category,
      headline: `${share}% of captured videos show no text commercial signal`,
      evidence: `${leastSaturated.cleanVideos} of ${leastSaturated.videos} videos in ${leastSaturated.category} have no detected text commercial signal, versus ${formatCompact(
        leastSaturated.views
      )} snapshot views across the category.`,
      action: `Lead with ${leastSaturated.category} in your pitch deck: fewer detected placements means less competition for the same audience.`,
      strength: share >= 60 ? 'high' : 'medium',
    });
  }

  // ---------------- BRAND OPPORTUNITIES ----------------
  const brandHighlights: OpportunityHighlight[] = [];

  const untappedRows = comparison.opportunityMap
    .filter((row) => row.segment === 'no_detected_ads' && row.untappedVideos > 0)
    .sort((a, b) => b.untappedViews - a.untappedViews);
  for (const row of untappedRows.slice(0, 6)) {
    brandHighlights.push({
      id: `brand-untapped-${row.channelKey}`,
      audience: 'brand',
      kind: 'Unsold inventory',
      subject: row.channelName,
      headline: `${row.untappedVideos} clean video(s) · ${formatCompact(row.untappedViews)} snapshot views`,
      evidence: `No text commercial signal detected on ${row.untappedVideos} of ${
        row.untappedVideos + row.adSpendVideos
      } captured video(s); ${formatCompact(row.avgViewsPerVideo)} snapshot views per video on average. Category: ${dominantCategory(
        row.channelKey
      )}. ${TEXT_ONLY_CLEAN_DISCLAIMER}`,
      action: row.email
        ? 'Contact is on file — shortlist this channel for a first placement test.'
        : 'Shortlist this channel; add a contact before outreach.',
      strength: strengthFromViews(row.untappedViews),
      url: row.topUntappedVideoUrl || row.topVideoUrl,
    });
  }

  const hybridRows = comparison.opportunityMap
    .filter((row) => row.segment === 'overlapping_hybrid')
    .sort((a, b) => b.untappedViews - a.untappedViews);
  for (const row of hybridRows.slice(0, 3)) {
    brandHighlights.push({
      id: `brand-hybrid-${row.channelKey}`,
      audience: 'brand',
      kind: 'Warm partner with clean slots',
      subject: row.channelName,
      headline: `Already runs placements, with ${row.untappedVideos} clean video(s) left`,
      evidence: `${row.adSpendVideos} commercial video(s) alongside ${row.untappedVideos} with no text commercial signal${
        row.detectedBrands.length > 0 ? `; brands seen here: ${row.detectedBrands.slice(0, 4).join(', ')}` : ''
      }.`,
      action: `Expand an existing relationship instead of a cold test — offer the clean videos as the next slot.`,
      strength: strengthFromViews(row.untappedViews),
      url: row.topUntappedVideoUrl || row.topVideoUrl,
    });
  }

  const establishedRows = comparison.opportunityMap
    .filter((row) => row.segment === 'established_commercial')
    .sort((a, b) => b.adSpendViews - a.adSpendViews);
  for (const row of establishedRows.slice(0, 2)) {
    brandHighlights.push({
      id: `brand-proven-${row.channelKey}`,
      audience: 'brand',
      kind: 'Proven placement partner',
      subject: row.channelName,
      headline: `${row.adSpendVideos} commercial video(s) · ${formatCompact(row.adSpendViews)} snapshot views`,
      evidence: `Every captured video from this channel carries a text commercial signal${
        row.detectedBrands.length > 0 ? ` (${row.detectedBrands.slice(0, 4).join(', ')})` : ''
      }, so the format is already proven on this audience.`,
      action: 'Use as a benchmark partner: compare this channel against untapped options for the same category.',
      strength: strengthFromViews(row.adSpendViews),
      url: row.topAdVideoUrl || row.topVideoUrl,
    });
  }

  const affiliateOnlyCategory = categories
    .filter((c) => c.videos >= 3 && c.affiliateVideos > 0 && c.sponsoredVideos === 0 && c.adReadVideos === 0)
    .sort((a, b) => b.affiliateVideos - a.affiliateVideos)[0];
  if (affiliateOnlyCategory) {
    brandHighlights.push({
      id: 'brand-format-gap',
      audience: 'brand',
      kind: 'Format gap',
      subject: affiliateOnlyCategory.category,
      headline: `${affiliateOnlyCategory.affiliateVideos} affiliate video(s), 0 paid placements in text`,
      evidence: `In ${affiliateOnlyCategory.category}, affiliate activity is visible but no sponsored read or dedicated placement was detected across ${affiliateOnlyCategory.videos} captured videos.`,
      action: 'Test a sponsored read in this category: affiliates prove purchase intent, but paid inventory is not yet visible.',
      strength: 'medium',
    });
  }

  const multiChannelBrand = brandClusters
    .filter((b) => b.channels.length >= 2)
    .sort((a, b) => b.channels.length - a.channels.length || b.mentionCount - a.mentionCount)[0];
  if (multiChannelBrand) {
    brandHighlights.push({
      id: 'brand-incumbent',
      audience: 'brand',
      kind: 'Category incumbent',
      subject: multiChannelBrand.brand,
      headline: `${multiChannelBrand.channels.length} channels · ${formatCount(
        multiChannelBrand.mentionCount
      )} placement(s) in this scan`,
      evidence: `${multiChannelBrand.brand} is the most distributed external brand detected${
        multiChannelBrand.codes.length > 0 ? `, using codes ${multiChannelBrand.codes.join(', ')}` : ''
      }.`,
      action: `Position a counter-offer on the clean channels above, or target a category where ${multiChannelBrand.brand} is not yet present.`,
      strength: 'high',
    });
  }

  const shortlist: ChannelShortlistRow[] = comparison.opportunityMap
    .slice()
    .sort((a, b) => {
      const weight = { no_detected_ads: 0, overlapping_hybrid: 1, established_commercial: 2 } as const;
      return weight[a.segment] - weight[b.segment] || b.totalCapturedViews - a.totalCapturedViews;
    })
    .slice(0, 12)
    .map((row) => ({
      channelName: row.channelName,
      handle: row.handle,
      segment: row.segment,
      category: dominantCategory(row.channelKey),
      country: row.country,
      subscribers: row.subscribers,
      cleanVideos: row.untappedVideos,
      cleanViews: row.untappedViews,
      commercialVideos: row.adSpendVideos,
      avgViewsPerVideo: row.avgViewsPerVideo,
      detectedBrands: row.detectedBrands,
      hasEmail: Boolean(row.email),
      topVideoUrl: row.topUntappedVideoUrl || row.topVideoUrl || row.topAdVideoUrl,
    }));

  const uniqueChannels = new Set(mentions.map((m) => channelKey(m)).filter(Boolean)).size;
  const snapshotViews = mentions.reduce((sum, m) => sum + (m.viewCount || 0), 0);
  const channelsWithCleanInventory = new Set(
    inventoryRows.map((row) => row.channelKey)
  ).size;

  return {
    generatedAtUtc: generatedAt.toISOString(),
    scopeLabel: options.scopeLabel || (categoryLabels.length === 1 ? categoryLabels[0] : 'All captured categories'),
    totals: {
      videos: mentions.length,
      channels: uniqueChannels,
      snapshotViews,
      externalBrands: brandClusters.length,
    },
    creators: {
      cleanVideos: cleanMentions.length,
      cleanViews: cleanMentions.reduce((sum, m) => sum + (m.viewCount || 0), 0),
      channelsWithCleanInventory,
      brandsBuying: brandClusters.length,
      highlights: creatorHighlights,
      brandDemand: brandDemand.slice(0, 8),
      categories,
    },
    brands: {
      cleanInventoryChannels: untappedRows.length,
      provenPartnerChannels: establishedRows.length,
      hybridChannels: hybridRows.length,
      activeBrands: brandClusters.length,
      highlights: brandHighlights.slice(0, 10),
      shortlist,
      categories,
    },
    caveats: [
      TEXT_ONLY_CLEAN_DISCLAIMER,
      'Snapshot views are captured at scan time and are not guaranteed future reach.',
      'A "clean" video means no text commercial signal was found. It is not proof that a video is unmonetized, and it is not a brand-safety audit.',
      'No fees, CPMs or revenue are estimated anywhere in this report.',
      'Brand names are auto-extracted from text and may need a manual check before a pitch.',
    ],
  };
}

export function buildAudienceIntelligenceMarkdown(report: AudienceIntelligenceReport): string {
  const lines: string[] = [];
  const strengthLabel: Record<OpportunityStrength, string> = {
    high: 'High priority',
    medium: 'Medium priority',
    watch: 'Watch',
  };

  lines.push(`# Audience Intelligence Report — Creators & Brands`);
  lines.push('');
  lines.push(`**Scope:** ${report.scopeLabel}`);
  lines.push(`**Captured:** ${report.generatedAtUtc}`);
  lines.push(
    `**Dataset:** ${formatCount(report.totals.videos)} videos · ${formatCount(
      report.totals.channels
    )} channels · ${formatCount(report.totals.snapshotViews)} snapshot views · ${formatCount(
      report.totals.externalBrands
    )} external brands detected`
  );
  lines.push('');
  lines.push('## For creators');
  lines.push('');
  lines.push(
    `- Clean videos with no text commercial signal: **${report.creators.cleanVideos}** (${formatCount(
      report.creators.cleanViews
    )} snapshot views)`
  );
  lines.push(`- Channels with unsold clean inventory: **${report.creators.channelsWithCleanInventory}**`);
  lines.push(`- Brands already buying in this space: **${report.creators.brandsBuying}**`);
  lines.push('');
  for (const item of report.creators.highlights) {
    lines.push(`### ${item.kind} — ${item.subject}`);
    lines.push(`- **Opportunity:** ${item.headline} (${strengthLabel[item.strength]})`);
    lines.push(`- **Evidence:** ${item.evidence}`);
    lines.push(`- **Next step:** ${item.action}`);
    if (item.url) lines.push(`- **Reference video:** ${item.url}`);
    lines.push('');
  }
  if (report.creators.brandDemand.length > 0) {
    lines.push('### Brand demand observed');
    lines.push('');
    lines.push('| Brand | Placements | Channels | Snapshot views | Categories | Codes |');
    lines.push('| --- | --- | --- | --- | --- | --- |');
    for (const b of report.creators.brandDemand) {
      lines.push(
        `| ${b.brand} | ${b.placements} | ${b.channels} | ${formatCount(b.views)} | ${
          b.categories.join(', ') || 'n/a'
        } | ${b.codes.join(', ') || 'n/a'} |`
      );
    }
    lines.push('');
  }

  lines.push('## For brands');
  lines.push('');
  lines.push(`- Channels with unsold clean inventory: **${report.brands.cleanInventoryChannels}**`);
  lines.push(`- Channels already running placements: **${report.brands.provenPartnerChannels}**`);
  lines.push(`- Channels with both proven placements and clean slots: **${report.brands.hybridChannels}**`);
  lines.push(`- Active external brands detected: **${report.brands.activeBrands}**`);
  lines.push('');
  for (const item of report.brands.highlights) {
    lines.push(`### ${item.kind} — ${item.subject}`);
    lines.push(`- **Opportunity:** ${item.headline} (${strengthLabel[item.strength]})`);
    lines.push(`- **Evidence:** ${item.evidence}`);
    lines.push(`- **Next step:** ${item.action}`);
    if (item.url) lines.push(`- **Reference video:** ${item.url}`);
    lines.push('');
  }
  if (report.brands.shortlist.length > 0) {
    lines.push('### Channel shortlist');
    lines.push('');
    lines.push(
      '| Channel | Segment | Category | Clean videos | Clean views | Commercial videos | Detected brands | Contact |'
    );
    lines.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const row of report.brands.shortlist) {
      const segment =
        row.segment === 'no_detected_ads'
          ? 'Unsold inventory'
          : row.segment === 'overlapping_hybrid'
          ? 'Proven + clean slots'
          : 'Proven partner';
      lines.push(
        `| ${row.channelName} | ${segment} | ${row.category} | ${row.cleanVideos} | ${formatCount(
          row.cleanViews
        )} | ${row.commercialVideos} | ${row.detectedBrands.slice(0, 4).join(', ') || 'n/a'} | ${
          row.hasEmail ? 'On file' : 'Not found'
        } |`
      );
    }
    lines.push('');
  }

  lines.push('## Method & limits');
  lines.push('');
  for (const caveat of report.caveats) {
    lines.push(`- ${caveat}`);
  }
  lines.push('');

  return lines.join('\n');
}
