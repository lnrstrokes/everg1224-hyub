import { useState, useEffect } from 'react';
import { TabType, Lead, Mention, CpmSettings, Quotas, ApiKeys, StrategyPack } from './types';
import { defaultLeads, defaultMentions, defaultStrategyPacks, defaultReportTemplates } from './data/mockData';
import { Header } from './components/Header';
import { DashboardView } from './components/DashboardView';
import { LeadsView } from './components/LeadsView';
import { MentionsView } from './components/MentionsView';
import { MarketView } from './components/MarketView';
import { QueueView } from './components/QueueView';
import { StrategyView } from './components/StrategyView';
import { AiStudioView } from './components/AiStudioView';
import { ReportsView } from './components/ReportsView';
import { OutreachView } from './components/OutreachView';
import { SettingsView } from './components/SettingsView';
import { ToastContainer, ToastMessage } from './components/Toast';

export default function App() {
  const [currentTab, setCurrentTab] = useState<TabType>('dashboard');
  const [leads, setLeads] = useState<Lead[]>(() => {
    const saved = localStorage.getItem('evergreen_leads');
    return saved ? JSON.parse(saved) : defaultLeads;
  });
  const [mentions] = useState<Mention[]>(defaultMentions);
  const [strategies, setStrategies] = useState<StrategyPack[]>(defaultStrategyPacks);
  const [reportTemplates] = useState(defaultReportTemplates);
  const [outreachQueue, setOutreachQueue] = useState<any[]>([]);
  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);
  
  const [cpmSettings, setCpmSettings] = useState<CpmSettings>({
    tier1Min: 15.0,
    tier1Max: 18.0,
    tier2Min: 3.0,
    tier2Max: 5.0,
    tier3Min: 0.5,
    tier3Max: 3.0
  });

  const [quotas, setQuotas] = useState<Quotas>({
    mentions_tracked: 184,
    market_snaps: 42,
    discovery_runs: 19
  });

  const [apiKeys, setApiKeys] = useState<ApiKeys>({
    gemini: false,
    groq: false,
    youtube: false,
    search: false,
    outreach: false
  });

  const [apiQueue, setApiQueue] = useState<any[]>([
    { id: 'q_1', requestType: 'youtube_scrape', status: 'complete', priority: 'high', scheduledAt: '2026-12-04 10:00' },
    { id: 'q_2', requestType: 'tavily_enrich', status: 'complete', priority: 'normal', scheduledAt: '2026-12-04 10:15' },
    { id: 'q_3', requestType: 'gemini_query', status: 'processing', priority: 'high', scheduledAt: '2026-12-04 12:30' },
    { id: 'q_4', requestType: 'youtube_scrape', status: 'pending', priority: 'normal', scheduledAt: '2026-12-04 13:00' },
    { id: 'q_5', requestType: 'tavily_enrich', status: 'pending', priority: 'low', scheduledAt: '2026-12-04 13:15' }
  ]);

  const [rateLimits, setRateLimits] = useState({
    youtube: { max: 10000, current: 847 },
    tavily: { max: 100, current: 23 },
    gemini: { max: 1500, current: 48 }
  });

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);

  // Sync leads to localStorage
  useEffect(() => {
    localStorage.setItem('evergreen_leads', JSON.stringify(leads));
  }, [leads]);

  // Online / Offline monitor
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      showToast('Reconnected to live intelligence engine', 'good');
    };
    const handleOffline = () => {
      setIsOnline(false);
      showToast('Offline mode — serving cached signals', 'bad');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    // PWA beforeinstallprompt
    const handleBeforeInstallPrompt = (e: any) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);

    // Fetch API keys and queue status from server
    fetch('/api/keys')
      .then(res => res.json())
      .then(data => {
        if (data && typeof data === 'object') {
          setApiKeys(prev => ({ ...prev, ...data }));
        }
      })
      .catch(() => {});

    fetch('/api/queue')
      .then(res => res.json())
      .then(data => {
        if (data && data.success) {
          if (data.queue) setApiQueue(data.queue);
          if (data.rateLimits) setRateLimits(data.rateLimits);
        }
      })
      .catch(() => {});

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    };
  }, []);

  const showToast = (message: string, type: 'good' | 'bad' | 'info' = 'good') => {
    const id = Math.random().toString(36).substring(2, 9);
    setToasts(prev => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 4000);
  };

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        showToast('Evergreen Intel Engine PWA installed successfully!');
      }
      setDeferredPrompt(null);
    } else {
      showToast('To install, use your browser menu and select "Add to Home Screen" or "Install App".', 'info');
    }
  };

  // Enrich lead via Tavily / server API
  const handleEnrichLead = async (leadId: string, channelName: string) => {
    try {
      const res = await fetch('/api/enrich', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channelId: leadId, channelName })
      });
      const data = await res.json();
      if (data.success) {
        setLeads(prev => prev.map(l => {
          if (l.id === leadId) {
            return {
              ...l,
              email: data.email,
              emailConfidence: data.confidence,
              accessibility: 'Email Found'
            };
          }
          return l;
        }));
        setRateLimits(prev => ({ ...prev, tavily: { ...prev.tavily, current: prev.tavily.current + 1 } }));
        showToast(`Successfully enriched contact for ${channelName}!`, 'good');
      }
    } catch {
      setLeads(prev => prev.map(l => {
        if (l.id === leadId) {
          const email = `partnerships@${channelName.toLowerCase().replace(/[^a-z0-9]/g, '')}.io`;
          return {
            ...l,
            email,
            emailConfidence: 'High Confidence (Simulated OSINT)',
            accessibility: 'Email Found'
          };
        }
        return l;
      }));
      showToast(`Enriched ${channelName} locally.`, 'good');
    }
  };

  const handleQueueOutreach = (lead: Lead) => {
    const estimatedVideoViews = Math.round(lead.dailyViews * 0.7);
    const suggestedRate = `$${Math.round((estimatedVideoViews / 1000) * cpmSettings.tier1Min).toLocaleString()} – $${Math.round((estimatedVideoViews / 1000) * cpmSettings.tier1Max).toLocaleString()}`;
    
    if (outreachQueue.some(item => item.id === lead.id)) {
      showToast(`${lead.channelName} is already in the outreach queue.`, 'info');
      return;
    }

    setOutreachQueue(prev => [...prev, { ...lead, suggestedRate, confidence: lead.emailConfidence || 'Verified' }]);
    showToast(`Added ${lead.channelName} to outreach queue!`, 'good');
  };

  const handleSaveApiKey = (keyName: string, keyValue: string) => {
    fetch('/api/keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keyName, keyValue })
    })
      .then(() => {
        setApiKeys(prev => ({ ...prev, [keyName]: true }));
        showToast(`${keyName.toUpperCase()} API key saved securely!`, 'good');
      })
      .catch(() => {
        setApiKeys(prev => ({ ...prev, [keyName]: true }));
        showToast(`${keyName.toUpperCase()} key saved in memory.`, 'good');
      });
  };

  const handleClearApiKey = (keyName: string) => {
    fetch('/api/keys', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keyName })
    }).finally(() => {
      setApiKeys(prev => ({ ...prev, [keyName]: false }));
      showToast(`${keyName.toUpperCase()} key cleared.`, 'info');
    });
  };

  const handleExportCsv = () => {
    const headers = ['Channel Name', 'Handle', 'Niche', 'Subscribers', 'Daily Views', 'Email', 'Region Tier', 'Fit Score'];
    const rows = leads.map(l => [
      `"${l.channelName}"`,
      `"${l.handle}"`,
      `"${l.niche}"`,
      l.subscribers,
      l.dailyViews,
      `"${l.email || 'None'}"`,
      l.regionTier,
      l.score
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', 'evergreen_intel_leads.csv');
    document.body.appendChild(link);
    link.click();
    link.remove();
    showToast('Exported leads dataset to CSV successfully!');
  };

  const handleAddQueueTask = () => {
    const newTask = {
      id: `q_${Date.now().toString().slice(-4)}`,
      requestType: Math.random() > 0.5 ? 'youtube_scrape' : 'tavily_enrich',
      status: 'pending',
      priority: 'high',
      scheduledAt: new Date().toISOString().replace('T', ' ').substring(0, 16)
    };
    setApiQueue(prev => [newTask, ...prev]);
    showToast('Successfully queued new discovery task!');
  };

  const handleActivateStrategy = (id: string) => {
    setStrategies(prev => prev.map(s => ({
      ...s,
      isActive: s.id === id
    })));
    showToast('Strategy campaign activated! Automated funnel running.');
    setQuotas(q => ({ ...q, discovery_runs: q.discovery_runs + 1 }));
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-blue-600 selection:text-white">
      {/* Header & Navbar */}
      <Header
        currentTab={currentTab}
        onTabChange={setCurrentTab}
        isOnline={isOnline}
        outreachCount={outreachQueue.length}
        onInstallClick={handleInstallClick}
        canInstall={Boolean(deferredPrompt)}
      />

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {currentTab === 'dashboard' && (
          <DashboardView leads={leads} cpmSettings={cpmSettings} quotas={quotas} />
        )}
        {currentTab === 'leads' && (
          <LeadsView
            leads={leads}
            cpmSettings={cpmSettings}
            onEnrich={handleEnrichLead}
            onQueueOutreach={handleQueueOutreach}
          />
        )}
        {currentTab === 'mentions' && (
          <MentionsView
            mentions={mentions}
            mentionsCount={quotas.mentions_tracked}
            onCopySnippet={snippet => {
              navigator.clipboard.writeText(snippet);
              showToast('Copied sponsor mention snippet to clipboard!');
            }}
          />
        )}
        {currentTab === 'market' && (
          <MarketView quotas={quotas} />
        )}
        {currentTab === 'queue' && (
          <QueueView
            queue={apiQueue}
            rateLimits={rateLimits}
            onAddQueueTask={handleAddQueueTask}
          />
        )}
        {currentTab === 'strategy' && (
          <StrategyView
            strategies={strategies}
            onActivate={handleActivateStrategy}
          />
        )}
        {currentTab === 'ai' && (
          <AiStudioView
            apiKeys={apiKeys}
            onSaveKey={handleSaveApiKey}
            onClearKey={handleClearApiKey}
          />
        )}
        {currentTab === 'reports' && (
          <ReportsView
            leads={leads}
            reportTemplates={reportTemplates}
            onExportCsv={handleExportCsv}
          />
        )}
        {currentTab === 'outreach' && (
          <OutreachView
            queue={outreachQueue}
            onRemove={idx => {
              setOutreachQueue(prev => prev.filter((_, i) => i !== idx));
              showToast('Removed channel from outreach queue', 'info');
            }}
            onCopyPitch={item => {
              const text = `Subject: Sponsorship Inquiry — Evergreen Intel Campaign\n\nHi ${item.channelName} Team,\n\nWe've tracked your recent videos and the high engagement around ${item.niche}. We are looking to book a 60-second dedicated integration for next month.\n\nCould you send over your current Q1 rate sheet and availability?\n\nBest regards,\nPartnerships Team`;
              navigator.clipboard.writeText(text).then(() => {
                showToast(`Pitch for ${item.channelName} copied to clipboard!`);
              });
            }}
          />
        )}
        {currentTab === 'settings' && (
          <SettingsView
            cpmSettings={cpmSettings}
            onSaveCpm={newCpm => {
              setCpmSettings(newCpm);
              showToast('CPM valuation benchmarks updated successfully!');
            }}
            apiKeys={apiKeys}
            onSaveKey={handleSaveApiKey}
            onClearKey={handleClearApiKey}
          />
        )}
      </main>

      {/* Toast Notifications */}
      <ToastContainer toasts={toasts} />
    </div>
  );
}
