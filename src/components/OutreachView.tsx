import React, { useState, useEffect, useMemo } from 'react';
import { Lead, Mention, DateWindow } from '../types';
import { matchesDateWindow } from './MarketView';
import { apiFetchJson } from '../utils/apiFetch';
import { normalizeSignalType, isCommercialSignal, isBrandOwnedAiChannel, TEXT_ONLY_CLEAN_DISCLAIMER } from '../utils/intelligence';
import {
  Send,
  Copy,
  Trash2,
  Mail,
  MessageSquarePlus,
  ExternalLink,
  Check,
  CheckCircle,
  Sparkles,
  Loader2,
  Building2,
  Users,
  Gem,
  TrendingUp,
  Download,
  Calendar,
} from 'lucide-react';

export interface OutreachItem extends Lead {
  suggestedRate: string;
  confidence: string;
}

interface OutreachViewProps {
  queue: OutreachItem[];
  leads: Lead[];
  mentions: Mention[];
  initialMode?: 'creators' | 'brands';
  initialTargetBrand?: string;
  onRemove: (index: number) => void;
  onCopyPitch: (item: OutreachItem) => void;
  onCopyCommentDraft: (draft: string, channelName: string) => void;
  onUpdateQueueComment: (index: number, draft: string) => void;
  onMarkCommented: (index: number) => void;
  onExportBrandPackageCsv: (brandName: string, targetVideos: Mention[]) => void;
  onNotify: (msg: string, type?: 'good' | 'bad' | 'info') => void;
}

