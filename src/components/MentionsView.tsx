import React, { useState } from 'react';
import { Mention } from '../types';
import { Search, Tag, ExternalLink, Play, Copy, Check } from 'lucide-react';

interface MentionsViewProps {
  mentions: Mention[];
  mentionsCount: number;
  onCopySnippet: (snippet: string) => void;
}

export const MentionsView: React.FC<MentionsViewProps> = ({ mentions, mentionsCount, onCopySnippet }) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  let filtered = mentions.filter(m => {
    const q = searchTerm.toLowerCase();
    const matchSearch = (
      m.brand.toLowerCase().includes(q) ||
      m.channelName.toLowerCase().includes(q) ||
      (m.code && m.code.toLowerCase().includes(q)) ||
      m.snippet.toLowerCase().includes(q)
    );
    const matchType = typeFilter ? m.type === typeFilter : true;
    return matchSearch && matchType;
  });

  const handleCopy = (m: Mention) => {
    onCopySnippet(m.snippet);
    setCopiedId(m.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Tag className="w-5 h-5 text-indigo-400" />
            <h2 className="text-xl font-bold text-white">Brand Mention &amp; Integration Tracker</h2>
          </div>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Real-time detection of sponsor snippets, pinned comment affiliate disclosures, and exact video timestamp links.
          </p>
        </div>
        <div className="px-4 py-2 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-300 text-sm font-semibold">
          {mentionsCount} Verified Mentions Tracked
        </div>
      </div>

      {/* Filter & Search */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-4 sm:p-6 flex flex-col md:flex-row gap-4 items-center justify-between">
        <div className="relative w-full md:w-96">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            placeholder="Search brand, channel, code, snippet..."
            className="w-full bg-slate-950/80 border border-slate-800 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 transition-all"
          />
        </div>

        <div className="flex items-center gap-3 w-full md:w-auto">
          <span className="text-xs text-slate-400 font-medium">Type:</span>
          <select
            value={typeFilter}
            onChange={e => setTypeFilter(e.target.value)}
            className="bg-slate-950/80 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
          >
            <option value="">All Integration Types</option>
            <option value="sponsored_video">Sponsored Video</option>
            <option value="ad_read">Ad Read</option>
            <option value="affiliate">Affiliate</option>
            <option value="product_placement">Product Placement</option>
            <option value="co_branding">Co-Branding</option>
          </select>
        </div>
      </div>

      {/* Mentions List */}
      {filtered.length === 0 ? (
        <div className="bg-slate-900/40 border border-slate-800 rounded-2xl p-12 text-center">
          <div className="w-12 h-12 rounded-full bg-slate-800 flex items-center justify-center mx-auto mb-4 text-slate-400">
            <Tag className="w-6 h-6" />
          </div>
          <h3 className="text-lg font-bold text-white">No brand mentions found</h3>
          <p className="text-sm text-slate-400 mt-1">Try expanding your search query or switching integration types.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map(m => {
            const typeLabel = m.type.replace('_', ' ');
            const ytLink = `https://youtube.com/watch?v=${m.videoId || 'dQw4w9WgXcQ'}&t=${m.timestampSeconds || 0}s`;
            const isCopied = copiedId === m.id;

            return (
              <div key={m.id} className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-5 sm:p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shadow-sm hover:border-slate-700 transition-all">
                <div className="space-y-2.5 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-white text-base">{m.brand}</span>
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 capitalize">
                      {typeLabel}
                    </span>
                  </div>
                  <div className="text-sm text-slate-300 italic bg-slate-950/50 p-3.5 rounded-xl border border-slate-800/80">
                    &quot;{m.snippet}&quot;
                  </div>
                  <div className="flex items-center gap-4 text-xs text-slate-400 flex-wrap">
                    <span>Channel: <strong className="text-slate-200">{m.channelName}</strong></span>
                    <span>Video: <strong className="text-slate-200">{m.videoTitle}</strong></span>
                    <span>Placement: <strong className="text-slate-200">{m.location}</strong></span>
                    <span>Verified: <strong className="text-slate-200">{m.verifiedAt}</strong></span>
                  </div>
                </div>

                <div className="flex flex-col items-end gap-3 shrink-0">
                  {m.code && (
                    <div className="px-3 py-1.5 rounded-xl bg-blue-600/15 border border-blue-500/30 font-mono text-xs font-bold text-blue-400">
                      Code: {m.code}
                    </div>
                  )}

                  {/* Timestamp & Action Buttons */}
                  <div className="flex items-center gap-2 flex-wrap">
                    <a
                      href={ytLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-red-600/20 hover:bg-red-600/30 text-red-300 border border-red-500/30 text-xs font-bold transition-all shadow-sm"
                      title="Jump directly to exact sponsor timestamp on YouTube"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>Watch at {m.timestampFormatted || '0:00'}</span>
                    </a>

                    <button
                      onClick={() => handleCopy(m)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition-all"
                    >
                      {isCopied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{isCopied ? 'Copied' : 'Copy Snippet'}</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
