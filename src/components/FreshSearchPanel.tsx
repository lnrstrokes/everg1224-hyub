import React, { useState } from 'react';
import {
  Search,
  Loader2,
  Sparkles,
  ArrowRight,
  CheckCircle2,
  Globe,
  Calendar,
  Plus,
  Trash2,
  Database,
} from 'lucide-react';
import { DateWindow } from '../types';
import { preloadedKeywordPacks } from '../data/mockData';
import type { SearchHistoryEntry, SavedSearch } from '../utils/persistence';
import { querySavedSearches } from '../utils/persistence';

interface FreshSearchPanelProps {
  onRunSearch: (params: {
    query: string;
    regionCode: string;
    order: string;
    maxResults: number;
    dateWindow: DateWindow;
    appendMode: boolean;
    pageToken?: string;
  }) => Promise<void>;
  isSearching: boolean;
  lastQuery: string;
  lastSource: string;
  lastWarning?: string;
  funnelStage: number;
  onStageClick: (stage: number) => void;
  totalVideosCount: number;
  totalLeadsCount: number;
  nextPageToken: string;
  onClearDataset: () => void;
  /** Persisted search history, newest first. Survives a reload. */
  searchHistory?: SearchHistoryEntry[];
  onClearHistory?: () => void;
  /** Saves the current search as a local snapshot. */
  onSaveSearch?: () => void;
  /** Local library of saved searches. Queryable with no API call. */
  savedSearches?: SavedSearch[];
  onDeleteSavedSearch?: (id: string) => void;
}

