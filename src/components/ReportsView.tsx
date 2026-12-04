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
} from 'lucide-react';
import { Lead, Mention, SavedReport, DateWindow } from '../types';
import { apiFetchJson } from '../utils/apiFetch';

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
  onDeleteReport: (id: string) => void;
  onExportReportCsv: (report: SavedReport) => void;
  onExportSessionCsv: () => void;
  onCopyShareReport: (report: SavedReport) => void;
  onNotify: (msg: string, type?: 'good' | 'bad' | 'info') => void;
}

type RepurposeFormat = 'article' | 'linkedin' | 'x_thread' | 'social_outreach';

// Safe lightweight Markdown renderer without dangerouslySetInnerHTML
function renderSafeMarkdown(md: string) {
  const lines = md.split(/\r?\n/);
  return (
    <div className="space-y-2.5 text-sm text-slate-200 leading-relaxed">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} className="h-1" />;
        if (trimmed.startsWith('### ')) {
          return (
            <h4 key={i} className="text-sm font-bold text-cyan-300 pt-2">
              {trimmed.slice(4)}
            </h4>
          );
        }
        if (trimmed.startsWith('## ')) {
          return (
            <h3 key={i} className="text-base font-bold text-blue-300 pt-3 border-b border-slate-800/70 pb-1">
              {trimmed.slice(3)}
            </h3>
          );
        }
        if (trimmed.startsWith('# ')) {
          return (
            <h2 key={i} className="text-lg font-black text-white pt-1">
              {trimmed.slice(2)}
            </h2>
          );
        }
        if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
          return (
            <div key={i} className="flex items-start gap-2 pl-2">
              <span className="text-blue-400 font-bold mt-0.5">•</span>
              <span className="break-words">{trimmed.slice(2)}</span>
            </div>
          );
        }
        return (
          <p key={i} className="break-words">
            {trimmed}
          </p>
        );
      })}
    </div>
  );
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  leads,
  mentions,
  savedReports,
  activeReportId,
  lastQuery,
  onSelectReport,
  onGenerateAndSaveReport,
  onDeleteReport,
  onExportReportCsv,
  onExportSessionCsv,
  onCopyShareReport,
  onNotify,
}) => {
  const [title, setTitle] = useState('');
  const [reportType, setReportType] = useState<SavedReport['reportType']>('full_market');
  const [genCategory, setGenCategory] = useState('');
  const [genDateWindow, setGenDateWindow] = useState<DateWindow>('all');
  const [generating, setGenerating] = useState(false);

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
    { id: 'social_outreach', label: 'Social DM / Outreach' },
  ];

  return (
    <div className="space-y-6">
      {/* Header + Generator Bar */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <FileText className="w-5 h-5 text-emerald-400" />
              <h2 className="text-lg sm:text-xl font-bold text-white">Selectable Intelligence Reports &amp; Content Studio</h2>
            </div>
            <p className="text-xs sm:text-sm text-slate-400 mt-1">
              Build live reports from any category or selection, then turn any selected report into unique articles and social outreach.
            </p>
          </div>

          <button
            onClick={onExportSessionCsv}
            disabled={leads.length === 0}
            className="flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 transition-all disabled:opacity-50 shrink-0"
          >
            <Download className="w-4 h-4" />
            <span>Export Full Session CSV ({leads.length})</span>
          </button>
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
            <option value="full_market">Full Market Briefing</option>
            <option value="untapped_evergreen">Untapped Evergreen (No Ads)</option>
            <option value="competitor_spend">Competitor Ad Spend Audit</option>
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
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>
                        {rep.channelsCount} ch · {rep.videosCount} vid · {formatViews(rep.totalViews)} views
                      </span>
                      <span>{rep.createdAt.substring(0, 10)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Active Selected Report Viewer (8 cols) */}
        <div className="lg:col-span-8 space-y-5">
          {!activeReport ? (
            <div className="bg-slate-900/40 border border-slate-800 rounded-2xl p-12 text-center">
              <FileText className="w-10 h-10 text-slate-500 mx-auto mb-3" />
              <h3 className="text-lg font-bold text-white">Select or Generate a Report</h3>
              <p className="text-sm text-slate-400 mt-1 max-w-md mx-auto">
                Generate a report above or bulk-select videos/leads in Explorer to save a briefing and repurpose it into unique articles and social outreach.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Report Actions Toolbar */}
              <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-[11px] font-bold text-emerald-400 uppercase tracking-wider">
                    Selected Report · {activeReport.category}
                  </div>
                  <h3 className="text-lg font-bold text-white truncate mt-0.5">{activeReport.title}</h3>
                  <div className="text-xs text-slate-400 mt-0.5">Created {activeReport.createdAt}</div>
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

                  <button
                    onClick={() => onDeleteReport(activeReport.id)}
                    className="p-2 rounded-xl bg-slate-800 hover:bg-rose-600/20 hover:text-rose-400 text-slate-400 border border-slate-700 transition-all"
                    title="Delete saved report"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Unique Article & Social Media Outreach Generator */}
              <div className="bg-gradient-to-br from-indigo-950/50 via-slate-900/80 to-slate-900/70 backdrop-blur-md rounded-2xl border border-indigo-500/30 p-5 sm:p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <PenTool className="w-4 h-4 text-indigo-400" />
                      <h4 className="text-sm sm:text-base font-bold text-white">
                        Generate Unique Article &amp; Social Outreach (From Selected Report)
                      </h4>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Synthesizes 100% original articles, LinkedIn posts, X threads, and outreach messages grounded strictly in &quot;{activeReport.title}&quot;.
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
                  <div className="text-[11px] text-slate-400 uppercase font-medium">Total Views</div>
                  <div className="text-xl font-black text-white mt-1">{formatViews(activeReport.totalViews)}</div>
                </div>
                <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-4">
                  <div className="text-[11px] text-slate-400 uppercase font-medium">Est. Monthly Reach</div>
                  <div className="text-xl font-black text-emerald-400 mt-1">
                    {formatViews(activeReport.estMonthlyReach)}
                  </div>
                </div>
              </div>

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
    </div>
  );
};
