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
