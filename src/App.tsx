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
import { LeadsView } from './components/LeadsView';
import { MentionsView } from './components/MentionsView';
import { MarketView, matchesDateWindow } from './components/MarketView';
import { QueueView } from './components/QueueView';
import { StrategyView } from './components/StrategyView';
import { AiStudioView } from './components/AiStudioView';
import { ReportsView } from './components/ReportsView';
import { OutreachView, OutreachItem } from './components/OutreachView';
import { SettingsView } from './components/SettingsView';
import { ChatView } from './components/ChatView';
import { OutreachApprovalView } from './components/OutreachApprovalView';
import { AdminLockScreen } from './components/AdminLockScreen';
import { ToastContainer, ToastMessage } from './components/Toast';
import {
  apiFetchJson,
  clearAdminAuthToken,
  setAdminAuthToken,
  setOnAuthRequiredHandler,
} from './utils/apiFetch';
import { ChannelOpportunityRow, normalizeSignalType, isCommercialSignal, reclassifyExcludedToUnsponsored } from './utils/intelligence';
import { formatApiTimestampUtc } from './utils/visualGenerator';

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
  const [leads, setLeads] = useState<Lead[]>(() => {
    try {
      const saved = localStorage.getItem('evergreen_live_leads_v2');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [mentions, setMentions] = useState<Mention[]>(() => {
    try {
      const saved = localStorage.getItem('evergreen_live_mentions_v2');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [savedReports, setSavedReports] = useState<SavedReport[]>(() => {
    try {
      const saved = localStorage.getItem('evergreen_saved_reports_v1');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [activeReportId, setActiveReportId] = useState<string | null>(null);

  const [strategies, setStrategies] = useState<StrategyPack[]>(defaultStrategyPacks);
  const [outreachQueue, setOutreachQueue] = useState<OutreachItem[]>([]);
  const [outreachInitialMode, setOutreachInitialMode] = useState<'creators' | 'brands'>('creators');
  const [outreachTargetBrand, setOutreachTargetBrand] = useState<string>('');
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

  useEffect(() => {
    localStorage.setItem('evergreen_live_leads_v2', JSON.stringify(leads));
  }, [leads]);

  useEffect(() => {
    localStorage.setItem('evergreen_live_mentions_v2', JSON.stringify(mentions));
  }, [mentions]);

  useEffect(() => {
    localStorage.setItem('evergreen_saved_reports_v1', JSON.stringify(savedReports));
  }, [savedReports]);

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

  const computeSuggestedRate = (lead: Lead) => {
    if (lead.regionTier === 2) return 'Tier 2 CPM Benchmark (Reference Only)';
    if (lead.regionTier === 3) return 'Tier 3 CPM Benchmark (Reference Only)';
    return 'Tier 1 CPM Benchmark (Reference Only)';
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
      const incomingMentions: Mention[] = data.mentions || [];

      let addedMentionsCount = incomingMentions.length;
      let totalPoolMentions = incomingMentions.length;

      if (appendMode) {
        const existingVideoIds = new Set(mentions.map((m) => m.videoId));
        const newMentions = incomingMentions.filter((m) => !existingVideoIds.has(m.videoId));
        addedMentionsCount = newMentions.length;
        const mergedMentions = [...mentions, ...newMentions];
        totalPoolMentions = mergedMentions.length;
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
    showToast('Reset accumulated video & channel pool.', 'info');
  };

  // Enrich single lead via Tavily / Grounded Search
  const enrichSingleLeadInternal = async (
    leadId: string,
    channelName: string,
    handle: string,
    silent = false
  ): Promise<boolean> => {
    try {
      const { data } = await apiFetchJson('/api/enrich', {
        method: 'POST',
        body: JSON.stringify({ channelId: leadId, channelName, handle }),
      });
      if (data.queue) setApiQueue(data.queue);
      if (data.rateLimits) setRateLimits(data.rateLimits);

      if (data.success && data.found && data.email) {
        setLeads((prev) =>
          prev.map((l) =>
            l.id === leadId
              ? {
                  ...l,
                  email: data.email,
                  emailConfidence: data.confidence,
                  accessibility: 'Email Found',
                }
              : l
          )
        );
        if (!silent) {
          showToast(`Verified email found for ${channelName}: ${data.email}`, 'good');
        }
        return true;
      } else {
        if (!silent) {
          showToast(
            data.confidence || `No public email published for ${channelName} — use the Video Comment Draft.`,
            'info'
          );
        }
        return false;
      }
    } catch (err: any) {
      if (!silent) {
        showToast(err.message || 'Contact enrichment request failed', 'bad');
      }
      return false;
    }
  };

  const handleEnrichLead = async (leadId: string, channelName: string, handle: string): Promise<void> => {
    await enrichSingleLeadInternal(leadId, channelName, handle, false);
  };

  const handleBulkEnrich = async (selectedLeads: Lead[]): Promise<void> => {
    const targets = selectedLeads.filter((l) => !l.email);
    if (targets.length === 0) {
      showToast('All selected channels already have a verified email.', 'info');
      return;
    }

    let foundCount = 0;
    const batchSize = 2;
    for (let i = 0; i < targets.length; i += batchSize) {
      const batch = targets.slice(i, i + batchSize);
      const results = await Promise.all(
        batch.map((t) => enrichSingleLeadInternal(t.id, t.channelName, t.handle, true))
      );
      foundCount += results.filter(Boolean).length;
    }

    if (foundCount > 0) {
      showToast(`Verified ${foundCount} email(s) across ${targets.length} channels!`, 'good');
    } else {
      showToast(
        `Scanned ${targets.length} channel(s) — no new public emails published; use Video Comment Drafts.`,
        'info'
      );
    }
  };

  const handleQueueOutreach = (lead: Lead, customNote?: string) => {
    if (outreachQueue.some((item) => item.id === lead.id)) {
      showToast(`${lead.channelName} is already in the outreach queue.`, 'info');
      return;
    }

    setOutreachQueue((prev) => [
      ...prev,
      {
        ...lead,
        suggestedRate: computeSuggestedRate(lead),
        confidence: customNote || lead.emailConfidence || 'Comment Outreach Ready',
      },
    ]);
    setFunnelStage(3);
    showToast(`Added ${lead.channelName} to outreach queue!`, 'good');
  };

  const handleBulkQueueOutreach = (selectedLeads: Lead[], bundleLabel?: string) => {
    const existingIds = new Set(outreachQueue.map((item) => item.id));
    const toAdd: OutreachItem[] = [];
    for (const l of selectedLeads) {
      if (!existingIds.has(l.id)) {
        existingIds.add(l.id);
        toAdd.push({
          ...l,
          suggestedRate: computeSuggestedRate(l),
          confidence: bundleLabel ? `${bundleLabel}` : l.emailConfidence || 'Comment Outreach Ready',
        });
      }
    }
    if (toAdd.length === 0) {
      showToast('All selected channels are already in the outreach queue.', 'info');
      return;
    }
    setOutreachQueue((prev) => [...prev, ...toAdd]);
    setFunnelStage(3);
    setOutreachInitialMode('creators');
    setCurrentTab('outreach');
    showToast(
      bundleLabel
        ? `Bundled ${toAdd.length} agency-linked creator${toAdd.length > 1 ? 's' : ''} (${bundleLabel}) to Outreach!`
        : `Moved ${toAdd.length} creator${toAdd.length > 1 ? 's' : ''} to Outreach Queue!`,
      'good'
    );
  };

  const handleBulkMoveMentionsToOutreach = (selectedMentions: Mention[]) => {
    const existingIds = new Set(outreachQueue.map((i) => i.id));
    const leadById = new Map(leads.map((l) => [l.id, l]));
    const added: OutreachItem[] = [];

    for (const m of selectedMentions) {
      const cid = m.channelId || `chan_${m.videoId}`;
      if (existingIds.has(cid)) continue;
      existingIds.add(cid);

      const matchedLead = leadById.get(cid);
      const baseLead: Lead = matchedLead
        ? {
            ...matchedLead,
            commentDraft: m.commentDraft || matchedLead.commentDraft,
            topVideoUrl: m.videoUrl,
            topVideoTitle: m.videoTitle,
            hasAdsOrMonetization: matchedLead.hasAdsOrMonetization ?? m.hasAdsOrMonetization,
            isHighRisk: hasHighRiskKeyword(m.videoTitle || ''),
          }
        : {
            id: cid,
            channelName: m.channelName,
            handle: `@${m.channelName.replace(/\s+/g, '').toLowerCase()}`,
            subscribers: 0,
            dailyViews: m.dailyViews || 0,
            monthlyViews: (m.dailyViews || 0) * 30,
            engagementRate: 0,
            regionTier: 1,
            country: 'US',
            commercialIntent: m.hasAdsOrMonetization ? 'Monetized' : 'No Ads / Eligible for Sponsor Roster',
            accessibility: 'No Email',
            email: null,
            emailConfidence: null,
            score: m.evergreenScore || 85,
            niche: m.category || lastQuery || 'YouTube',
            verifiedMentions: m.hasAdsOrMonetization ? 1 : 0,
            activeSponsors: m.brand && m.brand !== 'None (No Ads)' ? [m.brand] : [],
            primaryType: m.type,
            hasAdsOrMonetization: m.hasAdsOrMonetization,
            isUntappedEvergreen: m.isUntappedEvergreen,
            evergreenScore: m.evergreenScore,
            isHighRisk: hasHighRiskKeyword(m.videoTitle || ''),
            topVideoId: m.videoId,
            topVideoTitle: m.videoTitle,
            topVideoUrl: m.videoUrl,
            commentDraft: m.commentDraft,
          };

      added.push({
        ...baseLead,
        suggestedRate: computeSuggestedRate(baseLead),
        confidence: baseLead.emailConfidence || 'Comment Outreach Ready',
      });
    }

    if (added.length === 0) {
      showToast('Channels for all selected videos are already in Outreach Queue.', 'info');
      return;
    }

    setOutreachQueue((prev) => [...prev, ...added]);
    setFunnelStage(3);
    setOutreachInitialMode('creators');
    setCurrentTab('outreach');
    showToast(`Moved ${added.length} creator${added.length > 1 ? 's' : ''} (with comment drafts) to Outreach!`);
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
        lt ? lt.consistency : 'not_scanned',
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
      'Comment Outreach Draft',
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
      m.commentDraft,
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
    try {
      const { data } = await apiFetchJson('/api/reports/generate', {
        method: 'POST',
        body: JSON.stringify({
          query: category,
          reportTitle: title,
          capturedAtUtc,
          leads: subLeads.length > 0 ? subLeads : leads.slice(0, 20),
          mentions: subMentions,
          searchConfig: lastSearchConfig,
        }),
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
    } catch {
      // fallback below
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
      leads: subLeads,
      mentions: serverMentions || subMentions,
      canonical: serverCanonical || undefined,
    };

    setSavedReports((prev) => [newReport, ...prev]);
    setActiveReportId(newReport.id);
    setFunnelStage(4);
    setCurrentTab('reports');
    showToast(`Saved report "${title}"!`);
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

  const handleQueueOpportunityRows = (rows: ChannelOpportunityRow[], label: string) => {
    const convertedLeads: Lead[] = rows.map((row) =>
      row.matchedLead
        ? {
            ...row.matchedLead,
            hasAdsOrMonetization: row.segment !== 'no_detected_ads',
            isHighRisk: hasHighRiskKeyword(row.topVideoTitle || ''),
          }
        : {
            id: row.channelId,
            channelName: row.channelName,
            handle: row.handle,
            subscribers: row.subscribers,
            dailyViews: row.dailyViews,
            monthlyViews: row.dailyViews * 30,
            engagementRate: 0,
            regionTier: row.regionTier,
            country: row.country,
            commercialIntent:
              row.segment === 'no_detected_ads'
                ? 'No Detected Commercial Placements'
                : row.segment === 'overlapping_hybrid'
                ? 'Hybrid: Proven Sponsor + Open Slot'
                : 'Established Commercial Reach',
            accessibility: row.email ? 'Email Found' : 'No Email',
            email: row.email,
            emailConfidence: row.email ? 'From Discovery Dataset' : null,
            score: 85,
            niche: lastQuery || 'YouTube',
            verifiedMentions: row.adSpendVideos,
            activeSponsors: row.detectedBrands,
            primaryType: row.adSpendVideos > 0 ? 'sponsored_video' : 'unsponsored',
            hasAdsOrMonetization: row.segment !== 'no_detected_ads',
            isUntappedEvergreen: row.untappedVideos > 0,
            isHighRisk: hasHighRiskKeyword(row.topVideoTitle || ''),
            topVideoTitle: row.topVideoTitle,
            topVideoUrl: row.topUntappedVideoUrl || row.topVideoUrl,
          }
    );
    handleBulkQueueOutreach(convertedLeads, label);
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

  const handleBulkSaveLeadsToReport = (selectedLeads: Lead[], label: string) => {
    const idSet = new Set(selectedLeads.map((l) => l.id));
    const nameSet = new Set(selectedLeads.map((l) => l.channelName));
    const matchedMentions = mentions.filter((m) => (m.channelId && idSet.has(m.channelId)) || nameSet.has(m.channelName));
    saveCustomSubsetReport({
      title: `${label} (${selectedLeads.length} Creators)`,
      reportType: 'custom_selection',
      category: label,
      subLeads: selectedLeads,
      subMentions: matchedMentions,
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

  const handleActivateStrategyAndSearch = (pack: StrategyPack) => {
    setStrategies((prev) => prev.map((s) => ({ ...s, isActive: s.id === pack.id })));
    const firstKeyword = pack.keywords[0] || pack.niche;
    const region = pack.locations[0] || '';
    handleRunFreshSearch({
      query: firstKeyword,
      regionCode: region,
      order: 'relevance',
      maxResults: 50,
      dateWindow: 'all',
      appendMode: true,
    });
  };

  const handleFunnelStageClick = (stage: number) => {
    setFunnelStage(stage);
    if (stage === 1) setCurrentTab('dashboard');
    if (stage === 2) setCurrentTab('mentions');
    if (stage === 3) setCurrentTab('outreach');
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
      </>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-blue-600 selection:text-white">
      <Header
        currentTab={currentTab}
        onTabChange={setCurrentTab}
        isOnline={isOnline}
        outreachCount={outreachQueue.length}
        onInstallClick={handleInstallClick}
        canInstall={Boolean(deferredPrompt)}
        onLockApp={handleLockApp}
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
        {currentTab === 'leads' && (
          <LeadsView
            leads={leads}
            cpmSettings={cpmSettings}
            onEnrich={handleEnrichLead}
            onBulkEnrich={handleBulkEnrich}
            onQueueOutreach={handleQueueOutreach}
            onBulkQueueOutreach={handleBulkQueueOutreach}
            onBulkExportLeadsCsv={handleExportLeadsCsv}
            onBulkSaveLeadsToReport={handleBulkSaveLeadsToReport}
          />
        )}
        {currentTab === 'mentions' && (
          <MentionsView
            mentions={mentions}
            mentionsCount={mentions.length}
            initialMode={mentionsInitialMode}
            onCopySnippet={(snippet) => {
              navigator.clipboard.writeText(snippet);
              showToast('Copied sponsor disclosure snippet!');
            }}
            onUpdateCommentDraft={(mentionId, draft) => {
              setMentions((prev) => prev.map((m) => (m.id === mentionId ? { ...m, commentDraft: draft } : m)));
            }}
            onCopyCommentDraft={(draft, channelName) => {
              navigator.clipboard.writeText(draft);
              showToast(`Cold outreach comment for ${channelName} copied! Paste it in the linked video.`);
            }}
            onBulkMoveToOutreach={handleBulkMoveMentionsToOutreach}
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
            onJumpToBrandPitch={(brandName) => {
              setOutreachTargetBrand(brandName || '');
              setOutreachInitialMode('brands');
              setCurrentTab('outreach');
            }}
            onQueueOpportunityRows={handleQueueOpportunityRows}
            onExportOpportunityCsv={handleExportOpportunityCsv}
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
            onQueueOpportunityRows={handleQueueOpportunityRows}
            onExportOpportunityCsv={handleExportOpportunityCsv}
            onDeleteReport={(id) => {
              setSavedReports((prev) => prev.filter((r) => r.id !== id));
              if (activeReportId === id) setActiveReportId(null);
              showToast('Deleted saved report.', 'info');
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
        {currentTab === 'outreach' && (
          <OutreachView
            queue={outreachQueue}
            leads={leads}
            mentions={mentions}
            initialMode={outreachInitialMode}
            initialTargetBrand={outreachTargetBrand}
            onRemove={(idx) => {
              setOutreachQueue((prev) => prev.filter((_, i) => i !== idx));
              showToast('Removed channel from outreach queue', 'info');
            }}
            onMarkCommented={(idx) => {
              const item = outreachQueue[idx];
              setOutreachQueue((prev) => prev.filter((_, i) => i !== idx));
              // Mark the corresponding lead as commented so it reflects in the Leads view.
              if (item) {
                setLeads((prev) =>
                  prev.map((l) =>
                    l.channelName === item.channelName
                      ? { ...l, commented: true, commentedAt: new Date().toISOString() }
                      : l
                  )
                );
              }
              showToast('Lead marked as commented and moved from queue', 'good');
            }}
            onCopyPitch={(item) => {
              const isUntapped = !item.hasAdsOrMonetization;
              const text = isUntapped
                ? `Subject: Sponsor Roster Eligibility — ${item.channelName}\n\nHi ${item.channelName} Team,\n\nReally enjoyed "${
                    item.topVideoTitle || item.niche
                  }" (${item.topVideoUrl || ''}). Because of your strong organic views without an active sponsor, we'd love to add your channel to our vetted roster of creators eligible for paid brand sponsorships. Could you share your preferred contact or media kit?\n\nBest regards,\nPartnerships Team`
                : `Subject: Sponsorship Inquiry — ${item.channelName}\n\nHi ${item.channelName} Team,\n\nWatched your video "${
                    item.topVideoTitle || item.niche
                  }" (${item.topVideoUrl || ''}). We're booking upcoming sponsor integrations and would love to add your channel to our active sponsor roster—could you share your current rate sheet?\n\nBest regards,\nPartnerships Team`;
              navigator.clipboard.writeText(text).then(() => {
                showToast(`Email pitch for ${item.channelName} copied!`);
              });
            }}
            onCopyCommentDraft={(draft, channelName) => {
              navigator.clipboard.writeText(draft);
              showToast(`Comment draft for ${channelName} copied! Paste it in the linked video.`);
            }}
            onUpdateQueueComment={(idx, draft) => {
              setOutreachQueue((prev) => prev.map((item, i) => (i === idx ? { ...item, commentDraft: draft } : item)));
            }}
            onExportBrandPackageCsv={(brandName, targetVideos) =>
              handleExportMentionsCsv(targetVideos, `brand_pitch_${brandName}`)
            }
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
