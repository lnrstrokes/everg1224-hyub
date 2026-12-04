import React, { useState } from 'react';
import { Lead, Mention, Quotas, DateWindow } from '../types';
import {
  TrendingUp,
  BarChart3,
  ShieldCheck,
  Tag,
  Gem,
  ArrowUpDown,
  Filter,
  ExternalLink,
  Calendar,
  Send,
} from 'lucide-react';

interface MarketViewProps {
  leads: Lead[];
  mentions: Mention[];
  quotas: Quotas;
  onJumpToUntapped: () => void;
  onJumpToBrandPitch: () => void;
}

interface BrandStats {
  brand: string;
  mentionCount: number;
  totalViews: number;
  avgViews: number;
  adTypes: Record<string, number>;
  codes: string[];
  channels: Set<string>;
  topVideoUrl: string;
}

export function matchesDateWindow(daysSincePublished: number | undefined, dateWindow: DateWindow): boolean {
  if (dateWindow === 'all') return true;
  const days = typeof daysSincePublished === 'number' ? daysSincePublished : 0;
  if (dateWindow === '30d') return days <= 30;
  if (dateWindow === '60d') return days <= 60;
  if (dateWindow === '90d') return days <= 90;
  if (dateWindow === 'older_90d') return days > 90;
  return true;
}

