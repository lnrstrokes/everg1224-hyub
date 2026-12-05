import { Lead, Mention, CpmSettings } from '../types';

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
  label: 'Viral / Rising' | 'Healthy' | 'Declining' | 'Dead / Low Reach' | 'Viral / Hidden Subs' | 'Emerging';
  badgeClass: string;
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
  type: string;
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
  spendTier: 'Aggressive Spend' | 'Multi-Creator' | 'Creator-Specific / Testing';
  counterStrategy: string;
  sampleUrl: string;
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
        pitchRecommendation: `Bundled ${channels.length}-channel package (${combinedDailyViews.toLocaleString()} daily views)`,
      };
    })
    .sort((a, b) => b.channels.length - a.channels.length || b.combinedDailyViews - a.combinedDailyViews);
}

export function calculateVelocityRatio(lead: Lead): VelocityClassification {
  const subs = lead.subscribers || 0;
  const daily = lead.dailyViews || 0;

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
}

export function clusterMentionsByBrand(mentions: Mention[]): BrandCluster[] {
  const paidMentions = mentions.filter((m) => m.hasAdsOrMonetization && m.type !== 'unsponsored');
  const map = new Map<string, BrandCluster>();

  for (const m of paidMentions) {
    const isAttributed = Boolean(
      m.brand &&
        !m.brand.includes('Needs YOUTUBE_API_KEY') &&
        !m.brand.includes('Needs YouTube Key') &&
        m.brand !== 'Sponsor / Affiliate Detected' &&
        m.brand !== 'None (No Ads)'
    );
    const brandName = isAttributed ? m.brand : 'Unattributed Sponsor / Affiliate Signal';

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
    entry.adTypes[m.type] = (entry.adTypes[m.type] || 0) + 1;
    if (m.code && !entry.codes.includes(m.code)) entry.codes.push(m.code);
    if (!entry.channels.includes(m.channelName)) entry.channels.push(m.channelName);
    entry.placements.push(m);
  }

  return Array.from(map.values())
    .map((cluster) => ({
      ...cluster,
      avgViews: cluster.mentionCount > 0 ? Math.round(cluster.totalViews / cluster.mentionCount) : 0,
      placements: [...cluster.placements].sort((a, b) => (b.viewCount || 0) - (a.viewCount || 0)),
    }))
    .sort((a, b) => b.totalViews - a.totalViews || b.mentionCount - a.mentionCount);
}

const FORMAT_META: Record<string, { label: string; colorClass: string }> = {
  affiliate: { label: 'Affiliate Link', colorClass: 'bg-emerald-500' },
  sponsored_video: { label: 'Sponsored Video', colorClass: 'bg-blue-500' },
  co_branding: { label: 'Co-Branding', colorClass: 'bg-purple-500' },
  ad_read: { label: 'Ad Read', colorClass: 'bg-cyan-500' },
  product_placement: { label: 'Product Placement', colorClass: 'bg-amber-500' },
};

export function computeAdFormatBreakdown(mentions: Mention[]): AdFormatMetric[] {
  const paid = mentions.filter((m) => m.hasAdsOrMonetization && m.type !== 'unsponsored');
  const totalsByType = new Map<string, { count: number; totalViews: number }>();

  for (const m of paid) {
    const cur = totalsByType.get(m.type) || { count: 0, totalViews: 0 };
    cur.count += 1;
    cur.totalViews += m.viewCount || 0;
    totalsByType.set(m.type, cur);
  }

  const grandViews = Math.max(
    1,
    Array.from(totalsByType.values()).reduce((s, v) => s + v.totalViews, 0)
  );

  return Array.from(totalsByType.entries())
    .map(([type, data]) => ({
      type,
      label: FORMAT_META[type]?.label || type.replace('_', ' '),
      colorClass: FORMAT_META[type]?.colorClass || 'bg-indigo-500',
      count: data.count,
      totalViews: data.totalViews,
      sharePct: Math.round((data.totalViews / grandViews) * 100),
    }))
    .sort((a, b) => b.totalViews - a.totalViews || b.count - a.count);
}

export function analyzePromoCodes(mentions: Mention[]): PromoCodeIntel[] {
  const byBrand = new Map<string, { codes: Set<string>; count: number; views: number; url: string }>();

  for (const m of mentions) {
    if (!m.code) continue;
    const brandName =
      m.brand && m.brand !== 'None (No Ads)' && m.brand !== 'Sponsor / Affiliate Detected'
        ? m.brand
        : `${m.channelName} Sponsor`;
    const cur = byBrand.get(brandName) || { codes: new Set<string>(), count: 0, views: 0, url: m.videoUrl };
    cur.codes.add(m.code);
    cur.count += 1;
    cur.views += m.viewCount || 0;
    byBrand.set(brandName, cur);
  }

  return Array.from(byBrand.entries())
    .map(([brand, info]) => {
      const codes = Array.from(info.codes);
      const spendTier: PromoCodeIntel['spendTier'] =
        codes.length >= 2 || info.count >= 3
          ? 'Aggressive Spend'
          : info.count === 2
          ? 'Multi-Creator'
          : 'Creator-Specific / Testing';
      const counterStrategy =
        spendTier === 'Aggressive Spend'
          ? 'Pitch competitor with exclusive higher-discount landing code & multi-video bundle'
          : spendTier === 'Multi-Creator'
          ? 'Offer competing brand priority placement across unmonetized creators in same niche'
          : 'Counter with risk-free affiliate CPA + exclusive creator vanity code';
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
    dailyMinSpend: Math.round((t.dailyViews / 1000) * t.minCpm),
    dailyMaxSpend: Math.round((t.dailyViews / 1000) * t.maxCpm),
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
    p1Channels.add(entry.channelKey);
    p1Views += views;
    entry.adSpendVideos += 1;
    entry.adSpendViews += views;
    if (
      m.brand &&
      m.brand !== 'None (No Ads)' &&
      m.brand !== 'Sponsor / Affiliate Detected' &&
      !m.brand.includes('Needs ')
    ) {
      entry.detectedBrands.add(m.brand);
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

  const p1Avg = adSpendMentions.length > 0 ? Math.round(p1Views / adSpendMentions.length) : 0;
  const p2Avg = untappedMentions.length > 0 ? Math.round(p2Views / untappedMentions.length) : 0;

  return {
    product1: {
      label: labels.product1Label || 'Advertising Intelligence (Ad Spend)',
      channelsCount: p1Channels.size,
      videosCount: adSpendMentions.length,
      totalViews: p1Views,
      avgViewsPerVideo: p1Avg,
    },
    product2: {
      label: labels.product2Label || 'Untapped Creator Intelligence (No Ads)',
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
    opportunityMap,
  };
}

