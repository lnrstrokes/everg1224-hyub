import React, { useState, useMemo } from 'react';
import { Lead, ViewMode, CpmSettings, DateWindow } from '../types';
import { matchesDateWindow } from './MarketView';
import {
  detectAgencyNetworks,
  calculateVelocityRatio,
  detectCrossNicheArbitrage,
  isBrandOwnedAiChannel,
  describeLastThree,
  formatMetric,
  TEXT_ONLY_CLEAN_DISCLAIMER,
  AgencyNetwork,
} from '../utils/intelligence';
import { isInstitutionalMention } from '../utils/institutional';
import {
  Search,
  LayoutGrid,
  Table as TableIcon,
  Mail,
  Sparkles,
  Plus,
  ExternalLink,
  Play,
  Gem,
  CheckSquare,
  Square,
  Download,
  Send,
  FileText,
  Calendar,
  Building2,
  Flame,
  Loader2,
} from 'lucide-react';

interface LeadsViewProps {
  leads: Lead[];
  cpmSettings?: CpmSettings;
  onEnrich: (leadId: string, channelName: string, handle: string) => Promise<void>;
  onBulkEnrich: (selectedLeads: Lead[]) => Promise<void>;
  onQueueOutreach: (lead: Lead, customNote?: string) => void;
  onBulkQueueOutreach: (selectedLeads: Lead[], bundleLabel?: string) => void;
  onBulkExportLeadsCsv: (selectedLeads: Lead[], label: string) => void;
  onBulkSaveLeadsToReport: (selectedLeads: Lead[], label: string) => void;
}

