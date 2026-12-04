import React, { useState } from 'react';
import { Lead, ViewMode, CpmSettings } from '../types';
import { Search, LayoutGrid, Table as TableIcon, Mail, Sparkles, Plus, ExternalLink, SlidersHorizontal } from 'lucide-react';

interface LeadsViewProps {
  leads: Lead[];
  cpmSettings: CpmSettings;
  onEnrich: (leadId: string, channelName: string) => void;
  onQueueOutreach: (lead: Lead) => void;
}

export const LeadsView: React.FC<LeadsViewProps> = ({
  leads,
  cpmSettings,
  onEnrich,
  onQueueOutreach
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [sortBy, setSortBy] = useState<'score' | 'intent' | 'access' | 'velocity'>('score');
  const [viewMode, setViewMode] = useState<ViewMode>('table');
  const [enrichingId, setEnrichingId] = useState<string | null>(null);

  // Advanced Filters
  const [nicheFilter, setNicheFilter] = useState('');
  const [locationFilter, setLocationFilter] = useState('');
  const [minScoreFilter, setMinScoreFilter] = useState(0);
  const [emailStatusFilter, setEmailStatusFilter] = useState('');
  const [minVelocityFilter, setMinVelocityFilter] = useState(0);

  const calculateCreatorRate = (dailyViews: number, regionTier: number) => {
    let minRate = cpmSettings.tier1Min;
    let maxRate = cpmSettings.tier1Max;

    if (regionTier === 2) {
      minRate = cpmSettings.tier2Min;
      maxRate = cpmSettings.tier2Max;
    } else if (regionTier === 3) {
      minRate = cpmSettings.tier3Min;
      maxRate = cpmSettings.tier3Max;
    }

    const estimatedVideoViews = Math.round(dailyViews * 0.7);
    const lowEstimate = Math.round((estimatedVideoViews / 1000) * minRate);
    const highEstimate = Math.round((estimatedVideoViews / 1000) * maxRate);

    return `$${lowEstimate.toLocaleString()} – $${highEstimate.toLocaleString()}`;
  };

  // Filter & Score
  let filtered = leads.filter(lead => {
    const q = searchTerm.toLowerCase();
    const matchSearch = (
      lead.channelName.toLowerCase().includes(q) ||
      lead.niche.toLowerCase().includes(q) ||
      lead.handle.toLowerCase().includes(q) ||
      (lead.activeSponsors && lead.activeSponsors.some(s => s.toLowerCase().includes(q)))
    );

    const matchNiche = nicheFilter ? lead.niche.toLowerCase().includes(nicheFilter.toLowerCase()) : true;
    const matchLocation = locationFilter ? lead.regionTier.toString() === locationFilter : true;
    const matchScore = lead.score >= minScoreFilter;
    const matchEmail = emailStatusFilter === 'verified' ? Boolean(lead.email) : true;
    const matchVelocity = lead.dailyViews >= minVelocityFilter;

    return matchSearch && matchNiche && matchLocation && matchScore && matchEmail && matchVelocity;
  });

  filtered = filtered.map(lead => {
    let score = lead.score;
    return { ...lead, dynamicScore: score };
  });

  // Sort
  if (sortBy === 'score') {
    filtered.sort((a, b) => (b.dynamicScore || b.score) - (a.dynamicScore || a.score));
  } else if (sortBy === 'intent') {
    filtered.sort((a, b) => b.verifiedMentions - a.verifiedMentions);
  } else if (sortBy === 'access') {
    filtered.sort((a, b) => (b.email ? 1 : 0) - (a.email ? 1 : 0));
  } else if (sortBy === 'velocity') {
    filtered.sort((a, b) => b.dailyViews - a.dailyViews);
  }

  const totalDaily = filtered.reduce((s, l) => s + l.dailyViews, 0);
  const withEmailCount = filtered.filter(l => l.email).length;
  const avgScore = filtered.length ? Math.round(filtered.reduce((s, l) => s + (l.dynamicScore || l.score), 0) / filtered.length) : 0;

  const handleEnrichClick = async (leadId: string, channelName: string) => {
    setEnrichingId(leadId);
    await onEnrich(leadId, channelName);
    setEnrichingId(null);
  };

  return (
    <div className="space-y-6">
      {/* Controls & Search Bar */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-4 sm:p-6 space-y-4">
        <div className="flex flex-col md:flex-row gap-4 items-center justify-between">
          
          {/* Search Input */}
          <div className="relative w-full md:w-96">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder="Search channels, niches, sponsors..."
              className="w-full bg-slate-950/80 border border-slate-800 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 transition-all"
            />
          </div>

          {/* Filters & View Mode */}
          <div className="flex items-center gap-3 w-full md:w-auto justify-between md:justify-end flex-wrap">
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-400 font-medium">Sort:</span>
              <select
                value={sortBy}
                onChange={e => setSortBy(e.target.value as any)}
                className="bg-slate-950/80 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
              >
                <option value="score">Fit Score (High → Low)</option>
                <option value="intent">Verified Mentions</option>
                <option value="access">Accessibility (Email first)</option>
                <option value="velocity">Daily Views Velocity</option>
              </select>
            </div>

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
        <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-3 border-t border-slate-800/80">
          <div>
            <label className="text-[11px] text-slate-400 uppercase font-semibold mb-1 block">Niche</label>
            <select
              value={nicheFilter}
              onChange={e => setNicheFilter(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-white"
            >
              <option value="">All Niches</option>
              <option value="AI tools">AI Tools</option>
              <option value="Developer">Developer Tooling</option>
              <option value="Scholarship">Scholarship &amp; EdTech</option>
              <option value="Finance">Finance</option>
              <option value="Productivity">Productivity</option>
            </select>
          </div>

          <div>
            <label className="text-[11px] text-slate-400 uppercase font-semibold mb-1 block">Location Tier</label>
            <select
              value={locationFilter}
              onChange={e => setLocationFilter(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-white"
            >
              <option value="">All Regions</option>
              <option value="1">Tier 1 (US, UK, CA)</option>
              <option value="2">Tier 2 (DE, EU)</option>
            </select>
          </div>

          <div>
            <label className="text-[11px] text-slate-400 uppercase font-semibold mb-1 block">Fit Score</label>
            <select
              value={minScoreFilter}
              onChange={e => setMinScoreFilter(Number(e.target.value))}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-white"
            >
              <option value={0}>Any Score</option>
              <option value={85}>85+ High Match</option>
              <option value={90}>90+ Elite Match</option>
            </select>
          </div>

          <div>
            <label className="text-[11px] text-slate-400 uppercase font-semibold mb-1 block">Email Status</label>
            <select
              value={emailStatusFilter}
              onChange={e => setEmailStatusFilter(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-white"
            >
              <option value="">Any Status</option>
              <option value="verified">Verified Email Only</option>
            </select>
          </div>

          <div>
            <label className="text-[11px] text-slate-400 uppercase font-semibold mb-1 block">Min Velocity</label>
            <select
              value={minVelocityFilter}
              onChange={e => setMinVelocityFilter(Number(e.target.value))}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-white"
            >
              <option value={0}>Any Views</option>
              <option value={30000}>30k+/day</option>
              <option value={50000}>50k+/day</option>
            </select>
          </div>
        </div>

        {/* Metrics Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-800/80">
          <div className="bg-slate-950/40 p-3 rounded-xl border border-slate-800/60">
            <div className="text-[11px] text-slate-400 uppercase tracking-wider">Channels Analyzed</div>
            <div className="text-xl font-black text-white mt-1">{filtered.length}</div>
          </div>
          <div className="bg-slate-950/40 p-3 rounded-xl border border-slate-800/60">
            <div className="text-[11px] text-slate-400 uppercase tracking-wider">Total 30D Velocity</div>
            <div className="text-xl font-black text-white mt-1">{(totalDaily * 30 / 1000000).toFixed(1)}M</div>
          </div>
          <div className="bg-slate-950/40 p-3 rounded-xl border border-slate-800/60">
            <div className="text-[11px] text-slate-400 uppercase tracking-wider">Average Fit Score</div>
            <div className="text-xl font-black text-white mt-1">{avgScore}/100</div>
          </div>
          <div className="bg-slate-950/40 p-3 rounded-xl border border-slate-800/60">
            <div className="text-[11px] text-slate-400 uppercase tracking-wider">Accessibility</div>
            <div className="text-xl font-black text-white mt-1">
              {filtered.length ? Math.round((withEmailCount / filtered.length) * 100) : 0}%
            </div>
          </div>
        </div>
      </div>

      {/* Leads Content */}
      {filtered.length === 0 ? (
        <div className="bg-slate-900/40 border border-slate-800 rounded-2xl p-12 text-center">
          <div className="w-12 h-12 rounded-full bg-slate-800 flex items-center justify-center mx-auto mb-4 text-slate-400">
            <Search className="w-6 h-6" />
          </div>
          <h3 className="text-lg font-bold text-white">No sponsorship leads found</h3>
          <p className="text-sm text-slate-400 mt-1">Try adjusting your advanced filter criteria.</p>
        </div>
      ) : viewMode === 'table' ? (
        <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/50 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <th className="py-3.5 px-4">Channel &amp; Niche</th>
                  <th className="py-3.5 px-4">Velocity</th>
                  <th className="py-3.5 px-4">Commercial Intent</th>
                  <th className="py-3.5 px-4">Access</th>
                  <th className="py-3.5 px-4">Region</th>
                  <th className="py-3.5 px-4">Fit Score</th>
                  <th className="py-3.5 px-4">Est. Rate</th>
                  <th className="py-3.5 px-4">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-sm">
                {filtered.map(lead => {
                  const rateEst = calculateCreatorRate(lead.dailyViews, lead.regionTier);
                  const scoreVal = lead.dynamicScore || lead.score;
                  return (
                    <tr key={lead.id} className="hover:bg-slate-800/30 transition-all">
                      <td className="py-4 px-4">
                        <div className="font-bold text-white flex items-center gap-1.5">
                          {lead.channelName}
                          <ExternalLink className="w-3 h-3 text-slate-500" />
                        </div>
                        <div className="text-xs text-slate-400 mt-0.5">{lead.handle} · {lead.niche}</div>
                      </td>
                      <td className="py-4 px-4">
                        <div className="font-semibold text-white">{lead.dailyViews.toLocaleString()}/day</div>
                        <div className="text-xs text-slate-400">{(lead.monthlyViews / 1000).toFixed(0)}k/mo views</div>
                      </td>
                      <td className="py-4 px-4">
                        <div className="font-medium text-slate-200">{lead.commercialIntent}</div>
                        <div className="text-xs text-slate-400">{lead.verifiedMentions} active integrations</div>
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
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-rose-500/10 text-rose-400 border border-rose-500/20">
                            No Direct Email
                          </span>
                        )}
                      </td>
                      <td className="py-4 px-4">
                        <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                          lead.regionTier === 1 
                            ? 'bg-blue-500/10 text-blue-400 border border-blue-500/20'
                            : lead.regionTier === 2
                            ? 'bg-purple-500/10 text-purple-400 border border-purple-500/20'
                            : 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                        }`}>
                          Tier {lead.regionTier} ({lead.country})
                        </span>
                      </td>
                      <td className="py-4 px-4">
                        <div className="flex items-center gap-2">
                          <div className="w-16 h-2 bg-slate-800 rounded-full overflow-hidden">
                            <div className="h-full bg-blue-500 rounded-full" style={{ width: `${scoreVal}%` }} />
                          </div>
                          <span className="text-xs font-bold text-white">{scoreVal}</span>
                        </div>
                      </td>
                      <td className="py-4 px-4">
                        <div className="font-bold text-white">{rateEst}</div>
                        <div className="text-xs text-slate-400">60s Integration</div>
                      </td>
                      <td className="py-4 px-4">
                        {!lead.email ? (
                          <button
                            onClick={() => handleEnrichClick(lead.id, lead.channelName)}
                            disabled={enrichingId === lead.id}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-sm transition-all disabled:opacity-50"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>{enrichingId === lead.id ? 'Enriching...' : 'Enrich'}</span>
                          </button>
                        ) : (
                          <button
                            onClick={() => onQueueOutreach(lead)}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 transition-all"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Queue Pitch</span>
                          </button>
                        )}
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
          {filtered.map(lead => {
            const rateEst = calculateCreatorRate(lead.dailyViews, lead.regionTier);
            const scoreVal = lead.dynamicScore || lead.score;
            return (
              <div key={lead.id} className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-5 flex flex-col justify-between shadow-sm">
                <div>
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="font-bold text-white text-base">{lead.channelName}</div>
                      <div className="text-xs text-slate-400">{lead.handle} · {lead.niche}</div>
                    </div>
                    <div className="text-lg font-black text-blue-400">{scoreVal}</div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 my-4 p-3 rounded-xl bg-slate-950/50 border border-slate-800/80">
                    <div>
                      <div className="text-[11px] text-slate-400 uppercase">Velocity</div>
                      <div className="text-sm font-bold text-white mt-0.5">{lead.dailyViews.toLocaleString()} views/d</div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400 uppercase">Est. Rate</div>
                      <div className="text-sm font-bold text-white mt-0.5">{rateEst}</div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 mb-4">
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-500/10 text-blue-400 border border-blue-500/20">
                      Tier {lead.regionTier} ({lead.country})
                    </span>
                    {lead.email ? (
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                        ✉ {lead.email}
                      </span>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-500/10 text-rose-400 border border-rose-500/20">
                        No Direct Email
                      </span>
                    )}
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-800">
                  {!lead.email ? (
                    <button
                      onClick={() => handleEnrichClick(lead.id, lead.channelName)}
                      disabled={enrichingId === lead.id}
                      className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-sm transition-all disabled:opacity-50"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{enrichingId === lead.id ? 'Enriching Contact...' : 'Enrich Lead with Tavily OSINT'}</span>
                    </button>
                  ) : (
                    <button
                      onClick={() => onQueueOutreach(lead)}
                      className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 transition-all"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Queue Pitch for Outreach</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
