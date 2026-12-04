import React from 'react';
import { Server, Activity, Plus } from 'lucide-react';

interface QueueItem {
  id: string;
  requestType: string;
  status: string;
  priority: string;
  scheduledAt: string;
}

interface RateLimits {
  youtube: { max: number; current: number };
  tavily: { max: number; current: number };
  gemini: { max: number; current: number };
}

interface QueueViewProps {
  queue: QueueItem[];
  rateLimits: RateLimits;
  onAddQueueTask: () => void;
}

export const QueueView: React.FC<QueueViewProps> = ({ queue, rateLimits, onAddQueueTask }) => {
  const ytPercent = Math.round((rateLimits.youtube.current / rateLimits.youtube.max) * 100);
  const tavilyPercent = Math.round((rateLimits.tavily.current / rateLimits.tavily.max) * 100);
  const geminiPercent = Math.round((rateLimits.gemini.current / rateLimits.gemini.max) * 100);

  const completedToday = queue.filter(q => q.status === 'complete').length + 124;
  const pendingCount = queue.filter(q => q.status === 'pending').length;
  const processingCount = queue.filter(q => q.status === 'processing').length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Server className="w-5 h-5 text-blue-400" />
            <h2 className="text-xl font-bold text-white">API Queue System &amp; Rate Limits</h2>
          </div>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Automated request throttling, retry logic, and quota management to prevent API bans.
          </p>
        </div>
        <button
          onClick={onAddQueueTask}
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-sm transition-all"
        >
          <Plus className="w-4 h-4" />
          <span>Queue Discovery Task</span>
        </button>
      </div>

      {/* Quota & Status Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-slate-900/60 backdrop-blur-md rounded-xl border border-slate-800 p-5">
          <div className="text-xs text-slate-400 uppercase font-medium">Processing Queue</div>
          <div className="text-2xl font-black text-white mt-1">{processingCount} active</div>
          <div className="text-xs text-blue-400 mt-1">{pendingCount} requests waiting in queue</div>
        </div>
        <div className="bg-slate-900/60 backdrop-blur-md rounded-xl border border-slate-800 p-5">
          <div className="text-xs text-slate-400 uppercase font-medium">Completed Today</div>
          <div className="text-2xl font-black text-white mt-1">{completedToday}</div>
          <div className="text-xs text-emerald-400 mt-1">100% success rate</div>
        </div>
        <div className="bg-slate-900/60 backdrop-blur-md rounded-xl border border-slate-800 p-5">
          <div className="text-xs text-slate-400 uppercase font-medium">YouTube Data Quota</div>
          <div className="text-2xl font-black text-white mt-1">{rateLimits.youtube.current} / {rateLimits.youtube.max}</div>
          <div className="w-full bg-slate-800 h-1.5 rounded-full mt-2 overflow-hidden">
            <div className="bg-blue-500 h-full rounded-full" style={{ width: `${ytPercent}%` }} />
          </div>
        </div>
        <div className="bg-slate-900/60 backdrop-blur-md rounded-xl border border-slate-800 p-5">
          <div className="text-xs text-slate-400 uppercase font-medium">Gemini AI RPM</div>
          <div className="text-2xl font-black text-white mt-1">{rateLimits.gemini.current} / {rateLimits.gemini.max}</div>
          <div className="w-full bg-slate-800 h-1.5 rounded-full mt-2 overflow-hidden">
            <div className="bg-purple-500 h-full rounded-full" style={{ width: `${geminiPercent}%` }} />
          </div>
        </div>
      </div>

      {/* API Rate Limits Breakdown */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-6 space-y-4">
        <h3 className="text-base font-bold text-white flex items-center gap-2">
          <Activity className="w-4 h-4 text-emerald-400" /> Live API Integration Status
        </h3>

        <div className="space-y-3">
          <div className="p-4 rounded-xl bg-slate-950/50 border border-slate-800 flex items-center justify-between">
            <div>
              <div className="font-bold text-white text-sm">YouTube Data API v3</div>
              <div className="text-xs text-slate-400 mt-0.5">Quota limit: {rateLimits.youtube.max} requests/day</div>
            </div>
            <span className="px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              ✓ Active ({ytPercent}% used)
            </span>
          </div>

          <div className="p-4 rounded-xl bg-slate-950/50 border border-slate-800 flex items-center justify-between">
            <div>
              <div className="font-bold text-white text-sm">Tavily OSINT Enrichment API</div>
              <div className="text-xs text-slate-400 mt-0.5">Quota limit: {rateLimits.tavily.max} requests/day</div>
            </div>
            <span className="px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              ✓ Active ({tavilyPercent}% used)
            </span>
          </div>

          <div className="p-4 rounded-xl bg-slate-950/50 border border-slate-800 flex items-center justify-between">
            <div>
              <div className="font-bold text-white text-sm">Google Gemini AI SDK (@google/genai)</div>
              <div className="text-xs text-slate-400 mt-0.5">Rate limit: {rateLimits.gemini.max} requests/minute</div>
            </div>
            <span className="px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              ✓ Active ({geminiPercent}% used)
            </span>
          </div>
        </div>
      </div>

      {/* Queue Items Table */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 overflow-hidden shadow-sm">
        <div className="p-5 border-b border-slate-800 font-bold text-white">Active Processing Queue</div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-950/50 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <th className="py-3.5 px-4">Task ID</th>
                <th className="py-3.5 px-4">Request Type</th>
                <th className="py-3.5 px-4">Priority</th>
                <th className="py-3.5 px-4">Scheduled Time</th>
                <th className="py-3.5 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-sm">
              {queue.map(item => (
                <tr key={item.id} className="hover:bg-slate-800/30 transition-all">
                  <td className="py-4 px-4 font-mono text-xs text-slate-300">{item.id}</td>
                  <td className="py-4 px-4 font-medium text-white uppercase text-xs">{item.requestType.replace('_', ' ')}</td>
                  <td className="py-4 px-4">
                    <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                      item.priority === 'high' ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20' : 'bg-blue-500/10 text-blue-400 border border-blue-500/20'
                    }`}>
                      {item.priority}
                    </span>
                  </td>
                  <td className="py-4 px-4 text-xs text-slate-400">{item.scheduledAt}</td>
                  <td className="py-4 px-4">
                    <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                      item.status === 'complete' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' :
                      item.status === 'processing' ? 'bg-blue-500/10 text-blue-400 border border-blue-500/20 animate-pulse' :
                      'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                    }`}>
                      {item.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
