import React, { useState, useMemo } from 'react';
import {
  FileText,
  Download,
  Printer,
  Sparkles,
  Loader2,
  ExternalLink,
  Share2,
  Check,
  Trash2,
  ArrowUpDown,
  Filter,
  Calendar,
  PenTool,
  Copy,
  Layers,
  Info,
  HardDriveDownload,
  CloudUpload,
  CloudDownload,
  RefreshCw,
  AlertTriangle,
} from 'lucide-react';
import { Lead, Mention, SavedReport, DateWindow } from '../types';
import { apiFetchJson } from '../utils/apiFetch';
import {
  computeDualProductComparison,
  ChannelOpportunityRow,
  OpportunitySegment,
  isCommercialSignal,
} from '../utils/intelligence';
import { ReportVisualStudio } from './ReportVisualStudio';
import { formatApiTimestampUtc, isHistoricalSnapshot } from '../utils/visualGenerator';

interface ReportsViewProps {
  leads: Lead[];
  mentions: Mention[];
  savedReports: SavedReport[];
  activeReportId: string | null;
  lastQuery: string;
  onSelectReport: (id: string) => void;
  onGenerateAndSaveReport: (params: {
    title: string;
    reportType: SavedReport['reportType'];
    category: string;
    dateWindow: DateWindow;
  }) => Promise<void>;
  onCreateDualComparisonReports?: (category: string, dateWindow: DateWindow) => Promise<{
    adReportId?: string;
    untappedReportId?: string;
  } | void>;
  onExportOpportunityCsv?: (rows: ChannelOpportunityRow[], label: string) => void;
  onDeleteReport: (id: string) => void;
  /** Archive one report to Google Drive as its own file. Returns file id on success. */
  onArchiveToDrive: (id: string) => Promise<{ ok: boolean; error?: string }>;
  /** Delete the LOCAL copy only. Only permitted once driveStatus === 'archived'. */
  onDeleteLocalCopy: (id: string) => void;
  /** Recall a report from Drive by file id and merge it into the live list. */
  onRecallFromDrive: (fileId: string) => Promise<{ ok: boolean; error?: string }>;
  /** Reports moved to the archive. Retained forever; never removed. */
  archivedReports?: SavedReport[];
  onRestoreReport?: (id: string) => void;
  onExportReportCsv: (report: SavedReport) => void;
  onExportSessionCsv: () => void;
  onCopyShareReport: (report: SavedReport) => void;
  onNotify: (msg: string, type?: 'good' | 'bad' | 'info') => void;
}

type RepurposeFormat = 'article' | 'linkedin' | 'x_thread';