export const OutreachView: React.FC<OutreachViewProps> = ({
  queue,
  mentions,
  initialMode = 'creators',
  initialTargetBrand = '',
  onRemove,
  onCopyPitch,
  onCopyCommentDraft,
  onUpdateQueueComment,
  onMarkCommented,
  onExportBrandPackageCsv,
  onNotify,
}) => {
  const [mode, setMode] = useState<'creators' | 'brands'>(initialMode);
  const [copiedCommentIdx, setCopiedCommentIdx] = useState<number | null>(null);
  const [refiningIdx, setRefiningIdx] = useState<number | null>(null);
  const [copiedAllComments, setCopiedAllComments] = useState(false);

  // Brand Pitch Builder state
  const [targetBrand, setTargetBrand] = useState(initialTargetBrand);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [dateWindow, setDateWindow] = useState<DateWindow>('all');
  const [inventoryScope, setInventoryScope] = useState<'untapped' | 'all'>('untapped');
  const [generatedPitch, setGeneratedPitch] = useState('');
  const [generatingPitch, setGeneratingPitch] = useState(false);
  const [copiedPitch, setCopiedPitch] = useState(false);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (initialTargetBrand) setTargetBrand(initialTargetBrand);
  }, [initialTargetBrand]);

  const categories = useMemo(
    () => Array.from(new Set(mentions.map((m) => m.category).filter(Boolean))) as string[],
    [mentions]
  );

  // Compute competitor brand stats and untapped inventory for Brand Pitch Builder
  const brandAnalytics = useMemo(() => {
    const scopedByDateCat = mentions.filter((m) => {
      const matchDate = matchesDateWindow(m.daysSincePublished, dateWindow);
      const matchCat = categoryFilter ? m.category === categoryFilter : true;
      return matchDate && matchCat;
    });

    const untappedVideos = scopedByDateCat.filter(
      (m) =>
        normalizeSignalType(m.type, m.hasAdsOrMonetization, m.snippet, m.brand) === 'unsponsored' &&
        !isBrandOwnedAiChannel(m.channelName)
    );
    const sponsoredVideos = scopedByDateCat.filter((m) =>
      isCommercialSignal(m.type, m.hasAdsOrMonetization, m.snippet, m.brand)
    );

    const targetList = inventoryScope === 'untapped' ? untappedVideos : scopedByDateCat;
    const totalTargetViews = targetList.reduce((sum, m) => sum + (m.viewCount || 0), 0);
    const estMonthlyViews = targetList.reduce((sum, m) => sum + (m.dailyViews || 0) * 30, 0);
    const uniqueTargetChannels = new Set(targetList.map((m) => m.channelId || m.channelName)).size;

    const competitorMap = new Map<string, { brand: string; views: number; mentions: number }>();
    for (const m of sponsoredVideos) {
      const b =
        m.brand && !m.brand.includes('Needs YOUTUBE_API_KEY') && !m.brand.startsWith('None')
          ? m.brand
          : 'Unattributed Commercial Signal';
      const cur = competitorMap.get(b) || { brand: b, views: 0, mentions: 0 };
      cur.views += m.viewCount || 0;
      cur.mentions += 1;
      competitorMap.set(b, cur);
    }

    const topCompetitors = Array.from(competitorMap.values())
      .sort((a, b) => b.views - a.views)
      .slice(0, 6);

    const totalCompetitorViews = sponsoredVideos.reduce((sum, m) => sum + (m.viewCount || 0), 0);

    return {
      targetList,
      untappedCount: untappedVideos.length,
      sponsoredCount: sponsoredVideos.length,
      totalTargetViews,
      estMonthlyViews,
      uniqueTargetChannels,
      topCompetitors,
      totalCompetitorViews,
    };
  }, [mentions, dateWindow, categoryFilter, inventoryScope]);

  const handleRefine = async (item: OutreachItem, idx: number) => {
    setRefiningIdx(idx);
    try {
      const { data } = await apiFetchJson('/api/ai/comment-draft', {
        method: 'POST',
        body: JSON.stringify({
          channelName: item.channelName,
          videoTitle: item.topVideoTitle || item.niche,
          detectedBrand: item.activeSponsors[0] || '',
          hasAds: Boolean(item.hasAdsOrMonetization),
          offerContext: item.hasAdsOrMonetization
            ? 'adding channel to active sponsor roster'
            : 'informing creator of adding channel to vetted roster eligible for paid brand sponsorship earnings',
        }),
      });
      if (data.success && data.draft) {
        onUpdateQueueComment(idx, data.draft);
      }
    } catch {
      // ignore
    } finally {
      setRefiningIdx(null);
    }
  };

  const handleBulkCopyAllComments = () => {
    if (queue.length === 0) return;
    const text = queue
      .map((item) => {
        const draft =
          item.commentDraft ||
          `Hey ${item.channelName} — really enjoyed "${item.topVideoTitle || 'your latest video'}". We'd love to add your channel to our vetted roster eligible for paid brand sponsorship earnings—where is the best place to reach out?`;
        return `Channel: ${item.channelName}\nVideo: ${item.topVideoUrl || ''}\nComment Draft:\n${draft}`;
      })
      .join('\n\n---\n\n');

    navigator.clipboard.writeText(text).then(() => {
      setCopiedAllComments(true);
      onNotify(`Copied ${queue.length} creator comment drafts & video links!`);
      setTimeout(() => setCopiedAllComments(false), 2000);
    });
  };

  const handleGenerateBrandPitch = async () => {
    if (brandAnalytics.targetList.length === 0) {
      onNotify('Run a YouTube search first to aggregate views for your brand pitch.', 'info');
      return;
    }

    setGeneratingPitch(true);
    const competitorSummary =
      brandAnalytics.topCompetitors.length > 0
        ? `${brandAnalytics.topCompetitors.length} brands captured ${brandAnalytics.totalCompetitorViews.toLocaleString()} sponsored views (${brandAnalytics.topCompetitors
            .map((c) => `${c.brand}: ${c.mentions} mentions / ${c.views.toLocaleString()} views`)
            .join('; ')}).`
        : `${brandAnalytics.sponsoredCount} sponsored videos totaled ${brandAnalytics.totalCompetitorViews.toLocaleString()} views in this window.`;

    try {
      const { data } = await apiFetchJson('/api/ai/brand-pitch', {
        method: 'POST',
        body: JSON.stringify({
          targetBrand: targetBrand.trim() || 'Growth Marketing Partner',
          category: categoryFilter || 'Discovered Niche',
          untappedCount: brandAnalytics.targetList.length,
          untappedTotalViews: brandAnalytics.totalTargetViews,
          untappedMonthlyViews: brandAnalytics.estMonthlyViews,
          competitorBrandsSummary: competitorSummary,
          sampleCreators: [...brandAnalytics.targetList]
            .sort((a, b) => (b.viewCount || 0) - (a.viewCount || 0))
            .slice(0, 8),
        }),
      });
      if (data.success && data.pitch) {
        setGeneratedPitch(data.pitch);
        onNotify('Generated data-backed B2B Brand Pitch!', 'good');
      } else {
        onNotify(data.error || 'Could not generate brand pitch.', 'bad');
      }
    } catch {
      onNotify('Network error generating brand pitch.', 'bad');
    } finally {
      setGeneratingPitch(false);
    }
  };

  const formatViews = (v: number) => {
    if (v >= 1000000) return `${(v / 1000000).toFixed(2)}M`;
    if (v >= 1000) return `${(v / 1000).toFixed(1)}K`;
    return String(v);
  };

  return (
    <div className="space-y-6">
      {/* Header & Mode Switcher */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Send className="w-5 h-5 text-blue-400" />
            <h2 className="text-lg sm:text-xl font-bold text-white">Dual-Sided Outreach Hub (Creators &amp; Brands)</h2>
          </div>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Invite clean-video creators into your sponsor roster via comment/email, OR pitch aggregated clean-video views &amp; competitor commercial activity to brands.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setMode('creators')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold border transition-all ${
              mode === 'creators'
                ? 'bg-blue-600 text-white border-blue-500 shadow-sm'
                : 'bg-slate-950/70 text-slate-300 border-slate-800 hover:border-slate-700'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Creator Queue ({queue.length})</span>
          </button>

          <button
            onClick={() => setMode('brands')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold border transition-all ${
              mode === 'brands'
                ? 'bg-emerald-600 text-white border-emerald-500 shadow-sm'
                : 'bg-slate-950/70 text-slate-300 border-slate-800 hover:border-slate-700'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            <span>Brand Pitch Builder (B2B)</span>
          </button>
        </div>
      </div>

      {mode === 'creators' ? (
        <div className="space-y-5">
          {queue.length > 0 && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-900/50 border border-slate-800 rounded-xl p-4">
              <div className="text-xs text-slate-300">
                <strong className="text-white">{queue.length}</strong> creators queued · No-ads creators automatically inform them of sponsor-roster eligibility.
              </div>
              <button
                onClick={handleBulkCopyAllComments}
                className="flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-sm transition-all shrink-0"
              >
                {copiedAllComments ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedAllComments ? 'All Drafts Copied!' : 'Bulk Copy All Comment Drafts'}</span>
              </button>
            </div>
          )}

          {queue.length === 0 ? (
            <div className="bg-slate-900/40 border border-slate-800 rounded-2xl p-12 text-center">
              <div className="w-12 h-12 rounded-full bg-slate-800 flex items-center justify-center mx-auto mb-4 text-slate-400">
                <Send className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-white">Creator outreach queue is empty</h3>
              <p className="text-sm text-slate-400 mt-1">
                Select channels in Leads &amp; Creators or high-traffic No-Ads videos in Video Explorer and click &quot;Move to Outreach&quot;.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              {queue.map((item, idx) => {
                const isUntapped = !item.hasAdsOrMonetization;
                const defaultDraft = isUntapped
                  ? `Hey ${item.channelName} — really enjoyed "${
                      item.topVideoTitle || 'your video'
                    }"! Your organic traffic here is impressive, and we noticed it doesn't have an active brand sponsor yet. We'd love to add your channel to our vetted roster of creators eligible for paid brand sponsorships—where is the best place to send details?\n\n— You can reply STOP to unsubscribe at any time.`
                  : `Hey ${item.channelName} — really enjoyed "${
                      item.topVideoTitle || 'your latest video'
                    }". We're onboarding select creators in ${item.niche} to our active sponsor roster for upcoming paid campaigns—where is the best place to send over a quick brief?\n\n— You can reply STOP to unsubscribe at any time.`;
                const commentText = item.commentDraft || defaultDraft;

                return (
                  <div
                    key={`${item.id}_${idx}`}
                    className={`bg-slate-900/60 backdrop-blur-md rounded-2xl border p-5 sm:p-6 space-y-4 shadow-sm ${
                      isUntapped ? 'border-emerald-500/30' : 'border-slate-800'
                    }`}
                  >
                    <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                      <div className="space-y-2 flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-white text-base">{item.channelName}</span>
                          <span className="text-xs text-slate-400">({item.handle})</span>
                          {isUntapped && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                              <Gem className="w-3 h-3" /> No Ads · Sponsor Roster Invite
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2.5 text-xs text-slate-300 flex-wrap">
                          {item.email ? (
                            <span className="inline-flex items-center gap-1 text-emerald-400 bg-emerald-500/10 px-2.5 py-0.5 rounded-full border border-emerald-500/20">
                              <Mail className="w-3 h-3" /> {item.email}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-amber-300 bg-amber-500/10 px-2.5 py-0.5 rounded-full border border-amber-500/20">
                              No Public Email — Comment Outreach Ready
                            </span>
                          )}
                          {item.phone && (
                            <a
                              href={`https://wa.me/${item.phone.replace(/[^0-9]/g, '')}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-green-400 bg-green-500/10 px-2.5 py-0.5 rounded-full border border-green-500/20 text-xs"
                            >
                              WhatsApp
                            </a>
                          )}
                          <span className="px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300">
                            Benchmark Tier: <strong className="text-white">{item.suggestedRate}</strong>
                          </span>
                          {item.dailyViews > 0 && (
                            <span className="px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300">
                              Avg Daily Views (Lifetime): <strong className="text-emerald-400">{item.dailyViews.toLocaleString()}</strong>
                            </span>
                          )}
                        </div>

                        {item.topVideoUrl && (
                          <a
                            href={item.topVideoUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-xs text-blue-400 hover:text-blue-300 break-all"
                          >
                            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                            <span>Linked Video: {item.topVideoTitle || item.topVideoUrl}</span>
                          </a>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {item.email && (
                          <button
                            onClick={() => onCopyPitch(item)}
                            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition-all"
                          >
                            <Mail className="w-3.5 h-3.5" />
                            <span>Copy Email Pitch</span>
                          </button>
                        )}
                        <button
                          onClick={() => onRemove(idx)}
                          className="p-2 rounded-xl bg-slate-800 hover:bg-rose-600/20 hover:text-rose-400 text-slate-400 border border-slate-700 transition-all"
                          title="Remove from Queue"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Cold Outreach Comment Section Draft */}
                    <div className="pt-4 border-t border-slate-800/80 space-y-2.5">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-bold text-cyan-300 uppercase tracking-wider">
                          <MessageSquarePlus className="w-4 h-4 shrink-0" />
                          <span>
                            {isUntapped
                              ? 'Cold Outreach Comment Draft (Sponsor Roster Eligibility Invite)'
                              : 'Cold Outreach Comment Section Draft'}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            onClick={() => handleRefine(item, idx)}
                            disabled={refiningIdx === idx}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 text-xs font-semibold transition-all disabled:opacity-50"
                          >
                            {refiningIdx === idx ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Sparkles className="w-3.5 h-3.5" />
                            )}
                            <span>Refine with Gemini</span>
                          </button>

                          <button
                            onClick={() => {
                              onCopyCommentDraft(commentText, item.channelName);
                              setCopiedCommentIdx(idx);
                              setTimeout(() => setCopiedCommentIdx(null), 2000);
                            }}
                            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-sm transition-all"
                          >
                            {copiedCommentIdx === idx ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                            <span>{copiedCommentIdx === idx ? 'Copied!' : 'Copy Comment Draft'}</span>
                          </button>

                          <button
                            onClick={() => onMarkCommented(idx)}
                            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 text-xs font-semibold transition-all"
                            title="Mark this lead as commented and move it out of the queue"
                          >
                            <CheckCircle className="w-3.5 h-3.5" />
                            <span>Mark as Commented</span>
                          </button>

                          {item.topVideoUrl && (
                            <a
                              href={item.topVideoUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600/20 hover:bg-red-600/30 text-red-300 border border-red-500/30 text-xs font-semibold transition-all"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>Open Linked Video</span>
                            </a>
                          )}
                        </div>
                      </div>

                      <textarea
                        value={commentText}
                        onChange={(e) => onUpdateQueueComment(idx, e.target.value)}
                        rows={2}
                        className="w-full bg-slate-950/90 border border-slate-800 rounded-xl p-3 text-xs sm:text-sm text-slate-200 focus:outline-none focus:border-cyan-500 transition-all"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* BRAND PITCH BUILDER (B2B) */
        <div className="space-y-6">
          {/* Brand Target & Slice Filters */}
          <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-5 sm:p-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="text-[11px] font-semibold text-slate-400 uppercase block mb-1.5">Target Brand Name</label>
                <input
                  type="text"
                  value={targetBrand}
                  onChange={(e) => setTargetBrand(e.target.value)}
                  placeholder="e.g. Notion, NordVPN, Linear, HubSpot..."
                  className="w-full bg-slate-950/90 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-slate-400 uppercase block mb-1.5">Category / Search Niche</label>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="w-full bg-slate-950/90 border border-slate-800 rounded-xl px-3 py-2.5 text-xs sm:text-sm text-white focus:outline-none focus:border-emerald-500"
                >
                  <option value="">All Categories ({mentions.length} videos)</option>
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[11px] font-semibold text-slate-400 uppercase flex items-center gap-1 mb-1.5">
                  <Calendar className="w-3 h-3 text-cyan-400" /> Historical Date Range
                </label>
                <select
                  value={dateWindow}
                  onChange={(e) => setDateWindow(e.target.value as DateWindow)}
                  className="w-full bg-slate-950/90 border border-slate-800 rounded-xl px-3 py-2.5 text-xs sm:text-sm text-white focus:outline-none focus:border-emerald-500"
                >
                  <option value="all">All Dates</option>
                  <option value="30d">Last 30 Days</option>
                  <option value="60d">Last 60 Days</option>
                  <option value="90d">Last 90 Days</option>
                  <option value="older_90d">90+ Days (Evergreen Archive)</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] font-semibold text-slate-400 uppercase block mb-1.5">Inventory Package</label>
                <select
                  value={inventoryScope}
                  onChange={(e) => setInventoryScope(e.target.value as any)}
                  className="w-full bg-slate-950/90 border border-slate-800 rounded-xl px-3 py-2.5 text-xs sm:text-sm text-white focus:outline-none focus:border-emerald-500"
                >
                  <option value="untapped">Clean Videos (Text-Only Scan)</option>
                  <option value="all">All Matching Creators</option>
                </select>
              </div>
            </div>

            {/* Quick pick competitor brands as pitch targets */}
            {brandAnalytics.topCompetitors.length > 0 && (
              <div className="flex items-center gap-2 flex-wrap pt-1">
                <span className="text-[11px] font-semibold text-slate-400 uppercase">Active Brands Detected:</span>
                {brandAnalytics.topCompetitors.map((comp) => (
                  <button
                    key={comp.brand}
                    type="button"
                    onClick={() => setTargetBrand(comp.brand)}
                    className="px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-xs text-slate-300 transition-all"
                  >
                    {comp.brand} ({formatViews(comp.views)})
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Aggregated Clean Video Snapshot Views + Commercial Benchmark Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-gradient-to-br from-emerald-950/60 to-slate-900/80 border border-emerald-500/30 rounded-xl p-5">
              <div className="text-xs font-bold text-emerald-300 uppercase flex items-center gap-1.5">
                <Gem className="w-3.5 h-3.5" /> Clean Video Snapshot Views
              </div>
              <div className="text-2xl sm:text-3xl font-black text-white mt-1.5">
                {formatViews(brandAnalytics.totalTargetViews)} views
              </div>
              <div className="text-xs text-emerald-400 mt-1">
                {brandAnalytics.targetList.length} videos · {brandAnalytics.uniqueTargetChannels} unique creators
              </div>
            </div>

            <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-5">
              <div className="text-xs font-medium text-slate-400 uppercase">30d Projected Views (at lifetime avg)</div>
              <div className="text-2xl sm:text-3xl font-black text-white mt-1.5">
                {formatViews(brandAnalytics.estMonthlyViews)}
              </div>
              <div className="text-xs text-slate-400 mt-1">{TEXT_ONLY_CLEAN_DISCLAIMER}</div>
            </div>

            <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-5">
              <div className="text-xs font-medium text-slate-400 uppercase flex items-center gap-1.5">
                <TrendingUp className="w-3.5 h-3.5 text-blue-400" /> Commercial Activity Views
              </div>
              <div className="text-2xl sm:text-3xl font-black text-white mt-1.5">
                {formatViews(brandAnalytics.totalCompetitorViews)} views
              </div>
              <div className="text-xs text-blue-400 mt-1">
                Across {brandAnalytics.topCompetitors.length} brands ({brandAnalytics.sponsoredCount} commercial videos)
              </div>
            </div>
          </div>

          {/* Pitch Generator + Output */}
          <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-white">B2B Brand Sponsorship Pitch</h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Pairs competitor commercial activity benchmarks (paid + affiliate snapshots) with aggregated clean-video views you can package for this brand.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={handleGenerateBrandPitch}
                  disabled={generatingPitch || brandAnalytics.targetList.length === 0}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-sm transition-all disabled:opacity-50"
                >
                  {generatingPitch ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  <span>{generatingPitch ? 'Writing Pitch...' : 'Generate Brand Pitch with Gemini'}</span>
                </button>

                {brandAnalytics.targetList.length > 0 && (
                  <button
                    onClick={() =>
                      onExportBrandPackageCsv(
                        targetBrand.trim() || categoryFilter || 'untapped_package',
                        brandAnalytics.targetList
                      )
                    }
                    className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition-all"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export Creator Package CSV</span>
                  </button>
                )}
              </div>
            </div>

            {generatedPitch ? (
              <div className="space-y-3 pt-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-emerald-300 uppercase tracking-wider">Editable Brand Pitch Email</span>
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(generatedPitch).then(() => {
                        setCopiedPitch(true);
                        onNotify('Brand sponsorship pitch copied to clipboard!');
                        setTimeout(() => setCopiedPitch(false), 2000);
                      });
                    }}
                    className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition-all"
                  >
                    {copiedPitch ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedPitch ? 'Pitch Copied!' : 'Copy Brand Pitch'}</span>
                  </button>
                </div>
                <textarea
                  value={generatedPitch}
                  onChange={(e) => setGeneratedPitch(e.target.value)}
                  rows={12}
                  className="w-full bg-slate-950/90 border border-slate-800 rounded-xl p-4 text-xs sm:text-sm text-slate-200 leading-relaxed focus:outline-none focus:border-emerald-500"
                />
              </div>
            ) : (
              <div className="p-6 rounded-xl bg-slate-950/60 border border-slate-800 text-center text-xs sm:text-sm text-slate-400">
                Click <strong className="text-emerald-300">&quot;Generate Brand Pitch with Gemini&quot;</strong> above to turn your aggregated{' '}
                <strong className="text-white">{formatViews(brandAnalytics.totalTargetViews)}</strong> views into a tailored brand pitch email.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
