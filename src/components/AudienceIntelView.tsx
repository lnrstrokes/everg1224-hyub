import React, { useMemo, useState } from 'react';
import { Lead, Mention } from '../types';
import {
  AudienceIntelligenceReport,
  OpportunityHighlight,
  OpportunityStrength,
  buildAudienceIntelligenceMarkdown,
  buildAudienceIntelligenceReport,
} from '../utils/audienceIntelligence';
import {
  ArrowRight,
  Building2,
  Check,
  Copy,
  Download,
  ExternalLink,
  Info,
  Sparkles,
  Target,
  Users,
} from 'lucide-react';

interface AudienceIntelViewProps {
  leads: Lead[];
  mentions: Mention[];
  lastQuery: string;
  onNotify: (msg: string, type?: 'good' | 'bad' | 'info') => void;
}

const STRENGTH_META: Record<
  OpportunityStrength,
  { label: string; badge: string; dot: string }
> = {
  high: {
    label: 'High priority',
    badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    dot: 'bg-emerald-400',
  },
  medium: {
    label: 'Medium priority',
    badge: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    dot: 'bg-amber-400',
  },
  watch: {
    label: 'Watch',
    badge: 'bg-slate-700/40 text-slate-300 border-slate-600/60',
    dot: 'bg-slate-400',
  },
};

const SEGMENT_LABEL: Record<string, string> = {
  no_detected_ads: 'Unsold inventory',
  overlapping_hybrid: 'Proven + clean slots',
  established_commercial: 'Proven partner',
};

function formatCompact(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return String(Math.round(value));
}

