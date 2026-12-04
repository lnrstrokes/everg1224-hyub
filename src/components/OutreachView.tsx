import React from 'react';
import { Lead } from '../types';
import { Send, Copy, Trash2, Mail } from 'lucide-react';

interface OutreachItem extends Lead {
  suggestedRate: string;
  confidence: string;
}

interface OutreachViewProps {
  queue: OutreachItem[];
  onRemove: (index: number) => void;
  onCopyPitch: (item: OutreachItem) => void;
}

export const OutreachView: React.FC<OutreachViewProps> = ({ queue, onRemove, onCopyPitch }) => {
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Send className="w-5 h-5 text-blue-400" />
            <h2 className="text-xl font-bold text-white">Outreach Pitch Queue</h2>
          </div>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Manage queued creator leads and generate customized high-converting sponsorship emails.
          </p>
        </div>
        <div className="px-4 py-2 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-300 text-sm font-semibold">
          {queue.length} Creators Queued
        </div>
      </div>

      {queue.length === 0 ? (
        <div className="bg-slate-900/40 border border-slate-800 rounded-2xl p-12 text-center">
          <div className="w-12 h-12 rounded-full bg-slate-800 flex items-center justify-center mx-auto mb-4 text-slate-400">
            <Send className="w-6 h-6" />
          </div>
          <h3 className="text-lg font-bold text-white">Outreach queue is empty</h3>
          <p className="text-sm text-slate-400 mt-1">Add enriched channels from the Leads view to prepare targeted outreach pitches.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {queue.map((item, idx) => (
            <div key={idx} className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-5 sm:p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shadow-sm">
              <div className="space-y-2 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-white text-base">{item.channelName}</span>
                  <span className="text-xs text-slate-400">({item.handle})</span>
                </div>

                <div className="flex items-center gap-3 text-xs text-slate-300 flex-wrap">
                  <span className="inline-flex items-center gap-1 text-emerald-400 bg-emerald-500/10 px-2.5 py-0.5 rounded-full border border-emerald-500/20">
                    <Mail className="w-3 h-3" /> {item.email || 'No email'}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300">
                    Est. Rate: <strong className="text-white">{item.suggestedRate}</strong>
                  </span>
                </div>

                <div className="text-xs text-slate-400 bg-slate-950/50 p-3 rounded-xl border border-slate-800/80 leading-relaxed">
                  Pitch Template: &quot;Hey {item.channelName} team, loved your latest breakdown. We&apos;re booking Q1 sponsor integrations...&quot;
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => onCopyPitch(item)}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-sm transition-all"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Pitch</span>
                </button>
                <button
                  onClick={() => onRemove(idx)}
                  className="p-2 rounded-xl bg-slate-800 hover:bg-rose-600/20 hover:text-rose-400 text-slate-400 border border-slate-700 transition-all"
                  title="Remove from Queue"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
