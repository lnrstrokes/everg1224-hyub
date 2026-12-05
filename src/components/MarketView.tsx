import React, { useState, useMemo } from 'react';
import { Lead, Mention, Quotas, DateWindow, CpmSettings } from '../types';
import {
  clusterMentionsByBrand,
  computeAdFormatBreakdown,
  analyzePromoCodes,
  computeGeographicArbitrage,
  computeDualProductComparison,
  computeBrandSanitizationAudit,
  normalizeSignalType,
  isCommercialSignal,
  TEXT_ONLY_CLEAN_DISCLAIMER,
  ChannelOpportunityRow,
  OpportunitySegment,
} from '../utils/intelligence';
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
  Globe,
  Play,
  ChevronDown,
  ChevronUp,
  Layers,
  Download,
  Info,
} from 'lucide-react';

interface MarketViewProps {
  leads: Lead[];
  mentions: Mention[];
  quotas: Quotas;
  cpmSettings?: CpmSettings;
  onJumpToUntapped: () => void;
  onJumpToBrandPitch: (brandName?: string) => void;
  onQueueOpportunityRows?: (rows: ChannelOpportunityRow[], label: string) => void;
  onExportOpportunityCsv?: (rows: ChannelOpportunityRow[], label: string) => void;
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

const DEFAULT_CPMS: CpmSettings = {
  tier1Min: 15,
  tier1Max: 18,
  tier2Min: 3,
  tier2Max: 5,
  tier3Min: 0.5,
  tier3Max: 3,
};

export const MarketView: React.FC<MarketViewProps> = ({
  leads,
  mentions,
  quotas,
  cpmSettings = DEFAULT_CPMS,
  onJumpToUntapped,
  onJumpToBrandPitch,
  onQueueOpportunityRows,
  onExportOpportunityCsv,
}) => {
  const [dateWindow, setDateWindow] = useState<DateWindow>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [adTypeFilter, setAdTypeFilter] = useState<string>('');
  const [sortBy, setSortBy] = useState<'views' | 'mentions' | 'avgViews' | 'name'>('views');
  const [expandedBrand, setExpandedBrand] = useState<string | null>(null);
  const [opportunitySegment, setOpportunitySegment] = useState<'all' | OpportunitySegment>('all');
  const [opportunitySearch, setOpportunitySearch] = useState('');

  const categories = Array.from(new Set(mentions.map((m) => m.category).filter(Boolean))) as string[];

  const dateFilteredMentions = useMemo(
    () =>
      mentions.filter((m) => {
        const matchDate = matchesDateWindow(m.daysSincePublished, dateWindow);
        const matchCat = categoryFilter ? m.category === categoryFilter : true;
        return matchDate && matchCat;
      }),
    [mentions, dateWindow, categoryFilter]
  );

  const paidMentions = dateFilteredMentions.filter((m) =>
    isCommercialSignal(m.type, m.hasAdsOrMonetization, m.snippet, m.brand)
  );
  const untappedVideos = dateFilteredMentions.filter(
    (m) => normalizeSignalType(m.type, m.hasAdsOrMonetization, m.snippet, m.brand) === 'unsponsored'
  );
  const untappedViews = untappedVideos.reduce((acc, m) => acc + (m.viewCount || 0), 0);
  const totalSponsoredViews = paidMentions.reduce((acc, m) => acc + (m.viewCount || 0), 0);
  const sanitizationAudit = useMemo(
    () => computeBrandSanitizationAudit(dateFilteredMentions),
    [dateFilteredMentions]
  );

  const dualComparison = useMemo(
    () =>
      computeDualProductComparison(paidMentions, untappedVideos, leads, {
        product1Label: 'Competitor Commercial Activity (Paid & Affiliate)',
        product2Label: 'Clean Videos (Monetized & Untapped Channels)',
      }),
    [paidMentions, untappedVideos, leads]
  );

  const filteredOpportunityRows = useMemo(() => {
    const q = opportunitySearch.trim().toLowerCase();
    return dualComparison.opportunityMap.filter((row) => {
      const matchSeg = opportunitySegment === 'all' ? true : row.segment === opportunitySegment;
      const matchQuery =
        !q ||
        row.channelName.toLowerCase().includes(q) ||
        row.handle.toLowerCase().includes(q) ||
        row.detectedBrands.some((b) => b.toLowerCase().includes(q));
      return matchSeg && matchQuery;
    });
  }, [dualComparison.opportunityMap, opportunitySegment, opportunitySearch]);

  const formatBreakdown = useMemo(() => computeAdFormatBreakdown(dateFilteredMentions), [dateFilteredMentions]);
  const promoIntelligence = useMemo(() => analyzePromoCodes(dateFilteredMentions), [dateFilteredMentions]);

  const brandLeaderboard = useMemo(() => {
    const filteredForTable = adTypeFilter
      ? dateFilteredMentions.filter(
          (m) => normalizeSignalType(m.type, m.hasAdsOrMonetization, m.snippet, m.brand) === adTypeFilter
        )
      : dateFilteredMentions;
    const clusters = clusterMentionsByBrand(filteredForTable);
    if (sortBy === 'mentions') {
      return [...clusters].sort((a, b) => b.mentionCount - a.mentionCount || b.totalViews - a.totalViews);
    }
    if (sortBy === 'avgViews') {
      return [...clusters].sort((a, b) => b.avgViews - a.avgViews);
    }
    if (sortBy === 'name') {
      return [...clusters].sort((a, b) => a.brand.localeCompare(b.brand));
    }
    return clusters;
  }, [dateFilteredMentions, adTypeFilter, sortBy]);

  const unattributedCluster = brandLeaderboard.find((b) => !b.isAttributed);
  const attributedBrandCount = brandLeaderboard.filter((b) => b.isAttributed).length;
  const maxBrandViews = Math.max(1, ...brandLeaderboard.map((b) => b.totalViews));

  const dateFilteredLeads = useMemo(
    () =>
      leads.filter((l) => {
        const matchDate = matchesDateWindow(l.daysSincePublished, dateWindow);
        const matchCat = categoryFilter ? l.niche === categoryFilter : true;
        return matchDate && matchCat;
      }),
    [leads, dateWindow, categoryFilter]
  );

  const arbitrageTiers = useMemo(
    () => computeGeographicArbitrage(dateFilteredLeads, cpmSettings),
    [dateFilteredLeads, cpmSettings]
  );

  const countryList = useMemo(() => {
    const counts = new Map<string, number>();
    for (const l of dateFilteredLeads) {
      const c = l.country || 'Unknown';
      counts.set(c, (counts.get(c) || 0) + 1);
    }
    const total = Math.max(1, dateFilteredLeads.length);
    return Array.from(counts.entries())
      .map(([country, count]) => ({
        country,
        count,
        pct: Math.round((count / total) * 100),
      }))
      .sort((a, b) => b.count - a.count);
  }, [dateFilteredLeads]);

  const formatViews = (v: number) => {
    if (v >= 1000000) return `${(v / 1000000).toFixed(2)}M`;
    if (v >= 1000) return `${(v / 1000).toFixed(1)}K`;
    return String(v);
  };

  const tier1AvgCpm = arbitrageTiers[0]?.avgCpm || 16.5;
  const tier2AvgCpm = arbitrageTiers[1]?.avgCpm || 4;
  const arbitrageMultiplier = tier2AvgCpm > 0 ? (tier1AvgCpm / tier2AvgCpm).toFixed(1) : '4.0';

  return (
    <div className="space-y-6">
      {/* Header + Date Window & Category Controls */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-cyan-400" />
            <h2 className="text-lg sm:text-xl font-bold text-white">Competitor Commercial Activity, Formats &amp; CPM Benchmarks</h2>
          </div>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Inspect monetization formats by snapshot view volume, expand sanitized brand clusters with timestamps, review promo activity tiers, and check geo CPM benchmarks.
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
            <div className="text-xs text-slate-400 uppercase font-medium">Named Brands Detected</div>
            <div className="text-2xl font-black text-white mt-1">{attributedBrandCount}</div>
            <div className="text-xs text-blue-400 mt-1">
              {paidMentions.length} commercial signals
              {unattributedCluster ? ` · ${unattributedCluster.mentionCount} unattributed` : ''}
            </div>
          </div>

          <div className="bg-slate-900/60 backdrop-blur-md rounded-xl border border-slate-800 p-5">
            <div className="text-xs text-slate-400 uppercase font-medium">Commercial Activity Snapshot Views</div>
            <div className="text-2xl font-black text-white mt-1">{formatViews(totalSponsoredViews)}</div>
            <div className="text-xs text-slate-400 mt-1">Point-in-time YouTube API snapshot (paid + affiliate)</div>
          </div>

          <div className="bg-gradient-to-br from-emerald-950/60 to-slate-900/80 backdrop-blur-md rounded-xl border border-emerald-500/30 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-xs text-emerald-300 uppercase font-bold flex items-center gap-1.5">
                <Gem className="w-3.5 h-3.5" /> Clean Video Snapshot Views
              </div>
              <div className="text-2xl font-black text-white mt-1">{formatViews(untappedViews)}</div>
              <div className="text-xs text-emerald-400/90 mt-1">{untappedVideos.length} clean videos · {TEXT_ONLY_CLEAN_DISCLAIMER}</div>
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
                    onClick={() => onJumpToBrandPitch()}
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
            Run another 50–100 video batch above (or switch to All Dates) to populate competitor commercial activity &amp; clean video snapshots.
          </p>
        </div>
      ) : (
        <>
          {/* Dual-Product Comparison & Channel-Level Advertising Opportunity Map */}
          <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 overflow-hidden">
            <div className="p-5 sm:p-6 border-b border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                  <Layers className="w-4 h-4 text-emerald-400" /> Creator Advertising Opportunity Map
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  Channel-level comparison matching Competitor Commercial Activity (paid + affiliate signals) against Clean Videos ({dualComparison.cleanInMonetizedVideos} within monetized channels · {dualComparison.cleanInUntappedVideos} on untapped channels). {TEXT_ONLY_CLEAN_DISCLAIMER}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {onExportOpportunityCsv && filteredOpportunityRows.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onExportOpportunityCsv(filteredOpportunityRows, `opportunity_map_${opportunitySegment}`)}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export Map CSV ({filteredOpportunityRows.length})</span>
                  </button>
                )}
                {onQueueOpportunityRows && filteredOpportunityRows.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onQueueOpportunityRows(
                        filteredOpportunityRows,
                        opportunitySegment === 'overlapping_hybrid'
                          ? 'Hybrid: Proven Sponsor + Open Slot'
                          : opportunitySegment === 'no_detected_ads'
                          ? 'Untapped: No Detected Placements'
                          : 'Opportunity Map Selection'
                      )
                    }
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Queue View to Outreach ({filteredOpportunityRows.length})</span>
                  </button>
                )}
              </div>
            </div>

            {/* Side-by-Side Quantitative Matrix */}
            <div className="overflow-x-auto border-b border-slate-800">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-950/50 text-xs font-semibold text-slate-400">
                    <th className="py-3 px-5">Metric</th>
                    <th className="py-3 px-5 text-right text-blue-300">Product 1 · Commercial Activity</th>
                    <th className="py-3 px-5 text-right text-emerald-300">Product 2 · Clean Videos</th>
                    <th className="py-3 px-5">Discovery Signal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 text-xs sm:text-sm">
                  <tr>
                    <td className="py-3 px-5 font-medium text-slate-300">Channels Discovered</td>
                    <td className="py-3 px-5 text-right font-mono tabular-nums font-bold text-white">
                      {dualComparison.product1.channelsCount.toLocaleString()}
                    </td>
                    <td className="py-3 px-5 text-right font-mono tabular-nums font-bold text-emerald-300">
                      {dualComparison.product2.channelsCount.toLocaleString()}
                    </td>
                    <td className="py-3 px-5 text-slate-400">
                      {dualComparison.channelMultiplier > 0
                        ? `${dualComparison.channelMultiplier}x creator pool comparison`
                        : 'Single-lens session'}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-3 px-5 font-medium text-slate-300">Videos Analyzed</td>
                    <td className="py-3 px-5 text-right font-mono tabular-nums font-bold text-white">
                      {dualComparison.product1.videosCount.toLocaleString()}
                    </td>
                    <td className="py-3 px-5 text-right font-mono tabular-nums font-bold text-emerald-300">
                      {dualComparison.product2.videosCount.toLocaleString()}
                    </td>
                    <td className="py-3 px-5 text-slate-400">
                      {dualComparison.videoMultiplier > 0
                        ? `${dualComparison.videoMultiplier}x video volume ratio`
                        : '—'}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-3 px-5 font-medium text-slate-300">Captured Views</td>
                    <td className="py-3 px-5 text-right font-mono tabular-nums font-bold text-white">
                      {formatViews(dualComparison.product1.totalViews)}
                    </td>
                    <td className="py-3 px-5 text-right font-mono tabular-nums font-bold text-emerald-300">
                      {formatViews(dualComparison.product2.totalViews)}
                    </td>
                    <td className="py-3 px-5 text-slate-400">
                      Observed cumulative audience exposure
                    </td>
                  </tr>
                  <tr>
                    <td className="py-3 px-5 font-medium text-slate-300">Avg Views / Video</td>
                    <td className="py-3 px-5 text-right font-mono tabular-nums font-bold text-blue-300">
                      {formatViews(dualComparison.product1.avgViewsPerVideo)}
                    </td>
                    <td className="py-3 px-5 text-right font-mono tabular-nums font-bold text-emerald-300">
                      {formatViews(dualComparison.product2.avgViewsPerVideo)}
                    </td>
                    <td className="py-3 px-5 text-slate-400">
                      {dualComparison.reachPerVideoRatio > 1
                        ? `Commercial placements average ${dualComparison.reachPerVideoRatio}x higher views/video`
                        : 'Long-tail creator discovery profile'}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Segment Filters & Search */}
            <div className="p-4 sm:px-6 bg-slate-950/35 border-b border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => setOpportunitySegment('all')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    opportunitySegment === 'all'
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  All Channels ({dualComparison.opportunityMap.length})
                </button>
                <button
                  type="button"
                  onClick={() => setOpportunitySegment('overlapping_hybrid')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    opportunitySegment === 'overlapping_hybrid'
                      ? 'bg-indigo-600/25 text-indigo-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Overlapping Hybrid ({dualComparison.overlappingCount})
                </button>
                <button
                  type="button"
                  onClick={() => setOpportunitySegment('no_detected_ads')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    opportunitySegment === 'no_detected_ads'
                      ? 'bg-emerald-600/25 text-emerald-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  No Detected Placements ({dualComparison.pureUntappedCount})
                </button>
                <button
                  type="button"
                  onClick={() => setOpportunitySegment('established_commercial')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    opportunitySegment === 'established_commercial'
                      ? 'bg-blue-600/25 text-blue-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Established Commercial ({dualComparison.establishedOnlyCount})
                </button>
              </div>

              <input
                type="text"
                value={opportunitySearch}
                onChange={(e) => setOpportunitySearch(e.target.value)}
                placeholder="Filter by channel or detected brand..."
                className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 w-full lg:w-64"
              />
            </div>

            {/* Channel-Level Classification Table */}
            <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 bg-slate-950 z-10 border-b border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="py-3 px-5">Creator</th>
                    <th className="py-3 px-4">Opportunity Tier</th>
                    <th className="py-3 px-4 text-right">Commercial</th>
                    <th className="py-3 px-4 text-right">No Detected Ads</th>
                    <th className="py-3 px-4 text-right">Avg Views / Vid</th>
                    <th className="py-3 px-5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 text-xs sm:text-sm">
                  {filteredOpportunityRows.slice(0, 60).map((row) => (
                    <tr key={row.channelKey} className="hover:bg-slate-800/25 transition-colors">
                      <td className="py-3.5 px-5 min-w-[200px]">
                        <div className="font-semibold text-white truncate max-w-[240px]">{row.channelName}</div>
                        <div className="text-xs text-slate-400 mt-0.5 truncate max-w-[260px]">
                          {row.handle} · {row.country}
                          {row.email ? ` · ${row.email}` : ' · Comment ready'}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={`text-xs font-semibold ${
                            row.segment === 'overlapping_hybrid'
                              ? 'text-indigo-300'
                              : row.segment === 'no_detected_ads'
                              ? 'text-emerald-300'
                              : 'text-blue-300'
                          }`}
                        >
                          {row.segment === 'overlapping_hybrid'
                            ? 'Overlapping · Proven + Open Slot'
                            : row.segment === 'no_detected_ads'
                            ? 'Emerging · No Detected Placements'
                            : 'Established · Active Sponsors'}
                        </span>
                        {row.detectedBrands.length > 0 && (
                          <div className="text-[11px] text-slate-400 mt-0.5 truncate max-w-[220px]">
                            Brands: {row.detectedBrands.join(', ')}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="text-slate-200">{row.adSpendVideos} vid</div>
                        <div className="text-[11px] text-slate-400">{formatViews(row.adSpendViews)}</div>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="text-emerald-300">{row.untappedVideos} vid</div>
                        <div className="text-[11px] text-slate-400">{formatViews(row.untappedViews)}</div>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-white whitespace-nowrap">
                        {formatViews(row.avgViewsPerVideo)}
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          {(row.topUntappedVideoUrl || row.topVideoUrl) && (
                            <a
                              href={row.topUntappedVideoUrl || row.topVideoUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs text-slate-400 hover:text-white transition-colors"
                              title="Open channel video"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                          {onQueueOpportunityRows && (
                            <button
                              type="button"
                              onClick={() =>
                                onQueueOpportunityRows(
                                  [row],
                                  row.segment === 'overlapping_hybrid'
                                    ? 'Hybrid: Proven Sponsor + Open Slot'
                                    : row.segment === 'no_detected_ads'
                                    ? 'Untapped: No Detected Placements'
                                    : 'Established Commercial'
                                )
                              }
                              className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-blue-600 text-slate-200 hover:text-white text-xs font-medium border border-slate-700 transition-colors"
                            >
                              Queue
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="px-5 py-3 bg-slate-950/60 border-t border-slate-800 flex items-center gap-2 text-xs text-slate-400">
              <Info className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span>
                Note: Absence of detected links or codes indicates no observed public sponsor disclosures in scanned videos; it does not confirm commercial availability.
              </span>
            </div>
          </div>

          {/* Signal Breakdown Chart by Snapshot Views (Single Metric) */}
          {formatBreakdown.length > 0 && (
            <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-5 sm:p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-white flex items-center gap-2">
                    <BarChart3 className="w-4 h-4 text-emerald-400" /> Signal Breakdown by Snapshot Views (Mutually Exclusive)
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Bar = % of {formatViews(totalSponsoredViews)} commercial snapshot views (one primary signal per video: sponsored_video &gt; ad_read &gt; affiliate). Click to filter.
                  </p>
                </div>
                {adTypeFilter && (
                  <button
                    type="button"
                    onClick={() => setAdTypeFilter('')}
                    className="text-xs text-blue-400 hover:text-blue-300 font-semibold"
                  >
                    Clear format filter
                  </button>
                )}
              </div>

              <div className="space-y-3">
                {formatBreakdown.map((item) => {
                  const isActive = adTypeFilter === item.type;
                  return (
                    <button
                      key={item.type}
                      type="button"
                      onClick={() => setAdTypeFilter(isActive ? '' : item.type)}
                      className={`w-full text-left p-3 rounded-xl border transition-all space-y-2 ${
                        isActive
                          ? 'bg-blue-600/15 border-blue-500/40'
                          : 'bg-slate-950/50 border-slate-800/80 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs gap-2">
                        <span className="font-bold text-white flex items-center gap-2">
                          <span>{item.label}</span>
                          <span className="text-slate-400 font-normal">({item.count} videos)</span>
                        </span>
                        <span className="font-bold text-slate-200">
                          {formatViews(item.totalViews)} snapshot views ({item.sharePct}%)
                        </span>
                      </div>
                      <div className="h-2.5 w-full bg-[#16203A] border border-[#334155] rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${item.colorClass}`}
                          style={{ width: `${item.sharePct > 0 ? Math.max(2, item.sharePct) : 0}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Brand Sanitization Audit Banner */}
          <div className="rounded-xl bg-slate-950/70 border border-slate-800 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-slate-200">
              <ShieldCheck className="w-4 h-4 text-cyan-400 shrink-0" />
              <span>
                <strong className="text-white">Data QA Log (Brand Extraction):</strong> {sanitizationAudit.summaryLine}
              </span>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-300 font-semibold shrink-0">
              {sanitizationAudit.precisionStatus}
            </span>
          </div>

          {/* Expandable Brand Clustering Leaderboard */}
          <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 overflow-hidden shadow-sm">
            <div className="p-5 border-b border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-blue-400" /> Brand Leaderboard &amp; Placement Clusters
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Sanitized external brands (self-promotions &amp; parsing artifacts excluded). Click any row for timestamped video evidence.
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
                    <option value="" className="bg-slate-900">All Signal Types</option>
                    <option value="sponsored_video" className="bg-slate-900">Sponsored Video</option>
                    <option value="ad_read" className="bg-slate-900">Ad Read</option>
                    <option value="affiliate" className="bg-slate-900">Affiliate Link</option>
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
                      <th className="py-3.5 px-4">Brand / Cluster</th>
                      <th className="py-3.5 px-4">Mentions</th>
                      <th className="py-3.5 px-4">Snapshot Views</th>
                      <th className="py-3.5 px-4">Avg Views</th>
                      <th className="py-3.5 px-4">Ad Types</th>
                      <th className="py-3.5 px-4">Codes</th>
                      <th className="py-3.5 px-4">Placements</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 text-sm">
                    {brandLeaderboard.map((b) => {
                      const barPct = Math.max(6, Math.round((b.totalViews / maxBrandViews) * 100));
                      const isExpanded = expandedBrand === b.brand;
                      return (
                        <React.Fragment key={b.brand}>
                          <tr
                            onClick={() => setExpandedBrand(isExpanded ? null : b.brand)}
                            className="hover:bg-slate-800/30 transition-all cursor-pointer"
                          >
                            <td className="py-4 px-4">
                              <div className={`font-bold ${b.isAttributed ? 'text-white' : 'text-amber-300'}`}>
                                {b.brand}
                              </div>
                              <div className="text-xs text-slate-400">
                                {b.channels.length} creator{b.channels.length > 1 ? 's' : ''}
                              </div>
                            </td>
                            <td className="py-4 px-4">
                              <span className="px-2.5 py-1 rounded-lg bg-blue-500/10 text-blue-300 border border-blue-500/20 font-bold text-xs whitespace-nowrap">
                                {b.mentionCount} placement{b.mentionCount > 1 ? 's' : ''}
                              </span>
                            </td>
                            <td className="py-4 px-4 min-w-[160px]">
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
                                    <span
                                      key={c}
                                      className="px-2 py-0.5 rounded bg-slate-950 border border-slate-700 font-mono text-[11px] text-cyan-300"
                                    >
                                      {c}
                                    </span>
                                  ))}
                                </div>
                              ) : (
                                <span className="text-xs text-slate-500">—</span>
                              )}
                            </td>
                            <td className="py-4 px-4">
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-blue-400">
                                {isExpanded ? (
                                  <>
                                    <span>Hide</span>
                                    <ChevronUp className="w-3.5 h-3.5" />
                                  </>
                                ) : (
                                  <>
                                    <span>Inspect ({b.placements.length})</span>
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  </>
                                )}
                              </span>
                            </td>
                          </tr>

                          {isExpanded && (
                            <tr className="bg-slate-950/70">
                              <td colSpan={7} className="p-4">
                                <div className="space-y-2">
                                  <div className="text-[11px] font-bold uppercase text-indigo-300 tracking-wider">
                                    All Verified Placements for {b.brand}
                                  </div>
                                  {b.placements.map((p) => {
                                    const tsUrl =
                                      p.hasExplicitTimestamp && p.timestampSeconds > 0
                                        ? `https://www.youtube.com/watch?v=${p.videoId}&t=${p.timestampSeconds}s`
                                        : p.videoUrl;
                                    return (
                                      <div
                                        key={p.id}
                                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-900/80 border border-slate-800 text-xs"
                                      >
                                        <div className="min-w-0">
                                          <span className="font-bold text-white">{p.channelName}</span> ·{' '}
                                          <span className="text-slate-300">{p.videoTitle}</span>{' '}
                                          <span className="text-slate-400">
                                            ({(p.viewCount || 0).toLocaleString()} views · {p.type.replace('_', ' ')})
                                          </span>
                                        </div>
                                        <a
                                          href={tsUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center gap-1 text-red-300 hover:text-red-200 font-bold shrink-0"
                                        >
                                          <Play className="w-3 h-3 fill-current" />
                                          <span>
                                            {p.hasExplicitTimestamp && p.timestampSeconds > 0
                                              ? `Watch at ${p.timestampFormatted}`
                                              : 'Watch Video'}
                                          </span>
                                          <ExternalLink className="w-3 h-3" />
                                        </a>
                                      </div>
                                    );
                                  })}
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Promo Code Activity Intelligence + Geographic Arbitrage Calculator */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Promo Code Activity Intelligence */}
            <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-5 sm:p-6 space-y-4">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Tag className="w-4 h-4 text-blue-400" /> Promo Code Activity Intelligence ({promoIntelligence.length})
              </h3>
              {promoIntelligence.length === 0 ? (
                <div className="text-xs text-slate-400">
                  No explicit promo codes extracted in this timeframe/category yet.
                </div>
              ) : (
                <div className="space-y-3 max-h-[360px] overflow-y-auto pr-1">
                  {promoIntelligence.map((intel) => (
                    <div
                      key={intel.brand}
                      className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-bold text-white text-sm">{intel.brand}</div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            intel.spendTier === 'High-Frequency Activity'
                              ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                              : intel.spendTier === 'Multi-Creator Activity'
                              ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                              : 'bg-blue-500/15 text-blue-300 border-blue-500/30'
                          }`}
                        >
                          {intel.spendTier}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {intel.codes.map((c) => (
                          <span
                            key={c}
                            className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 font-mono text-[11px] text-cyan-300"
                          >
                            {c}
                          </span>
                        ))}
                        <span className="text-xs text-slate-400 ml-auto">
                          {formatViews(intel.totalViews)} views
                        </span>
                      </div>
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 border-t border-slate-800/70">
                        <span className="text-[11px] text-slate-300">{intel.counterStrategy}</span>
                        <button
                          type="button"
                          onClick={() => onJumpToBrandPitch(intel.brand)}
                          className="text-[11px] font-bold text-emerald-400 hover:text-emerald-300 shrink-0 text-left"
                        >
                          Pitch Counter-Offer →
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Geographic CPM Reference Benchmarks */}
            <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Globe className="w-4 h-4 text-emerald-400" /> Geographic CPM Reference Benchmarks
                </h3>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  {arbitrageMultiplier}x Tier 1 vs Tier 2 CPM
                </span>
              </div>

              <div className="space-y-3">
                {arbitrageTiers.map((tier) => (
                  <div
                    key={tier.tier}
                    className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div>
                      <div className="font-bold text-white text-xs sm:text-sm">{tier.name}</div>
                      <div className="text-[11px] text-slate-400">
                        {tier.channels} channels · {tier.dailyViews.toLocaleString()} Avg Daily Views (Lifetime)
                      </div>
                    </div>
                    <div className="text-left sm:text-right">
                      <div className="text-xs font-bold text-cyan-300">
                        ${tier.minCpm}–${tier.maxCpm} Benchmark CPM
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Reference index only (not advertiser spend)
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Channel Country Concentration Bars */}
              <div className="pt-3 border-t border-slate-800/80 space-y-2.5">
                <div className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" /> Top Channel Countries
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {countryList.slice(0, 6).map((d) => (
                    <div key={d.country} className="p-2.5 rounded-lg bg-slate-950/50 border border-slate-800 text-xs">
                      <div className="flex justify-between font-bold text-white">
                        <span>{d.country}</span>
                        <span className="text-emerald-400">{d.pct}%</span>
                      </div>
                      <div className="text-[11px] text-slate-400">{d.count} ch</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
