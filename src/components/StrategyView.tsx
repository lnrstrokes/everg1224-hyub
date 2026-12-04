import React from 'react';
import { StrategyPack } from '../types';
import { Rocket, CheckCircle, Play, Tag } from 'lucide-react';

interface StrategyViewProps {
  strategies: StrategyPack[];
  onActivate: (id: string) => void;
}

export const StrategyView: React.FC<StrategyViewProps> = ({ strategies, onActivate }) => {
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Rocket className="w-5 h-5 text-blue-400" />
            <h2 className="text-xl font-bold text-white">Preloaded Strategy Packs (&quot;3-Day Fast Earn&quot;)</h2>
          </div>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Eliminate decision paralysis. Activate proven market arbitrage campaigns with preloaded niches, keywords, and brands.
          </p>
        </div>
      </div>

      {/* Strategies List */}
      <div className="space-y-6">
        {strategies.map(strat => (
          <div
            key={strat.id}
            className={`bg-slate-900/60 backdrop-blur-md rounded-2xl border p-6 transition-all shadow-sm ${
              strat.isActive ? 'border-blue-500/50 shadow-blue-500/10' : 'border-slate-800'
            }`}
          >
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 pb-4 border-b border-slate-800">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-lg text-white">{strat.name}</span>
                  {strat.isActive && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-500/10 text-blue-400 border border-blue-500/20">
                      <CheckCircle className="w-3.5 h-3.5" /> Active Campaign
                    </span>
                  )}
                </div>
                <div className="text-xs text-slate-400 mt-1">Duration: {strat.durationDays}-Day Automated Funnel · Niche: {strat.niche}</div>
              </div>

              <button
                onClick={() => onActivate(strat.id)}
                className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold shadow-sm transition-all ${
                  strat.isActive
                    ? 'bg-slate-800 text-slate-300 border border-slate-700'
                    : 'bg-blue-600 hover:bg-blue-500 text-white shadow-blue-500/20'
                }`}
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>{strat.isActive ? 'Campaign Active' : 'Activate Strategy Pack'}</span>
              </button>
            </div>

            <p className="text-sm text-slate-300 my-4 leading-relaxed">{strat.description}</p>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
              <div className="bg-slate-950/50 p-3.5 rounded-xl border border-slate-800/80">
                <div className="text-[11px] text-slate-400 uppercase font-semibold mb-2">Target Keywords</div>
                <div className="flex flex-wrap gap-1.5">
                  {strat.keywords.map(kw => (
                    <span key={kw} className="px-2 py-0.5 rounded-md bg-slate-900 text-slate-300 text-xs font-mono">
                      {kw}
                    </span>
                  ))}
                </div>
              </div>

              <div className="bg-slate-950/50 p-3.5 rounded-xl border border-slate-800/80">
                <div className="text-[11px] text-slate-400 uppercase font-semibold mb-2">Target Regions</div>
                <div className="flex flex-wrap gap-1.5">
                  {strat.locations.map(loc => (
                    <span key={loc} className="px-2.5 py-0.5 rounded-md bg-blue-500/10 text-blue-400 border border-blue-500/20 text-xs font-bold">
                      Tier 1 ({loc})
                    </span>
                  ))}
                </div>
              </div>

              <div className="bg-slate-950/50 p-3.5 rounded-xl border border-slate-800/80">
                <div className="text-[11px] text-slate-400 uppercase font-semibold mb-2">Tracked Competitor Brands</div>
                <div className="flex flex-wrap gap-1.5">
                  {strat.brands.map(b => (
                    <span key={b} className="px-2.5 py-0.5 rounded-md bg-indigo-500/10 text-indigo-300 border border-indigo-500/20 text-xs font-medium flex items-center gap-1">
                      <Tag className="w-3 h-3" /> {b}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