export const FreshSearchPanel: React.FC<FreshSearchPanelProps> = ({
  onRunSearch,
  isSearching,
  lastQuery,
  lastSource,
  lastWarning,
  funnelStage,
  onStageClick,
  totalVideosCount,
  totalLeadsCount,
  nextPageToken,
  onClearDataset,
  searchHistory = [],
  onClearHistory,
  onSaveSearch,
  savedSearches = [],
  onDeleteSavedSearch,
}) => {
  const [query, setQuery] = useState(lastQuery || 'best AI tools 2026');
  const [regionCode, setRegionCode] = useState('');
  const [order, setOrder] = useState('relevance');
  const [maxResults, setMaxResults] = useState(50);
  const [dateWindow, setDateWindow] = useState<DateWindow>('all');
  const [appendMode, setAppendMode] = useState(true);
  // Local library filter. Pure string matching over the stored snapshots —
  // no network call, no API key, no quota.
  const [libraryTerm, setLibraryTerm] = useState('');
  const libraryResults = querySavedSearches(savedSearches, libraryTerm);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim() || isSearching) return;
    onRunSearch({ query: query.trim(), regionCode, order, maxResults, dateWindow, appendMode });
  };

  const stages = [
    { id: 1, label: 'Stage 1: Discover', sub: 'Cumulative 50–100+ batches' },
    { id: 2, label: 'Stage 2: Brand & Evergreen', sub: '30/60/90d & No-Ads filter' },
    { id: 3, label: 'Stage 3: Approve Contacts', sub: 'Approve & export leads CSV' },
    { id: 4, label: 'Stage 4: Selectable Reports', sub: 'Sort, share & export CSV/PDF' },
  ];

  return (
    <div className="bg-slate-900/75 backdrop-blur-xl rounded-2xl border border-slate-800/90 p-4 sm:p-6 space-y-4 shadow-xl">
      {/* 4-Stage Workflow Funnel Progress */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        {stages.map((st, idx) => {
          const active = funnelStage === st.id;
          const completed = funnelStage > st.id;
          return (
            <button
              key={st.id}
              type="button"
              onClick={() => onStageClick(st.id)}
              className={`flex items-center justify-between p-3 rounded-xl border text-left transition-all ${
                active
                  ? 'bg-blue-600/15 border-blue-500/40 text-white shadow-sm'
                  : completed
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                  : 'bg-slate-950/50 border-slate-800 text-slate-400 hover:border-slate-700'
              }`}
            >
              <div className="min-w-0">
                <div className="text-xs font-bold flex items-center gap-1.5 truncate">
                  {completed && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                  <span className="truncate">{st.label}</span>
                </div>
                <div className="text-[11px] opacity-75 mt-0.5 truncate">{st.sub}</div>
              </div>
              {idx < stages.length - 1 && (
                <ArrowRight className="w-3.5 h-3.5 opacity-40 hidden lg:block shrink-0 ml-2" />
              )}
            </button>
          );
        })}
      </div>

      {/* Live Fresh Search Form */}
      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="flex flex-col xl:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Enter any YouTube topic, niche, or brand (e.g. Notion tutorial, VPN review, AI agents)..."
              className="w-full bg-slate-950/90 border border-slate-700/80 rounded-xl pl-10 pr-4 py-3 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 transition-all"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 xl:flex items-center gap-2">
            {/* Date Window Filter */}
            <div className="flex items-center gap-1.5 bg-slate-950/90 border border-slate-800 rounded-xl px-2.5 py-2.5">
              <Calendar className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <select
                value={dateWindow}
                onChange={(e) => setDateWindow(e.target.value as DateWindow)}
                className="w-full bg-transparent text-xs text-white focus:outline-none"
                title="Video Publish Timeframe"
              >
                <option value="all" className="bg-slate-900">Any Time</option>
                <option value="30d" className="bg-slate-900">Last 30 Days</option>
                <option value="60d" className="bg-slate-900">Last 60 Days</option>
                <option value="90d" className="bg-slate-900">Last 90 Days</option>
                <option value="older_90d" className="bg-slate-900">90+ Days (Evergreen)</option>
              </select>
            </div>

            {/* Region */}
            <div className="flex items-center gap-1.5 bg-slate-950/90 border border-slate-800 rounded-xl px-2.5 py-2.5">
              <Globe className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <select
                value={regionCode}
                onChange={(e) => setRegionCode(e.target.value)}
                className="w-full bg-transparent text-xs text-white focus:outline-none"
                title="Region Code"
              >
                <option value="" className="bg-slate-900">Global</option>
                <option value="US" className="bg-slate-900">US (Tier 1)</option>
                <option value="GB" className="bg-slate-900">UK (Tier 1)</option>
                <option value="CA" className="bg-slate-900">CA (Tier 1)</option>
                <option value="AU" className="bg-slate-900">AU (Tier 1)</option>
                <option value="DE" className="bg-slate-900">DE (Tier 2)</option>
                <option value="SG" className="bg-slate-900">SG (Tier 2)</option>
              </select>
            </div>

            {/* Order */}
            <select
              value={order}
              onChange={(e) => setOrder(e.target.value)}
              className="bg-slate-950/90 border border-slate-800 rounded-xl px-2.5 py-2.5 text-xs text-white focus:outline-none"
              title="YouTube Search Sort Order"
            >
              <option value="relevance">Relevance</option>
              <option value="viewCount">High Views</option>
              <option value="date">Newest</option>
            </select>

            {/* Batch Size */}
            <select
              value={maxResults}
              onChange={(e) => setMaxResults(Number(e.target.value))}
              className="bg-slate-950/90 border border-slate-800 rounded-xl px-2.5 py-2.5 text-xs font-semibold text-blue-300 focus:outline-none"
              title="Batch Size"
            >
              <option value={25}>25 Videos</option>
              <option value={50}>50 Videos</option>
              <option value={100}>100 Videos</option>
            </select>

            {/* Primary Search Button */}
            <button
              type="submit"
              disabled={isSearching || !query.trim()}
              className="col-span-2 sm:col-span-4 xl:col-span-1 flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs sm:text-sm font-bold shadow-lg shadow-blue-500/20 transition-all disabled:opacity-50 whitespace-nowrap min-h-[42px]"
            >
              {isSearching ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Scanning...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>{appendMode && totalVideosCount > 0 ? `+ Add ${maxResults} Videos` : `Search ${maxResults} Videos`}</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Cumulative Controls + Quick Keyword Packs */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Quick Packs:</span>
            {preloadedKeywordPacks.map((kw) => (
              <button
                key={kw}
                type="button"
                onClick={() => {
                  setQuery(kw);
                  onRunSearch({ query: kw, regionCode, order, maxResults, dateWindow, appendMode });
                }}
                className="px-2.5 py-1 rounded-lg bg-slate-950/70 hover:bg-slate-800 text-xs text-slate-300 border border-slate-800 transition-all"
              >
                {kw}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-slate-950 border border-slate-800 text-xs">
              <Database className="w-3.5 h-3.5 text-blue-400" />
              <span className="text-slate-300 font-semibold">
                Pool: {totalVideosCount} videos · {totalLeadsCount} channels
              </span>
            </div>

            <button
              type="button"
              onClick={() => setAppendMode(!appendMode)}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all ${
                appendMode
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  : 'bg-slate-950 text-slate-400 border-slate-800'
              }`}
              title="Toggle whether new searches append to or replace your current analysis pool"
            >
              {appendMode ? 'Mode: + Append Batches' : 'Mode: Replace Pool'}
            </button>

            {nextPageToken && lastQuery && (
              <button
                type="button"
                disabled={isSearching}
                onClick={() =>
                  onRunSearch({
                    query: lastQuery,
                    regionCode,
                    order,
                    maxResults,
                    dateWindow,
                    appendMode: true,
                    pageToken: nextPageToken,
                  })
                }
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 border border-blue-500/30 text-xs font-semibold transition-all disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Load Next {maxResults}</span>
              </button>
            )}

            {totalVideosCount > 0 && (
              <button
                type="button"
                onClick={onClearDataset}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-rose-950/50 text-slate-400 hover:text-rose-300 border border-slate-800 text-xs transition-all"
                title="Reset accumulated dataset"
              >
                <Trash2 className="w-3 h-3" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>
      </form>

      {/* Save the current search locally, then free the pool without losing it. */}
      {onSaveSearch && (
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800/80">
          <button
            type="button"
            onClick={onSaveSearch}
            disabled={isSearching || (totalVideosCount === 0 && totalLeadsCount === 0)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 text-[11px] font-bold transition-all disabled:opacity-50"
            title="Save this search locally so you can clear the pool without losing the result"
          >
            <Database className="w-3.5 h-3.5" />
            <span>Save search</span>
          </button>
          <span className="text-[10px] text-slate-500">
            Saves a local snapshot — query it later with no new scan and no API cost.
          </span>
        </div>
      )}

      {/* Local library of saved searches. Filtering is pure string matching over
          the stored snapshots: no network call, no API key, no quota. */}
      {savedSearches.length > 0 && (
        <div className="pt-2 border-t border-slate-800/80">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
              Saved library ({savedSearches.length})
            </span>
            <span className="text-[10px] text-slate-500">local · no API calls</span>
          </div>
          <input
            type="text"
            value={libraryTerm}
            onChange={(e) => setLibraryTerm(e.target.value)}
            placeholder="Filter saved searches and their results…"
            className="w-full mb-2 bg-slate-950/70 border border-slate-700 rounded-lg px-3 py-1.5 text-[11px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/60"
          />
          <div className="space-y-1.5 max-h-56 overflow-y-auto">
            {libraryResults.length === 0 && (
              <div className="text-[11px] text-slate-500 px-1 py-2">
                No saved search matches “{libraryTerm}”.
              </div>
            )}
            {libraryResults.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between gap-2 rounded-lg bg-slate-900/60 border border-slate-800 px-2.5 py-2"
              >
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-slate-200 truncate">{s.query}</div>
                  <div className="text-[10px] text-slate-500">
                    {s.savedOn} · {s.matchedLeads} channel(s) · {s.matchedMentions} video(s)
                    {libraryTerm ? ' matched' : ''}
                  </div>
                </div>
                {onDeleteSavedSearch && (
                  <button
                    type="button"
                    onClick={() => onDeleteSavedSearch(s.id)}
                    className="shrink-0 p-1 rounded-md text-slate-500 hover:text-rose-300 hover:bg-slate-800 transition-colors"
                    title="Remove this saved search from the library"
                    aria-label={`Remove saved search ${s.query}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Search history — persisted, so it survives a reload. */}
      {searchHistory.length > 0 && (
        <div className="pt-2 border-t border-slate-800/80">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
              Recent searches ({searchHistory.length})
            </span>
            {onClearHistory && (
              <button
                type="button"
                onClick={onClearHistory}
                className="text-[10px] font-semibold text-slate-500 hover:text-rose-300 transition-colors"
              >
                Clear history
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {searchHistory.slice(0, 8).map((h) => (
              <button
                key={h.id}
                type="button"
                disabled={isSearching}
                onClick={() => {
                  setQuery(h.query);
                  setRegionCode(h.regionCode);
                  setOrder(h.order);
                  setMaxResults(h.maxResults);
                  setDateWindow(h.dateWindow as DateWindow);
                  onRunSearch({
                    query: h.query,
                    regionCode: h.regionCode,
                    order: h.order,
                    maxResults: h.maxResults,
                    dateWindow: h.dateWindow as DateWindow,
                    appendMode,
                  });
                }}
                title={`${h.query} · ${h.order} · ${h.regionCode || 'worldwide'} · ${h.dateWindow} · run ${h.runCount}×`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-950/70 hover:bg-slate-800 text-[11px] text-slate-300 border border-slate-800 transition-all disabled:opacity-50"
              >
                <Search className="w-3 h-3 text-slate-500" />
                <span className="max-w-[180px] truncate">{h.query}</span>
                {h.runCount > 1 && (
                  <span className="text-[9px] text-slate-500">×{h.runCount}</span>
                )}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Source & Factual Verification Notice */}
      {(lastSource || lastWarning) && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-slate-800/80 text-xs">
          {lastSource && (
            <div className="text-emerald-400 font-medium">
              Verified Source: <span className="text-slate-200">{lastSource}</span>
            </div>
          )}
          {lastWarning && <div className="text-amber-300/90 text-[11px]">{lastWarning}</div>}
        </div>
      )}
    </div>
  );
};
