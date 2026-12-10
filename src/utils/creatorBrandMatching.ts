import { Lead, Mention } from '../types';
import {
  clusterMentionsByBrand,
  computeDualProductComparison,
  normalizeSignalType,
  reclassifyExcludedToUnsponsored,
} from './intelligence';

export type MatchStatus = 'new' | 'contacted' | 'in_conversation' | 'closed' | 'dismissed';

export interface CreatorBrandMatch {
  id: string;
  brand: string;
  brandPlacements: number;
  brandChannels: number;
  channelName: string;
  channelKey: string;
  handle: string;
  country: string;
  regionTier: number;
  subscribers: number;
  dailyViews: number;
  email: string | null;
  cleanVideos: number;
  cleanViews: number;
  commercialVideos: number;
  detectedBrands: string[];
  category: string;
  score: number;
  reasons: string[];
  referenceUrl?: string;
  alreadyPartner: boolean;
}

function classifySignal(m: Mention) {
  const reclassified = reclassifyExcludedToUnsponsored(m.brand, m.type, m.hasAdsOrMonetization);
  const type = reclassified.isExcluded ? reclassified.type : m.type;
  const hasAds = reclassified.isExcluded ? reclassified.hasAdsOrMonetization : m.hasAdsOrMonetization;
  return normalizeSignalType(type, hasAds ?? m.hasAdsOrMonetization, m.snippet, m.brand);
}

function dominantCategoryForChannel(mentions: Mention[], channelKey: string): string {
  const counts = new Map<string, number>();
  for (const m of mentions) {
    const k = (m.channelId || m.channelName || '').trim().toLowerCase();
    if (k !== channelKey) continue;
    const cat = (m.category || '').trim() || 'Uncategorised';
    counts.set(cat, (counts.get(cat) || 0) + 1);
  }
  if (counts.size === 0) return 'Uncategorised';
  return Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0][0];
}

function brandCategories(brand: ReturnType<typeof clusterMentionsByBrand>[number]): Set<string> {
  const cats = new Set<string>();
  for (const p of brand.placements) {
    const c = (p.category || '').trim();
    if (c) cats.add(c);
  }
  return cats;
}

/**
 * Builds a ranked list of creator-brand opportunities: brands that already buy
 * in a space, paired with creators who have clean (unsold) inventory in that
 * space. Evidence only; no financial claims.
 */
export function buildCreatorBrandMatches(leads: Lead[], mentions: Mention[]): CreatorBrandMatch[] {
  if (mentions.length === 0) return [];

  const commercialMentions = mentions.filter((m) => {
    const s = classifySignal(m);
    return s === 'sponsored_video' || s === 'ad_read' || s === 'affiliate';
  });
  const cleanMentions = mentions.filter((m) => classifySignal(m) === 'unsponsored');

  const comparison = computeDualProductComparison(commercialMentions, cleanMentions, leads);

  const brandClusters = clusterMentionsByBrand(mentions).filter(
    (c) => c.isAttributed && c.brand !== 'Unattributed Commercial Signal'
  );

  // Pre-compute the dominant category per channel once, instead of re-scanning
  // the mention list for every brand x channel pair.
  const categoryByChannel = new Map<string, string>();
  for (const row of comparison.opportunityMap) {
    categoryByChannel.set(row.channelKey, dominantCategoryForChannel(mentions, row.channelKey));
  }

  const matches: CreatorBrandMatch[] = [];

  for (const row of comparison.opportunityMap) {
    if (row.untappedVideos <= 0) continue;
    const channelKey = row.channelKey;
    const category = categoryByChannel.get(channelKey) || 'Uncategorised';
    const channelCats = new Set([category]);

    for (const brand of brandClusters) {
      const alreadyPartner = row.detectedBrands.includes(brand.brand);
      const bCats = brandCategories(brand);
      const categoryOverlap = Array.from(bCats).some((c) => channelCats.has(c)) || bCats.size === 0;

      // Score components (0-100).
      let score = 0;
      const reasons: string[] = [];

      const cleanViewScore = Math.min(40, Math.round(row.untappedViews / 5000));
      score += cleanViewScore;
      if (row.untappedViews >= 25000) reasons.push(`${row.untappedViews.toLocaleString()} clean snapshot views`);

      const brandScore = Math.min(25, brand.mentionCount * 4 + brand.channels.length * 3);
      score += brandScore;
      if (brand.mentionCount >= 2) reasons.push(`${brand.brand} has ${brand.mentionCount} placement(s) in this scan`);

      if (row.email) {
        score += 15;
        reasons.push('Contact on file');
      }

      if (categoryOverlap) {
        score += 15;
        reasons.push(`Category overlap (${category})`);
      } else {
        score += 3;
      }

      if (row.regionTier === 1) {
        score += 5;
        reasons.push('Tier 1 region');
      }

      if (alreadyPartner) {
        score = Math.max(0, score - 10);
        reasons.push('Already a partner (expansion opportunity)');
      }

      score = Math.min(100, Math.max(0, score));

      if (score < 20) continue;

      matches.push({
        id: `match_${brand.brand}_${channelKey}`.replace(/[^a-zA-Z0-9_]/g, '_'),
        brand: brand.brand,
        brandPlacements: brand.mentionCount,
        brandChannels: brand.channels.length,
        channelName: row.channelName,
        channelKey,
        handle: row.handle,
        country: row.country,
        regionTier: row.regionTier,
        subscribers: row.subscribers,
        dailyViews: row.dailyViews,
        email: row.email,
        cleanVideos: row.untappedVideos,
        cleanViews: row.untappedViews,
        commercialVideos: row.adSpendVideos,
        detectedBrands: row.detectedBrands,
        category,
        score,
        reasons,
        referenceUrl: brand.placements[0]?.videoUrl || row.topUntappedVideoUrl || row.topVideoUrl,
        alreadyPartner,
      });
    }
  }

  // Dedupe by id, sort by score desc, cap.
  const seen = new Set<string>();
  const deduped = matches.filter((m) => {
    if (seen.has(m.id)) return false;
    seen.add(m.id);
    return true;
  });

  deduped.sort((a, b) => b.score - a.score || b.cleanViews - a.cleanViews);
  return deduped.slice(0, 80);
}