export const MarketView: React.FC<MarketViewProps> = ({
  leads,
  mentions,
  quotas,
  onJumpToUntapped,
  onJumpToBrandPitch,
}) => {
  const [dateWindow, setDateWindow] = useState<DateWindow>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [adTypeFilter, setAdTypeFilter] = useState<string>('');
  const [sortBy, setSortBy] = useState<'views' | 'mentions' | 'avgViews' | 'name'>('views');

  const categories = Array.from(new Set(mentions.map((m) => m.category).filter(Boolean))) as string[];

  const dateFilteredMentions = mentions.filter((m) => {
    const matchDate = matchesDateWindow(m.daysSincePublished, dateWindow);
    const matchCat = categoryFilter ? m.category === categoryFilter : true;
    return matchDate && matchCat;
  });

  const paidMentions = dateFilteredMentions.filter((m) => m.hasAdsOrMonetization && m.type !== 'unsponsored');
  const untappedVideos = dateFilteredMentions.filter((m) => !m.hasAdsOrMonetization || m.type === 'unsponsored');
  const untappedViews = untappedVideos.reduce((acc, m) => acc + (m.viewCount || 0), 0);
  const totalSponsoredViews = paidMentions.reduce((acc, m) => acc + (m.viewCount || 0), 0);

  const brandMap = new Map<string, BrandStats>();
  for (const m of paidMentions) {
    if (adTypeFilter && m.type !== adTypeFilter) continue;

    const brandName =
      m.brand && !m.brand.includes('Needs YOUTUBE_API_KEY') && m.brand !== 'None (No Ads)'
        ? m.brand
        : 'Sponsor / Affiliate Link';

    if (!brandMap.has(brandName)) {
      brandMap.set(brandName, {
        brand: brandName,
        mentionCount: 0,
        totalViews: 0,
        avgViews: 0,
        adTypes: {},
        codes: [],
        channels: new Set<string>(),
        topVideoUrl: m.videoUrl,
      });
    }

    const entry = brandMap.get(brandName)!;
    entry.mentionCount += 1;
    entry.totalViews += m.viewCount || 0;
    entry.adTypes[m.type] = (entry.adTypes[m.type] || 0) + 1;
    if (m.code && !entry.codes.includes(m.code)) entry.codes.push(m.code);
    entry.channels.add(m.channelName);
  }

  const brandLeaderboard = Array.from(brandMap.values()).map((b) => ({
    ...b,
    avgViews: b.mentionCount > 0 ? Math.round(b.totalViews / b.mentionCount) : 0,
  }));

  if (sortBy === 'views') {
    brandLeaderboard.sort((a, b) => b.totalViews - a.totalViews || b.mentionCount - a.mentionCount);
  } else if (sortBy === 'mentions') {
    brandLeaderboard.sort((a, b) => b.mentionCount - a.mentionCount || b.totalViews - a.totalViews);
  } else if (sortBy === 'avgViews') {
    brandLeaderboard.sort((a, b) => b.avgViews - a.avgViews);
  } else if (sortBy === 'name') {
    brandLeaderboard.sort((a, b) => a.brand.localeCompare(b.brand));
  }

  const maxBrandViews = Math.max(1, ...brandLeaderboard.map((b) => b.totalViews));

  // Country distribution from date-filtered leads
  const dateFilteredLeads = leads.filter((l) => {
    const matchDate = matchesDateWindow(l.daysSincePublished, dateWindow);
    const matchCat = categoryFilter ? l.niche === categoryFilter : true;
    return matchDate && matchCat;
  });

  const countryCounts = new Map<string, number>();
  for (const l of dateFilteredLeads) {
    const c = l.country || 'Unknown';
    countryCounts.set(c, (countryCounts.get(c) || 0) + 1);
  }
  const totalLeads = Math.max(1, dateFilteredLeads.length);
  const countryList = Array.from(countryCounts.entries())
    .map(([country, count]) => ({
      country,
      count,
      pct: Math.round((count / totalLeads) * 100),
    }))
    .sort((a, b) => b.count - a.count);

  const promoCodes = Array.from(new Set(dateFilteredMentions.map((m) => m.code).filter(Boolean))) as string[];

  const formatViews = (v: number) => {
    if (v >= 1000000) return `${(v / 1000000).toFixed(2)}M`;
    if (v >= 1000) return `${(v / 1000).toFixed(1)}K`;
    return String(v);
  };

  return (
    <div className="space-y-6">
      {/* Header + Date Window & Category Controls */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-cyan-400" />
            <h2 className="text-lg sm:text-xl font-bold text-white">Competitor Brand Ad Spend &amp; Market Intelligence</h2>
          </div>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Track total views brands spent sponsoring across 30/60/90-day windows and pitch untapped traffic to competing brands.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 bg-slate-950/90 border border-slate-800 rounded-xl px-3 py-2">
            <Calendar className="w-3.5 h-3.5 text-cyan-400" />
            <select
              value={dateWindow}
              onChange={(e) => setDateWindow(e.target.value as DateWindow)}
              className="bg-transparent text-xs text-white focus:outline-none"
            >
              <option value="all" className="bg-slate-900">All Dates ({mentions.length})</option>
              <option value="30d" className="bg-slate-900">Last 30 Days</option>
              <option value="60d" className="bg-slate-900">Last 60 Days</option>
              <option value="90d" className="bg-slate-900">Last 90 Days</option>
              <option value="older_90d" className="bg-slate-900">90+ Days (Evergreen Archive)</option>
            </select>
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="bg-slate-950/90 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <div className="px-3 py-2 rounded-xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-300 text-xs font-semibold">
            {quotas.discovery_runs} Batches Run
          </div>
        </div>
      </div>

      {/* Competitor Spend vs Untapped Evergreen Overview */}
      {mentions.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-slate-900/60 backdrop-blur-md rounded-xl border border-slate-800 p-5">
            <div className="text-xs text-slate-400 uppercase font-medium">Brands Sponsoring in Window</div>
            <div className="text-2xl font-black text-white mt-1">{brandLeaderboard.length}</div>
            <div className="text-xs text-blue-400 mt-1">{paidMentions.length} paid integrations tracked</div>
          </div>

          <div className="bg-slate-900/60 backdrop-blur-md rounded-xl border border-slate-800 p-5">
            <div className="text-xs text-slate-400 uppercase font-medium">Total Views Brands Spent On</div>
            <div className="text-2xl font-black text-white mt-1">{formatViews(totalSponsoredViews)}</div>
            <div className="text-xs text-slate-400 mt-1">Competitive spend benchmark for B2B pitches</div>
          </div>

          <div className="bg-gradient-to-br from-emerald-950/60 to-slate-900/80 backdrop-blur-md rounded-xl border border-emerald-500/30 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-xs text-emerald-300 uppercase font-bold flex items-center gap-1.5">
                <Gem className="w-3.5 h-3.5" /> Untapped Views (No Ads)
              </div>
              <div className="text-2xl font-black text-white mt-1">{formatViews(untappedViews)}</div>
              <div className="text-xs text-emerald-400/90 mt-1">{untappedVideos.length} unmonetized videos</div>
            </div>
            <div className="flex flex-row sm:flex-col gap-2 shrink-0">
              {untappedVideos.length > 0 && (
                <>
                  <button
                    onClick={onJumpToUntapped}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-sm transition-all"
                  >
                    View Videos →
                  </button>
                  <button
                    onClick={onJumpToBrandPitch}
                    className="flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-sm transition-all"
                  >
                    <Send className="w-3 h-3" /> Pitch Brands
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {dateFilteredMentions.length === 0 ? (
        <div className="bg-slate-900/40 border border-slate-800 rounded-2xl p-12 text-center">
          <h3 className="text-lg font-bold text-white">No market signals in this timeframe/category</h3>
          <p className="text-sm text-slate-400 mt-1">
            Run another 50–100 video batch above (or switch to All Dates) to populate competitor brand spend &amp; untapped views.
          </p>
        </div>
      ) : (
        <>
          {/* Clean Brand Leaderboard Section */}
          <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 overflow-hidden shadow-sm">
            <div className="p-5 border-b border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-blue-400" /> Brand Leaderboard (Mentions, Total Views &amp; Ad Types)
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Valuable competitive intel showing exact total views each brand bought across ad formats.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex items-center gap-1.5 bg-slate-950/80 border border-slate-800 rounded-xl px-3 py-1.5">
                  <Filter className="w-3.5 h-3.5 text-slate-400" />
                  <select
                    value={adTypeFilter}
                    onChange={(e) => setAdTypeFilter(e.target.value)}
                    className="bg-transparent text-xs text-white focus:outline-none"
                  >
                    <option value="" className="bg-slate-900">All Ad Types</option>
                    <option value="sponsored_video" className="bg-slate-900">Sponsored Video</option>
                    <option value="ad_read" className="bg-slate-900">Ad Read</option>
                    <option value="affiliate" className="bg-slate-900">Affiliate Link</option>
                    <option value="product_placement" className="bg-slate-900">Product Placement</option>
                    <option value="co_branding" className="bg-slate-900">Co-Branding</option>
                  </select>
                </div>

                <div className="flex items-center gap-1.5 bg-slate-950/80 border border-slate-800 rounded-xl px-3 py-1.5">
                  <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as any)}
                    className="bg-transparent text-xs text-white focus:outline-none"
                  >
                    <option value="views" className="bg-slate-900">Sort: Total Views</option>
                    <option value="mentions" className="bg-slate-900">Sort: Most Mentions</option>
                    <option value="avgViews" className="bg-slate-900">Sort: Avg Views/Video</option>
                    <option value="name" className="bg-slate-900">Sort: Brand Name (A–Z)</option>
                  </select>
                </div>
              </div>
            </div>

            {brandLeaderboard.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-400">
                No paid brand integrations matched this filter in the selected timeframe.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 bg-slate-950/50 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      <th className="py-3.5 px-4">Brand / Sponsor</th>
                      <th className="py-3.5 px-4">Mentions</th>
                      <th className="py-3.5 px-4">Total Sponsored Views</th>
                      <th className="py-3.5 px-4">Avg Views / Mention</th>
                      <th className="py-3.5 px-4">Ad Types Used</th>
                      <th className="py-3.5 px-4">Promo Codes</th>
                      <th className="py-3.5 px-4">Sample</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 text-sm">
                    {brandLeaderboard.map((b) => {
                      const barPct = Math.max(6, Math.round((b.totalViews / maxBrandViews) * 100));
                      return (
                        <tr key={b.brand} className="hover:bg-slate-800/30 transition-all">
                          <td className="py-4 px-4">
                            <div className="font-bold text-white">{b.brand}</div>
                            <div className="text-xs text-slate-400">
                              {b.channels.size} creator{b.channels.size > 1 ? 's' : ''}
                            </div>
                          </td>
                          <td className="py-4 px-4">
                            <span className="px-2.5 py-1 rounded-lg bg-blue-500/10 text-blue-300 border border-blue-500/20 font-bold text-xs whitespace-nowrap">
                              {b.mentionCount} mention{b.mentionCount > 1 ? 's' : ''}
                            </span>
                          </td>
                          <td className="py-4 px-4 min-w-[170px]">
                            <div className="font-bold text-white">{formatViews(b.totalViews)} views</div>
                            <div className="h-1.5 w-full bg-slate-800 rounded-full mt-1.5 overflow-hidden">
                              <div className="h-full bg-blue-500 rounded-full" style={{ width: `${barPct}%` }} />
                            </div>
                          </td>
                          <td className="py-4 px-4 font-semibold text-slate-200 whitespace-nowrap">
                            {formatViews(b.avgViews)}
                          </td>
                          <td className="py-4 px-4">
                            <div className="flex flex-wrap gap-1.5">
                              {Object.entries(b.adTypes).map(([typeKey, cnt]) => (
                                <span
                                  key={typeKey}
                                  className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-indigo-500/10 text-indigo-300 border border-indigo-500/20 capitalize whitespace-nowrap"
                                >
                                  {typeKey.replace('_', ' ')} ({cnt})
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="py-4 px-4">
                            {b.codes.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {b.codes.map((c) => (
                                  <span key={c} className="px-2 py-0.5 rounded bg-slate-950 border border-slate-700 font-mono text-[11px] text-cyan-300">
                                    {c}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span className="text-xs text-slate-500">—</span>
                            )}
                          </td>
                          <td className="py-4 px-4">
                            <a
                              href={b.topVideoUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-400 hover:text-blue-300"
                            >
                              <span>Watch</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Geographic Breakdown & Promo Codes */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-6 space-y-4">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400" /> Channel Country Breakdown
              </h3>
              <div className="space-y-3.5 pt-1">
                {countryList.map((d) => (
                  <div key={d.country} className="space-y-1.5">
                    <div className="flex justify-between text-xs font-semibold">
                      <span className="text-white">{d.country}</span>
                      <span className="text-emerald-400">
                        {d.count} channel{d.count > 1 ? 's' : ''} ({d.pct}%)
                      </span>
                    </div>
                    <div className="h-2 w-full bg-slate-950 rounded-full overflow-hidden">
                      <div style={{ width: `${d.pct}%` }} className="bg-emerald-500 h-full rounded-full" />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-6 space-y-4">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Tag className="w-4 h-4 text-blue-400" /> Extracted Promotional Codes ({promoCodes.length})
              </h3>
              {promoCodes.length === 0 ? (
                <div className="text-xs text-slate-400">
                  No explicit promo codes found in this timeframe/category.
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {promoCodes.map((code) => (
                    <div
                      key={code}
                      className="px-3 py-1.5 rounded-xl bg-slate-950/80 border border-slate-800 font-mono text-xs font-bold text-slate-200 flex items-center gap-1.5"
                    >
                      <Tag className="w-3 h-3 text-blue-400" /> {code}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
