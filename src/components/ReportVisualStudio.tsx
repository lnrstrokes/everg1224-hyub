import React, { useState, useEffect, useMemo } from 'react';
import { Mention, SavedReport } from '../types';
import { normalizeSignalType } from '../utils/intelligence';
import {
  VisualTemplateId,
  VisualAspectRatio,
  renderReportVisualToPng,
  buildXThreadVisualPack,
  pickSpotlightMentions,
  deriveMarketOverviewInsight,
  buildHardenedQaReportPackage,
  buildApiFreshnessDisclaimer,
  BENCHMARK_AI_TOOLS_ID,
  BENCHMARK_AI_TOOLS_REPORT,
} from '../utils/visualGenerator';
import {
  Image as ImageIcon,
  Download,
  Loader2,
  Check,
  Copy,
  ShieldCheck,
  Sparkles,
  Layers,
} from 'lucide-react';

interface ReportVisualStudioProps {
  report?: SavedReport | null;
  onNotify: (msg: string, type?: 'good' | 'bad' | 'info') => void;
}

const TEMPLATE_OPTIONS: { id: VisualTemplateId; label: string }[] = [
  { id: 'market_overview', label: 'Market Overview Cover' },
  { id: 'commercial_comparison', label: 'Commercial Comparison' },
  { id: 'creator_evidence', label: 'Creator Evidence Card' },
  { id: 'opportunity_spotlight', label: 'Opportunity Spotlight' },
  { id: 'evidence_spotlight', label: 'Evidence Spotlight' },
];

const ASPECT_OPTIONS: { id: VisualAspectRatio; label: string }[] = [
  { id: '4:5', label: '4:5 (1080×1350 Social)' },
  { id: '1:1', label: '1:1 (1200×1200 Square)' },
  { id: '16:9', label: '16:9 (1600×900 Wide)' },
];

