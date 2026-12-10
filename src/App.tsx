import { useState, useEffect } from 'react';
import { hasHighRiskKeyword } from './utils/intelligence';
import {
  TabType,
  Lead,
  Mention,
  CpmSettings,
  Quotas,
  IntegrationStatus,
  StrategyPack,
  ApiQueueItem,
  DateWindow,
  SavedReport,
  AdminAuthStatus,
} from './types';
import { defaultStrategyPacks } from './data/mockData';
import { Header } from './components/Header';
import { FreshSearchPanel } from './components/FreshSearchPanel';
import { DashboardView } from './components/DashboardView';
import { ApprovedContactsView } from './components/ApprovedContactsView';
import { MentionsView } from './components/MentionsView';
import { MarketView, matchesDateWindow } from './components/MarketView';
import { QueueView } from './components/QueueView';
import { StrategyView } from './components/StrategyView';
import { AiStudioView } from './components/AiStudioView';
import { ReportsView } from './components/ReportsView';
import { AudienceIntelView } from './components/AudienceIntelView';
import { OpportunityWorkspaceView } from './components/OpportunityWorkspaceView';
import { SettingsView } from './components/SettingsView';
import { ChatView } from './components/ChatView';
import { OutreachApprovalView } from './components/OutreachApprovalView';
import { AdminLockScreen } from './components/AdminLockScreen';
import { ToastContainer, ToastMessage } from './components/Toast';
import { PwaRefreshBanner } from './components/PwaRefreshBanner';
import {
  apiFetchJson,
  clearAdminAuthToken,
  setAdminAuthToken,
  setOnAuthRequiredHandler,
} from './utils/apiFetch';
import { ChannelOpportunityRow, normalizeSignalType, isCommercialSignal, reclassifyExcludedToUnsponsored, normalizeMentionEvidence } from './utils/intelligence';
import { formatApiTimestampUtc } from './utils/visualGenerator';
import {
  hydrate,
  recordSearch,
  recordDailyContribution,
  saveLeads,
  saveMentions,
  saveReports,
  saveArchivedReports,
  saveSearchHistoryRows,
  saveDailyRecords,
  saveSavedSearches,
  saveSearchSnapshot,
  isHydrated,
  clearDataset,
  datasetSize,
  type SearchHistoryEntry,
  type DailySearchRecord,
  type SavedSearch,
} from './utils/persistence';

/**
 * How many rows of a report's underlying dataset are kept with the report.
 *
 * A saved report does not need to carry the whole pool: it needs enough rows to
 * render its tables and re-export a CSV. 500 rows is ~0.6 MB, which keeps any
 * number of reports comfortably inside the storage budget. The true totals are
 * stored alongside (`mentionsTotal` / `leadsTotal`) and shown in the UI so the
 * snapshot is never presented as the whole dataset.
 */
const MAX_REPORT_ROWS = 500;

/** The fields /api/reports/generate actually reads from a lead. */
function compactLead(l: Lead) {
  return {
    id: l.id,
    channelName: l.channelName,
    handle: l.handle,
    subscribers: l.subscribers,
    dailyViews: l.dailyViews,
    monthlyViews: l.monthlyViews,
    email: l.email,
    accessibility: l.accessibility,
    niche: l.niche,
    score: l.score,
    evergreenScore: l.evergreenScore,
    hasAdsOrMonetization: l.hasAdsOrMonetization,
    activeSponsors: l.activeSponsors,
    primaryType: l.primaryType,
  };
}

/** The fields /api/reports/generate reads from a mention. Snippet is capped. */
function compactMention(m: Mention) {
  return {
    id: m.id,
    brand: m.brand,
    category: m.category,
    channelName: m.channelName,
    channelId: m.channelId,
    videoId: m.videoId,
    videoTitle: m.videoTitle,
    videoUrl: m.videoUrl,
    type: m.type,
    code: m.code,
    snippet: (m.snippet || '').slice(0, 400),
    verifiedAt: m.verifiedAt,
    viewCount: m.viewCount,
    dailyViews: m.dailyViews,
    daysSincePublished: m.daysSincePublished,
    hasAdsOrMonetization: m.hasAdsOrMonetization,
    evergreenScore: m.evergreenScore,
  };
}

