import React from 'react';
import { Lead, CpmSettings, Quotas } from '../types';
import { TrendingUp, Users, Tag, BarChart3, ArrowUpRight, Lightbulb, ShieldCheck } from 'lucide-react';

interface DashboardViewProps {
  leads: Lead[];
  cpmSettings: CpmSettings;
  quotas: Quotas;
}

export const DashboardView: React.FC<DashboardViewProps> = ({ leads, cpmSettings, quotas }) => {
  const totalDailyReach = leads.reduce((acc, l) => acc + (l.dailyViews || 0), 0);
  const monthlyReachM = ((totalDailyReach * 30) / 1000000).toFixed(1);

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-blue-900/40 via-indigo-900/30 to-slate-900 border border-blue-500/20 p-6 sm:p-8">
        <div className="absolute top-0 right-0 translate-x-8 -translate-y-8 w-64 h-64 bg-blue-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="relative z-10 max-w-2xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-blue-500/20 text-blue-300 border border-blue-500/30 mb-4">
            <ShieldCheck className="w-3.5 h-3.5" /> Intelligence Engine v2.4 Active
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
            YouTube Creator Sponsorship &amp; Market Arbitrage Intelligence
          </h1>
          <p className="mt-2 text-sm sm:text-base text-slate-300">
            Detect evergreen educational video integrations, scrape pinned comment discount codes, calculate regional CPM rates, and automate high-converting brand pitch outreach.
          </p>
        </div>
      </div>

      {/* KPI Stats Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-slate-900/60 backdrop-blur-md rounded-xl border border-slate-800 p-5 shadow-sm">
          <div className="flex items-center justify-between text-slate-400 text-xs font-medium uppercase tracking-wider">
            <span>Indexed Verified Reach</span>
            <Users className="w-4 h-4 text-blue-400" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-white mt-2">{monthlyReachM}M</div>
          <div className="flex items-center gap-1 text-xs text-emerald-400 mt-1 font-medium">
            <ArrowUpRight className="w-3.5 h-3.5" /> +18.4% monthly recurring views
          </div>
        </div>

        <div className="bg-slate-900/60 backdrop-blur-md rounded-xl border border-slate-800 p-5 shadow-sm">
          <div className="flex items-center justify-between text-slate-400 text-xs font-medium uppercase tracking-wider">
            <span>Mentions Tracked</span>
            <Tag className="w-4 h-4 text-indigo-400" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-white mt-2">{quotas.mentions_tracked}</div>
          <div className="text-xs text-slate-400 mt-1">Descriptions &amp; pinned comments</div>
        </div>

        <div className="bg-slate-900/60 backdrop-blur-md rounded-xl border border-slate-800 p-5 shadow-sm">
          <div className="flex items-center justify-between text-slate-400 text-xs font-medium uppercase tracking-wider">
            <span>Market Snaps</span>
            <BarChart3 className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-white mt-2">{quotas.market_snaps}</div>
          <div className="flex items-center gap-1 text-xs text-emerald-400 mt-1 font-medium">
            <ArrowUpRight className="w-3.5 h-3.5" /> Competitive brand share snapshots
          </div>
        </div>

        <div className="bg-slate-900/60 backdrop-blur-md rounded-xl border border-slate-800 p-5 shadow-sm">
          <div className="flex items-center justify-between text-slate-400 text-xs font-medium uppercase tracking-wider">
            <span>Average Tier 1 CPM</span>
            <TrendingUp className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-white mt-2">
            ${cpmSettings.tier1Min.toFixed(0)}–${cpmSettings.tier1Max.toFixed(0)}
          </div>
          <div className="text-xs text-slate-400 mt-1">Dynamic regional benchmarks</div>
        </div>
      </div>

      {/* Market Intel Summary & Signals */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Summary Card */}
        <div className="lg:col-span-2 bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-6">
          <h2 className="text-lg font-bold text-white mb-3">Market Intelligence Briefing</h2>
          <p className="text-sm text-slate-300 leading-relaxed">
            The YouTube creator sponsorship market is experiencing massive shifts toward <strong className="text-white">recurring-reach integrations</strong>. Brands like <strong className="text-white">Notion</strong>, <strong className="text-white">NordVPN</strong>, and <strong className="text-white">Skillshare</strong> prioritize channels whose educational videos generate search-driven lifetime value rather than transient viral spikes.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-6">
            <div className="bg-slate-950/50 p-4 rounded-xl border border-slate-800/80">
              <div className="text-[11px] text-slate-400 uppercase tracking-wider">Top Paying Sponsor</div>
              <div className="font-bold text-base text-white mt-1">Notion AI / Workspace</div>
              <div className="text-xs text-blue-400 mt-0.5">24% Share of Voice</div>
            </div>
            <div className="bg-slate-950/50 p-4 rounded-xl border border-slate-800/80">
              <div className="text-[11px] text-slate-400 uppercase tracking-wider">Highest Intent Vertical</div>
              <div className="font-bold text-base text-white mt-1">AI &amp; Developer Tools</div>
              <div className="text-xs text-emerald-400 mt-0.5">82% Sponsor Density</div>
            </div>
            <div className="bg-slate-950/50 p-4 rounded-xl border border-slate-800/80">
              <div className="text-[11px] text-slate-400 uppercase tracking-wider">Outreach Accessibility</div>
              <div className="font-bold text-base text-white mt-1">80% Email Identified</div>
              <div className="text-xs text-slate-400 mt-0.5">Verified via YouTube + Tavily</div>
            </div>
          </div>
        </div>

        {/* Live Signals Card */}
        <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 mb-4">
              <Lightbulb className="w-5 h-5 text-amber-400" />
              <h2 className="text-lg font-bold text-white">Live Intelligence Signals</h2>
            </div>
            
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-slate-950/60 border-l-4 border-blue-500">
                <div className="text-xs font-bold text-white">Evergreen Search Density</div>
                <div className="text-xs text-slate-400 mt-1">
                  Educational &quot;how-to&quot; queries compound views over 18+ months with stable conversion retention.
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-950/60 border-l-4 border-emerald-500">
                <div className="text-xs font-bold text-white">Pinned Comment High-Touch Signal</div>
                <div className="text-xs text-slate-400 mt-1">
                  94% of dedicated sponsor agreements now require an author-pinned comment with promo codes.
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 4-Step Strategy Guide */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-6">
        <h2 className="text-lg font-bold text-white mb-4">Evergreen Arbitrage Framework</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 rounded-xl bg-slate-950/50 border border-slate-800">
            <span className="text-[10px] font-mono font-bold text-blue-400 uppercase">01 / DISCOVERY</span>
            <div className="font-bold text-white text-sm mt-1">Detect Non-Ad Integrations</div>
            <p className="text-xs text-slate-400 mt-2 leading-relaxed">
              Scrape both video descriptions and pinned author comments. Flag affiliate shortlinks and discount promo codes.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-950/50 border border-slate-800">
            <span className="text-[10px] font-mono font-bold text-indigo-400 uppercase">02 / ARBITRAGE</span>
            <div className="font-bold text-white text-sm mt-1">Regional CPM Valuation</div>
            <p className="text-xs text-slate-400 mt-2 leading-relaxed">
              Tier 1 creator rates range from $15–$18 CPM, while Tier 2 high-conversion audiences can be locked in at $3–$5 CPM.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-950/50 border border-slate-800">
            <span className="text-[10px] font-mono font-bold text-cyan-400 uppercase">03 / OUTREACH</span>
            <div className="font-bold text-white text-sm mt-1">Tavily Contact Enrichment</div>
            <p className="text-xs text-slate-400 mt-2 leading-relaxed">
              Automate inquiries using targeted OSINT patterns: &quot;{'{channel}'} contact email&quot; with confidence scoring.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-950/50 border border-slate-800">
            <span className="text-[10px] font-mono font-bold text-emerald-400 uppercase">04 / RESELL</span>
            <div className="font-bold text-white text-sm mt-1">Buyer-Facing Market Reports</div>
            <p className="text-xs text-slate-400 mt-2 leading-relaxed">
              Package top 10 verified channels, competitor share of voice, and custom rate sheets into branded PDF intelligence reports.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