export const ReportVisualStudio: React.FC<ReportVisualStudioProps> = ({ report, onNotify }) => {
  const [sourceMode, setSourceMode] = useState<'report' | 'benchmark'>(report ? 'report' : 'benchmark');
  const [template, setTemplate] = useState<VisualTemplateId>('market_overview');
  const [aspectRatio, setAspectRatio] = useState<VisualAspectRatio>('4:5');
  const [includeWatermark, setIncludeWatermark] = useState(true);
  const [creatorCredit, setCreatorCredit] = useState('Olanrewaju Sodiq');
  const [selectedMentionId, setSelectedMentionId] = useState<string>('');

  const [previewDataUrl, setPreviewDataUrl] = useState<string>('');
  const [rendering, setRendering] = useState(false);
  const [downloadingPack, setDownloadingPack] = useState(false);
  const [copiedCaption, setCopiedCaption] = useState(false);
  const [copiedTweetIdx, setCopiedTweetIdx] = useState<number | null>(null);
  const [copiedQaBundle, setCopiedQaBundle] = useState(false);
  const [showXPack, setShowXPack] = useState(false);
  const [showQaPanel, setShowQaPanel] = useState(true);

  useEffect(() => {
    if (!report) {
      setSourceMode('benchmark');
    }
  }, [report]);

  const effectiveReport = useMemo<SavedReport>(() => {
    if (sourceMode === 'benchmark' || !report) {
      return BENCHMARK_AI_TOOLS_REPORT;
    }
    return report;
  }, [sourceMode, report]);

  const isBenchmarkPreset = effectiveReport.id === BENCHMARK_AI_TOOLS_ID;

  useEffect(() => {
    if (isBenchmarkPreset && template !== 'market_overview' && template !== 'commercial_comparison') {
      setTemplate('market_overview');
    }
  }, [isBenchmarkPreset, template]);

  const spotlights = useMemo(() => pickSpotlightMentions(effectiveReport), [effectiveReport]);
  const xThreadPack = useMemo(() => buildXThreadVisualPack(effectiveReport), [effectiveReport]);
  const marketInsight = useMemo(() => deriveMarketOverviewInsight(effectiveReport), [effectiveReport]);
  const qaPackage = useMemo(
    () => buildHardenedQaReportPackage(effectiveReport, creatorCredit),
    [effectiveReport, creatorCredit]
  );

  const effectiveMention = useMemo(() => {
    const list = effectiveReport.mentions || [];
    if (selectedMentionId) {
      const exact = list.find((m) => m.id === selectedMentionId);
      if (exact) return exact;
    }
    if (template === 'opportunity_spotlight') return spotlights.topUntapped;
    if (template === 'evidence_spotlight') return spotlights.topEvidence;
    return list[0] || null;
  }, [effectiveReport.mentions, selectedMentionId, template, spotlights]);

  const suggestedCaption = useMemo(() => {
    const disclaimer = buildApiFreshnessDisclaimer(effectiveReport.createdAt);
    if (template === 'market_overview') {
      return `${marketInsight.oneLineCaption} ${disclaimer}`;
    }
    if (template === 'commercial_comparison') {
      return `Competitor commercial activity breakdown from "${effectiveReport.title}" (${effectiveReport.videosCount} audited videos) — mutually exclusive signals (sponsored_video > ad_read > affiliate > Clean Video). ${disclaimer}`;
    }
    if (effectiveMention) {
      const sig = normalizeSignalType(
        effectiveMention.type,
        effectiveMention.hasAdsOrMonetization,
        effectiveMention.snippet,
        effectiveMention.brand
      );
      if (sig === 'unsponsored') {
        return `${effectiveMention.channelName} recorded ${(effectiveMention.viewCount || 0).toLocaleString()} snapshot views on "${
          effectiveMention.videoTitle
        }" with no link-bearing commercial signal in the description, top comments or channel description. Unretrieved text, link-free verbal mentions and undisclosed placements are not detectable. (youtube.com/watch?v=${
          effectiveMention.videoId
        }). ${disclaimer}`;
      }
      if (sig === 'donation') {
        return `${effectiveMention.channelName} (${(effectiveMention.viewCount || 0).toLocaleString()} snapshot views): creator donation/tip link detected (non-commercial support link) (youtube.com/watch?v=${
          effectiveMention.videoId
        }). ${disclaimer}`;
      }
      return `${effectiveMention.channelName} (${(effectiveMention.viewCount || 0).toLocaleString()} snapshot views): detected ${sig} signal (${
        effectiveMention.brand
      }${effectiveMention.code ? ` · code ${effectiveMention.code}` : ''}) (youtube.com/watch?v=${
        effectiveMention.videoId
      }). ${disclaimer}`;
    }
    return `${marketInsight.oneLineCaption} ${disclaimer}`;
  }, [template, marketInsight, effectiveReport, effectiveMention]);

  useEffect(() => {
    let cancelled = false;
    setRendering(true);
    renderReportVisualToPng({
      report: effectiveReport,
      template,
      aspectRatio,
      selectedMention: effectiveMention,
      includeWatermark,
      creatorCredit,
    })
      .then((url) => {
        if (!cancelled) setPreviewDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setPreviewDataUrl('');
      })
      .finally(() => {
        if (!cancelled) setRendering(false);
      });

    return () => {
      cancelled = true;
    };
  }, [effectiveReport, template, aspectRatio, effectiveMention, includeWatermark, creatorCredit]);

  const triggerPngDownload = (dataUrl: string, filename: string) => {
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `${filename.replace(/[^a-zA-Z0-9_-]/g, '_')}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handleDownloadCurrentPng = () => {
    if (!previewDataUrl) return;
    const suffix =
      effectiveMention && template !== 'market_overview' && template !== 'commercial_comparison'
        ? `_${effectiveMention.channelName}`
        : '';
    triggerPngDownload(previewDataUrl, `${effectiveReport.title}_${template}${suffix}_${aspectRatio.replace(':', 'x')}`);
    onNotify(`Downloaded ${template.replace('_', ' ')} PNG (${aspectRatio})!`);
  };

  const handleDownloadSingleSlide = async (
    slideTemplate: VisualTemplateId,
    mention: Mention | null | undefined = spotlights.topUntapped,
    index = 1
  ) => {
    try {
      const dataUrl = await renderReportVisualToPng({
        report: effectiveReport,
        template: slideTemplate,
        aspectRatio,
        selectedMention: mention,
        includeWatermark,
        creatorCredit,
      });
      triggerPngDownload(dataUrl, `${effectiveReport.title}_x_tweet_${index}_${slideTemplate}`);
      onNotify(`Downloaded X Thread visual #${index}!`);
    } catch {
      onNotify('Could not render visual PNG.', 'bad');
    }
  };

  const handleDownloadFullXPack = async () => {
    setDownloadingPack(true);
    try {
      for (const slide of xThreadPack) {
        const dataUrl = await renderReportVisualToPng({
          report: effectiveReport,
          template: slide.template,
          aspectRatio,
          selectedMention: slide.mention || null,
          includeWatermark,
          creatorCredit,
        });
        triggerPngDownload(dataUrl, `${effectiveReport.title}_tweet_${slide.tweetNumber}_${slide.template}`);
        await new Promise((r) => setTimeout(r, 180));
      }
      onNotify(`Downloaded all ${xThreadPack.length} buyer-ready X Thread PNGs!`);
    } catch {
      onNotify('Failed downloading full PNG pack.', 'bad');
    } finally {
      setDownloadingPack(false);
    }
  };

  const needsCreatorSelector =
    template === 'creator_evidence' || template === 'opportunity_spotlight' || template === 'evidence_spotlight';

  return (
    <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-5 sm:p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <ImageIcon className="w-5 h-5 text-cyan-400" />
            <h4 className="text-base sm:text-lg font-bold text-white">Report Visual Studio (Social-Ready PNGs)</h4>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            High-contrast, 3-second scannable PNG graphics (1080×1350 social default) built directly from &quot;{effectiveReport.title}&quot;.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {report && (
            <div className="flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setSourceMode('report')}
                className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  sourceMode === 'report' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Selected Report
              </button>
              <button
                type="button"
                onClick={() => {
                  setSourceMode('benchmark');
                  setTemplate('market_overview');
                  setAspectRatio('4:5');
                }}
                className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  sourceMode === 'benchmark' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                67/67 Commercial Activity Preset
              </button>
            </div>
          )}

          {!isBenchmarkPreset && (
            <button
              type="button"
              onClick={() => setShowXPack(!showXPack)}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                showXPack
                  ? 'bg-indigo-600 text-white border-indigo-500'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>{showXPack ? 'Hide X Thread Pack' : '6-Tweet X Visual Pack'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleDownloadCurrentPng}
            disabled={rendering || !previewDataUrl}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download PNG ({aspectRatio})</span>
          </button>
        </div>
      </div>

      {/* Template & Aspect Ratio Controls */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 pt-2 border-t border-slate-800/80">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-lg">
          {TEMPLATE_OPTIONS.filter(
            (opt) => !isBenchmarkPreset || opt.id === 'market_overview' || opt.id === 'commercial_comparison'
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setTemplate(opt.id);
                setSelectedMentionId('');
              }}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                template === opt.id ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-lg shrink-0">
          {ASPECT_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setAspectRatio(opt.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-mono transition-colors whitespace-nowrap ${
                aspectRatio === opt.id ? 'bg-slate-800 text-cyan-300 font-bold' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Watermark Attribution & Target Video Controls */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {needsCreatorSelector ? (
          <div className="md:col-span-1 space-y-1">
            <label className="text-[11px] font-semibold text-slate-400">Select Featured Video / Creator</label>
            <select
              value={effectiveMention?.id || ''}
              onChange={(e) => setSelectedMentionId(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
            >
              {(effectiveReport.mentions || []).map((m) => {
                const sig = normalizeSignalType(m.type, m.hasAdsOrMonetization, m.snippet, m.brand);
                const sigLabel =
                  sig === 'unsponsored'
                    ? 'Clean Video'
                    : sig === 'donation'
                    ? 'Donation Link'
                    : m.brand;
                return (
                  <option key={m.id} value={m.id}>
                    {m.channelName} ({(m.viewCount || 0).toLocaleString()} views) — {sigLabel}
                  </option>
                );
              })}
            </select>
          </div>
        ) : (
          <div className="md:col-span-1 flex items-center gap-2 p-2.5 rounded-lg bg-slate-950/60 border border-slate-800 text-xs text-slate-300">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>80px safe margins · 28px+ text · {effectiveReport.videosCount} audited videos</span>
          </div>
        )}

        <div className="space-y-1">
          <label className="text-[11px] font-semibold text-slate-400">Author / Watermark Name</label>
          <input
            type="text"
            value={creatorCredit}
            onChange={(e) => setCreatorCredit(e.target.value)}
            placeholder="Olanrewaju Sodiq"
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs font-semibold text-white focus:outline-none focus:border-blue-500"
          />
        </div>

        <div className="flex items-end">
          <label className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={includeWatermark}
              onChange={(e) => setIncludeWatermark(e.target.checked)}
              className="rounded border-slate-700 bg-slate-900 text-blue-500"
            />
            <span>Bottom-right watermark · EVERGREEN INTEL ENGINE (#64748B)</span>
          </label>
        </div>
      </div>

      {/* Live Canvas Preview */}
      <div className="rounded-xl bg-slate-950/90 border border-slate-800 p-3 sm:p-4 flex flex-col items-center justify-center">
        {rendering && !previewDataUrl ? (
          <div className="py-20 flex flex-col items-center gap-2 text-xs text-slate-400">
            <Loader2 className="w-6 h-6 animate-spin text-blue-400" />
            <span>Rendering data-backed PNG preview...</span>
          </div>
        ) : previewDataUrl ? (
          <img
            src={previewDataUrl}
            alt={`${template} visual preview`}
            className={`w-full rounded-lg border border-slate-800 shadow-lg object-contain ${
              aspectRatio === '4:5' ? 'max-h-[560px]' : aspectRatio === '1:1' ? 'max-h-[480px]' : 'max-h-[420px]'
            }`}
          />
        ) : (
          <div className="py-12 text-xs text-slate-400">Unable to render preview for this report.</div>
        )}
      </div>

      {/* 1-Line Suggested Posting Caption */}
      <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold text-cyan-300">Suggested 1-Line Posting Caption</div>
          <p className="text-xs text-slate-200 mt-0.5 break-words">{suggestedCaption}</p>
        </div>
        <button
          type="button"
          onClick={() => {
            navigator.clipboard.writeText(suggestedCaption).then(() => {
              setCopiedCaption(true);
              onNotify('Copied 1-line posting caption!');
              setTimeout(() => setCopiedCaption(false), 1800);
            });
          }}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold shrink-0 transition-colors"
        >
          {copiedCaption ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copiedCaption ? 'Copied' : 'Copy Caption'}</span>
        </button>
      </div>

      {/* QA-Hardened 7-Section Briefing & Data QA Log */}
      <div className="rounded-xl bg-slate-950/75 border border-slate-800 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowQaPanel(!showQaPanel)}
            className="flex items-center gap-2 text-xs font-bold text-slate-100 hover:text-cyan-300 transition-colors flex-wrap"
          >
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>Intel Engine v3 · 7-Section Verified Briefing &amp; Data QA Log</span>
            {qaPackage.isHistoricalSnapshot && (
              <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-[10px] font-bold text-amber-300">
                Historical Snapshot (&gt;14d)
              </span>
            )}
            <span className="text-[11px] font-normal text-slate-400">({showQaPanel ? 'Hide' : 'Show'})</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const bundle = [
                '=== 1. EXECUTIVE SUMMARY ===',
                qaPackage.executiveSummary,
                '',
                '=== 2. SIGNAL BREAKDOWN (MUTUALLY EXCLUSIVE) ===',
                qaPackage.signalBreakdown,
                '',
                '=== 3. TOP BRANDS & SANITIZATION PRECISION ===',
                qaPackage.topBrandsAndPrecision,
                '',
                '=== 4. CLEAN VIDEO SPOTLIGHT ===',
                qaPackage.cleanVideoSpotlight,
                '',
                '=== 5. CROSS-NICHE ARBITRAGE OPPORTUNITIES ===',
                qaPackage.crossNicheOpportunities,
                '',
                '=== 6. VISUAL CARD COPY ===',
                `Badge: ${qaPackage.visualCardCopy.badge}`,
                `Label: ${qaPackage.visualCardCopy.label}`,
                `Headline: ${qaPackage.visualCardCopy.headline}`,
                `Subhead: ${qaPackage.visualCardCopy.subhead}`,
                `Precision Note: ${qaPackage.visualCardCopy.precisionNote}`,
                `Takeaway: ${qaPackage.visualCardCopy.takeaway}`,
                `Footer Disclaimer: ${qaPackage.visualCardCopy.footerDisclaimer}`,
                `Credit: ${qaPackage.visualCardCopy.credit}`,
                '',
                '=== 7. DATA QA LOG ===',
                ...qaPackage.dataQaLog.map((row) => `- ${row.rule}: ${row.change} (Why: ${row.reason})`),
              ].join('\n');
              navigator.clipboard.writeText(bundle).then(() => {
                setCopiedQaBundle(true);
                onNotify('Copied complete 7-section Intel Engine v3 QA Package!');
                setTimeout(() => setCopiedQaBundle(false), 1800);
              });
            }}
            className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px] font-semibold transition-colors"
          >
            {copiedQaBundle ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
            <span>{copiedQaBundle ? 'Copied QA Package' : 'Copy Full 7-Section QA Package'}</span>
          </button>
        </div>

        <div className="p-2.5 rounded-lg bg-amber-950/50 border border-amber-500/40 text-xs text-amber-200 font-semibold">
          {qaPackage.sanitizationAudit.precisionStatus}
        </div>

        {showQaPanel && (
          <div className="space-y-3 pt-2 border-t border-slate-800/80 text-xs">
            <div className="p-3 rounded-lg bg-slate-900/70 border border-slate-800 space-y-1">
              <div className="text-[11px] font-bold text-cyan-300 uppercase">1. Executive Summary &amp; Scope Boundary</div>
              <p className="text-slate-200 leading-relaxed">{qaPackage.executiveSummary}</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="p-3 rounded-lg bg-slate-900/70 border border-slate-800 space-y-1">
                <div className="text-[11px] font-bold text-blue-300 uppercase">2. Signal Breakdown (Zero Double-Counting)</div>
                <p className="text-slate-200 leading-relaxed">{qaPackage.signalBreakdown}</p>
              </div>
              <div className="p-3 rounded-lg bg-slate-900/70 border border-slate-800 space-y-1">
                <div className="text-[11px] font-bold text-amber-300 uppercase">3. Top Brands &amp; Precision Metric</div>
                <p className="text-slate-200 leading-relaxed">{qaPackage.topBrandsAndPrecision}</p>
              </div>
              <div className="p-3 rounded-lg bg-slate-900/70 border border-slate-800 space-y-1">
                <div className="text-[11px] font-bold text-emerald-300 uppercase">4. Clean Video Spotlight</div>
                <p className="text-slate-200 leading-relaxed">{qaPackage.cleanVideoSpotlight}</p>
              </div>
              <div className="p-3 rounded-lg bg-slate-900/70 border border-slate-800 space-y-1">
                <div className="text-[11px] font-bold text-indigo-300 uppercase">5. Cross-Niche Arbitrage Opportunities</div>
                <p className="text-slate-200 leading-relaxed">{qaPackage.crossNicheOpportunities}</p>
              </div>
            </div>

            <div className="p-3 rounded-lg bg-slate-900/70 border border-slate-800 space-y-1.5">
              <div className="text-[11px] font-bold text-blue-300 uppercase">6. Visual Card Copy</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-slate-300">
                <div><span className="text-slate-400">Badge:</span> {qaPackage.visualCardCopy.badge}</div>
                <div><span className="text-slate-400">Label:</span> {qaPackage.visualCardCopy.label}</div>
                <div className="sm:col-span-2"><span className="text-slate-400">Headline:</span> {qaPackage.visualCardCopy.headline}</div>
                <div className="sm:col-span-2"><span className="text-slate-400">Subhead:</span> {qaPackage.visualCardCopy.subhead}</div>
                <div className="sm:col-span-2"><span className="text-slate-400">Precision Note:</span> {qaPackage.visualCardCopy.precisionNote}</div>
                <div className="sm:col-span-2"><span className="text-slate-400">Takeaway:</span> {qaPackage.visualCardCopy.takeaway}</div>
                <div className="sm:col-span-2"><span className="text-slate-400">Footer Disclaimer:</span> {qaPackage.visualCardCopy.footerDisclaimer}</div>
              </div>
            </div>

            <div className="p-3 rounded-lg bg-slate-900/70 border border-slate-800 space-y-2">
              <div className="text-[11px] font-bold text-emerald-300 uppercase">7. Data QA Log</div>
              <div className="space-y-1.5">
                {qaPackage.dataQaLog.map((item) => (
                  <div key={item.rule} className="text-[11px] text-slate-300 leading-snug">
                    <span className="font-bold text-slate-100">{item.rule}:</span> {item.change}{' '}
                    <span className="text-slate-400">({item.reason})</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 6-Tweet X Visual Thread Pack */}
      {showXPack && !isBenchmarkPreset && (
        <div className="pt-4 border-t border-slate-800 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h5 className="text-sm font-bold text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-blue-400" /> 6-Tweet Evidence Thread &amp; PNG Pack
              </h5>
              <p className="text-xs text-slate-400 mt-0.5">
                Every tweet pairs a factual caption with a matching watermarked PNG visual so buyers can verify numbers directly.
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadFullXPack}
              disabled={downloadingPack}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition-colors disabled:opacity-50 shrink-0"
            >
              {downloadingPack ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              <span>{downloadingPack ? 'Generating 6 PNGs...' : 'Download All 6 PNGs'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {xThreadPack.map((slide) => (
              <div
                key={slide.tweetNumber}
                className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 flex flex-col justify-between space-y-3"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-cyan-300">
                      Tweet {slide.tweetNumber} · {slide.title}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDownloadSingleSlide(slide.template, slide.mention, slide.tweetNumber)}
                      className="text-xs font-semibold text-emerald-400 hover:text-emerald-300 flex items-center gap-1 shrink-0"
                    >
                      <Download className="w-3 h-3" />
                      <span>PNG</span>
                    </button>
                  </div>
                  <p className="text-xs text-slate-300 whitespace-pre-wrap leading-relaxed">{slide.caption}</p>
                </div>

                <div className="flex justify-end pt-2 border-t border-slate-800/70">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(slide.caption).then(() => {
                        setCopiedTweetIdx(slide.tweetNumber);
                        onNotify(`Copied Tweet #${slide.tweetNumber} caption!`);
                        setTimeout(() => setCopiedTweetIdx(null), 1800);
                      });
                    }}
                    className="flex items-center gap-1.5 px-3 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold transition-colors"
                  >
                    {copiedTweetIdx === slide.tweetNumber ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedTweetIdx === slide.tweetNumber ? 'Copied' : 'Copy Tweet Text'}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