function downloadCsvFile(filename: string, headers: string[], rows: (string | number)[][]) {
  const csvRows = [
    headers.map((h) => `"${String(h).replace(/"/g, '""')}"`).join(','),
    ...rows.map((row) => row.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(',')),
  ].join('\n');

  const blob = new Blob([csvRows], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.replace(/[^a-zA-Z0-9_-]/g, '_') + '.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function App() {
  const [currentTab, setCurrentTab] = useState<TabType>('dashboard');
  // --- Dataset state -------------------------------------------------------
  // Everything below is hydrated from IndexedDB in one pass on mount. It starts
  // empty and is filled by `hydrate()`, NOT by an inline localStorage read:
  // IndexedDB is async, so a synchronous initialiser is impossible, and the
  // previous inline read was the source of the "refresh wipes my data" bug
  // (a failed read returned [] and the write effect then persisted it).
  const [leads, setLeads] = useState<Lead[]>([]);
  const [mentions, setMentions] = useState<Mention[]>([]);
  const [savedReports, setSavedReports] = useState<SavedReport[]>([]);
  // Archived reports are retained forever; nothing in the UI removes them.
  const [archivedReports, setArchivedReports] = useState<SavedReport[]>([]);
  const [activeReportId, setActiveReportId] = useState<string | null>(null);
  const [searchHistory, setSearchHistory] = useState<SearchHistoryEntry[]>([]);
  // Saved searches: a snapshot of a completed search, kept locally so it can be
  // re-queried from the library without a fresh scan or a paid API call.
  const [savedSearches, setSavedSearches] = useState<SavedSearch[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  // Per-day ledger of what each day contributed to the growing dataset.
  const [dailyRecords, setDailyRecords] = useState<DailySearchRecord[]>([]);
  // False until the first IndexedDB read finishes. Every write effect is gated
  // on this, so an empty initial state can never be written over stored data.
  const [hydrated, setHydrated] = useState<boolean>(false);
  const [datasetBytes, setDatasetBytes] = useState<number>(0);

  const [strategies, setStrategies] = useState<StrategyPack[]>(defaultStrategyPacks);
  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);

  const [isSearching, setIsSearching] = useState(false);
  const [lastQuery, setLastQuery] = useState('');
  const [lastSource, setLastSource] = useState('');
  // The exact search configuration behind the current session pool, so reports can
  // disclose the order/region/date window they were built from (or say they were
  // not supplied). Without it a "top 50" slice is not reproducible.
  const [lastSearchConfig, setLastSearchConfig] = useState<{
    query: string;
    order: string;
    regionCode: string;
    dateWindow: DateWindow;
    maxResults: number;
  } | null>(null);
  const [lastWarning, setLastWarning] = useState<string | undefined>(undefined);
  const [nextPageToken, setNextPageToken] = useState('');
  const [funnelStage, setFunnelStage] = useState(1);
  const [mentionsInitialMode, setMentionsInitialMode] = useState<'all' | 'sponsored' | 'untapped'>('all');

  const [cpmSettings, setCpmSettings] = useState<CpmSettings>({
    tier1Min: 15.0,
    tier1Max: 18.0,
    tier2Min: 3.0,
    tier2Max: 5.0,
    tier3Min: 0.5,
    tier3Max: 3.0,
  });

  const [quotas, setQuotas] = useState<Quotas>({
    mentions_tracked: 0,
    market_snaps: 0,
    discovery_runs: 0,
  });

  const [integrationStatus, setIntegrationStatus] = useState<IntegrationStatus>({
    gemini: false,
    youtube: false,
    youtubePartner: false,
    tavily: false,
  });

  const [apiQueue, setApiQueue] = useState<ApiQueueItem[]>([]);
  const [rateLimits, setRateLimits] = useState({
    youtube: { max: 10000, current: 0 },
    tavily: { max: 100, current: 0 },
    gemini: { max: 1500, current: 0 },
  });

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);

  // Admin Lock state (Bearer token kept strictly in JS memory, never persisted in storage)
  const [authStatus, setAuthStatus] = useState<AdminAuthStatus | null>(null);
  const [checkingAuth, setCheckingAuth] = useState<boolean>(true);
  const [isUnlocked, setIsUnlocked] = useState<boolean>(false);

  const fetchAuthStatus = async () => {
    setCheckingAuth(true);
    try {
      const { res, data } = await apiFetchJson('/api/auth/status');
      if (res.ok && data) {
        const next: AdminAuthStatus = {
          configured: Boolean(data.configured),
          source: data.source || 'unconfigured',
          hasResetCode: Boolean(data.hasResetCode),
          authenticated: Boolean(data.authenticated),
        };
        setAuthStatus(next);
        setIsUnlocked(Boolean(data.authenticated));
      }
    } catch {
      // Keep locked if status check fails
    } finally {
      setCheckingAuth(false);
    }
  };

  // Hydrate once. Runs before any write effect can fire with real data, and
  // flips `hydrated` last so the write effects below skip the empty first pass.
  //
  // Extracted into `applyHydratedState` so the in-app Refresh button can re-read
  // the same stores without a full page reload or a fresh scan.
  const applyHydratedState = (state: Awaited<ReturnType<typeof hydrate>>) => {
    setLeads(state.leads as Lead[]);
    setMentions(state.mentions as Mention[]);
    setSavedReports(state.reports as SavedReport[]);
    setArchivedReports(state.archive as SavedReport[]);
    setSearchHistory(state.history);
    setDailyRecords(state.daily);
    setSavedSearches(state.savedSearches);
    setHydrated(true);
    if (state.errors.length > 0) {
      // Surface a real storage problem instead of silently starting empty.
      setToasts((prev) => [
        ...prev,
        {
          id: `hydrate_${Date.now()}`,
          message: `Storage read problem: ${state.errors[0]}. Your data was left untouched.`,
          type: 'bad',
        },
      ]);
    }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const state = await hydrate();
      if (cancelled) return;
      applyHydratedState(state);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /**
   * Re-reads the persisted state and the active report from storage.
   *
   * This is the "refresh" the user asked for: it rehydrates what is already
   * saved instead of running a fresh scan, so it costs no API quota. It never
   * writes, so a failed read cannot damage the stored data.
   */
  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const state = await hydrate();
      applyHydratedState(state);
      // Re-point the active report at the freshly read copy so the viewer shows
      // current data rather than a stale in-memory object.
      if (activeReportId) {
        const stillThere = (state.reports as SavedReport[]).some((r) => r.id === activeReportId);
        if (!stillThere) setActiveReportId(null);
      }
      showToast(
        `Refreshed from storage — ${state.leads.length} channels, ${state.mentions.length} videos, ${state.reports.length} report(s).`,
        'info'
      );
    } catch (err: any) {
      showToast(`Refresh failed: ${err?.message || 'storage read error'}. Nothing was changed.`, 'bad');
    } finally {
      setRefreshing(false);
    }
  };

  // Writes are gated on `hydrated`. Without the gate the empty initial state is
  // written on the first render and destroys the stored dataset — the exact
  // failure this module was built to prevent.
  useEffect(() => {
    if (!hydrated || !isHydrated()) return;
    void saveLeads(leads);
  }, [leads, hydrated]);

  useEffect(() => {
    if (!hydrated || !isHydrated()) return;
    void saveMentions(mentions);
  }, [mentions, hydrated]);

  useEffect(() => {
    if (!hydrated || !isHydrated()) return;
    void saveReports(savedReports);
  }, [savedReports, hydrated]);

  useEffect(() => {
    if (!hydrated || !isHydrated()) return;
    void saveArchivedReports(archivedReports);
  }, [archivedReports, hydrated]);

  useEffect(() => {
    if (!hydrated || !isHydrated()) return;
    void saveSearchHistoryRows(searchHistory);
  }, [searchHistory, hydrated]);

  useEffect(() => {
    if (!hydrated || !isHydrated()) return;
    void saveDailyRecords(dailyRecords);
  }, [dailyRecords, hydrated]);

  useEffect(() => {
    if (!hydrated || !isHydrated()) return;
    void saveSavedSearches(savedSearches);
  }, [savedSearches, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    setDatasetBytes(datasetSize(leads, mentions).bytes);
  }, [leads, mentions, hydrated]);

  const refreshIntegrationStatus = async () => {
    try {
      const { res, data } = await apiFetchJson('/api/status');
      if (res.ok && data && typeof data === 'object') {
        setIntegrationStatus({
          gemini: Boolean(data.gemini),
          youtube: Boolean(data.youtube),
          youtubePartner: Boolean(data.youtubePartner),
          tavily: Boolean(data.tavily),
          youtubeSource: data.youtubeSource,
          youtubePartnerSource: data.youtubePartnerSource,
          geminiSource: data.geminiSource,
          tavilySource: data.tavilySource,
        });
      }
    } catch {
      // ignore offline
    }
  };

  const refreshProtectedData = () => {
    refreshIntegrationStatus();
    apiFetchJson('/api/queue')
      .then(({ res, data }) => {
        if (res.ok && data && data.success) {
          if (data.queue) setApiQueue(data.queue);
          if (data.rateLimits) setRateLimits(data.rateLimits);
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    setOnAuthRequiredHandler(() => {
      setIsUnlocked(false);
      setAuthStatus((prev) => (prev ? { ...prev, authenticated: false } : prev));
    });

    const handleOnline = () => {
      setIsOnline(true);
      showToast('Reconnected to live intelligence engine', 'good');
    };
    const handleOffline = () => {
      setIsOnline(false);
      showToast('Offline mode — serving cached results', 'bad');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const handleBeforeInstallPrompt = (e: any) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);

    // A new service worker finished installing: offer a one-click refresh.
    const handleSwUpdate = () => {
      showToast('A new version is available — reload to update.', 'info');
    };
    window.addEventListener('pwa:update-available', handleSwUpdate);

    fetchAuthStatus();

    return () => {
      setOnAuthRequiredHandler(null);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('pwa:update-available', handleSwUpdate);
    };
  }, []);

  const handleUnlockSuccess = (token: string, nextStatus: Partial<AdminAuthStatus>) => {
    setAdminAuthToken(token);
    setAuthStatus((prev) => ({
      configured: nextStatus.configured ?? prev?.configured ?? true,
      source: nextStatus.source ?? prev?.source ?? 'env',
      hasResetCode: nextStatus.hasResetCode ?? prev?.hasResetCode ?? false,
      authenticated: true,
    }));
    setIsUnlocked(true);
    refreshProtectedData();
    showToast('Evergreen Intel Engine unlocked!', 'good');
  };

  const handleLockApp = async () => {
    try {
      await apiFetchJson('/api/auth/lock', { method: 'POST' });
    } catch {
      // always clear locally even if offline
    }
    clearAdminAuthToken();
    setIsUnlocked(false);
    setAuthStatus((prev) => (prev ? { ...prev, authenticated: false } : prev));
    showToast('PWA locked.', 'info');
  };

  const handleResetToSetup = () => {
    clearAdminAuthToken();
    setIsUnlocked(false);
    fetchAuthStatus();
  };

  const showToast = (message: string, type: 'good' | 'bad' | 'info' = 'good') => {
    // Deduplicate: normalize rate-limit messages so repeated 429 errors don't stack.
    const isRateLimit = /429|rate.?limit|quota.?exceeded/i.test(message);
    setToasts((prev) => {
      if (isRateLimit && prev.some((t) => /429|rate.?limit|quota.?exceeded/i.test(t.message))) {
        return prev;
      }
      if (prev.some((t) => t.message === message && t.type === type)) return prev;
      const id = Math.random().toString(36).substring(2, 9);
      setTimeout(() => {
        setToasts((p) => p.filter((t) => t.id !== id));
      }, 4000);
      return [...prev, { id, message, type }];
    });
  };

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        showToast('Evergreen Intel Engine PWA installed successfully!');
      }
      setDeferredPrompt(null);
      return;
    }

    // iOS Safari never fires beforeinstallprompt — it has no programmatic install.
    // Detect it and give the exact manual steps instead of a dead button.
    const ua = navigator.userAgent || '';
    const isIos = /iPad|iPhone|iPod/.test(ua) || (ua.includes('Macintosh') && 'ontouchend' in document);
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as any).standalone === true;

    if (isStandalone) {
      showToast('Already running as an installed app.', 'info');
      return;
    }

    if (isIos) {
      showToast(
        'On iPhone/iPad: tap the Share button, then "Add to Home Screen" to install.',
        'info'
      );
      return;
    }

    showToast('To install, use your browser menu and select "Add to Home Screen" or "Install App".', 'info');
  };

  // Fresh YouTube Live Search (Cumulative Append + Pagination + Historical Date Filtering)
  const handleRunFreshSearch = async (params: {
    query: string;
    regionCode: string;
    order: string;
    maxResults: number;
    dateWindow?: DateWindow;
    appendMode?: boolean;
    pageToken?: string;
  }) => {
    const appendMode = params.appendMode !== false;
    setIsSearching(true);
    setLastWarning(undefined);

    try {
      const { res, data } = await apiFetchJson('/api/youtube/search', {
        method: 'POST',
        body: JSON.stringify({
          query: params.query,
          regionCode: params.regionCode,
          order: params.order,
          maxResults: params.maxResults,
          dateWindow: params.dateWindow || 'all',
          pageToken: params.pageToken || '',
        }),
      });

      if (data.queue) setApiQueue(data.queue);
      if (data.rateLimits) setRateLimits(data.rateLimits);

      if (!res.ok || !data.success) {
        showToast(data.error || 'Fresh search failed', 'bad');
        setLastWarning(data.error);
        return;
      }

      const incomingLeads: Lead[] = data.leads || [];
      const incomingMentions: Mention[] = (data.mentions || []).map(normalizeMentionEvidence);

      let addedMentionsCount = incomingMentions.length;
      let totalPoolMentions = incomingMentions.length;
      let addedChannelsCount = incomingLeads.length;
      // The pool after this run, captured here so the search-history row and the
      // daily ledger record the real post-merge total rather than a guess.
      let poolSizeAfter = totalPoolMentions;

      if (appendMode) {
        const existingVideoIds = new Set(mentions.map((m) => m.videoId));
        const newMentions = incomingMentions.filter((m) => !existingVideoIds.has(m.videoId));
        addedMentionsCount = newMentions.length;
        const mergedMentions = [...mentions, ...newMentions];
        totalPoolMentions = mergedMentions.length;
        poolSizeAfter = totalPoolMentions;
        const existingChannelIds = new Set(leads.map((l) => l.id));
        addedChannelsCount = incomingLeads.filter((l) => !existingChannelIds.has(l.id)).length;
        setMentions(mergedMentions);

        setLeads((prevLeads) => {
          const leadMap = new Map<string, Lead>();
          for (const l of prevLeads) {
            leadMap.set(l.id, { ...l });
          }
          for (const inc of incomingLeads) {
            const existing = leadMap.get(inc.id);
            if (!existing) {
              leadMap.set(inc.id, inc);
            } else {
              const mergedSponsors = Array.from(new Set([...existing.activeSponsors, ...inc.activeSponsors]));
              leadMap.set(inc.id, {
                ...existing,
                verifiedMentions: Math.max(existing.verifiedMentions, inc.verifiedMentions) + (inc.verifiedMentions > 0 ? 1 : 0),
                activeSponsors: mergedSponsors,
                hasAdsOrMonetization: Boolean(existing.hasAdsOrMonetization || inc.hasAdsOrMonetization),
                email: existing.email || inc.email,
                emailConfidence: existing.emailConfidence || inc.emailConfidence,
                accessibility: existing.email || inc.email ? 'Email Found' : existing.accessibility,
                dailyViews: Math.max(existing.dailyViews, inc.dailyViews),
                monthlyViews: Math.max(existing.monthlyViews, inc.monthlyViews),
                topVideoId: inc.dailyViews > existing.dailyViews ? inc.topVideoId : existing.topVideoId,
                topVideoTitle: inc.dailyViews > existing.dailyViews ? inc.topVideoTitle : existing.topVideoTitle,
                topVideoUrl: inc.dailyViews > existing.dailyViews ? inc.topVideoUrl : existing.topVideoUrl,
              });
            }
          }
          return Array.from(leadMap.values());
        });
      } else {
        setLeads(incomingLeads);
        setMentions(incomingMentions);
      }

      setLastQuery(params.query);
      setLastSource(data.source || 'YouTube API');
      setLastWarning(data.warning);
      setLastSearchConfig({
        query: params.query,
        order: params.order,
        regionCode: params.regionCode,
        dateWindow: params.dateWindow || 'all',
        maxResults: params.maxResults,
      });
      setNextPageToken(data.nextPageToken || '');
      setFunnelStage(2);
      // Persist this search so it survives a reload. Re-running the same
      // configuration bumps its timestamp instead of adding a duplicate row.
      setSearchHistory((prev) =>
        recordSearch(prev, {
          query: params.query,
          order: params.order,
          regionCode: params.regionCode,
          dateWindow: params.dateWindow || 'all',
          maxResults: params.maxResults,
          channelsFound: incomingLeads.length,
          videosFound: incomingMentions.length,
          poolAfter: poolSizeAfter,
          addedThisRun: addedMentionsCount,
        })
      );
      // Append today's contribution to the cumulative daily ledger. This is
      // separate from the search-history row because history deduplicates by
      // configuration while this records growth over time — a search run twice
      // on Tuesday should add Tuesday's delta once, not overwrite Monday's.
      setDailyRecords((prev) =>
        recordDailyContribution(prev, {
          added: addedMentionsCount,
          channelsAdded: addedChannelsCount,
          poolAfter: poolSizeAfter,
          query: params.query,
        })
      );
      setQuotas((q) => ({
        mentions_tracked: totalPoolMentions,
        market_snaps: q.market_snaps + 1,
        discovery_runs: q.discovery_runs + 1,
      }));

      if (incomingMentions.length > 0) {
        if (currentTab === 'dashboard' || currentTab === 'strategy') {
          setCurrentTab('mentions');
        }
        showToast(
          appendMode
            ? `Added ${addedMentionsCount} new videos — Pool now has ${totalPoolMentions} videos!`
            : `Loaded ${incomingMentions.length} verified videos for "${params.query}"!`,
          'good'
        );
      } else {
        showToast(`No videos matched "${params.query}". Try a broader query or date window.`, 'info');
      }
    } catch (err: any) {
      showToast(err.message || 'Network error while searching YouTube', 'bad');
    } finally {
      setIsSearching(false);
    }
  };

  const handleClearDataset = () => {
    setLeads([]);
    setMentions([]);
    setNextPageToken('');
    setLastQuery('');
    setLastSource('');
    setLastWarning(undefined);
    setQuotas((q) => ({ ...q, mentions_tracked: 0 }));
    // Clear the persisted pool too, otherwise a reload restores what the user
    // just cleared. Reports, the archive and search history are deliberately
    // NOT touched: this action resets the working pool, not the record of work.
    void clearDataset();
    showToast('Reset accumulated video & channel pool.', 'info');
  };

  /**
   * Saves the current search as a local snapshot.
   *
   * This is the "free up memory without losing the result" action: the snapshot
   * lives in IndexedDB and can be re-queried from the library with no fresh scan
   * and no API call. Saving the same configuration twice on the same day replaces
   * the earlier entry rather than adding a duplicate.
   */
  const handleSaveCurrentSearch = () => {
    if (!lastSearchConfig) {
      showToast('Run a search first — there is nothing to save yet.', 'bad');
      return;
    }
    if (leads.length === 0 && mentions.length === 0) {
      showToast('The current search has no results to save.', 'bad');
      return;
    }
    setSavedSearches((prev) =>
      saveSearchSnapshot(prev, {
        query: lastSearchConfig.query,
        order: lastSearchConfig.order,
        regionCode: lastSearchConfig.regionCode,
        dateWindow: lastSearchConfig.dateWindow,
        maxResults: lastSearchConfig.maxResults,
        channelsFound: leads.length,
        videosFound: mentions.length,
        leads,
        mentions,
      })
    );
    showToast(
      `Saved "${lastSearchConfig.query}" — ${leads.length} channels, ${mentions.length} videos. Query it from the library with no API call.`
    );
  };

  const handleExportLeadsCsv = (targetLeads: Lead[], label = 'results') => {
    const headers = [
      'Channel Name',
      'Handle',
      'Category / Niche',
      'Subscribers',
      'Avg Daily Views (Lifetime)',
      'Email',
      'Commercial Signal Status',
      'Linked Video Title',
      'Linked Video URL',
      'Fit Score',
      'Evergreen Score',
      'Last 3 Uploads — Consistency',
      'Last 3 Uploads — Scan Coverage',
      'Last 3 Uploads — Videos Above Threshold',
      'Last 3 Uploads — Threshold Views',
      'Last 3 Uploads — Top Video Share %',
      'Last 3 Uploads — Score Adjustment',
      'Last 3 Uploads — Status',
      'Last 3 Uploads — Note',
      'Last 3 Uploads — Video 1 (views)',
      'Last 3 Uploads — Video 2 (views)',
      'Last 3 Uploads — Video 3 (views)',
      'Last 3 Uploads — Source',
    ];
    const rows = targetLeads.map((l) => {
      const lt = l.lastThree;
      const v = lt?.videos || [];
      return [
        l.channelName,
        l.handle,
        l.niche,
        l.subscribers,
        l.dailyViews,
        l.email || 'None',
        l.hasAdsOrMonetization ? 'Monetized Channel' : 'Clean Video (Text-Only Scan)',
        l.topVideoTitle || '',
        l.topVideoUrl || '',
        l.score,
        l.evergreenScore || 0,
        lt ? lt.consistency : 'unscanned',
        lt ? 'scanned' : 'not scanned (per-run cap)',
        lt ? lt.videosAboveThreshold : 'n/a',
        lt?.thresholdViews ?? 'n/a',
        lt?.topVideoSharePct ?? 'n/a',
        lt?.scoreAdjustment ?? 'n/a',
        lt?.status ?? 'n/a',
        lt?.reason || lt?.consistencyNote || 'n/a',
        v[0]?.views ?? 'n/a',
        v[1]?.views ?? 'n/a',
        v[2]?.views ?? 'n/a',
        lt?.source || 'n/a',
      ];
    });
    downloadCsvFile(`evergreen_leads_${label}`, headers, rows);
    setFunnelStage(4);
    showToast(`Exported ${targetLeads.length} channels to CSV!`);
  };

  const handleExportMentionsCsv = (targetMentions: Mention[], label = 'videos') => {
    const headers = [
      'Channel Name',
      'Category',
      'Brand Signal',
      'Primary Signal Type',
      'Promo Code',
      'Snapshot Views',
      'Avg Daily Views (Lifetime)',
      'Published Date',
      'Video Title',
      'Video URL',
    ];
    const rows = targetMentions.map((m) => [
      m.channelName,
      m.category || '',
      m.brand,
      normalizeSignalType(m.type, m.hasAdsOrMonetization),
      m.code || '',
      m.viewCount || 0,
      m.dailyViews || 0,
      m.verifiedAt,
      m.videoTitle,
      m.videoUrl,
    ]);
    downloadCsvFile(`evergreen_videos_${label}`, headers, rows);
    showToast(`Exported ${targetMentions.length} videos to CSV!`);
  };

  const saveCustomSubsetReport = async (params: {
    title: string;
    reportType: SavedReport['reportType'];
    category: string;
    subLeads: Lead[];
    subMentions: Mention[];
  }) => {
    const { title, reportType, category, subLeads, subMentions } = params;
    if (subMentions.length === 0 && subLeads.length === 0) {
      showToast('No videos or channels matched for this report.', 'info');
      return;
    }

    const capturedAtIso = new Date().toISOString();
    const capturedAtUtc = formatApiTimestampUtc(capturedAtIso);

    let markdown = '';
    // The endpoint returns the sanitized records it counted. Using them keeps the
    // saved report, its cards, and its markdown on the same numbers.
    let serverMentions: Mention[] | null = null;
    let serverCanonical: SavedReport['canonical'] | null = null;
    let serverError: string | null = null;
    try {
      // The server caps the request body at 6 MB (api/index.ts). At the measured
      // ~1,146 bytes per video a full-market report over ~5,000 videos would
      // exceed it and come back as a 413, which used to be swallowed by the bare
      // catch below. Sending the compact projection keeps the body inside the
      // limit and is what the endpoint actually needs to compute its totals.
      const requestBody = JSON.stringify({
        query: category,
        reportTitle: title,
        capturedAtUtc,
        leads: (subLeads.length > 0 ? subLeads : leads.slice(0, 20)).map(compactLead),
        mentions: subMentions.map(compactMention),
        searchConfig: lastSearchConfig,
      });
      const bodyBytes = requestBody.length;
      if (bodyBytes > 5_500_000) {
        serverError = `Report payload is ${(bodyBytes / 1048576).toFixed(1)} MB, above the server's 6 MB limit. Narrow the date window or category to generate it.`;
      } else {
        const { data } = await apiFetchJson('/api/reports/generate', {
          method: 'POST',
          body: requestBody,
        });
        if (data.success && data.reportMarkdown) {
          markdown = data.reportMarkdown;
        }
        if (Array.isArray(data.mentions) && data.mentions.length > 0) {
          serverMentions = data.mentions as Mention[];
        }
        if (data.canonical) {
          serverCanonical = data.canonical as SavedReport['canonical'];
        }
        if (!data.success && data.error) serverError = String(data.error);
      }
    } catch (err: any) {
      // Record the failure explicitly. The report still builds from the local
      // snapshot below, but the user is told the server-side markdown was not
      // produced rather than being shown a report that silently lost it.
      serverError = err?.message || 'Network error while generating the report.';
    }

    if (!markdown) {
      const totalViews = subMentions.reduce((s, m) => s + (m.viewCount || 0), 0);
      markdown = `# ${title}\n\n*Snapshot captured via YouTube API on ${capturedAtUtc}. Views and metadata are dynamic and will change.*\n\n## Overview\n- Category: ${category}\n- Channels: ${subLeads.length}\n- Videos Analyzed: ${
        subMentions.length
      }\n- Snapshot Views Captured: ${totalViews.toLocaleString()}`;
    }

    const totalViews = subMentions.reduce((s, m) => s + (m.viewCount || 0), 0);
    const estMonthlyReach = subLeads.reduce((s, l) => s + (l.dailyViews || 0) * 30, 0);
    const recentViews7d = subMentions
      .filter((m) => typeof m.daysSincePublished === 'number' && m.daysSincePublished >= 0 && m.daysSincePublished < 7)
      .reduce((s, m) => s + (m.viewCount || 0), 0);

    // Report lineage fields (Phase 1: Data Integrity & Report Lineage)
    const newReport: SavedReport = {
      id: `rep_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title,
      category,
      reportType,
      reportCategory: reportType === 'full_market' ? 'Full Market' : reportType === 'competitor_spend' ? 'Commercial Activity' : reportType === 'untapped_evergreen' ? 'Untapped Evergreen' : 'Custom',
      reportId: `rep_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      parentDatasetId: `ds_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      generationTimestampUtc: formatApiTimestampUtc(new Date().toISOString()),
      sourceSnapshotTimestamp: formatApiTimestampUtc(new Date().toISOString()),
      searchCategory: category,
      uniqueChannels: subLeads.length || new Set(subMentions.map((m) => m.channelName)).size,
      uniqueVideos: subMentions.length,
      totalSnapshotViews: totalViews,
      recentViews7d,
      classificationMethodologyVersion: 'v1',
      createdAt: new Date().toISOString().replace('T', ' ').substring(0, 19),
      channelsCount: subLeads.length || new Set(subMentions.map((m) => m.channelName)).size,
      videosCount: subMentions.length,
      totalViews,
      estMonthlyReach,
      markdown,
      // STORAGE FIX: a report used to embed a full second copy of the leads and
      // mentions arrays. At ~1,146 B per video that doubled the dataset size on
      // every report, which is what pushed the origin over its storage ceiling
      // once combined with a 2,000+ video pool. The report now keeps a bounded
      // snapshot: enough rows to render its tables and re-export its CSV, and
      // the counts needed to disclose how many rows were NOT included.
      leads: subLeads.slice(0, MAX_REPORT_ROWS),
      mentions: (serverMentions || subMentions).slice(0, MAX_REPORT_ROWS),
      // Explicit counts so the UI can say "showing 500 of 4,812" instead of
      // implying the snapshot is the whole dataset.
      leadsInSnapshot: Math.min(subLeads.length, MAX_REPORT_ROWS),
      mentionsInSnapshot: Math.min((serverMentions || subMentions).length, MAX_REPORT_ROWS),
      leadsTotal: subLeads.length,
      mentionsTotal: (serverMentions || subMentions).length,
      serverError: serverError || undefined,
      canonical: serverCanonical || undefined,
    };

    setSavedReports((prev) => [newReport, ...prev]);
    setActiveReportId(newReport.id);
    setFunnelStage(4);
    setCurrentTab('reports');
    if (serverError) {
      // Honest state: the local snapshot is saved, the server markdown is not.
      showToast(`Report saved from the local snapshot. Server enrichment failed: ${serverError}`, 'bad');
    } else {
      showToast(`Saved report "${title}"!`);
    }
    return newReport.id;
  };

  const handleGenerateAndSaveReport = async (params: {
    title: string;
    reportType: SavedReport['reportType'];
    category: string;
    dateWindow: DateWindow;
  }) => {
    const scopedMentions = mentions.filter((m) => {
      const matchDate = matchesDateWindow(m.daysSincePublished, params.dateWindow);
      const matchCat = params.category && params.category !== 'All Categories' ? m.category === params.category : true;
      if (!matchDate || !matchCat) return false;
      const reclassified = reclassifyExcludedToUnsponsored(m.brand, m.type, m.hasAdsOrMonetization);
      const cleanedType = reclassified.isExcluded ? reclassified.type : m.type;
      const cleanedHasAds = reclassified.isExcluded ? reclassified.hasAdsOrMonetization : m.hasAdsOrMonetization;
      const signal = normalizeSignalType(cleanedType, cleanedHasAds ?? m.hasAdsOrMonetization, m.snippet, m.brand);
      if (params.reportType === 'untapped_evergreen') return signal === 'unsponsored';
      if (params.reportType === 'competitor_spend') {
        return isCommercialSignal(cleanedType, cleanedHasAds ?? m.hasAdsOrMonetization, m.snippet, m.brand);
      }
      return true;
    });

    const channelIdsInScope = new Set(scopedMentions.map((m) => m.channelId || m.channelName));
    const scopedLeads = leads.filter((l) => channelIdsInScope.has(l.id) || channelIdsInScope.has(l.channelName));

    await saveCustomSubsetReport({
      title: params.title,
      reportType: params.reportType,
      category: params.category,
      subLeads: scopedLeads,
      subMentions: scopedMentions,
    });
  };

  const handleCreateDualComparisonReports = async (category: string, dateWindow: DateWindow) => {
    const scopedMentions = mentions.filter((m) => {
      const matchDate = matchesDateWindow(m.daysSincePublished, dateWindow);
      const matchCat = category && category !== 'All Categories' ? m.category === category : true;
      return matchDate && matchCat;
    });

    const adMentions = scopedMentions.filter((m) =>
      isCommercialSignal(m.type, m.hasAdsOrMonetization, m.snippet, m.brand)
    );
    const untappedMentions = scopedMentions.filter(
      (m) => normalizeSignalType(m.type, m.hasAdsOrMonetization, m.snippet, m.brand) === 'unsponsored'
    );

    if (adMentions.length === 0 || untappedMentions.length === 0) {
      showToast(
        'Dual comparison requires both commercial signal videos and clean videos in the selected category/date range.',
        'info'
      );
      return;
    }

    const adChannelIds = new Set(adMentions.map((m) => m.channelId || m.channelName));
    const adLeads = leads.filter((l) => adChannelIds.has(l.id) || adChannelIds.has(l.channelName));

    const untappedChannelIds = new Set(untappedMentions.map((m) => m.channelId || m.channelName));
    const untappedLeads = leads.filter((l) => untappedChannelIds.has(l.id) || untappedChannelIds.has(l.channelName));

    const baseName = category && category !== 'All Categories' ? category : lastQuery || 'YouTube';
    const adReportId = await saveCustomSubsetReport({
      title: `${baseName} — Report 1: Competitor Commercial Activity`,
      reportType: 'competitor_spend',
      category: baseName,
      subLeads: adLeads,
      subMentions: adMentions,
    });

    const untappedReportId = await saveCustomSubsetReport({
      title: `${baseName} — Report 2: Clean Videos (Monetized & Untapped Channels)`,
      reportType: 'untapped_evergreen',
      category: baseName,
      subLeads: untappedLeads,
      subMentions: untappedMentions,
    });

    showToast('Built Report 1 (Commercial Activity) & Report 2 (Clean Videos) for side-by-side comparison!');
    return {
      adReportId: typeof adReportId === 'string' ? adReportId : undefined,
      untappedReportId: typeof untappedReportId === 'string' ? untappedReportId : undefined,
    };
  };

  const handleExportOpportunityCsv = (rows: ChannelOpportunityRow[], label: string) => {
    const headers = [
      'Channel Name',
      'Handle',
      'Opportunity Classification',
      'Country',
      'Email',
      'Subscribers',
      'Avg Daily Views (Lifetime)',
      'Commercial Videos',
      'Commercial Views',
      'Clean Videos (Text-Only)',
      'Clean Video Snapshot Views',
      'Avg Views / Video',
      'Detected Brands',
      'Reference Video URL',
    ];
    const csvRows = rows.map((r) => [
      r.channelName,
      r.handle,
      r.segment === 'overlapping_hybrid'
        ? 'Overlapping Hybrid (Established + Untapped)'
        : r.segment === 'no_detected_ads'
        ? 'Emerging (No Detected Placements)'
        : 'Established Commercial Reach',
      r.country,
      r.email || 'None',
      r.subscribers,
      r.dailyViews,
      r.adSpendVideos,
      r.adSpendViews,
      r.untappedVideos,
      r.untappedViews,
      r.avgViewsPerVideo,
      r.detectedBrands.join(' | '),
      r.topUntappedVideoUrl || r.topVideoUrl || '',
    ]);
    downloadCsvFile(`evergreen_opportunity_map_${label}`, headers, csvRows);
    showToast(`Exported ${rows.length} channels from Creator Opportunity Map!`);
  };

  const handleBulkSaveMentionsToReport = (selectedMentions: Mention[], label: string) => {
    const channelSet = new Set(selectedMentions.map((m) => m.channelId || m.channelName));
    const matchedLeads = leads.filter((l) => channelSet.has(l.id) || channelSet.has(l.channelName));
    saveCustomSubsetReport({
      title: `${label} (${selectedMentions.length} Videos)`,
      reportType: 'custom_selection',
      category: label,
      subLeads: matchedLeads,
      subMentions: selectedMentions,
    });
  };

  const handleAddQueueTask = async () => {
    try {
      const { data } = await apiFetchJson('/api/queue/add', {
        method: 'POST',
        body: JSON.stringify({ requestType: 'youtube_scrape', priority: 'high', query: lastQuery || 'AI tools' }),
      });
      if (data.queue) setApiQueue(data.queue);
      showToast('Queued discovery task on server!');
    } catch {
      showToast('Could not connect to queue API', 'bad');
    }
  };

  const handleRetryQueueTask = async (id: string) => {
    try {
      const { data } = await apiFetchJson('/api/queue/retry', {
        method: 'POST',
        body: JSON.stringify({ id }),
      });
      if (data.queue) setApiQueue(data.queue);
      showToast('Task marked pending for retry', 'info');
    } catch {
      showToast('Retry failed', 'bad');
    }
  };

  const handleActivateStrategyAndSearch = async (pack: StrategyPack) => {
    setStrategies((prev) => prev.map((s) => ({ ...s, isActive: s.id === pack.id })));
    const region = pack.locations[0] || '';
    // Run every keyword in the pack (Day 1 of the 3-day pathway runs all
    // core terms in one click). Append mode keeps history intact.
    for (const kw of pack.keywords) {
      await handleRunFreshSearch({
        query: kw,
        regionCode: region,
        order: 'relevance',
        maxResults: 50,
        dateWindow: 'all',
        appendMode: true,
      });
    }
  };

  const handleToggleVerifiedRoster = (leadId: string) => {
    setLeads((prev) =>
      prev.map((l) => (l.id === leadId ? { ...l, verifiedRoster: !l.verifiedRoster } : l))
    );
  };

  const handleFunnelStageClick = (stage: number) => {
    setFunnelStage(stage);
    if (stage === 1) setCurrentTab('dashboard');
    if (stage === 2) setCurrentTab('mentions');
    if (stage === 3) setCurrentTab('approve');
    if (stage === 4) setCurrentTab('reports');
  };

  if (!isUnlocked) {
    return (
      <>
        <AdminLockScreen
          authStatus={authStatus}
          checkingAuth={checkingAuth}
          onUnlockSuccess={handleUnlockSuccess}
          onRefreshAuthStatus={fetchAuthStatus}
        />
        <ToastContainer toasts={toasts} />
        <PwaRefreshBanner />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-blue-600 selection:text-white">
      <PwaRefreshBanner />
      <Header
        currentTab={currentTab}
        onTabChange={setCurrentTab}
        isOnline={isOnline}
        onInstallClick={handleInstallClick}
        canInstall={Boolean(deferredPrompt)}
        onLockApp={handleLockApp}
        onRefresh={handleRefresh}
        refreshing={refreshing}
      />

      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 lg:px-8 py-5 sm:py-6 space-y-6">
        {/* Global Fresh Search & 4-Stage Workflow Funnel */}
        <FreshSearchPanel
          onRunSearch={handleRunFreshSearch}
          isSearching={isSearching}
          lastQuery={lastQuery}
          lastSource={lastSource}
          lastWarning={lastWarning}
          funnelStage={funnelStage}
          onStageClick={handleFunnelStageClick}
          totalVideosCount={mentions.length}
          totalLeadsCount={leads.length}
          nextPageToken={nextPageToken}
          onClearDataset={handleClearDataset}
          searchHistory={searchHistory}
          onClearHistory={() => {
            setSearchHistory([]);
            showToast('Search history cleared.', 'info');
          }}
          onSaveSearch={handleSaveCurrentSearch}
          savedSearches={savedSearches}
          onDeleteSavedSearch={(id) => {
            setSavedSearches((prev) => prev.filter((s) => s.id !== id));
            showToast('Saved search removed from the library.', 'info');
          }}
        />

        {currentTab === 'dashboard' && (
          <DashboardView
            leads={leads}
            mentions={mentions}
            cpmSettings={cpmSettings}
            quotas={quotas}
            onQuickKeywordSearch={(kw) =>
              handleRunFreshSearch({
                query: kw,
                regionCode: '',
                order: 'relevance',
                maxResults: 50,
                dateWindow: 'all',
                appendMode: true,
              })
            }
            onOpenMarketOpportunityMap={() => setCurrentTab('market')}
            onOpenSponsoredMentions={() => {
              setMentionsInitialMode('sponsored');
              setCurrentTab('mentions');
            }}
          />
        )}
        {currentTab === 'leads' && <ApprovedContactsView onNotify={showToast} />}
        {currentTab === 'mentions' && (
          <MentionsView
            mentions={mentions}
            mentionsCount={mentions.length}
            initialMode={mentionsInitialMode}
            onCopySnippet={(snippet) => {
              navigator.clipboard.writeText(snippet);
              showToast('Copied sponsor disclosure snippet!');
            }}
            onBulkSaveToReport={handleBulkSaveMentionsToReport}
            onExportSelectedMentionsCsv={(sel) => handleExportMentionsCsv(sel, lastQuery || 'selected_videos')}
          />
        )}
        {currentTab === 'market' && (
          <MarketView
            leads={leads}
            mentions={mentions}
            quotas={quotas}
            cpmSettings={cpmSettings}
            onJumpToUntapped={() => {
              setMentionsInitialMode('untapped');
              setCurrentTab('mentions');
            }}
            onExportOpportunityCsv={handleExportOpportunityCsv}
            onToggleVerifiedRoster={handleToggleVerifiedRoster}
          />
        )}
        {currentTab === 'queue' && (
          <QueueView
            queue={apiQueue}
            rateLimits={rateLimits}
            integrationStatus={integrationStatus}
            onAddQueueTask={handleAddQueueTask}
            onRetryTask={handleRetryQueueTask}
          />
        )}
        {currentTab === 'strategy' && (
          <StrategyView strategies={strategies} onActivateAndSearch={handleActivateStrategyAndSearch} />
        )}
        {currentTab === 'ai' && <ChatView onNotify={showToast} />}
        {currentTab === 'reports' && (
          <ReportsView
            leads={leads}
            mentions={mentions}
            savedReports={savedReports}
            activeReportId={activeReportId}
            lastQuery={lastQuery}
            onSelectReport={setActiveReportId}
            onGenerateAndSaveReport={handleGenerateAndSaveReport}
            onCreateDualComparisonReports={handleCreateDualComparisonReports}
            onExportOpportunityCsv={handleExportOpportunityCsv}
            onDeleteReport={(id) => {
              // Archive, never destroy. The report moves to the archive list,
              // which has no removal path anywhere in the app.
              const target = savedReports.find((r) => r.id === id);
              if (target) {
                setArchivedReports((prev) => [
                  { ...target, archivedAt: new Date().toISOString() } as SavedReport,
                  ...prev,
                ]);
              }
              setSavedReports((prev) => prev.filter((r) => r.id !== id));
              if (activeReportId === id) setActiveReportId(null);
              showToast('Report archived \u2014 it is retained and can be restored.', 'info');
            }}
            onArchiveToDrive={async (id) => {
              const target = savedReports.find((r) => r.id === id);
              if (!target) return { ok: false, error: 'That report is no longer in the library.' };

              // Mark the attempt in-flight so the UI can show a spinner and so a
              // second click cannot start a duplicate upload.
              setSavedReports((prev) =>
                prev.map((r) => (r.id === id ? { ...r, driveStatus: 'uploading' as const } : r))
              );

              try {
                const { res, data } = await apiFetchJson('/api/reports/archive-drive', {
                  method: 'POST',
                  body: JSON.stringify({ reportId: id, report: target }),
                });

                if (res.ok && data?.success && data.fileId) {
                  setSavedReports((prev) =>
                    prev.map((r) =>
                      r.id === id
                        ? {
                            ...r,
                            driveStatus: 'archived' as const,
                            driveFileId: String(data.fileId),
                            driveLink: data.webViewLink ? String(data.webViewLink) : undefined,
                            driveArchivedAt: new Date().toISOString(),
                            driveError: undefined,
                          }
                        : r
                    )
                  );
                  showToast('Report archived to Google Drive. You can now delete the local copy.');
                  return { ok: true };
                }

                // Explicit failure state. The local copy is untouched, so nothing
                // is lost — the user is told exactly why the archive did not happen.
                const message = data?.error || `Drive archive failed (HTTP ${res.status}).`;
                setSavedReports((prev) =>
                  prev.map((r) =>
                    r.id === id ? { ...r, driveStatus: 'failed' as const, driveError: message } : r
                  )
                );
                return { ok: false, error: message };
              } catch (err: any) {
                const message = err?.message || 'Network error while archiving to Google Drive.';
                setSavedReports((prev) =>
                  prev.map((r) =>
                    r.id === id ? { ...r, driveStatus: 'failed' as const, driveError: message } : r
                  )
                );
                return { ok: false, error: message };
              }
            }}
            onDeleteLocalCopy={(id) => {
              // The ONLY path that removes a report from the live list after an
              // archive. Guarded on a confirmed Drive file id: without an
              // off-device copy this is a no-op, so space can never be freed at
              // the cost of the only copy.
              const target = savedReports.find((r) => r.id === id);
              if (!target) return;
              if (target.driveStatus !== 'archived' || !target.driveFileId) {
                showToast('Archive this report to Drive before deleting the local copy.', 'bad');
                return;
              }
              setSavedReports((prev) => prev.filter((r) => r.id !== id));
              if (activeReportId === id) setActiveReportId(null);
              showToast('Local copy deleted. The report is kept in Google Drive and can be recalled.');
            }}
            onRecallFromDrive={async (fileId) => {
              try {
                const { res, data } = await apiFetchJson(
                  `/api/reports/drive-archive/${encodeURIComponent(fileId)}`
                );
                if (!res.ok || !data?.success || !data.report) {
                  return { ok: false, error: data?.error || `Recall failed (HTTP ${res.status}).` };
                }
                const recalled = data.report as SavedReport;
                // Give the recalled copy a fresh local identity so it does not
                // collide with a report that was re-created in the meantime.
                const restored: SavedReport = {
                  ...recalled,
                  id: recalled.id || `rep_recalled_${Date.now()}`,
                  driveStatus: 'archived',
                  driveFileId: fileId,
                  driveLink: data.file?.webViewLink,
                  driveArchivedAt: data.exportedAt || new Date().toISOString(),
                };
                setSavedReports((prev) => {
                  if (prev.some((r) => r.id === restored.id)) return prev;
                  return [restored, ...prev];
                });
                setActiveReportId(restored.id);
                setCurrentTab('reports');
                showToast(`Recalled "${restored.title}" from Google Drive.`);
                return { ok: true };
              } catch (err: any) {
                return { ok: false, error: err?.message || 'Network error while recalling from Drive.' };
              }
            }}
            archivedReports={archivedReports}
            onRestoreReport={(id) => {
              const target = archivedReports.find((r) => r.id === id);
              if (!target) return;
              setSavedReports((prev) => [target, ...prev]);
              setArchivedReports((prev) => prev.filter((r) => r.id !== id));
              showToast('Report restored from archive.');
            }}
            onExportReportCsv={(rep) => {
              if (rep.mentions.length > 0) {
                handleExportMentionsCsv(rep.mentions, rep.title);
              } else {
                handleExportLeadsCsv(rep.leads, rep.title);
              }
            }}
            onExportSessionCsv={() => handleExportLeadsCsv(leads, lastQuery || 'session_results')}
            onCopyShareReport={(rep) => {
              const shareText = `${rep.title}\nCategory: ${rep.category} | Channels: ${rep.channelsCount} | Videos: ${
                rep.videosCount
              } | Total Views: ${rep.totalViews.toLocaleString()}\n\n${rep.markdown}`;
              navigator.clipboard.writeText(shareText).then(() => {
                showToast(`Shareable summary for "${rep.title}" copied to clipboard!`);
              });
            }}
            onNotify={showToast}
          />
        )}
        {currentTab === 'intel' && (
          <AudienceIntelView
            leads={leads}
            mentions={mentions}
            lastQuery={lastQuery}
            onNotify={showToast}
          />
        )}
        {currentTab === 'opportunities' && (
          <OpportunityWorkspaceView
            leads={leads}
            mentions={mentions}
            onNotify={showToast}
          />
        )}
        {currentTab === 'approve' && <OutreachApprovalView onNotify={showToast} />}
        {currentTab === 'settings' && (
          <SettingsView
            cpmSettings={cpmSettings}
            onSaveCpm={(newCpm) => {
              setCpmSettings(newCpm);
              showToast('CPM valuation benchmarks updated!');
            }}
            integrationStatus={integrationStatus}
            onRefreshStatus={refreshIntegrationStatus}
            onNotify={showToast}
            authStatus={authStatus}
            onAuthTokenUpdated={(token, nextStatus) => {
              setAdminAuthToken(token);
              setAuthStatus((prev) => ({
                configured: nextStatus.configured ?? prev?.configured ?? true,
                source: nextStatus.source ?? prev?.source ?? 'claimed',
                hasResetCode: nextStatus.hasResetCode ?? prev?.hasResetCode ?? false,
                authenticated: true,
              }));
            }}
            onLockApp={handleLockApp}
            onResetToSetup={handleResetToSetup}
          />
        )}
      </main>

      <footer className="border-t border-slate-800/70 bg-slate-950/90 mt-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-400">
          <div>
            Evergreen Intel Engine · Public commercial activity &amp; creator intelligence
          </div>
          <div className="font-semibold text-slate-300">
            Created by OLANREWAJU SODIQ
          </div>
        </div>
      </footer>

      <ToastContainer toasts={toasts} />
    </div>
  );
}
