import React, { useState, useEffect, useMemo } from 'react';
import { Mention, DateWindow } from '../types';
import { matchesDateWindow } from './MarketView';
import { apiFetchJson } from '../utils/apiFetch';
import {
  clusterMentionsByBrand,
  normalizeSignalType,
  isCommercialSignal,
  isBrandOwnedAiChannel,
  detectCrossNicheArbitrage,
  sanitizePromoCode,
  EARLY_LAUNCH_GUARDRAIL,
  TEXT_ONLY_CLEAN_DISCLAIMER,
} from '../utils/intelligence';
import {
  Search,
  Tag,
  Play,
  Copy,
  Check,
  MessageSquarePlus,
  Sparkles,
  ExternalLink,
  Loader2,
  Gem,
  ArrowUpDown,
  Calendar,
  CheckSquare,
  Square,
  Send,
  FileText,
  Download,
  Layers,
  List,
  Clock,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';

interface MentionsViewProps {
  mentions: Mention[];
  mentionsCount: number;
  initialMode?: 'all' | 'sponsored' | 'untapped';
  onCopySnippet: (snippet: string) => void;
  onUpdateCommentDraft: (mentionId: string, draft: string) => void;
  onCopyCommentDraft: (draft: string, channelName: string) => void;
  onBulkMoveToOutreach: (selectedMentions: Mention[]) => void;
  onBulkSaveToReport: (selectedMentions: Mention[], label: string) => void;
  onExportSelectedMentionsCsv: (selectedMentions: Mention[]) => void;
}

export const MentionsView: React.FC<MentionsViewProps> = ({
  mentions,
  mentionsCount,
  initialMode = 'all',
  onCopySnippet,
  onUpdateCommentDraft,
  onCopyCommentDraft,
  onBulkMoveToOutreach,
  onBulkSaveToReport,
  onExportSelectedMentionsCsv,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [monetizationMode, setMonetizationMode] = useState<'all' | 'sponsored' | 'untapped'>(initialMode);
  const [displayMode, setDisplayMode] = useState<'list' | 'clusters'>('list');
  const [expandedCluster, setExpandedCluster] = useState<string | null>(null);
  const [dateWindow, setDateWindow] = useState<DateWindow>('all');
  const [typeFilter, setTypeFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [sortBy, setSortBy] = useState<'views' | 'dailyViews' | 'evergreen' | 'date' | 'brand'>('views');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedCommentId, setCopiedCommentId] = useState<string | null>(null);
  const [refiningId, setRefiningId] = useState<string | null>(null);

  useEffect(() => {
    setMonetizationMode(initialMode);
  }, [initialMode]);

  const categories = Array.from(new Set(mentions.map((m) => m.category).filter(Boolean))) as string[];
  const sponsoredCount = mentions.filter((m) =>
    isCommercialSignal(m.type, m.hasAdsOrMonetization, m.snippet, m.brand)
  ).length;
  const untappedCount = mentions.filter(
    (m) => normalizeSignalType(m.type, m.hasAdsOrMonetization, m.snippet, m.brand) === 'unsponsored'
  ).length;

  let filtered = mentions.filter((m) => {
    const q = searchTerm.toLowerCase();
    const signal = normalizeSignalType(m.type, m.hasAdsOrMonetization, m.snippet, m.brand);
    const matchSearch =
      m.brand.toLowerCase().includes(q) ||
      m.channelName.toLowerCase().includes(q) ||
      m.videoTitle.toLowerCase().includes(q) ||
      (m.code && m.code.toLowerCase().includes(q)) ||
      m.snippet.toLowerCase().includes(q);

    const matchMode =
      monetizationMode === 'all'
        ? true
        : monetizationMode === 'sponsored'
        ? signal === 'sponsored_video' || signal === 'ad_read' || signal === 'affiliate'
        : signal === 'unsponsored';

    const matchDate = matchesDateWindow(m.daysSincePublished, dateWindow);
    const matchType = typeFilter ? signal === typeFilter : true;
    const matchCategory = categoryFilter ? m.category === categoryFilter : true;
    return matchSearch && matchMode && matchDate && matchType && matchCategory;
  });

  if (sortBy === 'views') {
    filtered = [...filtered].sort((a, b) => (b.viewCount || 0) - (a.viewCount || 0));
  } else if (sortBy === 'dailyViews') {
    filtered = [...filtered].sort((a, b) => (b.dailyViews || 0) - (a.dailyViews || 0));
  } else if (sortBy === 'evergreen') {
    filtered = [...filtered].sort((a, b) => (b.evergreenScore || 0) - (a.evergreenScore || 0));
  } else if (sortBy === 'date') {
    filtered = [...filtered].sort((a, b) => b.verifiedAt.localeCompare(a.verifiedAt));
  } else if (sortBy === 'brand') {
    filtered = [...filtered].sort((a, b) => a.brand.localeCompare(b.brand));
  }

  const brandClusters = useMemo(() => clusterMentionsByBrand(filtered), [filtered]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allVisibleSelected = filtered.length > 0 && filtered.every((m) => selectedIds.has(m.id));
  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.map((m) => m.id)));
    }
  };

  const selectAllUntappedHighTraffic = () => {
    const untappedIds = filtered
      .filter((m) => normalizeSignalType(m.type, m.hasAdsOrMonetization, m.snippet, m.brand) === 'unsponsored')
      .map((m) => m.id);
    setSelectedIds(new Set(untappedIds));
  };

  const selectedMentions = mentions.filter((m) => selectedIds.has(m.id));

  const handleCopySnippet = (m: Mention) => {
    onCopySnippet(m.snippet);
    setCopiedId(m.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleCopyComment = (m: Mention) => {
    onCopyCommentDraft(m.commentDraft, m.channelName);
    setCopiedCommentId(m.id);
    setTimeout(() => setCopiedCommentId(null), 2000);
  };

  const handleRefineDraft = async (m: Mention) => {
    setRefiningId(m.id);
    try {
      const { data } = await apiFetchJson('/api/ai/comment-draft', {
        method: 'POST',
        body: JSON.stringify({
          channelName: m.channelName,
          videoTitle: m.videoTitle,
          detectedBrand: m.brand,
          hasAds: Boolean(m.hasAdsOrMonetization),
          snippet: m.snippet,
          offerContext: m.hasAdsOrMonetization
            ? 'adding channel to active sponsor roster'
            : 'informing creator of adding channel to vetted roster eligible for paid brand sponsorship earnings',
        }),
      });
      if (data.success && data.draft) {
        onUpdateCommentDraft(m.id, data.draft);
      }
    } catch {
      // keep existing draft
    } finally {
      setRefiningId(null);
    }
  };

  const formatViews = (v: number) => {
    if (v >= 1000000) return `${(v / 1000000).toFixed(2)}M`;
    if (v >= 1000) return `${(v / 1000).toFixed(1)}K`;
    return String(v);
  };

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-5 sm:p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Tag className="w-5 h-5 text-indigo-400" />
            <h2 className="text-lg sm:text-xl font-bold text-white">Video Explorer &amp; Brand Clustering (Timestamps &amp; No-Ads)</h2>
          </div>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Inspect timestamped sponsor mentions, cluster repeat sponsors, or isolate high-traffic no-ads videos for Outreach &amp; Reports.
          </p>
        </div>
        <div className="px-4 py-2 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-300 text-xs sm:text-sm font-semibold shrink-0">
          {mentionsCount} Total Videos
        </div>

        <div className="mt-3 p-3 rounded-xl bg-slate-950/80 border border-slate-800/60 text-xs font-bold text-slate-400 uppercase tracking-wider">
          <div className="flex flex-wrap gap-2">
            <span className="bg-blue-500/15 text-blue-300 border border-blue-500/30 px-2 py-1 rounded">OBSERVED: {mentions.filter((m) => m.evidenceStatus === 'OBSERVED').length}</span>
            <span className="bg-amber-500/15 text-amber-300 border border-amber-500/30 px-2 py-1 rounded">INFERRED: {mentions.filter((m) => m.evidenceStatus === 'INFERRED').length}</span>
            <span className="bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 px-2 py-1 rounded">VERIFIED: {mentions.filter((m) => m.evidenceStatus === 'VERIFIED').length}</span>
            <span className="bg-slate-500/15 text-slate-300 border border-slate-500/30 px-2 py-1 rounded">UNKNOWN: {mentions.filter((m) => m.evidenceStatus === 'UNKNOWN').length}</span>
            <span className="bg-rose-500/15 text-rose-300 border border-rose-500/30 px-2 py-1 rounded">NOT DETECTED: {mentions.filter((m) => m.evidenceStatus === 'NOT DETECTED').length}</span>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-800/60"><strong>Auto-detected:</strong> {mentions.filter((m) => m.evidenceStatus && m.evidenceStatus !== 'VERIFIED').length} | <strong>Manually verified:</strong> {mentions.filter((m) => m.evidenceStatus === 'VERIFIED').length}</div>
        </div>
      </div>

      {/* Mode Quick Switch + View Toggle + Filters */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setMonetizationMode('all')}
              className={`px-3 py-2 rounded-xl text-xs font-bold transition-all border ${
                monetizationMode === 'all'
                  ? 'bg-blue-600 text-white border-blue-500 shadow-sm'
                  : 'bg-slate-950/70 text-slate-300 border-slate-800 hover:border-slate-700'
              }`}
            >
              All ({mentions.length})
            </button>

            <button
              onClick={() => setMonetizationMode('sponsored')}
              className={`px-3 py-2 rounded-xl text-xs font-bold transition-all border ${
                monetizationMode === 'sponsored'
                  ? 'bg-indigo-600 text-white border-indigo-500 shadow-sm'
                  : 'bg-slate-950/70 text-slate-300 border-slate-800 hover:border-slate-700'
              }`}
            >
              Commercial Signals ({sponsoredCount})
            </button>

            <button
              onClick={() => {
                setMonetizationMode('untapped');
                setDisplayMode('list');
                setSortBy('evergreen');
              }}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-all border ${
                monetizationMode === 'untapped'
                  ? 'bg-emerald-600 text-white border-emerald-500 shadow-sm'
                  : 'bg-emerald-950/40 text-emerald-300 border-emerald-500/30 hover:bg-emerald-900/40'
              }`}
            >
              <Gem className="w-3.5 h-3.5" />
              <span>Clean Videos · Text-Only Scan ({untappedCount})</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* List vs Brand Clustering View Switch */}
            <div className="flex items-center bg-slate-950/80 border border-slate-800 rounded-xl p-1">
              <button
                type="button"
                onClick={() => setDisplayMode('list')}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  displayMode === 'list' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                <span>Videos</span>
              </button>
              <button
                type="button"
                onClick={() => setDisplayMode('clusters')}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  displayMode === 'clusters' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Brand Clusters ({brandClusters.length})</span>
              </button>
            </div>

            {displayMode === 'list' && (
              <>
                <button
                  onClick={toggleSelectAllVisible}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 text-xs font-semibold text-slate-200 border border-slate-800 transition-all"
                >
                  {allVisibleSelected ? <CheckSquare className="w-3.5 h-3.5 text-blue-400" /> : <Square className="w-3.5 h-3.5" />}
                  <span>{allVisibleSelected ? 'Deselect All' : `Select Visible (${filtered.length})`}</span>
                </button>

                {untappedCount > 0 && (
                  <button
                    onClick={selectAllUntappedHighTraffic}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-950/60 hover:bg-emerald-900/50 text-xs font-semibold text-emerald-300 border border-emerald-500/30 transition-all"
                  >
                    <Gem className="w-3.5 h-3.5" />
                    <span>Select Untapped</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Search, Date Window, Category, Ad Type & Sorting */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-3 border-t border-slate-800/80">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search brand, channel, title..."
              className="w-full bg-slate-950/80 border border-slate-800 rounded-xl pl-9 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 transition-all"
            />
          </div>

          <div className="flex items-center gap-1.5 bg-slate-950/80 border border-slate-800 rounded-xl px-3 py-2">
            <Calendar className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <select
              value={dateWindow}
              onChange={(e) => setDateWindow(e.target.value as DateWindow)}
              className="w-full bg-transparent text-xs text-white focus:outline-none"
            >
              <option value="all" className="bg-slate-900">All Dates</option>
              <option value="30d" className="bg-slate-900">Last 30 Days</option>
              <option value="60d" className="bg-slate-900">Last 60 Days</option>
              <option value="90d" className="bg-slate-900">Last 90 Days</option>
              <option value="older_90d" className="bg-slate-900">90+ Days (Archive)</option>
            </select>
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="bg-slate-950/80 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="bg-slate-950/80 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
          >
            <option value="">All Signal Types</option>
            <option value="sponsored_video">sponsored_video</option>
            <option value="ad_read">ad_read</option>
            <option value="affiliate">affiliate</option>
            <option value="donation">donation (Non-Commercial)</option>
            <option value="unsponsored">Clean Video (unsponsored)</option>
          </select>

          <div className="flex items-center gap-2 bg-slate-950/80 border border-slate-800 rounded-xl px-3 py-2">
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="w-full bg-transparent text-xs text-white focus:outline-none"
            >
              <option value="views" className="bg-slate-900">Sort: Most Snapshot Views</option>
              <option value="dailyViews" className="bg-slate-900">Sort: Avg Daily Views (Lifetime)</option>
              <option value="evergreen" className="bg-slate-900">Sort: Evergreen Score</option>
              <option value="date" className="bg-slate-900">Sort: Newest Published</option>
              <option value="brand" className="bg-slate-900">Sort: Brand Name (A–Z)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Bulk Action Bar */}
      {selectedMentions.length > 0 && (
        <div className="sticky top-20 z-30 bg-blue-950/90 backdrop-blur-xl border border-blue-500/40 rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xl">
          <div className="text-xs sm:text-sm font-bold text-white flex items-center gap-2">
            <CheckSquare className="w-4 h-4 text-blue-400" />
            <span>
              {selectedMentions.length} video{selectedMentions.length > 1 ? 's' : ''} selected (
              {selectedMentions.reduce((s, m) => s + (m.viewCount || 0), 0).toLocaleString()} total views)
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => onBulkMoveToOutreach(selectedMentions)}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-sm transition-all"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Move to Outreach Queue</span>
            </button>

            <button
              onClick={() =>
                onBulkSaveToReport(
                  selectedMentions,
                  categoryFilter || (monetizationMode === 'untapped' ? 'Untapped Evergreen Selection' : 'Selected Videos')
                )
              }
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shadow-sm transition-all"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Save as Report</span>
            </button>

            <button
              onClick={() => onExportSelectedMentionsCsv(selectedMentions)}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 text-xs font-bold transition-all"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>
      )}

      {/* BRAND CLUSTERING VIEW */}
      {displayMode === 'clusters' ? (
        brandClusters.length === 0 ? (
          <div className="bg-slate-900/40 border border-slate-800 rounded-2xl p-12 text-center">
            <Layers className="w-8 h-8 text-slate-500 mx-auto mb-3" />
            <h3 className="text-lg font-bold text-white">No sponsored brand clusters in current filter</h3>
            <p className="text-sm text-slate-400 mt-1">
              Switch to &quot;Videos&quot; list or clear filters to inspect all videos.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {brandClusters.map((cluster) => {
              const isOpen = expandedCluster === cluster.brand || cluster.mentionCount >= 2;
              return (
                <div
                  key={cluster.brand}
                  className={`bg-slate-900/60 backdrop-blur-md rounded-2xl border overflow-hidden transition-all ${
                    cluster.isAttributed ? 'border-slate-800' : 'border-amber-500/30'
                  }`}
                >
                  <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-white text-base">{cluster.brand}</span>
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                          {cluster.mentionCount} placement{cluster.mentionCount > 1 ? 's' : ''}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-500/15 text-blue-300 border border-blue-500/30">
                          {formatViews(cluster.totalViews)} views
                        </span>
                        {cluster.codes.map((c) => (
                          <span key={c} className="px-2 py-0.5 rounded bg-slate-950 border border-slate-700 font-mono text-[11px] text-cyan-300">
                            {c}
                          </span>
                        ))}
                      </div>
                      <div className="text-xs text-slate-400">
                        {cluster.channels.length} creator{cluster.channels.length > 1 ? 's' : ''} · Avg {formatViews(cluster.avgViews)} views/video
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onBulkMoveToOutreach(cluster.placements)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 border border-blue-500/30 text-xs font-semibold"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Queue Creators</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setExpandedCluster(expandedCluster === cluster.brand ? null : cluster.brand)}
                        className="p-2 rounded-xl bg-slate-950 border border-slate-800 text-slate-300 hover:text-white"
                      >
                        {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {isOpen && (
                    <div className="border-t border-slate-800/80 divide-y divide-slate-800/60 bg-slate-950/40">
                      {cluster.placements.map((p) => {
                        const watchUrl =
                          p.hasExplicitTimestamp && p.timestampSeconds > 0
                            ? `https://www.youtube.com/watch?v=${p.videoId}&t=${p.timestampSeconds}s`
                            : p.videoUrl;
                        return (
                          <div key={p.id} className="p-3.5 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                            <div className="min-w-0 space-y-0.5">
                              <div className="font-semibold text-white truncate">
                                {p.channelName} — <span className="text-slate-300">{p.videoTitle}</span>
                              </div>
                              <div className="text-slate-400 flex items-center gap-2 flex-wrap">
                                <span className="capitalize text-indigo-300">{p.type.replace('_', ' ')}</span>
                                <span>· {(p.viewCount || 0).toLocaleString()} views</span>
                                <span>· {p.verifiedAt}</span>
                                {p.code && <span className="font-mono text-cyan-300">Code: {p.code}</span>}
                              </div>
                            </div>
                            <a
                              href={watchUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600/20 hover:bg-red-600/30 text-red-300 border border-red-500/30 font-bold shrink-0"
                            >
                              <Play className="w-3 h-3 fill-current" />
                              <span>
                                {p.hasExplicitTimestamp && p.timestampSeconds > 0
                                  ? `Watch at ${p.timestampFormatted}`
                                  : 'Watch Video'}
                              </span>
                            </a>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : filtered.length === 0 ? (
        <div className="bg-slate-900/40 border border-slate-800 rounded-2xl p-12 text-center">
          <div className="w-12 h-12 rounded-full bg-slate-800 flex items-center justify-center mx-auto mb-4 text-slate-400">
            <Tag className="w-6 h-6" />
          </div>
          <h3 className="text-lg font-bold text-white">No matching videos in this filter</h3>
          <p className="text-sm text-slate-400 mt-1">
            Run a fresh 50–100 video search above or adjust your date window / category filters.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((m) => {
            const isSelected = selectedIds.has(m.id);
            const signal = normalizeSignalType(m.type, m.hasAdsOrMonetization, m.snippet, m.brand);
            const isClean = signal === 'unsponsored';
            const isDonation = signal === 'donation';
            const isVendorChannel = isBrandOwnedAiChannel(m.channelName);
            const isEarlyLaunch = typeof m.daysSincePublished === 'number' && m.daysSincePublished > 0 && m.daysSincePublished < 7;
            const typeLabel = isClean
              ? 'Clean Video (Text-Only)'
              : isDonation
              ? 'Creator Donation / Tip Link (Non-Commercial)'
              : signal;
            const crossNiche = detectCrossNicheArbitrage(m.category || '', m.videoTitle);
            const validCode = sanitizePromoCode(m.code);
            const exactWatchUrl =
              m.hasExplicitTimestamp && m.timestampSeconds > 0
                ? `https://www.youtube.com/watch?v=${m.videoId}&t=${m.timestampSeconds}s`
                : `https://www.youtube.com/watch?v=${m.videoId}`;
            const plainVideoUrl = `https://www.youtube.com/watch?v=${m.videoId}`;
            const isCopied = copiedId === m.id;
            const isCommentCopied = copiedCommentId === m.id;
            const isRefining = refiningId === m.id;

            return (
              <div
                key={m.id}
                className={`bg-slate-900/60 backdrop-blur-md rounded-2xl border p-4 sm:p-6 space-y-4 shadow-sm transition-all ${
                  isSelected
                    ? 'border-blue-500 ring-1 ring-blue-500/30'
                    : isClean
                    ? 'border-emerald-500/30 hover:border-emerald-500/50'
                    : 'border-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="flex flex-col lg:flex-row items-start justify-between gap-4">
                  <div className="flex items-start gap-3 flex-1 w-full">
                    <button
                      type="button"
                      onClick={() => toggleSelect(m.id)}
                      className="mt-1 text-slate-400 hover:text-white shrink-0"
                      title="Select video for bulk action"
                    >
                      {isSelected ? (
                        <CheckSquare className="w-5 h-5 text-blue-400" />
                      ) : (
                        <Square className="w-5 h-5" />
                      )}
                    </button>

                    <div className="flex flex-col sm:flex-row gap-4 flex-1 min-w-0">
                      {m.thumbnailUrl && (
                        <a
                          href={exactWatchUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="shrink-0 block rounded-xl overflow-hidden border border-slate-800 w-full sm:w-44 aspect-video bg-slate-950 relative group"
                        >
                          <img
                            src={m.thumbnailUrl}
                            alt={m.videoTitle}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                          />
                          {m.hasExplicitTimestamp && m.timestampSeconds > 0 && (
                            <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/85 text-white font-mono text-[10px] font-bold">
                              {m.timestampFormatted}
                            </span>
                          )}
                          <div className="absolute inset-0 bg-black/30 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                            <Play className="w-8 h-8 text-white fill-current" />
                          </div>
                        </a>
                      )}

                      <div className="space-y-2 flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-white text-sm sm:text-base">{m.brand}</span>
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                              isClean
                                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                : isDonation
                                ? 'bg-slate-700/40 text-slate-300 border-slate-600'
                                : 'bg-indigo-500/10 text-indigo-400 border-indigo-500/20'
                            }`}
                          >
                            {typeLabel}
                          {m.evidenceStatus && (
                            <span className="ml-2 px-1.5 py-0.5 rounded text-[9px] font-bold border bg-blue-500/15 text-blue-300 border-blue-500/30">
                              {m.evidenceStatus}
                            </span>
                          )}
                          </span>
                          {m.hasExplicitTimestamp && m.timestampSeconds > 0 && (
                            <a
                              href={exactWatchUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-red-500/15 text-red-300 border border-red-500/30 hover:bg-red-500/25"
                            >
                              <Clock className="w-3 h-3" /> @ {m.timestampFormatted}
                            </a>
                          )}
                          {isClean && isVendorChannel && (
                            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                              Vendor Channel (Excluded from Placement Pitch)
                            </span>
                          )}
                          {isEarlyLaunch && (
                            <span
                              title={EARLY_LAUNCH_GUARDRAIL}
                              className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30"
                            >
                              {EARLY_LAUNCH_GUARDRAIL}
                            </span>
                          )}
                          {isClean && !isVendorChannel && crossNiche.isCrossNiche && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                              <Gem className="w-3 h-3" /> Cross-Niche ({crossNiche.vertical})
                            </span>
                          )}
                          {typeof m.evergreenScore === 'number' && m.evergreenScore > 0 && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-cyan-500/10 text-cyan-300 border border-cyan-500/20">
                              Evergreen: {m.evergreenScore}/100
                            </span>
                          )}
                        </div>

                        <a
                          href={exactWatchUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block font-semibold text-sm text-blue-400 hover:text-blue-300 transition-colors break-words"
                        >
                          {m.videoTitle} ↗
                        </a>

                        <div className="text-xs text-slate-300 italic bg-slate-950/50 p-3 rounded-xl border border-slate-800/80 break-words space-y-1">
                          <div>&quot;{m.snippet}&quot;</div>
                          {isClean && (
                            <div className="not-italic text-[11px] text-emerald-300/90">
                              {crossNiche.framedSummary} {TEXT_ONLY_CLEAN_DISCLAIMER}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-3 sm:gap-4 text-xs text-slate-400 flex-wrap">
                          <span>
                            Channel: <strong className="text-slate-200">{m.channelName}</strong>
                          </span>
                          {typeof m.viewCount === 'number' && m.viewCount > 0 && (
                            <span>
                              Snapshot Views: <strong className="text-slate-200">{m.viewCount.toLocaleString()}</strong>
                            </span>
                          )}
                          {typeof m.dailyViews === 'number' && m.dailyViews > 0 && (
                            <span>
                              Avg Daily Views (Lifetime): <strong className="text-emerald-400">{m.dailyViews.toLocaleString()}</strong>
                            </span>
                          )}
                          <span>
                            Published: <strong className="text-slate-200">{m.verifiedAt}</strong>
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Right Actions */}
                  <div className="flex flex-col items-start lg:items-end gap-2.5 shrink-0 w-full lg:w-auto pl-8 lg:pl-0">
                    {validCode && (
                      <div className="px-3 py-1.5 rounded-xl bg-blue-600/15 border border-blue-500/30 font-mono text-xs font-bold text-blue-400">
                        Code: {validCode}
                      </div>
                    )}

                    <div className="flex items-center gap-2 flex-wrap">
                      <a
                        href={exactWatchUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-600/20 hover:bg-red-600/30 text-red-300 border border-red-500/30 text-xs font-bold transition-all shadow-sm"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>
                          {m.hasExplicitTimestamp && m.timestampSeconds > 0
                            ? `Watch at ${m.timestampFormatted}`
                            : 'Watch Video'}
                        </span>
                      </a>

                      <button
                        onClick={() => handleCopySnippet(m)}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition-all"
                      >
                        {isCopied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{isCopied ? 'Copied' : 'Copy Snippet'}</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Cold Outreach Comment Section Draft */}
                <div className="pt-4 border-t border-slate-800/80 space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-cyan-300 uppercase tracking-wider">
                      <MessageSquarePlus className="w-4 h-4 shrink-0" />
                      <span>
                        {m.hasAdsOrMonetization
                          ? 'Cold Outreach Comment Draft (Creator Roster)'
                          : 'Cold Outreach Comment Draft (Add No-Ads Creator to Sponsor Roster)'}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        onClick={() => handleRefineDraft(m)}
                        disabled={isRefining}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 text-xs font-semibold transition-all disabled:opacity-50"
                      >
                        {isRefining ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        <span>{isRefining ? 'Refining...' : 'Refine with Gemini'}</span>
                      </button>

                      <button
                        onClick={() => handleCopyComment(m)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-sm transition-all"
                      >
                        {isCommentCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{isCommentCopied ? 'Comment Copied!' : 'Copy Comment Draft'}</span>
                      </button>

                      <a
                        href={plainVideoUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition-all"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Open Video</span>
                      </a>
                    </div>
                  </div>

                  <textarea
                    value={m.commentDraft}
                    onChange={(e) => onUpdateCommentDraft(m.id, e.target.value)}
                    rows={2}
                    className="w-full bg-slate-950/90 border border-slate-800 rounded-xl p-3 text-xs sm:text-sm text-slate-200 focus:outline-none focus:border-cyan-500 transition-all"
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