export const LeadsView: React.FC<LeadsViewProps> = ({
  leads,
  onEnrich,
  onBulkEnrich,
  onQueueOutreach,
  onBulkQueueOutreach,
  onBulkExportLeadsCsv,
  onBulkSaveLeadsToReport,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [sortBy, setSortBy] = useState<'score' | 'evergreen' | 'velocity' | 'velocityRatio' | 'subscribers' | 'intent' | 'access'>('score');
  const [viewMode, setViewMode] = useState<ViewMode>('table');
  const [enrichingId, setEnrichingId] = useState<string | null>(null);
  const [bulkEnriching, setBulkEnriching] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Advanced Filters
  const [nicheFilter, setNicheFilter] = useState('');
  const [dateWindow, setDateWindow] = useState<DateWindow>('all');
  const [monetizationFilter, setMonetizationFilter] = useState<'all' | 'sponsored' | 'untapped'>('all');
  const [locationFilter, setLocationFilter] = useState('');
  const [velocityFilter, setVelocityFilter] = useState('');
  const [emailStatusFilter, setEmailStatusFilter] = useState('');
  const [minVelocityFilter, setMinVelocityFilter] = useState(0);

  let filtered = leads.filter((lead) => {
    const q = searchTerm.toLowerCase();
    const matchSearch =
      lead.channelName.toLowerCase().includes(q) ||
      lead.niche.toLowerCase().includes(q) ||
      lead.handle.toLowerCase().includes(q) ||
      (lead.email && lead.email.toLowerCase().includes(q)) ||
      (lead.topVideoTitle && lead.topVideoTitle.toLowerCase().includes(q)) ||
      (lead.activeSponsors && lead.activeSponsors.some((s) => s.toLowerCase().includes(q)));

    const matchNiche = nicheFilter ? lead.niche.toLowerCase().includes(nicheFilter.toLowerCase()) : true;
    const matchDate = matchesDateWindow(lead.daysSincePublished, dateWindow);
    const matchMonetization =
      monetizationFilter === 'all'
        ? true
        : monetizationFilter === 'sponsored'
        ? Boolean(lead.hasAdsOrMonetization)
        : !lead.hasAdsOrMonetization;
    const matchLocation = locationFilter ? lead.regionTier.toString() === locationFilter : true;
    const velInfo = calculateVelocityRatio(lead);
    const matchVelHealth = velocityFilter ? velInfo.label === velocityFilter : true;
    const matchEmail =
      emailStatusFilter === 'verified'
        ? Boolean(lead.email)
        : emailStatusFilter === 'missing'
        ? !lead.email
        : true;
    const matchVelocity = lead.dailyViews >= minVelocityFilter;

    return matchSearch && matchNiche && matchDate && matchMonetization && matchLocation && matchVelHealth && matchEmail && matchVelocity;
  });

  if (sortBy === 'score') {
    filtered = [...filtered].sort((a, b) => b.score - a.score);
  } else if (sortBy === 'evergreen') {
    filtered = [...filtered].sort((a, b) => (b.evergreenScore || 0) - (a.evergreenScore || 0));
  } else if (sortBy === 'velocityRatio') {
    filtered = [...filtered].sort((a, b) => {
      const ra = a.subscribers > 0 ? a.dailyViews / a.subscribers : a.dailyViews / 10000;
      const rb = b.subscribers > 0 ? b.dailyViews / b.subscribers : b.dailyViews / 10000;
      return rb - ra;
    });
  } else if (sortBy === 'subscribers') {
    filtered = [...filtered].sort((a, b) => (b.subscribers || 0) - (a.subscribers || 0));
  } else if (sortBy === 'intent') {
    filtered = [...filtered].sort((a, b) => b.verifiedMentions - a.verifiedMentions);
  } else if (sortBy === 'access') {
    filtered = [...filtered].sort((a, b) => (b.email ? 1 : 0) - (a.email ? 1 : 0));
  } else if (sortBy === 'velocity') {
    filtered = [...filtered].sort((a, b) => b.dailyViews - a.dailyViews);
  }

  const agencyNetworks: AgencyNetwork[] = useMemo(() => detectAgencyNetworks(leads), [leads]);
  const agencyEmailsSet = useMemo(
    () => new Set(agencyNetworks.map((n) => n.agencyEmail)),
    [agencyNetworks]
  );
  const untappedTopLeads = useMemo(
    () =>
      [...filtered]
        .filter((l) => !l.hasAdsOrMonetization && !isBrandOwnedAiChannel(l.channelName))
        .sort((a, b) => b.dailyViews - a.dailyViews)
        .slice(0, 6),
    [filtered]
  );

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allVisibleSelected = filtered.length > 0 && filtered.every((l) => selectedIds.has(l.id));
  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.map((l) => l.id)));
    }
  };

  const selectAllUntapped = () => {
    setSelectedIds(new Set(filtered.filter((l) => !l.hasAdsOrMonetization).map((l) => l.id)));
  };

  const selectedLeads = leads.filter((l) => selectedIds.has(l.id));
  const selectedMissingEmailCount = selectedLeads.filter((l) => !l.email).length;

  const totalDaily = filtered.reduce((s, l) => s + (l.dailyViews || 0), 0);
  const withEmailCount = filtered.filter((l) => l.email).length;
  const avgScore = filtered.length ? Math.round(filtered.reduce((s, l) => s + l.score, 0) / filtered.length) : 0;
  const uniqueNiches = Array.from(new Set(leads.map((l) => l.niche).filter(Boolean)));

  const handleEnrichClick = async (lead: Lead) => {
    setEnrichingId(lead.id);
    await onEnrich(lead.id, lead.channelName, lead.handle);
    setEnrichingId(null);
  };

  const handleBulkEnrichClick = async () => {
    setBulkEnriching(true);
    try {
      await onBulkEnrich(selectedLeads);
    } finally {
      setBulkEnriching(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Agency / Shared-Email Network Opportunities */}
      {agencyNetworks.length > 0 && (
        <div className="bg-gradient-to-r from-indigo-950/60 via-slate-900/80 to-slate-900/80 backdrop-blur-md rounded-2xl border border-indigo-500/30 p-4 sm:p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                <Building2 className="w-4 h-4 text-indigo-400" /> Agency &amp; Network Bundled Opportunities ({agencyNetworks.length})
              </h3>
              <p className="text-xs text-slate-400">
                Detected shared agency/management emails across multiple channels — pitch multi-channel bundles with 1 click.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {agencyNetworks.map((net) => (
              <div
                key={net.agencyEmail}
                className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-mono text-xs font-bold text-indigo-300">{net.agencyEmail}</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                      {net.channels.length} channels · {net.combinedDailyViews.toLocaleString()} Avg Daily Views (Lifetime)
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {net.channels.map((ch) => (
                      <span key={ch.id} className="px-2 py-0.5 rounded bg-slate-900 text-slate-200 border border-slate-800 text-[11px]">
                        {ch.channelName} ({ch.subscribers > 0 ? `${(ch.subscribers / 1000).toFixed(1)}K` : 'Creator'})
                      </span>
                    ))}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onBulkQueueOutreach(net.channels, `Agency Bundle (${net.agencyEmail})`)}
                  className="w-full sm:w-auto self-start flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition-all"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Bundle Pitch All {net.channels.length} to Outreach</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Actionable Clean Videos & Cross-Niche Arbitrage Spotlight */}
      {untappedTopLeads.length > 0 && (
        <div className="bg-gradient-to-r from-emerald-950/50 via-slate-900/70 to-slate-900/70 backdrop-blur-md rounded-2xl border border-emerald-500/30 p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                <Gem className="w-4 h-4 text-emerald-400" /> Clean Video Spotlight (Zero Text Signals Detected)
              </h3>
              <p className="text-xs text-slate-400">
                High-traffic videos with zero commercial text signals. {TEXT_ONLY_CLEAN_DISCLAIMER}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onBulkQueueOutreach(untappedTopLeads, 'Clean Video Roster')}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-all"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Queue Top {untappedTopLeads.length} Clean Creators</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {untappedTopLeads.map((u) => (
              <div key={u.id} className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-white text-xs sm:text-sm truncate">{u.channelName}</div>
                    <div className="text-[11px] text-emerald-400 font-semibold">
                      {u.dailyViews.toLocaleString()} Avg Daily Views (Lifetime) · {u.subscribers > 0 ? `${u.subscribers.toLocaleString()} subs` : 'Clean Video'}
                    </div>
                  </div>
                  {u.email ? (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 shrink-0">
                      Email Ready
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30 shrink-0">
                      Needs OSINT
                    </span>
                  )}
                </div>

                {u.topVideoUrl && (
                  <a
                    href={u.topVideoUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 text-[11px] text-blue-400 hover:text-blue-300 truncate"
                  >
                    <Play className="w-3 h-3 fill-current shrink-0" />
                    <span className="truncate">{u.topVideoTitle || 'Clean Video'}</span>
                  </a>
                )}

                <div className="flex items-center gap-2 pt-1">
                  {!u.email && (
                    <button
                      type="button"
                      onClick={() => handleEnrichClick(u)}
                      disabled={enrichingId === u.id}
                      className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 border border-blue-500/30 text-[11px] font-semibold"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>{enrichingId === u.id ? '...' : 'Find Email'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onQueueOutreach(u)}
                    className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px] font-semibold"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Add to Queue</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Controls & Search Bar */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-4 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row gap-4 items-stretch lg:items-center justify-between">
          <div className="relative flex-1 lg:max-w-md">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filter discovered channels, emails, sponsors..."
              className="w-full bg-slate-950/80 border border-slate-800 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 transition-all"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5 justify-between lg:justify-end">
            <button
              onClick={toggleSelectAllVisible}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-950 hover:bg-slate-800 text-xs font-semibold text-slate-200 border border-slate-800 transition-all"
            >
              {allVisibleSelected ? <CheckSquare className="w-3.5 h-3.5 text-blue-400" /> : <Square className="w-3.5 h-3.5" />}
              <span>{allVisibleSelected ? 'Deselect All' : `Select All (${filtered.length})`}</span>
            </button>

            <button
              onClick={selectAllUntapped}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-950/60 hover:bg-emerald-900/50 text-xs font-semibold text-emerald-300 border border-emerald-500/30 transition-all"
            >
              <Gem className="w-3.5 h-3.5" />
              <span>Select Untapped</span>
            </button>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="bg-slate-950/80 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
            >
              <option value="score">Sort: Fit Score</option>
              <option value="velocityRatio">Sort: Reach-to-Subs Ratio</option>
              <option value="evergreen">Sort: Evergreen Score</option>
              <option value="velocity">Sort: Avg Daily Views (Lifetime)</option>
              <option value="subscribers">Sort: Subscribers</option>
              <option value="intent">Sort: Commercial Signals</option>
              <option value="access">Sort: Email First</option>
            </select>

            <div className="flex items-center bg-slate-950/80 border border-slate-800 rounded-xl p-1">
              <button
                onClick={() => setViewMode('table')}
                className={`p-1.5 rounded-lg transition-all ${viewMode === 'table' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'}`}
                title="Table View"
              >
                <TableIcon className="w-4 h-4" />
              </button>
              <button
                onClick={() => setViewMode('cards')}
                className={`p-1.5 rounded-lg transition-all ${viewMode === 'cards' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'}`}
                title="Cards View"
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Advanced Filters Panel */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-2.5 pt-3 border-t border-slate-800/80">
          <div>
            <label className="text-[10px] text-slate-400 uppercase font-semibold mb-1 block">Category</label>
            <select
              value={nicheFilter}
              onChange={(e) => setNicheFilter(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs text-white"
            >
              <option value="">All Categories</option>
              {uniqueNiches.map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-[10px] text-slate-400 uppercase font-semibold mb-1 flex items-center gap-1">
              <Calendar className="w-3 h-3 text-cyan-400" /> Date Window
            </label>
            <select
              value={dateWindow}
              onChange={(e) => setDateWindow(e.target.value as DateWindow)}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs text-white"
            >
              <option value="all">All Dates</option>
              <option value="30d">Last 30 Days</option>
              <option value="60d">Last 60 Days</option>
              <option value="90d">Last 90 Days</option>
              <option value="older_90d">90+ Days</option>
            </select>
          </div>

          <div>
            <label className="text-[10px] text-slate-400 uppercase font-semibold mb-1 block">Monetization</label>
            <select
              value={monetizationFilter}
              onChange={(e) => setMonetizationFilter(e.target.value as any)}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs text-white"
            >
              <option value="all">All Channels</option>
              <option value="sponsored">Sponsored</option>
              <option value="untapped">No Ads / Untapped</option>
            </select>
          </div>

          <div>
            <label className="text-[10px] text-slate-400 uppercase font-semibold mb-1 block">Location Tier</label>
            <select
              value={locationFilter}
              onChange={(e) => setLocationFilter(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs text-white"
            >
              <option value="">All Regions</option>
              <option value="1">Tier 1 (US/UK/CA)</option>
              <option value="2">Tier 2 (EU/JP/SG)</option>
              <option value="3">Tier 3 (Emerging)</option>
            </select>
          </div>

          <div>
            <label className="text-[10px] text-slate-400 uppercase font-semibold mb-1 block">Reach-to-Subs Tier</label>
            <select
              value={velocityFilter}
              onChange={(e) => setVelocityFilter(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs text-white"
            >
              <option value="">All Ratios</option>
              <option value="Early Launch (<7d)">Early Launch (&lt;7d)</option>
              <option value="Viral / Rising">Viral / Rising</option>
              <option value="Healthy">Healthy</option>
              <option value="Declining">Declining</option>
              <option value="Dead / Low Reach">Dead / Low Reach</option>
              <option value="Viral / Hidden Subs">Viral (Hidden Subs)</option>
            </select>
          </div>

          <div>
            <label className="text-[10px] text-slate-400 uppercase font-semibold mb-1 block">Email Status</label>
            <select
              value={emailStatusFilter}
              onChange={(e) => setEmailStatusFilter(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs text-white"
            >
              <option value="">Any Status</option>
              <option value="verified">Verified Email</option>
              <option value="missing">Missing Email (Needs OSINT)</option>
            </select>
          </div>

          <div>
            <label className="text-[10px] text-slate-400 uppercase font-semibold mb-1 block">Min Avg Daily Views</label>
            <select
              value={minVelocityFilter}
              onChange={(e) => setMinVelocityFilter(Number(e.target.value))}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs text-white"
            >
              <option value={0}>Any Views</option>
              <option value={1000}>1k+ Avg/day</option>
              <option value={5000}>5k+ Avg/day</option>
              <option value={25000}>25k+ Avg/day</option>
            </select>
          </div>
        </div>

        {/* Metrics Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-800/80">
          <div className="bg-slate-950/40 p-3 rounded-xl border border-slate-800/60">
            <div className="text-[11px] text-slate-400 uppercase tracking-wider">Channels Matching</div>
            <div className="text-xl font-black text-white mt-1">{filtered.length}</div>
          </div>
          <div className="bg-slate-950/40 p-3 rounded-xl border border-slate-800/60">
            <div className="text-[11px] text-slate-400 uppercase tracking-wider">30d Projected Views (at lifetime avg)</div>
            <div className="text-xl font-black text-white mt-1">{((totalDaily * 30) / 1000000).toFixed(2)}M</div>
          </div>
          <div className="bg-slate-950/40 p-3 rounded-xl border border-slate-800/60">
            <div className="text-[11px] text-slate-400 uppercase tracking-wider">Average Fit Score</div>
            <div className="text-xl font-black text-white mt-1">{avgScore}/100</div>
          </div>
          <div className="bg-slate-950/40 p-3 rounded-xl border border-slate-800/60">
            <div className="text-[11px] text-slate-400 uppercase tracking-wider">Direct Email Rate</div>
            <div className="text-xl font-black text-white mt-1">
              {filtered.length ? Math.round((withEmailCount / filtered.length) * 100) : 0}%
            </div>
          </div>
        </div>
      </div>

      {/* Bulk Action Bar */}
      {selectedLeads.length > 0 && (
        <div className="sticky top-20 z-30 bg-blue-950/90 backdrop-blur-xl border border-blue-500/40 rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xl">
          <div className="text-xs sm:text-sm font-bold text-white flex items-center gap-2">
            <CheckSquare className="w-4 h-4 text-blue-400" />
            <span>
              {selectedLeads.length} channel{selectedLeads.length > 1 ? 's' : ''} selected
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selectedMissingEmailCount > 0 && (
              <button
                onClick={handleBulkEnrichClick}
                disabled={bulkEnriching}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold shadow-sm transition-all disabled:opacity-50"
              >
                {bulkEnriching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                <span>{bulkEnriching ? 'Enriching...' : `OSINT Enrich (${selectedMissingEmailCount})`}</span>
              </button>
            )}

            <button
              onClick={() => onBulkQueueOutreach(selectedLeads)}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-sm transition-all"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Move to Outreach</span>
            </button>

            <button
              onClick={() => onBulkSaveLeadsToReport(selectedLeads, nicheFilter || 'Selected Creator Leads')}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shadow-sm transition-all"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Create Report from Selected</span>
            </button>

            <button
              onClick={() => onBulkExportLeadsCsv(selectedLeads, nicheFilter || 'selected_leads')}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 text-xs font-bold transition-all"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Selected CSV</span>
            </button>
          </div>
        </div>
      )}

      {/* Leads Content */}
      {filtered.length === 0 ? (
        <div className="bg-slate-900/40 border border-slate-800 rounded-2xl p-12 text-center">
          <div className="w-12 h-12 rounded-full bg-slate-800 flex items-center justify-center mx-auto mb-4 text-slate-400">
            <Search className="w-6 h-6" />
          </div>
          <h3 className="text-lg font-bold text-white">No channels match your filters</h3>
          <p className="text-sm text-slate-400 mt-1">
            Use the Fresh Search bar above (25–100 videos) or adjust your filter criteria.
          </p>
        </div>
      ) : viewMode === 'table' ? (
        <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/50 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <th className="py-3.5 px-3 w-10">
                    <button onClick={toggleSelectAllVisible} className="text-slate-400 hover:text-white">
                      {allVisibleSelected ? <CheckSquare className="w-4 h-4 text-blue-400" /> : <Square className="w-4 h-4" />}
                    </button>
                  </th>
                  <th className="py-3.5 px-4">Channel &amp; Linked Video</th>
                  <th className="py-3.5 px-4">Avg Daily Views (Lifetime)</th>
                  <th className="py-3.5 px-4">Last 3 Uploads</th>
                  <th className="py-3.5 px-4">Commercial Signal</th>
                  <th className="py-3.5 px-4">Contact Access</th>
                  <th className="py-3.5 px-4">Region</th>
                  <th className="py-3.5 px-4">Fit / Evergreen</th>
                  <th className="py-3.5 px-4">Audience Overlap</th>
                  <th className="py-3.5 px-4">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-sm">
                {filtered.map((lead) => {
                  const isSelected = selectedIds.has(lead.id);
                  const velInfo = calculateVelocityRatio(lead);
                  const cross = detectCrossNicheArbitrage(lead.niche, lead.topVideoTitle || '');
                  const isAgency = Boolean(lead.email && agencyEmailsSet.has(lead.email.trim().toLowerCase()));
                  return (
                    <tr key={lead.id} className={`transition-all ${isSelected ? 'bg-blue-950/30' : 'hover:bg-slate-800/30'}`}>
                      <td className="py-4 px-3">
                        <button onClick={() => toggleSelect(lead.id)} className="text-slate-400 hover:text-white">
                          {isSelected ? <CheckSquare className="w-4 h-4 text-blue-400" /> : <Square className="w-4 h-4" />}
                        </button>
                      </td>
                      <td className="py-4 px-4 max-w-xs">
                        <div className="font-bold text-white flex items-center gap-1.5 flex-wrap">
                          <span>{lead.channelName}</span>
                          {lead.isUntappedEvergreen && (
                            <span title="Clean Video Within Monetized Channel (Text-only scan)">
                              <Gem className="w-3.5 h-3.5 text-emerald-400" />
                            </span>
                          )}
                          {isAgency && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 text-[10px] font-bold">
                              Agency Network
                            </span>
                          )}
                          {isInstitutionalMention(lead) ? (
                            <span
                              title="Institutional channel — counts toward Total Market Views but is excluded from Actionable Clean Inventory."
                              className="px-1.5 py-0.5 rounded bg-slate-600/25 text-slate-300 border border-slate-500/40 text-[10px] font-bold"
                            >
                              Institutional/Non-Bookable
                            </span>
                          ) : (
                            <span
                              title="Clean, non-institutional creator — eligible for outreach."
                              className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold"
                            >
                              Verified Actionable
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-400 mt-0.5">{lead.handle} · {lead.niche}</div>
                        {lead.topVideoUrl && (
                          <a
                            href={lead.topVideoUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300 mt-1 truncate max-w-full"
                          >
                            <Play className="w-3 h-3 fill-current shrink-0" />
                            <span className="truncate">{lead.topVideoTitle || 'Watch Video'}</span>
                            <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                        )}
                      </td>
                      <td className="py-4 px-4">
                        <div className="font-semibold text-white">
                          {lead.dailyViews > 0 ? `${lead.dailyViews.toLocaleString()} avg/day` : '—'}
                        </div>
                        <div className="text-xs text-slate-400">
                          {lead.subscribers > 0 ? `${lead.subscribers.toLocaleString()} subs` : 'Unknown Subs'}
                        </div>
                        <span
                          title={velInfo.guardrailNote}
                          className={`mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${velInfo.badgeClass}`}
                        >
                          <Flame className="w-2.5 h-2.5" /> {velInfo.label} ({velInfo.ratioDisplay})
                        </span>
                        {velInfo.guardrailNote && (
                          <div className="text-[10px] text-amber-300 mt-0.5">{velInfo.guardrailNote}</div>
                        )}
                      </td>
                      <td className="py-4 px-4 max-w-[190px]">
                        {(() => {
                          const lt = lead.lastThree;
                          const badge = describeLastThree(lead);
                          if (!lt || !badge) {
                            return <span className="text-xs text-slate-500">Not scanned</span>;
                          }
                          return (
                            <div>
                              <span
                                title={badge.detail}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${badge.badgeClass}`}
                              >
                                {badge.label}
                              </span>
                              <div className="text-[11px] text-slate-400 mt-1">
                                {lt.status === 'ok'
                                  ? `${lt.videosAboveThreshold}/${lt.returned} above ${formatMetric(lt.thresholdViews)} views`
                                  : lt.reason || 'Insufficient data'}
                              </div>
                              {lt.status === 'ok' && lt.topVideoSharePct !== null && (
                                <div className="text-[10px] text-slate-500">
                                  Top video = {lt.topVideoSharePct}% of sampled views
                                </div>
                              )}
                              {lt.videos.length > 0 && (
                                <table className="mt-1.5 w-full text-[10px] border-t border-slate-800/70">
                                  <thead>
                                    <tr className="text-slate-500">
                                      <th className="text-left font-medium py-0.5 pr-1">Video</th>
                                      <th className="text-right font-medium py-0.5 pl-1 whitespace-nowrap">Views</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {lt.videos.map((v) => (
                                      <tr key={v.videoId} className="border-t border-slate-800/40">
                                        <td className="py-0.5 pr-1 max-w-[130px]">
                                          <a
                                            href={v.url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            title={`${v.title} — ${formatMetric(v.views)} views, ${formatMetric(v.engagementRatePct, '%')} engagement`}
                                            className="block text-blue-400 hover:text-blue-300 truncate"
                                          >
                                            {v.title}
                                          </a>
                                        </td>
                                        <td className="py-0.5 pl-1 text-right text-slate-400 font-mono tabular-nums whitespace-nowrap">
                                          {formatMetric(v.views)}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="py-4 px-4">
                        <div className={`font-medium text-xs ${lead.hasAdsOrMonetization ? 'text-slate-200' : 'text-emerald-300'}`}>
                          {lead.hasAdsOrMonetization ? 'Monetized Channel' : 'Clean Video (Text-Only)'}
                        </div>
                        <div className="text-xs text-slate-400">
                          {lead.activeSponsors.length > 0 ? lead.activeSponsors.join(', ') : 'No text signals detected'}
                        </div>
                      </td>
                      <td className="py-4 px-4">
                        {lead.email ? (
                          <div>
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                              <Mail className="w-3 h-3" /> {lead.email}
                            </span>
                            <div className="text-[11px] text-slate-500 mt-0.5">{lead.emailConfidence}</div>
                          </div>
                        ) : (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-500/10 text-amber-300 border border-amber-500/20">
                            Comment Draft Ready
                          </span>
                        )}
                      </td>
                      <td className="py-4 px-4">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                            lead.regionTier === 1
                              ? 'bg-blue-500/10 text-blue-400 border border-blue-500/20'
                              : lead.regionTier === 2
                              ? 'bg-purple-500/10 text-purple-400 border border-purple-500/20'
                              : 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                          }`}
                        >
                          Tier {lead.regionTier} ({lead.country})
                        </span>
                      </td>
                      <td className="py-4 px-4">
                        <div className="flex items-center gap-2">
                          <div className="w-12 h-2 bg-slate-800 rounded-full overflow-hidden">
                            <div className="h-full bg-blue-500 rounded-full" style={{ width: `${lead.score}%` }} />
                          </div>
                          <span className="text-xs font-bold text-white">{lead.score}</span>
                        </div>
                        {typeof lead.evergreenScore === 'number' && lead.evergreenScore > 0 && (
                          <div className="text-[10px] text-emerald-400 mt-0.5">Evergreen: {lead.evergreenScore}</div>
                        )}
                      </td>
                      <td className="py-4 px-4 max-w-[180px]">
                        <div className="font-bold text-cyan-300 text-xs truncate">{cross.vertical}</div>
                        <div className="text-[11px] text-slate-400 truncate" title={cross.audienceOverlapReason}>
                          {cross.isCrossNiche ? 'Cross-niche AI overlap' : 'Direct AI-buyer intent'}
                        </div>
                      </td>
                      <td className="py-4 px-4">
                        <div className="flex items-center gap-1.5">
                          {!lead.email && (
                            <button
                              onClick={() => handleEnrichClick(lead)}
                              disabled={enrichingId === lead.id}
                              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-sm transition-all disabled:opacity-50"
                              title="Search public web for creator business email"
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                              <span>{enrichingId === lead.id ? '...' : 'Enrich'}</span>
                            </button>
                          )}
                          <button
                            onClick={() => onQueueOutreach(lead)}
                            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 transition-all"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Queue</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((lead) => {
            const isSelected = selectedIds.has(lead.id);
            const velInfo = calculateVelocityRatio(lead);
            const cross = detectCrossNicheArbitrage(lead.niche, lead.topVideoTitle || '');
            return (
              <div
                key={lead.id}
                className={`bg-slate-900/60 backdrop-blur-md rounded-2xl border p-5 flex flex-col justify-between shadow-sm transition-all ${
                  isSelected ? 'border-blue-500 ring-1 ring-blue-500/30' : 'border-slate-800'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <button onClick={() => toggleSelect(lead.id)} className="mt-0.5 text-slate-400 hover:text-white shrink-0">
                        {isSelected ? <CheckSquare className="w-4 h-4 text-blue-400" /> : <Square className="w-4 h-4" />}
                      </button>
                      <div className="min-w-0">
                        <div className="font-bold text-white text-base flex items-center gap-1.5 truncate">
                          <span className="truncate">{lead.channelName}</span>
                          {lead.isUntappedEvergreen && <Gem className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                          {lead.commented && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-300 border border-rose-500/30 shrink-0">
                              Commented
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-400 truncate">{lead.handle} · {lead.niche}</div>
                      </div>
                    </div>
                    <div className="text-lg font-black text-blue-400 shrink-0">{lead.score}</div>
                  </div>

                  {lead.topVideoUrl && (
                    <a
                      href={lead.topVideoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-3 flex items-center gap-1.5 text-xs text-blue-400 hover:text-blue-300"
                    >
                      <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                      <span className="truncate">{lead.topVideoTitle}</span>
                    </a>
                  )}

                  <div className="grid grid-cols-2 gap-3 my-4 p-3 rounded-xl bg-slate-950/50 border border-slate-800/80">
                    <div>
                      <div className="text-[11px] text-slate-400 uppercase">Avg Daily (Lifetime)</div>
                      <div className="text-sm font-bold text-white mt-0.5">
                        {lead.dailyViews > 0 ? `${lead.dailyViews.toLocaleString()} avg/d` : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400 uppercase">Vertical Overlap</div>
                      <div className="text-sm font-bold text-cyan-300 mt-0.5 truncate">{cross.vertical}</div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 mb-4">
                    <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${velInfo.badgeClass}`}>
                      {velInfo.label} ({velInfo.ratioDisplay})
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-500/10 text-blue-400 border border-blue-500/20">
                      Tier {lead.regionTier} ({lead.country})
                    </span>
                    {lead.email ? (
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                        ✉ {lead.email}
                      </span>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-500/10 text-amber-300 border border-amber-500/20">
                        {lead.hasAdsOrMonetization ? 'Comment Draft Ready' : 'No Ads · Sponsor Eligible'}
                      </span>
                    )}
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-800 flex gap-2">
                  {!lead.email && (
                    <button
                      onClick={() => handleEnrichClick(lead)}
                      disabled={enrichingId === lead.id}
                      className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-sm transition-all disabled:opacity-50"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{enrichingId === lead.id ? 'Enriching...' : 'Enrich Email'}</span>
                    </button>
                  )}
                  <button
                    onClick={() => onQueueOutreach(lead)}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 transition-all"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Queue Outreach</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
