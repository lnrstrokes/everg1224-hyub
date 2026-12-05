import React, { useMemo } from 'react';
import { Lead, Mention, CpmSettings, Quotas } from '../types';
import { preloadedNichePacks } from '../data/mockData';
import { computeDualProductComparison } from '../utils/intelligence';
import {
  TrendingUp,
  Users,
  Tag,
  BarChart3,
  ArrowUpRight,
  Search,
  Layers,
  Compass,
  ArrowRight,
  Info,
} from 'lucide-react';

interface DashboardViewProps {
  leads: Lead[];
  mentions: Mention[];
  cpmSettings: CpmSettings;
  quotas: Quotas;
  onQuickKeywordSearch: (keyword: string) => void;
  onOpenMarketOpportunityMap?: () => void;
  onOpenSponsoredMentions?: () => void;
}

function formatCompactViews(v: number): string {
  if (v >= 1000000) return `${(v / 1000000).toFixed(2)}M`;
  if (v >= 1000) return `${(v / 1000).toFixed(1)}K`;
  return v.toLocaleString();
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  leads,
  mentions,
  cpmSettings,
  quotas,
  onQuickKeywordSearch,
  onOpenMarketOpportunityMap,
  onOpenSponsoredMentions,
}) => {
  const totalDailyReach = leads.reduce((acc, l) => acc + (l.dailyViews || 0), 0);
  const monthlyReachM = ((totalDailyReach * 30) / 1000000).toFixed(2);
  const emailFoundCount = leads.filter((l) => Boolean(l.email)).length;
  const emailPct = leads.length ? Math.round((emailFoundCount / leads.length) * 100) : 0;

  const dualComparison = useMemo(() => {
    const adSpend = mentions.filter((m) => m.hasAdsOrMonetization && m.type !== 'unsponsored');
    const untapped = mentions.filter((m) => !m.hasAdsOrMonetization || m.type === 'unsponsored');
    return computeDualProductComparison(adSpend, untapped, leads);
  }, [mentions, leads]);

  return (
    <div className="space-y-6">
      {/* Positioning Hero */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-blue-950/60 via-slate-900 to-slate-900 border border-slate-800 p-6 sm:p-8">
        <div className="relative z-10 max-w-4xl">
          <div className="text-xs font-medium text-blue-300 mb-2">
            Evergreen Intel Engine · Dual-Lens Creator Intelligence
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight text-balance">
            Discover Where Audiences Are Watching. Identify Where Brands Are Advertising. Find Creators Worth Approaching.
          </h1>
          <p className="mt-2.5 text-sm sm:text-base text-slate-300 max-w-3xl leading-relaxed">
            Combine commercial placement intelligence with wider creator discovery to pinpoint established reach, emerging hybrid creators, and channels with no detected commercial placements.
          </p>
        </div>
      </div>

      {/* Two Complementary Intelligence Products */}
      <div className="space-y-3">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Product 1: Advertising Intelligence */}
          <div className="bg-slate-900/70 rounded-xl border border-slate-800 p-5 sm:p-6 flex flex-col justify-between space-y-5">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-blue-400">Product 01 · Advertising Intelligence</div>
                  <h2 className="text-lg font-bold text-white mt-0.5">Established Reach &amp; Brand Placements</h2>
                </div>
                <BarChart3 className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
              </div>
              <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                Understand publicly visible brand placements, active sponsor categories, promo codes, and high-exposure channels already running commercial integrations.
              </p>
            </div>

            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3 pt-4 border-t border-slate-800/80">
                <div>
                  <div className="text-[11px] text-slate-400">Channels · Videos</div>
                  <div className="text-base sm:text-lg font-bold text-white font-mono tabular-nums mt-0.5">
                    {dualComparison.product1.channelsCount} · {dualComparison.product1.videosCount}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Captured Views</div>
                  <div className="text-base sm:text-lg font-bold text-white font-mono tabular-nums mt-0.5">
                    {formatCompactViews(dualComparison.product1.totalViews)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Views / Video</div>
                  <div className="text-base sm:text-lg font-bold text-blue-300 font-mono tabular-nums mt-0.5">
                    {formatCompactViews(dualComparison.product1.avgViewsPerVideo)}
                  </div>
                </div>
              </div>

              {onOpenSponsoredMentions && (
                <button
                  type="button"
                  onClick={onOpenSponsoredMentions}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold border border-slate-700 transition-colors"
                >
                  <span>Inspect Brand Placements</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Product 2: Untapped Creator Intelligence */}
          <div className="bg-slate-900/70 rounded-xl border border-slate-800 p-5 sm:p-6 flex flex-col justify-between space-y-5">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-emerald-400">Product 02 · Untapped Creator Intelligence</div>
                  <h2 className="text-lg font-bold text-white mt-0.5">Wider Discovery &amp; Overlooked Creators</h2>
                </div>
                <Compass className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              </div>
              <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                Surface wider creator pools attracting high-intent audiences without detected sponsor links—often missed by conventional top-influencer lists.
              </p>
            </div>

            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3 pt-4 border-t border-slate-800/80">
                <div>
                  <div className="text-[11px] text-slate-400">Channels · Videos</div>
                  <div className="text-base sm:text-lg font-bold text-white font-mono tabular-nums mt-0.5">
                    {dualComparison.product2.channelsCount} · {dualComparison.product2.videosCount}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Captured Views</div>
                  <div className="text-base sm:text-lg font-bold text-white font-mono tabular-nums mt-0.5">
                    {formatCompactViews(dualComparison.product2.totalViews)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Views / Video</div>
                  <div className="text-base sm:text-lg font-bold text-emerald-300 font-mono tabular-nums mt-0.5">
                    {formatCompactViews(dualComparison.product2.avgViewsPerVideo)}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                {onOpenMarketOpportunityMap && (
                  <button
                    type="button"
                    onClick={onOpenMarketOpportunityMap}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>Open Creator Opportunity Map ({dualComparison.overlappingCount} Overlap)</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
                {dualComparison.channelMultiplier > 0 && (
                  <span className="text-xs text-slate-400 font-mono tabular-nums">
                    {dualComparison.channelMultiplier}x wider channel pool
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-start gap-2 text-xs text-slate-400 px-1">
          <Info className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
          <span>
            Signals reflect publicly visible descriptions and comments only. Neither dataset establishes whether an identified creator is commercially available or willing to accept sponsorships.
          </span>
        </div>
      </div>

      {/* KPI Stats Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-slate-900/60 backdrop-blur-md rounded-xl border border-slate-800 p-5">
          <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
            <span>Session Est. Monthly Reach</span>
            <Users className="w-4 h-4 text-blue-400" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-white font-mono tabular-nums mt-2">{monthlyReachM}M</div>
          <div className="flex items-center gap-1 text-xs text-emerald-400 mt-1 font-medium tabular-nums">
            <ArrowUpRight className="w-3.5 h-3.5" /> {leads.length} verified channels loaded
          </div>
        </div>

        <div className="bg-slate-900/60 backdrop-blur-md rounded-xl border border-slate-800 p-5">
          <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
            <span>Verified Video Links</span>
            <Tag className="w-4 h-4 text-indigo-400" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-white font-mono tabular-nums mt-2">{mentions.length}</div>
          <div className="text-xs text-slate-400 mt-1 tabular-nums">
            {dualComparison.overlappingCount} overlapping hybrid creators
          </div>
        </div>

        <div className="bg-slate-900/60 backdrop-blur-md rounded-xl border border-slate-800 p-5">
          <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
            <span>Discovery Searches</span>
            <BarChart3 className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-white font-mono tabular-nums mt-2">{quotas.discovery_runs}</div>
          <div className="text-xs text-slate-400 mt-1 tabular-nums">Direct Email Rate: {emailPct}%</div>
        </div>

        <div className="bg-slate-900/60 backdrop-blur-md rounded-xl border border-slate-800 p-5">
          <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
            <span>Tier 1 CPM Benchmark</span>
            <TrendingUp className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-white font-mono tabular-nums mt-2">
            ${cpmSettings.tier1Min.toFixed(0)}–${cpmSettings.tier1Max.toFixed(0)}
          </div>
          <div className="text-xs text-slate-400 mt-1 tabular-nums">Tier 2: ${cpmSettings.tier2Min}–${cpmSettings.tier2Max}</div>
        </div>
      </div>

      {/* Preloaded Niche Packs for 1-Click Fresh Search */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-xl border border-slate-800 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-white">Preloaded Niche Discovery Packs</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Click any keyword below to launch a fresh live YouTube API search and map both commercial spend and untapped creators.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {preloadedNichePacks.map((pack) => (
            <div key={pack.name} className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 flex flex-col justify-between space-y-3">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-white text-sm">{pack.name}</span>
                  <span className="text-[11px] font-mono tabular-nums font-semibold text-emerald-400">{pack.density}%</span>
                </div>
                <div className="h-1.5 w-full bg-slate-800 rounded-full mt-2 overflow-hidden">
                  <div className="h-full bg-blue-500 rounded-full" style={{ width: `${pack.density}%` }} />
                </div>
              </div>

              <div className="space-y-1.5 pt-1">
                {pack.sampleKeywords.map((kw) => (
                  <button
                    key={kw}
                    onClick={() => onQuickKeywordSearch(kw)}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-blue-600/20 hover:border-blue-500/40 border border-slate-800 text-xs text-slate-300 hover:text-white transition-colors text-left"
                  >
                    <span className="truncate">{kw}</span>
                    <Search className="w-3 h-3 shrink-0 opacity-60" />
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 4-Step Guided Workflow */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-xl border border-slate-800 p-6">
        <h2 className="text-lg font-bold text-white mb-4">Dual-Lens Sponsorship Workflow</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 rounded-xl bg-slate-950/50 border border-slate-800">
            <span className="text-xs font-semibold text-blue-400">01. Discover Audiences</span>
            <div className="font-bold text-white text-sm mt-1">Fresh YouTube Batches</div>
            <p className="text-xs text-slate-400 mt-2 leading-relaxed">
              Query YouTube Data API v3 for real view velocity, full descriptions, and pinned sponsor comments across 50–100+ videos.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-950/50 border border-slate-800">
            <span className="text-xs font-semibold text-indigo-400">02. Map Opportunities</span>
            <div className="font-bold text-white text-sm mt-1">Compare Ad Spend vs. Untapped</div>
            <p className="text-xs text-slate-400 mt-2 leading-relaxed">
              Match creators across commercial placements and no-ads sets to spot hybrid overlaps and overlooked emerging channels.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-950/50 border border-slate-800">
            <span className="text-xs font-semibold text-cyan-400">03. Approach Creators &amp; Brands</span>
            <div className="font-bold text-white text-sm mt-1">Outreach &amp; Comment Drafts</div>
            <p className="text-xs text-slate-400 mt-2 leading-relaxed">
              Queue overlapping or untapped channels for sponsor roster invites, or pitch competing brands with factual view benchmarks.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-950/50 border border-slate-800">
            <span className="text-xs font-semibold text-emerald-400">04. Compare &amp; Publish</span>
            <div className="font-bold text-white text-sm mt-1">Dual Reports &amp; Editorial</div>
            <p className="text-xs text-slate-400 mt-2 leading-relaxed">
              Save separate Ad Spend and Untapped reports, compare them side-by-side at the channel level, and export CSV/PDF briefings.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