// Safe lightweight Markdown renderer without dangerouslySetInnerHTML
function renderSafeMarkdown(md: string) {
  const lines = md.split(/\r?\n/);
  const blocks: React.ReactNode[] = [];

  const splitRow = (row: string) =>
    row
      .trim()
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((c) => c.trim());

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    // Markdown table: a header row followed by a |---|---| separator row.
    if (
      trimmed.startsWith('|') &&
      i + 1 < lines.length &&
      /^\|?[\s:-]*-[\s|:-]*$/.test(lines[i + 1].trim())
    ) {
      const header = splitRow(trimmed);
      const bodyRows: string[][] = [];
      let j = i + 2;
      while (j < lines.length && lines[j].trim().startsWith('|')) {
        bodyRows.push(splitRow(lines[j]));
        j += 1;
      }
      blocks.push(
        <div key={`tbl-${i}`} className="overflow-x-auto my-2 rounded-lg border border-slate-800">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-950/60 text-[10px] uppercase tracking-wider text-slate-400">
                {header.map((h, hi) => (
                  <th key={hi} className="py-2 px-2.5 font-semibold whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {bodyRows.map((row, ri) => (
                <tr key={ri} className="hover:bg-slate-800/30">
                  {row.map((cell, ci) => (
                    <td key={ci} className="py-1.5 px-2.5 text-slate-300 whitespace-nowrap">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      i = j - 1;
      continue;
    }

    if (!trimmed) {
      blocks.push(<div key={i} className="h-1" />);
      continue;
    }
    if (trimmed.startsWith('### ')) {
      blocks.push(
        <h4 key={i} className="text-sm font-bold text-cyan-300 pt-2">
          {trimmed.slice(4)}
        </h4>
      );
      continue;
    }
    if (trimmed.startsWith('## ')) {
      blocks.push(
        <h3 key={i} className="text-base font-bold text-blue-300 pt-3 border-b border-slate-800/70 pb-1">
          {trimmed.slice(3)}
        </h3>
      );
      continue;
    }
    if (trimmed.startsWith('# ')) {
      blocks.push(
        <h2 key={i} className="text-lg font-black text-white pt-1">
          {trimmed.slice(2)}
        </h2>
      );
      continue;
    }
    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      blocks.push(
        <div key={i} className="flex items-start gap-2 pl-2">
          <span className="text-blue-400 font-bold mt-0.5">•</span>
          <span className="break-words">{trimmed.slice(2)}</span>
        </div>
      );
      continue;
    }
    blocks.push(
      <p key={i} className="break-words">
        {trimmed}
      </p>
    );
  }

  return <div className="space-y-2.5 text-sm text-slate-200 leading-relaxed">{blocks}</div>;
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  leads,
  mentions,
  savedReports,
  activeReportId,
  lastQuery,
  onSelectReport,
  onGenerateAndSaveReport,
  onCreateDualComparisonReports,
  onExportOpportunityCsv,
  onDeleteReport,
  onArchiveToDrive,
  onDeleteLocalCopy,
  onRecallFromDrive,
  archivedReports = [],
  onRestoreReport,
  onExportReportCsv,
  onExportSessionCsv,
  onCopyShareReport,
  onNotify,
}) => {
  const [viewTab, setViewTab] = useState<'library' | 'compare'>('library');
  const [title, setTitle] = useState('');
  const [reportType, setReportType] = useState<SavedReport['reportType']>('full_market');
  const [genCategory, setGenCategory] = useState('');
  const [genDateWindow, setGenDateWindow] = useState<DateWindow>('all');
  const [generating, setGenerating] = useState(false);
  const [creatingDual, setCreatingDual] = useState(false);
  // Google Drive backup of the archive. Kept separate from report generation so
  // a Drive failure never blocks the report UI.
  const [backingUp, setBackingUp] = useState(false);
  const [backupLink, setBackupLink] = useState<string | null>(null);

  // --- Drive archive / recall ---------------------------------------------
  // Per-report upload state, keyed by report id, so one report's spinner does
  // not block another's button.
  const [archivingId, setArchivingId] = useState<string | null>(null);
  const [archiveErrors, setArchiveErrors] = useState<Record<string, string>>({});
  // The Drive archive listing. `driveListState` is an explicit state rather
  // than a boolean so "not connected" and "empty" are distinguishable.
  const [driveFiles, setDriveFiles] = useState<
    Array<{ fileId: string; name: string; webViewLink: string; createdTime?: string; reportId?: string }>
  >([]);
  const [driveListState, setDriveListState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [driveListError, setDriveListError] = useState<string | null>(null);
  const [recallingId, setRecallingId] = useState<string | null>(null);

  const loadDriveArchive = async () => {
    setDriveListState('loading');
    setDriveListError(null);
    try {
      const { res, data } = await apiFetchJson('/api/reports/drive-archive');
      if (res.ok && data?.success) {
        setDriveFiles(Array.isArray(data.files) ? data.files : []);
        setDriveListState('ready');
      } else {
        setDriveListError(data?.error || 'Could not list the Drive archive.');
        setDriveListState('error');
      }
    } catch (err: any) {
      setDriveListError(err?.message || 'Network error while listing the Drive archive.');
      setDriveListState('error');
    }
  };

  const handleArchiveOne = async (id: string) => {
    setArchivingId(id);
    setArchiveErrors((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    const result = await onArchiveToDrive(id);
    if (!result.ok) {
      setArchiveErrors((prev) => ({ ...prev, [id]: result.error || 'Archive failed.' }));
    } else {
      // Refresh the listing so the recalled copy is immediately visible.
      void loadDriveArchive();
    }
    setArchivingId(null);
  };

  const handleRecall = async (fileId: string) => {
    setRecallingId(fileId);
    const result = await onRecallFromDrive(fileId);
    if (!result.ok) {
      onNotify(result.error || 'Could not recall that report from Drive.', 'bad');
    }
    setRecallingId(null);
  };

  const handleBackupToDrive = async () => {
    if (backingUp || archivedReports.length === 0) return;
    setBackingUp(true);
    setBackupLink(null);
    try {
      const { res, data } = await apiFetchJson('/api/reports/backup-drive', {
        method: 'POST',
        body: JSON.stringify({ reports: archivedReports }),
      });
      if (res.ok && data?.success) {
        setBackupLink(data.webViewLink || null);
        onNotify(
          `Backed up ${data.reportCount} archived report${data.reportCount === 1 ? '' : 's'} to Google Drive.`,
          'good'
        );
      } else {
        onNotify(data?.error || 'Could not back up the archive to Google Drive.', 'bad');
      }
    } catch (err: any) {
      onNotify(err?.message || 'Network error while backing up to Google Drive.', 'bad');
    } finally {
      setBackingUp(false);
    }
  };

  // Dual Report Comparison State
  const defaultAdReport = savedReports.find((r) => r.reportType === 'competitor_spend') || savedReports[0];
  const defaultUntappedReport =
    savedReports.find((r) => r.reportType === 'untapped_evergreen') ||
    savedReports.find((r) => r.id !== defaultAdReport?.id) ||
    savedReports[0];

  const [compareReport1Id, setCompareReport1Id] = useState<string>(defaultAdReport?.id || '');
  const [compareReport2Id, setCompareReport2Id] = useState<string>(defaultUntappedReport?.id || '');
  const [compareSegment, setCompareSegment] = useState<'all' | OpportunitySegment>('all');

  // Saved Reports List Filtering & Sorting
  const [listCategoryFilter, setListCategoryFilter] = useState('');
  const [listSortBy, setListSortBy] = useState<'newest' | 'views' | 'channels' | 'title'>('newest');
  const [sharedId, setSharedId] = useState<string | null>(null);

  // Unique Content & Social Outreach Generator (per selected report)
  const [contentFormat, setContentFormat] = useState<RepurposeFormat>('article');
  const [customAngle, setCustomAngle] = useState('');
  const [generatingContent, setGeneratingContent] = useState(false);
  const [generatedByKey, setGeneratedByKey] = useState<Record<string, string>>({});
  const [copiedContent, setCopiedContent] = useState(false);

  const sessionCategories = useMemo(
    () => Array.from(new Set(mentions.map((m) => m.category).filter(Boolean))) as string[],
    [mentions]
  );

  const reportCategories = useMemo(
    () => Array.from(new Set(savedReports.map((r) => r.category).filter(Boolean))),
    [savedReports]
  );

  const filteredReports = useMemo(() => {
    const list = savedReports.filter((r) => (listCategoryFilter ? r.category === listCategoryFilter : true));
    if (listSortBy === 'views') {
      return [...list].sort((a, b) => b.totalViews - a.totalViews);
    }
    if (listSortBy === 'channels') {
      return [...list].sort((a, b) => b.channelsCount - a.channelsCount);
    }
    if (listSortBy === 'title') {
      return [...list].sort((a, b) => a.title.localeCompare(b.title));
    }
    return [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [savedReports, listCategoryFilter, listSortBy]);

  const activeReport =
    savedReports.find((r) => r.id === activeReportId) || filteredReports[0] || savedReports[0] || null;

  const contentCacheKey = activeReport ? `${activeReport.id}_${contentFormat}` : '';
  const activeGeneratedContent = contentCacheKey ? generatedByKey[contentCacheKey] || '' : '';

  /**
   * Commercial figures for the gap panel.
   *
   * These MUST come from the report's canonical object when it has one. The
   * previous version re-ran `isCommercialSignal()` over `activeReport.mentions`
   * — a second classifier, over a second input, at a second time — so this panel
   * could print a different "Classified Videos" count than the body and card of
   * the very same report. That is the inconsistency class this app is supposed
   * to make impossible.
   *
   * Legacy reports saved before the canonical object existed have no canonical
   * data; for those we fall back to the stored mentions and SAY SO in the panel,
   * rather than presenting a derived number as if it were canonical.
   */
  const commercialFigures = useMemo(() => {
    const c = activeReport?.canonical;
    if (c) {
      const commercialKeys = new Set(['sponsored_video', 'ad_read', 'affiliate']);
      const classified = c.buckets
        .filter((b) => commercialKeys.has(b.key))
        .reduce((acc, b) => acc + b.videos, 0);
      const total = c.totals.videos;
      return {
        source: 'canonical' as const,
        classified,
        noSignal: total - classified,
        densityPct: total > 0 ? Math.round((classified / total) * 100) : null,
        avgViews: total > 0 ? Math.round(c.totals.views / total) : null,
      };
    }
    if (!activeReport) {
      return { source: 'mentions' as const, classified: 0, noSignal: 0, densityPct: null, avgViews: null };
    }
    const rows = activeReport.mentions;
    const classified = rows.filter((m) =>
      isCommercialSignal(m.type, m.hasAdsOrMonetization, m.snippet, m.brand)
    ).length;
    return {
      source: 'mentions' as const,
      classified,
      noSignal: rows.length - classified,
      densityPct: rows.length > 0 ? Math.round((classified / rows.length) * 100) : null,
      avgViews: rows.length > 0 ? Math.round(activeReport.totalViews / rows.length) : null,
    };
  }, [activeReport]);

  const handleCreateReport = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenerating(true);
    try {
      await onGenerateAndSaveReport({
        title: title.trim() || `${genCategory || lastQuery || 'YouTube'} — ${reportType.replace('_', ' ')}`,
        reportType,
        category: genCategory || lastQuery || 'All Categories',
        dateWindow: genDateWindow,
      });
      setTitle('');
    } finally {
      setGenerating(false);
    }
  };

  const handleGenerateRepurposedContent = async () => {
    if (!activeReport) return;
    setGeneratingContent(true);
    try {
      const { data } = await apiFetchJson('/api/reports/repurpose', {
        method: 'POST',
        body: JSON.stringify({
          reportTitle: activeReport.title,
          category: activeReport.category,
          reportType: activeReport.reportType,
          channelsCount: activeReport.channelsCount,
          videosCount: activeReport.videosCount,
          totalViews: activeReport.totalViews,
          capturedAtUtc: formatApiTimestampUtc(activeReport.createdAt),
          markdown: activeReport.markdown,
          mentions: activeReport.mentions,
          format: contentFormat,
          customAngle: customAngle.trim(),
        }),
      });
      if (data.success && data.content) {
        setGeneratedByKey((prev) => ({
          ...prev,
          [`${activeReport.id}_${contentFormat}`]: data.content,
        }));
        onNotify(`Generated unique ${contentFormat.replace('_', ' ')} from "${activeReport.title}"!`);
      } else {
        onNotify(data.error || 'Failed to generate unique content.', 'bad');
      }
    } catch (err: any) {
      onNotify(err.message || 'Network error generating content.', 'bad');
    } finally {
      setGeneratingContent(false);
    }
  };

  const handleDownloadContentMd = () => {
    if (!activeReport || !activeGeneratedContent) return;
    const blob = new Blob([activeGeneratedContent], { type: 'text/markdown;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${activeReport.title.replace(/[^a-zA-Z0-9_-]/g, '_')}_${contentFormat}.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    onNotify('Downloaded Markdown content!');
  };

  const formatViews = (v: number) => {
    if (v >= 1000000) return `${(v / 1000000).toFixed(2)}M`;
    if (v >= 1000) return `${(v / 1000).toFixed(1)}K`;
    return String(v);
  };

  const formatOptions: { id: RepurposeFormat; label: string }[] = [
    { id: 'article', label: 'Blog / SEO Article' },
    { id: 'linkedin', label: 'LinkedIn Post' },
    { id: 'x_thread', label: 'X / Twitter Thread' },
  ];

  const report1 = savedReports.find((r) => r.id === compareReport1Id) || defaultAdReport || null;
  const report2 = savedReports.find((r) => r.id === compareReport2Id) || defaultUntappedReport || null;

  const crossReportComparison = useMemo(() => {
    if (!report1 || !report2) return null;
    const combinedLeads = [...report1.leads, ...report2.leads, ...leads];
    return computeDualProductComparison(report1.mentions, report2.mentions, combinedLeads, {
      product1Label: report1.title,
      product2Label: report2.title,
    });
  }, [report1, report2, leads]);

  const filteredCompareRows = useMemo(() => {
    if (!crossReportComparison) return [];
    if (compareSegment === 'all') return crossReportComparison.opportunityMap;
    return crossReportComparison.opportunityMap.filter((r) => r.segment === compareSegment);
  }, [crossReportComparison, compareSegment]);

  const handleDualQuickSplit = async () => {
    if (!onCreateDualComparisonReports) return;
    setCreatingDual(true);
    try {
      const res = await onCreateDualComparisonReports(genCategory || lastQuery || 'All Categories', genDateWindow);
      if (res?.adReportId) setCompareReport1Id(res.adReportId);
      if (res?.untappedReportId) setCompareReport2Id(res.untappedReportId);
      setViewTab('compare');
    } finally {
      setCreatingDual(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header + Generator Bar */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <FileText className="w-5 h-5 text-emerald-400" />
              <h2 className="text-lg sm:text-xl font-bold text-white">Selectable Intelligence Reports &amp; Opportunity Comparison</h2>
            </div>
            <p className="text-xs sm:text-sm text-slate-400 mt-1">
              Build Competitor Commercial Activity and Clean Video reports, compare any two reports at the channel level, or repurpose findings with mandatory YouTube API timestamps.
            </p>
            <p className="text-[11px] text-slate-500 mt-1">
              Reports are snapshots of a captured search. The Refresh button reloads saved data but does not regenerate a report; run a new search and generate a new report to update the numbers.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setViewTab('library')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  viewTab === 'library' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Reports &amp; Studio ({savedReports.length})
              </button>
              <button
                type="button"
                onClick={() => setViewTab('compare')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap flex items-center gap-1.5 ${
                  viewTab === 'compare' ? 'bg-emerald-600/25 text-emerald-200' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Compare 2 Reports</span>
              </button>
            </div>

            {onCreateDualComparisonReports && (
              <button
                type="button"
                onClick={handleDualQuickSplit}
                disabled={creatingDual || mentions.length === 0}
                className="flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-all disabled:opacity-50"
              >
                {creatingDual ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Layers className="w-3.5 h-3.5" />}
                <span>Build &amp; Compare Dual Reports</span>
              </button>
            )}

            <button
              onClick={onExportSessionCsv}
              disabled={leads.length === 0}
              className="flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 transition-all disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Session ({leads.length})</span>
            </button>

            <button
              type="button"
              onClick={async () => {
                const d = new Date().toISOString().substring(0, 10);
                await onGenerateAndSaveReport({
                  title: `Weekly Brief - ${d}`,
                  reportType: 'full_market',
                  category: 'Weekly Brief',
                  dateWindow: '30d',
                });
              }}
              disabled={mentions.length === 0}
              className="flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition-all disabled:opacity-50"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Weekly Brief</span>
            </button>
          </div>
        </div>

        {/* Report Builder Form */}
        <form onSubmit={handleCreateReport} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-4 border-t border-slate-800/80">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Report title (optional)..."
            className="bg-slate-950/90 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
          />

          <select
            value={reportType}
            onChange={(e) => setReportType(e.target.value as any)}
            className="bg-slate-950/90 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-white focus:outline-none"
          >
            <option value="full_market">Full Market Briefing (top-N SERP slice)</option>
            <option value="untapped_evergreen">Clean Videos (Monetized &amp; Untapped Channels)</option>
            <option value="competitor_spend">Competitor Commercial Activity Audit</option>
          </select>

          <select
            value={genCategory}
            onChange={(e) => setGenCategory(e.target.value)}
            className="bg-slate-950/90 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-white focus:outline-none"
          >
            <option value="">All Categories</option>
            {sessionCategories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1.5 bg-slate-950/90 border border-slate-800 rounded-xl px-3 py-2.5">
            <Calendar className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <select
              value={genDateWindow}
              onChange={(e) => setGenDateWindow(e.target.value as DateWindow)}
              className="w-full bg-transparent text-xs text-white focus:outline-none"
            >
              <option value="all" className="bg-slate-900">All Dates</option>
              <option value="30d" className="bg-slate-900">Last 30 Days</option>
              <option value="60d" className="bg-slate-900">Last 60 Days</option>
              <option value="90d" className="bg-slate-900">Last 90 Days</option>
              <option value="older_90d" className="bg-slate-900">90+ Days Archive</option>
            </select>
          </div>

          <button
            type="submit"
            disabled={generating || mentions.length === 0}
            className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-sm transition-all disabled:opacity-50"
          >
            {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>{generating ? 'Saving...' : 'Generate & Save Report'}</span>
          </button>
        </form>
      </div>

      {/* Main Split View: Selectable Saved Reports List + Active Report Viewer */}
      {viewTab === 'library' && (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Saved Reports Selector (4 cols) */}
        <div className="lg:col-span-4 bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">Saved Reports ({filteredReports.length})</h3>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="flex items-center gap-1.5 bg-slate-950/80 border border-slate-800 rounded-xl px-2.5 py-2">
              <Filter className="w-3 h-3 text-slate-400 shrink-0" />
              <select
                value={listCategoryFilter}
                onChange={(e) => setListCategoryFilter(e.target.value)}
                className="w-full bg-transparent text-[11px] text-white focus:outline-none"
              >
                <option value="" className="bg-slate-900">All Categories</option>
                {reportCategories.map((c) => (
                  <option key={c} value={c} className="bg-slate-900">
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5 bg-slate-950/80 border border-slate-800 rounded-xl px-2.5 py-2">
              <ArrowUpDown className="w-3 h-3 text-slate-400 shrink-0" />
              <select
                value={listSortBy}
                onChange={(e) => setListSortBy(e.target.value as any)}
                className="w-full bg-transparent text-[11px] text-white focus:outline-none"
              >
                <option value="newest" className="bg-slate-900">Newest</option>
                <option value="views" className="bg-slate-900">Most Views</option>
                <option value="channels" className="bg-slate-900">Most Channels</option>
                <option value="title" className="bg-slate-900">Title A–Z</option>
              </select>
            </div>
          </div>

          {filteredReports.length === 0 ? (
            <div className="p-6 rounded-xl bg-slate-950/50 border border-slate-800 text-center text-xs text-slate-400">
              No saved reports yet. Search YouTube above and click <strong className="text-white">&quot;Generate &amp; Save Report&quot;</strong> or select videos in Video Explorer.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[600px] overflow-y-auto pr-1">
              {filteredReports.map((rep) => {
                const isSelected = activeReport?.id === rep.id;
                return (
                  <button
                    key={rep.id}
                    type="button"
                    onClick={() => onSelectReport(rep.id)}
                    className={`w-full text-left p-3.5 rounded-xl border transition-all space-y-2 ${
                      isSelected
                        ? 'bg-blue-600/15 border-blue-500/50 shadow-sm'
                        : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="font-bold text-xs sm:text-sm text-white line-clamp-2">{rep.title}</div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-500/15 text-indigo-300 border border-indigo-500/20">
                        {rep.category}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-800 text-slate-300 capitalize">
                        {rep.reportType.replace('_', ' ')}
                      </span>
                      {isHistoricalSnapshot(rep.createdAt) && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                          Historical Snapshot
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>
                        {rep.channelsCount} ch · {rep.videosCount} vid · {formatViews(rep.totalViews)} views
                      </span>
                      {rep.reportCategory && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/20">
                          {rep.reportCategory}
                        </span>
                      )}
                      <span>{rep.createdAt.substring(0, 10)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Drive archive — browse and recall reports that were archived off-device. */}
          <details
            className="mt-3 rounded-xl bg-slate-950/50 border border-slate-800"
            onToggle={(e) => {
              // Lazy-load the listing the first time the panel is opened, so the
              // page does not call Drive on every render.
              if ((e.target as HTMLDetailsElement).open && driveListState === 'idle') {
                void loadDriveArchive();
              }
            }}
          >
            <summary className="cursor-pointer select-none px-3.5 py-2.5 text-[11px] font-bold text-slate-300 hover:text-white flex items-center gap-1.5">
              <CloudDownload className="w-3 h-3" />
              Drive archive — recall a report
            </summary>
            <div className="px-3.5 pb-3 space-y-1.5 max-h-64 overflow-y-auto">
              <div className="flex items-center gap-2 pb-1.5">
                <button
                  type="button"
                  onClick={() => void loadDriveArchive()}
                  disabled={driveListState === 'loading'}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[10px] font-bold disabled:opacity-60"
                >
                  <RefreshCw className={`w-3 h-3 ${driveListState === 'loading' ? 'animate-spin' : ''}`} />
                  {driveListState === 'loading' ? 'Loading…' : 'Refresh'}
                </button>
                <span className="text-[10px] text-slate-500">
                  Files saved by the configured Google service account
                </span>
              </div>

              {driveListState === 'error' && (
                <div className="rounded-lg bg-rose-950/40 border border-rose-500/30 px-2.5 py-2 text-[10px] text-rose-200">
                  {driveListError}
                </div>
              )}

              {driveListState === 'ready' && driveFiles.length === 0 && (
                <div className="text-[10px] text-slate-500 px-1 py-2">
                  No archived reports in Drive yet. Use “Archive to Drive” on a report to create one.
                </div>
              )}

              {driveFiles.map((f) => (
                <div
                  key={f.fileId}
                  className="flex items-center justify-between gap-2 rounded-lg bg-slate-900/60 border border-slate-800 px-2.5 py-2"
                >
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-slate-200 truncate">{f.name}</div>
                    <div className="text-[10px] text-slate-500">
                      {f.createdTime ? f.createdTime.substring(0, 10) : '—'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <a
                      href={f.webViewLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-1 rounded-md text-slate-400 hover:text-sky-300"
                      title="Open in Drive"
                    >
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    <button
                      type="button"
                      onClick={() => void handleRecall(f.fileId)}
                      disabled={recallingId === f.fileId}
                      className="px-2 py-1 rounded-md bg-sky-600/20 hover:bg-sky-600/30 text-[10px] font-bold text-sky-300 border border-sky-500/30 disabled:opacity-60"
                    >
                      {recallingId === f.fileId ? 'Recalling…' : 'Recall'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </details>

          {/* Archive — reports are never destroyed, only moved here. */}
          {archivedReports.length > 0 && (
            <details className="mt-3 rounded-xl bg-slate-950/50 border border-slate-800">
              <summary className="cursor-pointer select-none px-3.5 py-2.5 text-[11px] font-bold text-slate-300 hover:text-white">
                Archived reports ({archivedReports.length}) — retained, never deleted
              </summary>
              <div className="px-3.5 pb-3 space-y-1.5 max-h-64 overflow-y-auto">
                <div className="flex items-center gap-2 pb-1.5">
                  <button
                    type="button"
                    onClick={handleBackupToDrive}
                    disabled={backingUp}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold disabled:opacity-60"
                  >
                    {backingUp ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <HardDriveDownload className="w-3 h-3" />
                    )}
                    {backingUp ? 'Backing up…' : 'Back up to Google Drive'}
                  </button>
                  {backupLink && (
                    <a
                      href={backupLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-300 hover:text-blue-200 underline"
                    >
                      <ExternalLink className="w-3 h-3" />
                      Open in Drive
                    </a>
                  )}
                </div>
                {archivedReports.map((rep) => (
                  <div
                    key={rep.id}
                    className="flex items-center justify-between gap-2 rounded-lg bg-slate-900/60 border border-slate-800 px-2.5 py-2"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-slate-200 truncate">{rep.title}</div>
                      <div className="text-[10px] text-slate-500">
                        Archived {rep.archivedAt ? rep.archivedAt.substring(0, 10) : '—'}
                      </div>
                    </div>
                    {onRestoreReport && (
                      <button
                        type="button"
                        onClick={() => onRestoreReport(rep.id)}
                        className="shrink-0 px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-[10px] font-bold text-slate-200 border border-slate-700"
                      >
                        Restore
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>

        {/* Right: Active Selected Report Viewer (8 cols) */}
        <div className="lg:col-span-8 space-y-5">
          {!activeReport ? (
            <div className="space-y-5">
              <ReportVisualStudio report={null} onNotify={onNotify} />
              <div className="bg-slate-900/40 border border-slate-800 rounded-2xl p-8 text-center">
                <FileText className="w-8 h-8 text-slate-500 mx-auto mb-2.5" />
                <h3 className="text-base font-bold text-white">Select or Generate a Live Report</h3>
                <p className="text-xs sm:text-sm text-slate-400 mt-1 max-w-md mx-auto">
                  Generate a report above or bulk-select videos/leads in Explorer to save a briefing and render visuals from your live YouTube captures.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Report Actions Toolbar */}
              <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[11px] font-bold text-emerald-400 uppercase tracking-wider">
                      Selected Report · {activeReport.category}
                    </span>
                    {isHistoricalSnapshot(activeReport.createdAt) && (
                      <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-[10px] font-bold text-amber-300">
                        Historical Snapshot (&gt;14d)
                      </span>
                    )}
                  </div>
                  <h3 className="text-lg font-bold text-white truncate mt-0.5">{activeReport.title}</h3>
                  <div className="text-xs text-slate-400 mt-0.5">
                    Snapshot captured via YouTube API on {formatApiTimestampUtc(activeReport.createdAt)}
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap shrink-0">
                  <button
                    onClick={() => {
                      onCopyShareReport(activeReport);
                      setSharedId(activeReport.id);
                      setTimeout(() => setSharedId(null), 2000);
                    }}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition-all"
                  >
                    {sharedId === activeReport.id ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
                    <span>{sharedId === activeReport.id ? 'Share Text Copied!' : 'Share Summary'}</span>
                  </button>

                  <button
                    onClick={() => onExportReportCsv(activeReport)}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition-all"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export CSV</span>
                  </button>

                  <button
                    onClick={() => window.print()}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition-all"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>PDF</span>
                  </button>

                  {/* Archive to Drive, then delete the local copy to free space.
                      The delete button is only enabled once a Drive copy is
                      confirmed by file id — that is the whole safety contract:
                      you cannot free space until the off-device copy exists. */}
                  <button
                    onClick={() => handleArchiveOne(activeReport.id)}
                    disabled={archivingId === activeReport.id}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-600/20 hover:bg-sky-600/30 text-sky-300 border border-sky-500/30 text-xs font-semibold transition-all disabled:opacity-60"
                    title="Save a copy of this report to Google Drive"
                  >
                    {archivingId === activeReport.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CloudUpload className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {archivingId === activeReport.id
                        ? 'Archiving…'
                        : activeReport.driveStatus === 'archived'
                        ? 'Re-archive to Drive'
                        : 'Archive to Drive'}
                    </span>
                  </button>

                  {activeReport.driveStatus === 'archived' && activeReport.driveLink && (
                    <a
                      href={activeReport.driveLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-sky-300 border border-slate-700 text-xs font-semibold transition-all"
                      title="Open the Drive copy"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Drive</span>
                    </a>
                  )}

                  <button
                    onClick={() => onDeleteLocalCopy(activeReport.id)}
                    disabled={activeReport.driveStatus !== 'archived' || !activeReport.driveFileId}
                    className="p-2 rounded-xl bg-slate-800 hover:bg-rose-600/20 hover:text-rose-400 text-slate-400 border border-slate-700 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                    title={
                      activeReport.driveStatus === 'archived' && activeReport.driveFileId
                        ? 'Delete the local copy to free space — the Drive copy is kept and can be recalled'
                        : 'Archive to Drive first — the local copy cannot be deleted until an off-device copy exists'
                    }
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Explicit archive state. A failed upload must never look like a
                  successful one, and the local copy is always kept on failure. */}
              {archiveErrors[activeReport.id] && (
                <div className="rounded-xl bg-rose-950/40 border border-rose-500/30 px-4 py-3 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-rose-300">Drive archive failed — local copy kept</div>
                    <div className="text-[11px] text-rose-200/80 mt-0.5 break-words">
                      {archiveErrors[activeReport.id]}
                    </div>
                  </div>
                </div>
              )}
              {activeReport.driveStatus === 'archived' && (
                <div className="rounded-xl bg-sky-950/30 border border-sky-500/25 px-4 py-2.5 text-[11px] text-sky-200/90">
                  Archived to Drive on{' '}
                  {activeReport.driveArchivedAt ? activeReport.driveArchivedAt.substring(0, 10) : '—'}. The local
                  copy can now be deleted to free space; recall it any time from the Drive archive panel.
                </div>
              )}
              {activeReport.serverError && (
                <div className="rounded-xl bg-amber-950/30 border border-amber-500/25 px-4 py-2.5 text-[11px] text-amber-200/90">
                  This report was saved from the local snapshot. Server enrichment did not complete:{' '}
                  {activeReport.serverError}
                </div>
              )}
              {typeof activeReport.mentionsTotal === 'number' &&
                typeof activeReport.mentionsInSnapshot === 'number' &&
                activeReport.mentionsTotal > activeReport.mentionsInSnapshot && (
                  <div className="rounded-xl bg-slate-900/60 border border-slate-800 px-4 py-2.5 text-[11px] text-slate-400">
                    This report keeps a {activeReport.mentionsInSnapshot.toLocaleString()}-row snapshot of{' '}
                    {activeReport.mentionsTotal.toLocaleString()} videos. The totals above are computed from the
                    full set; the table below shows the snapshot.
                  </div>
                )}

              {/* Report Visual Studio (Data-Backed Watermarked PNG Generator) */}
              <ReportVisualStudio report={activeReport} onNotify={onNotify} />

              {/* Unique Article & Social Post Generator */}
              <div className="bg-gradient-to-br from-indigo-950/50 via-slate-900/80 to-slate-900/70 backdrop-blur-md rounded-2xl border border-indigo-500/30 p-5 sm:p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <PenTool className="w-4 h-4 text-indigo-400" />
                      <h4 className="text-sm sm:text-base font-bold text-white">
                        Generate Unique Article &amp; Social Posts (From Selected Report)
                      </h4>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Synthesizes 100% original articles, LinkedIn posts and X threads grounded strictly in &quot;{activeReport.title}&quot;.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {formatOptions.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setContentFormat(opt.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                        contentFormat === opt.id
                          ? 'bg-indigo-600 text-white border-indigo-500 shadow-sm'
                          : 'bg-slate-950/70 text-slate-300 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    type="text"
                    value={customAngle}
                    onChange={(e) => setCustomAngle(e.target.value)}
                    placeholder="Optional unique angle or audience (e.g., 'Contrarian brief for SaaS CMOs', 'Case study spotlight')..."
                    className="flex-1 bg-slate-950/90 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={handleGenerateRepurposedContent}
                    disabled={generatingContent}
                    className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shadow-sm transition-all disabled:opacity-50 shrink-0"
                  >
                    {generatingContent ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                    <span>{generatingContent ? 'Writing Unique Copy...' : 'Generate Unique Content'}</span>
                  </button>
                </div>

                {activeGeneratedContent && (
                  <div className="space-y-2.5 pt-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-indigo-300 uppercase tracking-wider">
                        Editable {formatOptions.find((f) => f.id === contentFormat)?.label} Draft
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(activeGeneratedContent).then(() => {
                              setCopiedContent(true);
                              onNotify('Copied generated content to clipboard!');
                              setTimeout(() => setCopiedContent(false), 2000);
                            });
                          }}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition-all"
                        >
                          {copiedContent ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{copiedContent ? 'Copied!' : 'Copy Content'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleDownloadContentMd}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition-all"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Save .MD</span>
                        </button>
                      </div>
                    </div>
                    <textarea
                      value={activeGeneratedContent}
                      onChange={(e) =>
                        setGeneratedByKey((prev) => ({
                          ...prev,
                          [contentCacheKey]: e.target.value,
                        }))
                      }
                      rows={11}
                      className="w-full bg-slate-950/90 border border-slate-800 rounded-xl p-4 text-xs sm:text-sm text-slate-200 leading-relaxed focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                )}
              </div>

              {/* KPI Strip for Selected Report */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-4">
                  <div className="text-[11px] text-slate-400 uppercase font-medium">Channels</div>
                  <div className="text-xl font-black text-white mt-1">{activeReport.channelsCount}</div>
                </div>
                <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-4">
                  <div className="text-[11px] text-slate-400 uppercase font-medium">Videos</div>
                  <div className="text-xl font-black text-white mt-1">{activeReport.videosCount}</div>
                </div>
                <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-4">
                  <div className="text-[11px] text-slate-400 uppercase font-medium">Snapshot Views</div>
                  <div className="text-xl font-black text-white mt-1">{formatViews(activeReport.totalViews)}</div>
                </div>
                <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-4">
                  <div className="text-[11px] text-slate-400 font-medium">30d Projected Views (at lifetime avg)</div>
                  <div className="text-xl font-black text-emerald-400 font-mono tabular-nums mt-1">
                    {formatViews(activeReport.estMonthlyReach)}
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5">30 × Avg Daily Views (Lifetime)</div>
                </div>
              </div>

              {/* Commercial Opportunity Gap Analysis */}
              {activeReport.reportType === 'competitor_spend' || activeReport.reportCategory === 'Commercial Activity' && (
                <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-5 sm:p-6 mt-4">
                  <h3 className="text-sm font-bold text-emerald-400 uppercase tracking-wider mb-3">Commercial Opportunity Gap Analysis</h3>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <div className="text-[10px] text-slate-400 uppercase font-medium">Classified Videos</div>
                      <div className="text-sm font-medium text-white">{commercialFigures.classified}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400 uppercase font-medium">No-Signal Videos</div>
                      <div className="text-sm font-medium text-white">{commercialFigures.noSignal}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400 uppercase font-medium">Signal Density</div>
                      <div className="text-sm font-medium text-emerald-400">{commercialFigures.densityPct === null ? 'n/a' : `${commercialFigures.densityPct}%`}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400 uppercase font-medium">Avg Views / Video</div>
                      <div className="text-sm font-medium text-white">{commercialFigures.avgViews === null ? 'n/a' : formatViews(commercialFigures.avgViews)}</div>
                    </div>
                  </div>
                  <p className="mt-3 text-xs text-slate-500">
                    Commercial signal density represents detected public evidence, not verified advertiser expenditure. No detected commercial signal does not establish that a channel is unmonetised.
                    {commercialFigures.source === 'canonical' ? ' Figures read from the report\'s canonical object — the same numbers the body and card use.' : ' Figures derived from this report\'s stored mentions (no canonical object on this legacy report).'}
                  </p>
                </div>
              )}

              {/* Briefing Body */}
              <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-5 sm:p-6">
                {renderSafeMarkdown(activeReport.markdown)}
              </div>

              {/* Factual Reference Ledger */}
              <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 overflow-hidden">
                <div className="p-4 sm:p-5 border-b border-slate-800 font-bold text-white text-sm">
                  Factual Reference Ledger ({activeReport.mentions.length} Linked Videos)
                </div>
                <div className="divide-y divide-slate-800/60 max-h-[420px] overflow-y-auto">
                  {activeReport.mentions.map((m) => (
                    <div key={m.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs sm:text-sm">
                      <div className="min-w-0">
                        <div className="font-bold text-white truncate">
                          {m.channelName} — {m.videoTitle}
                        </div>
                        <div className="text-xs text-slate-400 mt-0.5">
                          Brand: {m.brand} · {(m.viewCount || 0).toLocaleString()} views · {m.verifiedAt}
                          {m.evidenceStatus && (
                            <span className="ml-2 px-1.5 py-0.5 rounded text-[9px] font-bold border bg-blue-500/15 text-blue-300 border-blue-500/30">
                              {m.evidenceStatus}
                            </span>
                          )}
                        </div>
                      </div>
                      <a
                        href={m.videoUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-400 hover:text-blue-300 shrink-0"
                      >
                        <span>Watch Video</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
      )}

      {/* Report-to-Report Channel Overlap Comparison Mode */}
      {viewTab === 'compare' && (
        <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 overflow-hidden">
          <div className="p-5 sm:p-6 border-b border-slate-800 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                  <Layers className="w-4 h-4 text-emerald-400" /> Cross-Report Creator Opportunity Comparison
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  Select any two saved reports (for example, Report 1: Commercial Activity vs. Report 2: Clean Videos) to compare metrics and surface overlapping creators at the channel level.
                </p>
              </div>

              {crossReportComparison && filteredCompareRows.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {onExportOpportunityCsv && (
                    <button
                      type="button"
                      onClick={() => onExportOpportunityCsv(filteredCompareRows, `report_comparison_${compareSegment}`)}
                      className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Export Comparison CSV ({filteredCompareRows.length})</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {savedReports.length < 2 ? (
              <div className="p-6 rounded-xl bg-slate-950/60 border border-slate-800 text-center space-y-3">
                <p className="text-xs sm:text-sm text-slate-300">
                  Save at least 2 reports (e.g., <strong>Competitor Commercial Activity Audit</strong> and <strong>Clean Videos (Monetized &amp; Untapped Channels)</strong>), or click <strong>Build &amp; Compare Dual Reports</strong> above to generate both automatically from your current session.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-blue-300">Report 1 · Competitor Commercial Activity</label>
                  <select
                    value={report1?.id || ''}
                    onChange={(e) => setCompareReport1Id(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-white focus:outline-none focus:border-blue-500"
                  >
                    {savedReports.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.title} ({r.channelsCount} ch · {r.videosCount} vid · {formatViews(r.totalViews)})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-emerald-300">Report 2 · Clean Videos (Monetized &amp; Untapped)</label>
                  <select
                    value={report2?.id || ''}
                    onChange={(e) => setCompareReport2Id(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500"
                  >
                    {savedReports.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.title} ({r.channelsCount} ch · {r.videosCount} vid · {formatViews(r.totalViews)})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>

          {savedReports.length >= 2 && crossReportComparison && (
            <>
              <div className="overflow-x-auto border-b border-slate-800">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 bg-slate-950/50 text-xs font-semibold text-slate-400">
                      <th className="py-3 px-5">Metric</th>
                      <th className="py-3 px-5 text-right text-blue-300">Report 1</th>
                      <th className="py-3 px-5 text-right text-emerald-300">Report 2</th>
                      <th className="py-3 px-5">Comparative Insight</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 text-xs sm:text-sm">
                    <tr>
                      <td className="py-3 px-5 font-medium text-slate-300">Channels</td>
                      <td className="py-3 px-5 text-right font-mono tabular-nums font-bold text-white">
                        {crossReportComparison.product1.channelsCount.toLocaleString()}
                      </td>
                      <td className="py-3 px-5 text-right font-mono tabular-nums font-bold text-emerald-300">
                        {crossReportComparison.product2.channelsCount.toLocaleString()}
                      </td>
                      <td className="py-3 px-5 text-slate-400">
                        {crossReportComparison.channelMultiplier > 0
                          ? `Report 2 covers ${crossReportComparison.channelMultiplier}x channels vs Report 1`
                          : '—'}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-3 px-5 font-medium text-slate-300">Videos</td>
                      <td className="py-3 px-5 text-right font-mono tabular-nums font-bold text-white">
                        {crossReportComparison.product1.videosCount.toLocaleString()}
                      </td>
                      <td className="py-3 px-5 text-right font-mono tabular-nums font-bold text-emerald-300">
                        {crossReportComparison.product2.videosCount.toLocaleString()}
                      </td>
                      <td className="py-3 px-5 text-slate-400">
                        {crossReportComparison.videoMultiplier > 0
                          ? `Report 2 tracks ${crossReportComparison.videoMultiplier}x video count`
                          : '—'}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-3 px-5 font-medium text-slate-300">Captured Views</td>
                      <td className="py-3 px-5 text-right font-mono tabular-nums font-bold text-white">
                        {formatViews(crossReportComparison.product1.totalViews)}
                      </td>
                      <td className="py-3 px-5 text-right font-mono tabular-nums font-bold text-emerald-300">
                        {formatViews(crossReportComparison.product2.totalViews)}
                      </td>
                      <td className="py-3 px-5 text-slate-400">Combined audience footprint</td>
                    </tr>
                    <tr>
                      <td className="py-3 px-5 font-medium text-slate-300">Views / Video</td>
                      <td className="py-3 px-5 text-right font-mono tabular-nums font-bold text-blue-300">
                        {formatViews(crossReportComparison.product1.avgViewsPerVideo)}
                      </td>
                      <td className="py-3 px-5 text-right font-mono tabular-nums font-bold text-emerald-300">
                        {formatViews(crossReportComparison.product2.avgViewsPerVideo)}
                      </td>
                      <td className="py-3 px-5 text-slate-400">
                        {crossReportComparison.reachPerVideoRatio > 1
                          ? `Report 1 averages ${crossReportComparison.reachPerVideoRatio}x views/video`
                          : 'Broad long-tail video reach'}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="p-4 sm:px-6 bg-slate-950/35 border-b border-slate-800 flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCompareSegment('all')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                    compareSegment === 'all' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  All ({crossReportComparison.opportunityMap.length})
                </button>
                <button
                  type="button"
                  onClick={() => setCompareSegment('overlapping_hybrid')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                    compareSegment === 'overlapping_hybrid'
                      ? 'bg-indigo-600/25 text-indigo-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Overlapping Creators ({crossReportComparison.overlappingCount})
                </button>
                <button
                  type="button"
                  onClick={() => setCompareSegment('no_detected_ads')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                    compareSegment === 'no_detected_ads'
                      ? 'bg-emerald-600/25 text-emerald-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Report 2 Only · No Detected Ads ({crossReportComparison.pureUntappedCount})
                </button>
                <button
                  type="button"
                  onClick={() => setCompareSegment('established_commercial')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                    compareSegment === 'established_commercial'
                      ? 'bg-blue-600/25 text-blue-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Report 1 Only · Established ({crossReportComparison.establishedOnlyCount})
                </button>
              </div>

              <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 bg-slate-950 z-10 border-b border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    <tr>
                      <th className="py-3 px-5">Channel</th>
                      <th className="py-3 px-4">Classification</th>
                      <th className="py-3 px-4 text-right">Report 1</th>
                      <th className="py-3 px-4 text-right">Report 2</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 text-xs sm:text-sm">
                    {filteredCompareRows.slice(0, 75).map((row) => (
                      <tr key={row.channelKey} className="hover:bg-slate-800/25 transition-colors">
                        <td className="py-3 px-5">
                          <div className="font-semibold text-white">{row.channelName}</div>
                          <div className="text-xs text-slate-400">
                            {row.handle} · {row.email || 'Comment ready'}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`text-xs font-semibold ${
                              row.segment === 'overlapping_hybrid'
                                ? 'text-indigo-300'
                                : row.segment === 'no_detected_ads'
                                ? 'text-emerald-300'
                                : 'text-blue-300'
                            }`}
                          >
                            {row.segment === 'overlapping_hybrid'
                              ? 'Overlapping · Established + Untapped Slot'
                              : row.segment === 'no_detected_ads'
                              ? 'Emerging · No Detected Placements'
                              : 'Established Commercial Reach'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-200">
                          {row.adSpendVideos} vid · {formatViews(row.adSpendViews)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-300">
                          {row.untappedVideos} vid · {formatViews(row.untappedViews)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="px-5 py-3 bg-slate-950/60 border-t border-slate-800 flex items-center gap-2 text-xs text-slate-400">
                <Info className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <span>
                  Neither report alone establishes that all identified creators are commercially available or willing to accept sponsorships.
                </span>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
