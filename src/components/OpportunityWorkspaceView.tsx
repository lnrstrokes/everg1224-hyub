import React, { useMemo, useState } from 'react';
import { Lead, Mention } from '../types';
import { buildCreatorBrandMatches, CreatorBrandMatch, MatchStatus } from '../utils/creatorBrandMatching';
import { buildDataQualityWarnings } from '../utils/dataQuality';
import {
  Target,
  AlertTriangle,
  Download,
  CheckCircle2,
  MessageSquare,
  XCircle,
  Clock,
  Info,
  Sparkles,
} from 'lucide-react';

interface WorkspaceState {
  [matchId: string]: { status: MatchStatus; notes: string; updatedAt: string };
}

const STORAGE_KEY = 'ee_opportunity_workspace';

function loadWorkspace(): WorkspaceState {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
  } catch {
    return {};
  }
}

function saveWorkspace(state: WorkspaceState) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* ignore */
  }
}

const STATUS_META: Record<MatchStatus, { label: string; badge: string }> = {
  new: { label: 'New', badge: 'bg-slate-700/40 text-slate-300 border-slate-600/60' },
  contacted: { label: 'Contacted', badge: 'bg-blue-500/15 text-blue-300 border-blue-500/30' },
  in_conversation: { label: 'In conversation', badge: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  closed: { label: 'Closed', badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  dismissed: { label: 'Dismissed', badge: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
};

interface OpportunityWorkspaceViewProps {
  leads: Lead[];
  mentions: Mention[];
  onNotify: (msg: string, type?: 'good' | 'bad' | 'info') => void;
}

export const OpportunityWorkspaceView: React.FC<OpportunityWorkspaceViewProps> = ({
  leads,
  mentions,
  onNotify,
}) => {
  const matches = useMemo(() => buildCreatorBrandMatches(leads, mentions), [leads, mentions]);
  const warnings = useMemo(() => buildDataQualityWarnings(leads, mentions), [leads, mentions]);

  const [workspace, setWorkspace] = useState<WorkspaceState>(() => loadWorkspace());
  const [statusFilter, setStatusFilter] = useState<'all' | MatchStatus>('all');
  const [brandFilter, setBrandFilter] = useState<string>('');
  const [search, setSearch] = useState('');

  const updateMatch = (id: string, patch: Partial<{ status: MatchStatus; notes: string }>) => {
    setWorkspace((prev) => {
      const cur = prev[id] || { status: 'new' as MatchStatus, notes: '', updatedAt: new Date().toISOString() };
      const nextEntry = {
        ...cur,
        status: patch.status ? patch.status : cur.status,
        notes: patch.notes !== undefined ? patch.notes : cur.notes,
        updatedAt: new Date().toISOString(),
      };
      const next = { ...prev, [id]: nextEntry };
      saveWorkspace(next);
      return next;
    });
  };

  const getStatus = (id: string): MatchStatus => workspace[id]?.status || 'new';
  const getNotes = (id: string): string => workspace[id]?.notes || '';

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return matches.filter((m) => {
      const st = getStatus(m.id);
      if (statusFilter !== 'all' && st !== statusFilter) return false;
      if (brandFilter && m.brand !== brandFilter) return false;
      if (q && !m.brand.toLowerCase().includes(q) && !m.channelName.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [matches, statusFilter, brandFilter, search, workspace]);

  const brands = useMemo(() => Array.from(new Set(matches.map((m) => m.brand))).sort(), [matches]);

  const handleExport = () => {
    const headers = [
      'Brand',
      'Channel',
      'Handle',
      'Country',
      'Email',
      'Score',
      'Clean videos',
      'Clean views',
      'Commercial videos',
      'Status',
      'Notes',
      'Reasons',
    ];
    const rows = filtered.map((m) => [
      m.brand,
      m.channelName,
      m.handle,
      m.country,
      m.email || '',
      m.score,
      m.cleanVideos,
      m.cleanViews,
      m.commercialVideos,
      getStatus(m.id),
      getNotes(m.id),
      m.reasons.join(' | '),
    ]);
    const csv = [headers, ...rows]
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `opportunity_workspace.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify(`Exported ${filtered.length} opportunities.`);
  };

  const counts = useMemo(() => {
    const c: Record<MatchStatus, number> = { new: 0, contacted: 0, in_conversation: 0, closed: 0, dismissed: 0 };
    for (const m of matches) c[getStatus(m.id)] += 1;
    return c;
  }, [matches, workspace]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-emerald-400 shrink-0" />
          <h2 className="text-lg sm:text-xl font-bold text-white">Creator-Brand Opportunity Finder</h2>
        </div>
        <p className="text-xs sm:text-sm text-slate-400 mt-1 max-w-3xl">
          Matches brands that already buy in a space with creators who have clean (unsold) inventory in that space.
          Every match is derived from captured (observed) videos. Matches are not verified opportunities, and no fees, CPMs or revenue are estimated.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-[10px]">
          <span className="px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
            {matches.length} matches
          </span>
          <span className="px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
            {counts.new} new · {counts.contacted} contacted · {counts.in_conversation} in conversation · {counts.closed} closed
          </span>
        </div>
      </div>

      {/* Data quality warnings */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-4 sm:p-5 space-y-2">
        <div className="flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-400" />
          <h3 className="text-sm font-bold text-white">Data quality warnings</h3>
        </div>
        <ul className="space-y-1.5">
          {warnings.map((w, i) => (
            <li
              key={i}
              className={`flex items-start gap-2 text-[11px] sm:text-xs ${
                w.level === 'error' ? 'text-rose-300' : w.level === 'warn' ? 'text-amber-200' : 'text-slate-300'
              }`}
            >
              <span className="mt-0.5 shrink-0">
                {w.level === 'error' ? <XCircle className="w-3.5 h-3.5" /> : w.level === 'warn' ? <AlertTriangle className="w-3.5 h-3.5" /> : <Info className="w-3.5 h-3.5" />}
              </span>
              <span>{w.message}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-wrap">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter by brand or channel..."
          className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 w-full sm:w-64"
        />
        <select
          value={brandFilter}
          onChange={(e) => setBrandFilter(e.target.value)}
          className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none"
        >
          <option value="">All brands</option>
          {brands.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | MatchStatus)}
          className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none"
        >
          <option value="all">All statuses</option>
          <option value="new">New</option>
          <option value="contacted">Contacted</option>
          <option value="in_conversation">In conversation</option>
          <option value="closed">Closed</option>
          <option value="dismissed">Dismissed</option>
        </select>
        <button
          type="button"
          onClick={handleExport}
          disabled={filtered.length === 0}
          className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition-colors disabled:opacity-50"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export CSV ({filtered.length})</span>
        </button>
      </div>

      {/* Matches table */}
      {filtered.length === 0 ? (
        <div className="bg-slate-900/40 border border-slate-800 rounded-2xl p-12 text-center">
          <h3 className="text-lg font-bold text-white">No matches found</h3>
          <p className="text-sm text-slate-400 mt-1">
            Run more searches to build the dataset, or widen the filters.
          </p>
        </div>
      ) : (
        <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 overflow-hidden">
          <div className="overflow-x-auto max-h-[600px] overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-slate-950 z-10 border-b border-slate-800 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="py-2.5 px-3">Brand</th>
                  <th className="py-2.5 px-3">Creator</th>
                  <th className="py-2.5 px-3 text-right">Score</th>
                  <th className="py-2.5 px-3 text-right">Clean views</th>
                  <th className="py-2.5 px-3">Contact</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filtered.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-800/25 transition-colors align-top">
                    <td className="py-2.5 px-3 min-w-[120px]">
                      <div className="font-bold text-white">{m.brand}</div>
                      <div className="text-[10px] text-slate-400">{m.brandPlacements} placement(s)</div>
                      {m.referenceUrl && (
                        <a
                          href={m.referenceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[10px] text-blue-400 hover:text-blue-300"
                        >
                          ref video
                        </a>
                      )}
                    </td>
                    <td className="py-2.5 px-3 min-w-[160px]">
                      <div className="font-semibold text-white">{m.channelName}</div>
                      <div className="text-[10px] text-slate-400">
                        {m.handle} · {m.country}
                      </div>
                      <div className="text-[10px] text-slate-400">{m.category}</div>
                      {m.alreadyPartner && (
                        <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                          already partner
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-white">{m.score}</td>
                    <td className="py-2.5 px-3 text-right font-mono text-emerald-300">
                      {m.cleanViews.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3">
                      {m.email ? (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-300">
                          on file
                        </span>
                      ) : (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-slate-800 text-slate-400">
                          none
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <select
                        value={getStatus(m.id)}
                        onChange={(e) => updateMatch(m.id, { status: e.target.value as MatchStatus })}
                        className="bg-slate-950 border border-slate-800 rounded-md px-2 py-1 text-[11px] text-white focus:outline-none"
                      >
                        {(Object.keys(STATUS_META) as MatchStatus[]).map((s) => (
                          <option key={s} value={s}>
                            {STATUS_META[s].label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2.5 px-3 min-w-[140px]">
                      <input
                        type="text"
                        value={getNotes(m.id)}
                        onChange={(e) => updateMatch(m.id, { notes: e.target.value })}
                        placeholder="notes..."
                        className="w-full bg-slate-950 border border-slate-800 rounded-md px-2 py-1 text-[11px] text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-2.5 bg-slate-950/60 border-t border-slate-800 text-[11px] text-slate-400 flex items-center gap-2">
            <Info className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span>
              Status and notes are saved on this device. Matches are recomputed from the captured dataset each time.
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
