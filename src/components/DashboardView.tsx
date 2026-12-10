import React, { useMemo } from 'react';
import { Lead, Mention, CpmSettings, Quotas } from '../types';
import { preloadedNichePacks } from '../data/mockData';
import {
  computeDualProductComparison,
  normalizeSignalType,
  isCommercialSignal,
  TEXT_ONLY_CLEAN_DISCLAIMER,
} from '../utils/intelligence';
import { isInstitutionalMention } from '../utils/institutional';
import { buildDataQualityWarnings } from '../utils/dataQuality';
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
  ShieldCheck,
  AlertTriangle,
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
  const [dayState, setDayState] = React.useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem('ee_3day_tracker') || '{}');
    } catch {
      return {};
    }
  });
  const toggleDay = (key: string) => {
    setDayState((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        localStorage.setItem('ee_3day_tracker', JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  };
  const totalDailyReach = leads.reduce((acc, l) => acc + (l.dailyViews || 0), 0);
  const monthlyReachM = ((totalDailyReach * 30) / 1000000).toFixed(2);
  const emailFoundCount = leads.filter((l) => Boolean(l.email)).length;
  const emailPct = leads.length ? Math.round((emailFoundCount / leads.length) * 100) : 0;

  /**
   * Institutional split.
   *
   * A mention is institutional when its channel is one of the hardcoded
   * institutional domains. Those views count toward Total Market Views but are
   * excluded from Actionable Clean Inventory — that exclusion is the whole
   * commercial point of the metric.
   */
  const institutionalCount = mentions.filter((m) => isInstitutionalMention(m)).length;
  const cleanMentions = mentions.filter((m) => !isInstitutionalMention(m));
  const cleanInventoryCount = cleanMentions.length;
  const cleanInventoryViews = cleanMentions.reduce((acc, m) => acc + (m.viewCount || 0), 0);
  const totalMarketViews = mentions.reduce((acc, m) => acc + (m.viewCount || 0), 0);

  const dualComparison = useMemo(() => {
    const adSpend = mentions.filter((m) =>
      isCommercialSignal(m.type, m.hasAdsOrMonetization, m.snippet, m.brand)
    );
    const untapped = mentions.filter(
      (m) => normalizeSignalType(m.type, m.hasAdsOrMonetization, m.snippet, m.brand) === 'unsponsored'
    );
    return computeDualProductComparison(adSpend, untapped, leads);
  }, [mentions, leads]);

  return (
    <div className="space-y-6">
      {/* Positioning Hero */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-blue-950/60 via-slate-900 to-slate-900 border border-slate-800 p-6 sm:p-8">
        <div className="relative z-10 max-w-4xl">
          <div className="text-xs font-medium text-blue-300 mb-2">
            Intel Engine v3 · Cross-Niche YouTube Competitive Intelligence
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight text-balance">
            Find High-Traffic Clean Videos Across AI-Adjacent Verticals Before Competitors Saturate Them.
          </h1>
          <p className="mt-2.5 text-sm sm:text-base text-slate-300 max-w-3xl leading-relaxed">
            AI brands can acquire attention in unsaturated verticals (Real Estate, Finance, Education, Productivity, Design) across less saturated placement inventory than saturated AI-niche videos—using mutually exclusive signal auditing.
          </p>
        </div>
      </div>

      {/* 3-Day Pathway tracker */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-5 sm:p-6">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base font-bold text-white">3-Day Earning Pathway</h2>
          <span className="text-[11px] text-slate-400">Saved on this device</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[
            { key: 'day1', label: 'Day 1 — Discover', desc: 'Run searches, filter, export leads.' },
            { key: 'day2', label: 'Day 2 — Qualify', desc: 'Short list, reports, pitch.' },
            { key: 'day3', label: 'Day 3 — Outreach', desc: 'Send, follow up, publish brief.' },
          ].map((d) => (
            <button
              key={d.key}
              type="button"
              onClick={() => toggleDay(d.key)}
              className={`text-left p-3.5 rounded-xl border transition-all ${
                dayState[d.key]
                  ? 'bg-emerald-500/10 border-emerald-500/30'
                  : 'bg-slate-950/50 border-slate-800 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center gap-2">
                <span className={`w-4 h-4 rounded border flex items-center justify-center text-[10px] font-bold ${
                  dayState[d.key] ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-slate-600 text-slate-500'
                }`}>{dayState[d.key] ? '✓' : ''}</span>
                <span className="font-bold text-white text-sm">{d.label}</span>
              </div>
              <p className="text-[11px] text-slate-400 mt-1.5">{d.desc}</p>
            </button>
          ))}
        </div>
      </div>

      {/* Data gaps */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-5 sm:p-6">
        <h2 className="text-base font-bold text-white mb-2">Data Gaps (honest)</h2>
        <p className="text-[11px] text-slate-400 mb-3">Missing values are not zero. Hidden counts show as n/a.</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="p-3.5 rounded-xl bg-slate-950/50 border border-slate-800">
            <div className="text-[11px] text-slate-400 uppercase">Hidden subscriber counts</div>
            <div className="text-lg font-bold text-amber-300 mt-0.5">{leads.filter((l) => !l.subscribers || l.subscribers <= 0).length}</div>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-950/50 border border-slate-800">
            <div className="text-[11px] text-slate-400 uppercase">Videos missing view count</div>
            <div className="text-lg font-bold text-amber-300 mt-0.5">{mentions.filter((m) => !m.viewCount || m.viewCount <= 0).length}</div>
          </div>
        </div>
      </div>

      {/* Data Quality Warnings */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-5 sm:p-6">
        <h2 className="text-base font-bold text-white mb-2">Data Quality Warnings</h2>
        <p className="text-[11px] text-slate-400 mb-3">Missing values are reported as gaps, never as zeros.</p>
        <ul className="space-y-1.5">
          {buildDataQualityWarnings(leads, mentions).map((w, i) => (
            <li key={i} className="flex items-start gap-2 text-[11px] sm:text-xs text-slate-300">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
              <span>{w.message}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* Two Complementary Intelligence Products */}
      <div className="space-y-3">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Product 1: Advertising Intelligence */}
          <div className="bg-slate-900/70 rounded-xl border border-slate-800 p-5 sm:p-6 flex flex-col justify-between space-y-5">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-blue-400">Product 01 · Competitor Commercial Activity</div>
                  <h2 className="text-lg font-bold text-white mt-0.5">Established Reach &amp; Commercial Signals</h2>
                </div>
                <BarChart3 className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
              </div>
              <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                Separate mutually exclusive signals (sponsored_video &gt; ad_read &gt; affiliate), audit sanitized brand detections, and measure monetization effort without financial budget claims.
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
                  <div className="text-[11px] text-slate-400">Snapshot Views</div>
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
                  <span>Inspect Commercial Signals</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Product 2: Clean Videos & Cross-Niche Arbitrage */}
          <div className="bg-slate-900/70 rounded-xl border border-slate-800 p-5 sm:p-6 flex flex-col justify-between space-y-5">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-emerald-400">
                    Product 02 · Clean Videos ({dualComparison.cleanInMonetizedVideos} monetized ch · {dualComparison.cleanInUntappedVideos} untapped ch)
                  </div>
                  <h2 className="text-lg font-bold text-white mt-0.5">Cross-Niche Discovery &amp; Clean Slots</h2>
                </div>
                <Compass className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              </div>
              <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                Surface high-traffic clean videos with audience overlap for AI buyers, split across monetized and untapped channels. {TEXT_ONLY_CLEAN_DISCLAIMER}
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

      {/* Headline: Actionable Clean Inventory (institutional excluded) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-emerald-950/70 via-slate-900 to-slate-900 border border-emerald-800/50 p-5 sm:p-6">
          <div className="flex items-center justify-between text-emerald-300 text-xs font-semibold">
            <span>Actionable Clean Inventory</span>
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div className="text-3xl sm:text-4xl font-black text-white font-mono tabular-nums mt-2">
            {formatCompactViews(cleanInventoryViews)}
            <span className="text-base sm:text-lg text-slate-400 font-bold ml-1.5">Views</span>
          </div>
          <div className="text-xs text-emerald-400/90 mt-1.5 font-medium">
            {cleanInventoryCount} clean, non-institutional video{cleanInventoryCount === 1 ? '' : 's'}
          </div>
          <p className="text-[11px] text-slate-500 mt-2 leading-relaxed">
            Institutional channels are excluded from this figure.
          </p>
        </div>

        <div className="relative overflow-hidden rounded-2xl bg-slate-900/70 border border-slate-800 p-5 sm:p-6">
          <div className="flex items-center justify-between text-slate-400 text-xs font-semibold">
            <span>Total Market Views</span>
            <BarChart3 className="w-4 h-4 text-blue-400" />
          </div>
          <div className="text-3xl sm:text-4xl font-black text-white font-mono tabular-nums mt-2">
            {formatCompactViews(totalMarketViews)}
            <span className="text-base sm:text-lg text-slate-400 font-bold ml-1.5">Views</span>
          </div>
          <div className="text-xs text-slate-400 mt-1.5 font-medium">
            Includes {institutionalCount} institutional video{institutionalCount === 1 ? '' : 's'}
          </div>
          <p className="text-[11px] text-slate-500 mt-2 leading-relaxed">
            Full market size, institutional included.
          </p>
        </div>
      </div>

      {/* KPI Stats Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-slate-900/60 backdrop-blur-md rounded-xl border border-slate-800 p-5">
          <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
            <span>30d Lifetime View Projection</span>
            <Users className="w-4 h-4 text-blue-400" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-white font-mono tabular-nums mt-2">{monthlyReachM}M</div>
          <div className="flex items-center gap-1 text-xs text-emerald-400 mt-1 font-medium tabular-nums">
            <ArrowUpRight className="w-3.5 h-3.5" /> {leads.length} ch (30 × Avg Daily Views Lifetime)
          </div>
        </div>

        <div className="bg-slate-900/60 backdrop-blur-md rounded-xl border border-slate-800 p-5">
          <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
            <span>Audited Videos</span>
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
            <span>Tier 1 CPM Reference</span>
            <TrendingUp className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-white font-mono tabular-nums mt-2">
            ${cpmSettings.tier1Min.toFixed(0)}–${cpmSettings.tier1Max.toFixed(0)}
          </div>
          <div className="text-xs text-slate-400 mt-1 tabular-nums">Benchmark only · Tier 2: ${cpmSettings.tier2Min}–${cpmSettings.tier2Max}</div>
        </div>
      </div>

      {/* Preloaded Niche Packs for 1-Click Fresh Search */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-xl border border-slate-800 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-white">Preloaded Niche Discovery Packs</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Click any keyword below to launch a live YouTube API snapshot and map both competitor commercial activity and clean video slots.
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
            <div className="font-bold text-white text-sm mt-1">Commercial Activity vs. Clean Slots</div>
            <p className="text-xs text-slate-400 mt-2 leading-relaxed">
              Match channels across commercial placements and clean videos to spot hybrid overlaps and open review inventory.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-950/50 border border-slate-800">
            <span className="text-xs font-semibold text-cyan-400">03. Approve Contacts</span>
            <div className="font-bold text-white text-sm mt-1">Approved Leads &amp; CSV</div>
            <p className="text-xs text-slate-400 mt-2 leading-relaxed">
              Approve creators with an email or WhatsApp number, then download the filtered lead list as CSV for your separate email outreach app.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-950/50 border border-slate-800">
            <span className="text-xs font-semibold text-emerald-400">04. Compare &amp; Publish</span>
            <div className="font-bold text-white text-sm mt-1">Dual Reports &amp; Editorial</div>
            <p className="text-xs text-slate-400 mt-2 leading-relaxed">
              Save separate Commercial Activity and Clean Video reports, compare them side-by-side at the channel level, and export QA-hardened CSV/PDF briefings.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