const OpportunityCard: React.FC<{ item: OpportunityHighlight }> = ({ item }) => {
  const meta = STRENGTH_META[item.strength];
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[10px] font-bold uppercase tracking-wider text-blue-400">{item.kind}</div>
          <div className="font-bold text-sm text-white truncate">{item.subject}</div>
        </div>
        <span
          className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-semibold ${meta.badge}`}
        >
          <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
          {meta.label}
        </span>
      </div>

      <div className="text-xs sm:text-sm font-semibold text-slate-100">{item.headline}</div>
      <p className="text-[11px] sm:text-xs text-slate-400 leading-relaxed">{item.evidence}</p>

      <div className="flex items-start gap-1.5 pt-1 border-t border-slate-800/70">
        <ArrowRight className="w-3.5 h-3.5 text-emerald-400 mt-0.5 shrink-0" />
        <span className="text-[11px] sm:text-xs text-slate-200">{item.action}</span>
      </div>

      {item.url && (
        <a
          href={item.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-400 hover:text-blue-300"
        >
          Reference video <ExternalLink className="w-3 h-3" />
        </a>
      )}
    </div>
  );
};

export const AudienceIntelView: React.FC<AudienceIntelViewProps> = ({
  leads,
  mentions,
  lastQuery,
  onNotify,
}) => {
  const [audience, setAudience] = useState<'creators' | 'brands'>('creators');
  const [copied, setCopied] = useState(false);

  const report: AudienceIntelligenceReport = useMemo(
    () =>
      buildAudienceIntelligenceReport(leads, mentions, {
        scopeLabel: lastQuery ? `Search: "${lastQuery}"` : 'Current captured dataset',
      }),
    [leads, mentions, lastQuery]
  );

  const markdown = useMemo(() => buildAudienceIntelligenceMarkdown(report), [report]);

  const handleDownload = () => {
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `audience_intelligence_${lastQuery || 'all'}`.replace(/[^a-zA-Z0-9_-]/g, '_') + '.md';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    onNotify('Downloaded the creator & brand intelligence report.');
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(markdown).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      onNotify('Intelligence report copied to clipboard.');
    });
  };

  const kpis =
    audience === 'creators'
      ? [
          { label: 'Clean videos', value: report.creators.cleanVideos.toLocaleString() },
          { label: 'Clean snapshot views', value: formatCompact(report.creators.cleanViews) },
          {
            label: 'Channels with unsold slots',
            value: report.creators.channelsWithCleanInventory.toLocaleString(),
          },
          { label: 'Brands buying here', value: report.creators.brandsBuying.toLocaleString() },
        ]
      : [
          { label: 'Unsold inventory channels', value: report.brands.cleanInventoryChannels.toLocaleString() },
          { label: 'Proven partners', value: report.brands.provenPartnerChannels.toLocaleString() },
          { label: 'Proven + clean slots', value: report.brands.hybridChannels.toLocaleString() },
          { label: 'Active external brands', value: report.brands.activeBrands.toLocaleString() },
        ];

  const highlights = audience === 'creators' ? report.creators.highlights : report.brands.highlights;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-emerald-400 shrink-0" />
              <h2 className="text-lg sm:text-xl font-bold text-white">Audience Intelligence Report</h2>
            </div>
            <p className="text-xs sm:text-sm text-slate-400 mt-1 max-w-2xl">
              One scan, two readers. Creators see which videos are still unsold and which brands are
              already buying in that space. Brands see unsold inventory, proven partners and format gaps.
              Every line is derived from the captured videos.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
              <span className="px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                {report.scopeLabel}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                {report.totals.videos.toLocaleString()} videos · {report.totals.channels.toLocaleString()} channels
              </span>
              <span className="px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                {formatCompact(report.totals.snapshotViews)} snapshot views
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setAudience('creators')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                  audience === 'creators'
                    ? 'bg-blue-600/25 text-blue-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                Creators
              </button>
              <button
                type="button"
                onClick={() => setAudience('brands')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                  audience === 'brands'
                    ? 'bg-emerald-600/25 text-emerald-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" />
                Brands
              </button>
            </div>

            <button
              type="button"
              onClick={handleCopy}
              disabled={mentions.length === 0}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition-all disabled:opacity-50"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy report'}</span>
            </button>

            <button
              type="button"
              onClick={handleDownload}
              disabled={mentions.length === 0}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition-all disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download .md</span>
            </button>
          </div>
        </div>

        {mentions.length === 0 && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200 flex items-start gap-2">
            <Info className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              No videos captured yet. Run a fresh YouTube search above, then open this report to see
              creator and brand opportunities for that scan.
            </span>
          </div>
        )}
      </div>

      {/* KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        {kpis.map((kpi) => (
          <div key={kpi.label} className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5">
            <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
              {kpi.label}
            </div>
            <div className="text-xl sm:text-2xl font-black text-white mt-1">{kpi.value}</div>
          </div>
        ))}
      </div>

      {/* Opportunities */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Target className="w-4 h-4 text-emerald-400" />
            <h3 className="text-sm sm:text-base font-bold text-white">
              {audience === 'creators' ? 'Creator opportunities' : 'Brand opportunities'}
            </h3>
          </div>
          <span className="text-[10px] text-slate-400">
            {highlights.length} signal{highlights.length === 1 ? '' : 's'} from this scan
          </span>
        </div>

        {highlights.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-6 text-center text-xs text-slate-400">
            No clear {audience} opportunity in this scan. Try a broader search or add more pages to the
            video pool.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
            {highlights.map((item) => (
              <OpportunityCard key={item.id} item={item} />
            ))}
          </div>
        )}
      </div>

      {/* Audience-specific table */}
      {audience === 'creators' && report.creators.brandDemand.length > 0 && (
        <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-blue-400" />
            <h3 className="text-sm sm:text-base font-bold text-white">Brands buying in this scan</h3>
          </div>
          <p className="text-[11px] sm:text-xs text-slate-400">
            Use this as your target list: these brands already paid for text-detected placements in the
            captured videos.
          </p>
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-left text-[11px] sm:text-xs border-collapse">
              <thead>
                <tr className="bg-slate-950/60 text-[10px] uppercase tracking-wider text-slate-400">
                  <th className="py-2 px-2.5 font-semibold whitespace-nowrap">Brand</th>
                  <th className="py-2 px-2.5 font-semibold whitespace-nowrap">Placements</th>
                  <th className="py-2 px-2.5 font-semibold whitespace-nowrap">Channels</th>
                  <th className="py-2 px-2.5 font-semibold whitespace-nowrap">Snapshot views</th>
                  <th className="py-2 px-2.5 font-semibold whitespace-nowrap">Codes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {report.creators.brandDemand.map((b) => (
                  <tr key={b.brand} className="hover:bg-slate-800/30">
                    <td className="py-2 px-2.5 font-semibold text-white whitespace-nowrap">{b.brand}</td>
                    <td className="py-2 px-2.5 text-slate-300">{b.placements}</td>
                    <td className="py-2 px-2.5 text-slate-300">{b.channels}</td>
                    <td className="py-2 px-2.5 text-slate-300">{formatCompact(b.views)}</td>
                    <td className="py-2 px-2.5 text-slate-400">{b.codes.join(', ') || 'n/a'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {audience === 'brands' && report.brands.shortlist.length > 0 && (
        <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-emerald-400" />
            <h3 className="text-sm sm:text-base font-bold text-white">Channel shortlist</h3>
          </div>
          <p className="text-[11px] sm:text-xs text-slate-400">
            Unsold inventory first, then proven partners. Contact means an email is already on file.
          </p>
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-left text-[11px] sm:text-xs border-collapse">
              <thead>
                <tr className="bg-slate-950/60 text-[10px] uppercase tracking-wider text-slate-400">
                  <th className="py-2 px-2.5 font-semibold whitespace-nowrap">Channel</th>
                  <th className="py-2 px-2.5 font-semibold whitespace-nowrap">Segment</th>
                  <th className="py-2 px-2.5 font-semibold whitespace-nowrap">Clean</th>
                  <th className="py-2 px-2.5 font-semibold whitespace-nowrap">Clean views</th>
                  <th className="py-2 px-2.5 font-semibold whitespace-nowrap">Ads</th>
                  <th className="py-2 px-2.5 font-semibold whitespace-nowrap">Contact</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {report.brands.shortlist.map((row) => (
                  <tr key={`${row.channelName}-${row.segment}`} className="hover:bg-slate-800/30">
                    <td className="py-2 px-2.5 text-white whitespace-nowrap">
                      {row.topVideoUrl ? (
                        <a
                          href={row.topVideoUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hover:text-blue-300 inline-flex items-center gap-1"
                        >
                          {row.channelName}
                          <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      ) : (
                        row.channelName
                      )}
                    </td>
                    <td className="py-2 px-2.5 text-slate-300 whitespace-nowrap">
                      {SEGMENT_LABEL[row.segment] || row.segment}
                    </td>
                    <td className="py-2 px-2.5 text-slate-300">{row.cleanVideos}</td>
                    <td className="py-2 px-2.5 text-slate-300">{formatCompact(row.cleanViews)}</td>
                    <td className="py-2 px-2.5 text-slate-300">{row.commercialVideos}</td>
                    <td className="py-2 px-2.5">
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold ${
                          row.hasEmail
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {row.hasEmail ? 'On file' : 'Not found'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Method & limits */}
      <div className="rounded-2xl border border-amber-500/25 bg-amber-500/5 p-4 sm:p-5">
        <div className="flex items-center gap-2">
          <Info className="w-4 h-4 text-amber-400" />
          <h3 className="text-sm font-bold text-amber-200">How to read this report</h3>
        </div>
        <ul className="mt-2 space-y-1.5">
          {report.caveats.map((caveat) => (
            <li key={caveat} className="flex items-start gap-2 text-[11px] sm:text-xs text-amber-100/80">
              <span className="text-amber-400 font-bold mt-0.5">•</span>
              <span>{caveat}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
};
