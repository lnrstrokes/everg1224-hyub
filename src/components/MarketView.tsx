import React from 'react';
import { Quotas } from '../types';
import { TrendingUp, BarChart3, ShieldCheck, Tag } from 'lucide-react';

interface MarketViewProps {
  quotas: Quotas;
}

export const MarketView: React.FC<MarketViewProps> = ({ quotas }) => {
  const brands = [
    { name: 'NordVPN', paid: 48, affiliate: 32, promo: 20, share: 28 },
    { name: 'Notion', paid: 60, affiliate: 25, promo: 15, share: 24 },
    { name: 'Skillshare', paid: 40, affiliate: 45, promo: 15, share: 18 },
    { name: 'Brilliant', paid: 55, affiliate: 30, promo: 15, share: 16 },
    { name: 'Athletic Greens', paid: 70, affiliate: 10, promo: 20, share: 14 }
  ];

  const densities = [
    { name: 'AI & Developer Tools', value: 82 },
    { name: 'Personal Finance & Wealth', value: 88 },
    { name: 'Study Abroad & EdTech', value: 74 },
    { name: 'Digital Productivity', value: 68 }
  ];

  const promoCodes = ['ADVANTAGE20', 'DEVQUICK', 'SCHOLAR50', 'FINPULSE', 'CREATIVEFLOW', 'EVERGREEN30', 'NOTIONAI', 'NORDVIP'];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-cyan-400" />
            <h2 className="text-xl font-bold text-white">Market Intelligence &amp; Share of Voice</h2>
          </div>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Competitive brand penetration analytics across high-converting educational YouTube channels.
          </p>
        </div>
        <div className="px-4 py-2 rounded-xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-300 text-sm font-semibold">
          {quotas.market_snaps} Market Snaps Recorded
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Share of Voice Chart */}
        <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-blue-400" /> Top Sponsor Share of Voice
            </h3>
            <span className="text-xs text-slate-400">Q4 2026</span>
          </div>

          <div className="space-y-4 pt-2">
            {brands.map(b => (
              <div key={b.name} className="space-y-1.5">
                <div className="flex justify-between text-xs font-semibold">
                  <span className="text-white">{b.name}</span>
                  <span className="text-blue-400">{b.share}% SOV</span>
                </div>
                <div className="h-3 w-full bg-slate-950 rounded-full overflow-hidden flex">
                  <div style={{ width: `${b.paid}%` }} className="bg-blue-500 h-full" title={`Paid Ads: ${b.paid}%`} />
                  <div style={{ width: `${b.affiliate}%` }} className="bg-indigo-500 h-full" title={`Affiliate: ${b.affiliate}%`} />
                  <div style={{ width: `${b.promo}%` }} className="bg-cyan-500 h-full" title={`Promo Codes: ${b.promo}%`} />
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-4 text-xs text-slate-400 pt-3 border-t border-slate-800 flex-wrap">
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-blue-500" /> Paid Video Reads</span>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-indigo-500" /> Affiliate Links</span>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-cyan-500" /> Promo Codes</span>
          </div>
        </div>

        {/* Sponsor Density by Vertical */}
        <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-6 space-y-4">
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400" /> Sponsor Density by Vertical
          </h3>

          <div className="space-y-4 pt-2">
            {densities.map(d => (
              <div key={d.name} className="space-y-1.5">
                <div className="flex justify-between text-xs font-semibold">
                  <span className="text-white">{d.name}</span>
                  <span className="text-emerald-400">{d.value}% Density</span>
                </div>
                <div className="h-2.5 w-full bg-slate-950 rounded-full overflow-hidden">
                  <div style={{ width: `${d.value}%` }} className="bg-emerald-500 h-full rounded-full" />
                </div>
              </div>
            ))}
          </div>

          <div className="pt-4 border-t border-slate-800">
            <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider mb-3">Active Promotional Codes</h4>
            <div className="flex flex-wrap gap-2">
              {promoCodes.map(code => (
                <div key={code} className="px-3 py-1.5 rounded-xl bg-slate-950/80 border border-slate-800 font-mono text-xs font-bold text-slate-200 flex items-center gap-1.5">
                  <Tag className="w-3 h-3 text-blue-400" /> {code}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Market Signals Card */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-6">
        <h3 className="text-base font-bold text-white mb-4">Strategic Market Observations</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-4 rounded-xl bg-slate-950/50 border border-slate-800">
            <div className="text-xs font-bold text-blue-400 mb-1">80% Multi-Month Retention</div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Notion and NordVPN sponsor the same top-indexing creators across 3+ consecutive quarters.
            </p>
          </div>
          <div className="p-4 rounded-xl bg-slate-950/50 border border-slate-800">
            <div className="text-xs font-bold text-emerald-400 mb-1">Pinned Comment Lead Capture</div>
            <p className="text-xs text-slate-400 leading-relaxed">
              94% of verified commercial deals pair a 60s read with a pinned comment direct conversion link.
            </p>
          </div>
          <div className="p-4 rounded-xl bg-slate-950/50 border border-slate-800">
            <div className="text-xs font-bold text-cyan-400 mb-1">Regional CPM Arbitrage</div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Tier 2 European &amp; Asian channels deliver equivalent purchase conversions at 1/4th the CPM.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
