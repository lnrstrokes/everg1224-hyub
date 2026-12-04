import React from 'react';
import { Lead, Mention, CpmSettings, Quotas } from '../types';
import { preloadedNichePacks } from '../data/mockData';
import { TrendingUp, Users, Tag, BarChart3, ArrowUpRight, ShieldCheck, Search } from 'lucide-react';

interface DashboardViewProps {
  leads: Lead[];
  mentions: Mention[];
  cpmSettings: CpmSettings;
  quotas: Quotas;
  onQuickKeywordSearch: (keyword: string) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  leads,
  mentions,
  cpmSettings,
  quotas,
  onQuickKeywordSearch,
}) => {
  const totalDailyReach = leads.reduce((acc, l) => acc + (l.dailyViews || 0), 0);
  const monthlyReachM = ((totalDailyReach * 30) / 1000000).toFixed(2);
  const emailFoundCount = leads.filter((l) => Boolean(l.email)).length;
  const emailPct = leads.length ? Math.round((emailFoundCount / leads.length) * 100) : 0;

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-blue-900/40 via-indigo-900/30 to-slate-900 border border-blue-500/20 p-6 sm:p-8">
        <div className="absolute top-0 right-0 translate-x-8 -translate-y-8 w-64 h-64 bg-blue-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="relative z-10 max-w-3xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-blue-500/20 text-blue-300 border border-blue-500/30 mb-4">
            <ShieldCheck className="w-3.5 h-3.5" /> Factual YouTube Sponsorship Workflow Engine
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
            Discover Real Creator Sponsorships &amp; Draft Video Comment Outreach
          </h1>
          <p className="mt-2 text-sm sm:text-base text-slate-300">
            Run a fresh YouTube search above to extract real channels, exact video links, sponsor disclosures, and copy-ready cold outreach comment drafts.
          </p>
        </div>
      </div>

      {/* KPI Stats Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-slate-900/60 backdrop-blur-md rounded-xl border border-slate-800 p-5 shadow-sm">
          <div className="flex items-center justify-between text-slate-400 text-xs font-medium uppercase tracking-wider">
            <span>Session Est. Reach</span>
            <Users className="w-4 h-4 text-blue-400" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-white mt-2">{monthlyReachM}M</div>
          <div className="flex items-center gap-1 text-xs text-emerald-400 mt-1 font-medium">
            <ArrowUpRight className="w-3.5 h-3.5" /> {leads.length} verified channels loaded
          </div>
        </div>

        <div className="bg-slate-900/60 backdrop-blur-md rounded-xl border border-slate-800 p-5 shadow-sm">
          <div className="flex items-center justify-between text-slate-400 text-xs font-medium uppercase tracking-wider">
            <span>Verified Video Links</span>
            <Tag className="w-4 h-4 text-indigo-400" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-white mt-2">{mentions.length}</div>
          <div className="text-xs text-slate-400 mt-1">All with comment outreach drafts</div>
        </div>

        <div className="bg-slate-900/60 backdrop-blur-md rounded-xl border border-slate-800 p-5 shadow-sm">
          <div className="flex items-center justify-between text-slate-400 text-xs font-medium uppercase tracking-wider">
            <span>Discovery Searches</span>
            <BarChart3 className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-white mt-2">{quotas.discovery_runs}</div>
          <div className="text-xs text-slate-400 mt-1">Direct Email Rate: {emailPct}%</div>
        </div>

        <div className="bg-slate-900/60 backdrop-blur-md rounded-xl border border-slate-800 p-5 shadow-sm">
          <div className="flex items-center justify-between text-slate-400 text-xs font-medium uppercase tracking-wider">
            <span>Tier 1 CPM Benchmark</span>
            <TrendingUp className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-white mt-2">
            ${cpmSettings.tier1Min.toFixed(0)}–${cpmSettings.tier1Max.toFixed(0)}
          </div>
          <div className="text-xs text-slate-400 mt-1">Tier 2: ${cpmSettings.tier2Min}–${cpmSettings.tier2Max}</div>
        </div>
      </div>

      {/* Preloaded Niche Packs for 1-Click Fresh Search */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-white">Preloaded Niche Discovery Packs</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Click any keyword below to launch a fresh live YouTube API search in that vertical.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {preloadedNichePacks.map((pack) => (
            <div key={pack.name} className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 flex flex-col justify-between space-y-3">
              <div>
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white text-sm">{pack.name}</span>
                  <span className="text-[11px] font-semibold text-emerald-400">{pack.density}% density</span>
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
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-blue-600/20 hover:border-blue-500/40 border border-slate-800 text-xs text-slate-300 hover:text-white transition-all text-left"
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
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-6">
        <h2 className="text-lg font-bold text-white mb-4">Evergreen Sponsorship Workflow</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 rounded-xl bg-slate-950/50 border border-slate-800">
            <span className="text-[10px] font-mono font-bold text-blue-400 uppercase">01 / DISCOVER</span>
            <div className="font-bold text-white text-sm mt-1">Fresh YouTube Search</div>
            <p className="text-xs text-slate-400 mt-2 leading-relaxed">
              Query YouTube Data API v3 for active videos, real view velocity, full descriptions, and pinned sponsor comments.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-950/50 border border-slate-800">
            <span className="text-[10px] font-mono font-bold text-indigo-400 uppercase">02 / WATCH &amp; VERIFY</span>
            <div className="font-bold text-white text-sm mt-1">Accurate Video Linking</div>
            <p className="text-xs text-slate-400 mt-2 leading-relaxed">
              Every card links directly to the verified YouTube watch URL (with exact chapter timestamp when present).
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-950/50 border border-slate-800">
            <span className="text-[10px] font-mono font-bold text-cyan-400 uppercase">03 / COMMENT OUTREACH</span>
            <div className="font-bold text-white text-sm mt-1">Copy &amp; Paste Comment Draft</div>
            <p className="text-xs text-slate-400 mt-2 leading-relaxed">
              Refine and copy tailored Cold Outreach Comment drafts to paste straight into the creator&apos;s linked video.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-950/50 border border-slate-800">
            <span className="text-[10px] font-mono font-bold text-emerald-400 uppercase">04 / REPORT</span>
            <div className="font-bold text-white text-sm mt-1">Live Factual Briefing</div>
            <p className="text-xs text-slate-400 mt-2 leading-relaxed">
              Synthesize a live, data-backed PDF or CSV briefing exclusively from your verified fresh search results.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
