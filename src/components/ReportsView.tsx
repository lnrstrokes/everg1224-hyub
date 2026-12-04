import React from 'react';
import { FileText, Download, Printer, ShieldCheck } from 'lucide-react';
import { Lead, ReportTemplate } from '../types';

interface ReportsViewProps {
  leads: Lead[];
  reportTemplates: ReportTemplate[];
  onExportCsv: () => void;
}

export const ReportsView: React.FC<ReportsViewProps> = ({ leads, reportTemplates, onExportCsv }) => {
  const totalReach = leads.reduce((s, l) => s + l.dailyViews, 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <FileText className="w-5 h-5 text-emerald-400" />
            <h2 className="text-xl font-bold text-white">Executive Intelligence Report Templates</h2>
          </div>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Package verified creator lists, competitor share of voice, and rate cards into branded PDF &amp; CSV briefings ready to monetize.
          </p>
        </div>
        <div className="px-4 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-sm font-semibold">
          {reportTemplates.length} Templates Ready
        </div>
      </div>

      {/* KPI Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-slate-900/60 backdrop-blur-md rounded-xl border border-slate-800 p-5">
          <div className="text-xs font-medium uppercase tracking-wider text-slate-400">Available Templates</div>
          <div className="text-2xl font-black text-white mt-1">{reportTemplates.length}</div>
          <div className="text-xs text-emerald-400 mt-1 font-medium">Ready for brand presentation &amp; sale</div>
        </div>
        <div className="bg-slate-900/60 backdrop-blur-md rounded-xl border border-slate-800 p-5">
          <div className="text-xs font-medium uppercase tracking-wider text-slate-400">Analyzed Reach Volume</div>
          <div className="text-2xl font-black text-white mt-1">{(totalReach * 30 / 1000000).toFixed(1)}M</div>
          <div className="text-xs text-slate-400 mt-1">Top {leads.length} Channels</div>
        </div>
        <div className="bg-slate-900/60 backdrop-blur-md rounded-xl border border-slate-800 p-5">
          <div className="text-xs font-medium uppercase tracking-wider text-slate-400">Export Standard</div>
          <div className="text-2xl font-black text-white mt-1">PDF + CSV</div>
          <div className="text-xs text-slate-400 mt-1">Executive commercial tier</div>
        </div>
      </div>

      {/* Report Templates Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {reportTemplates.map(tpl => (
          <div key={tpl.id} className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-6 flex flex-col justify-between shadow-sm">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                  {tpl.category}
                </span>
                <span className="font-mono text-base font-black text-blue-400">{tpl.price}</span>
              </div>

              <h3 className="text-lg font-bold text-white">{tpl.title}</h3>
              <p className="text-xs text-slate-300 leading-relaxed">{tpl.description}</p>

              <div className="text-xs text-slate-400 space-y-1 pt-2">
                <div>Channels Analyzed: <strong className="text-slate-200">{tpl.channelsCount}</strong></div>
                <div>Benchmark CPM: <strong className="text-slate-200">${tpl.benchmarkCpm.toFixed(2)}</strong></div>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-6 mt-6 border-t border-slate-800">
              <button
                onClick={() => window.print()}
                className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-sm transition-all"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print PDF</span>
              </button>
              <button
                onClick={onExportCsv}
                className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 transition-all px-3"
                title="Download CSV"
              >
                <Download className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
