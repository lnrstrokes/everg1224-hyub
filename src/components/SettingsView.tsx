import React, { useState } from 'react';
import { ApiCredentialsConfig, CpmSettings, IntegrationStatus } from '../types';
import {
  DEFAULT_API_CREDENTIALS,
  loadStoredCredentials,
  saveStoredCredentials,
} from '../utils/apiFetch';
import {
  Settings,
  Sliders,
  Save,
  CheckCircle,
  ShieldCheck,
  KeyRound,
  Eye,
  EyeOff,
  RefreshCw,
  Trash2,
} from 'lucide-react';

interface SettingsViewProps {
  cpmSettings: CpmSettings;
  onSaveCpm: (settings: CpmSettings) => void;
  integrationStatus: IntegrationStatus;
  onRefreshStatus: () => Promise<void>;
  onNotify: (msg: string, type?: 'good' | 'bad' | 'info') => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  cpmSettings,
  onSaveCpm,
  integrationStatus,
  onRefreshStatus,
  onNotify,
}) => {
  const [tier1Min, setTier1Min] = useState(cpmSettings.tier1Min);
  const [tier1Max, setTier1Max] = useState(cpmSettings.tier1Max);
  const [tier2Min, setTier2Min] = useState(cpmSettings.tier2Min);
  const [tier2Max, setTier2Max] = useState(cpmSettings.tier2Max);
  const [tier3Min, setTier3Min] = useState(cpmSettings.tier3Min);
  const [tier3Max, setTier3Max] = useState(cpmSettings.tier3Max);

  const [creds, setCreds] = useState<ApiCredentialsConfig>(() => loadStoredCredentials());
  const [showSecrets, setShowSecrets] = useState(false);
  const [verifying, setVerifying] = useState(false);

  const handleSaveCpmClick = () => {
    onSaveCpm({
      tier1Min: Number(tier1Min),
      tier1Max: Number(tier1Max),
      tier2Min: Number(tier2Min),
      tier2Max: Number(tier2Max),
      tier3Min: Number(tier3Min),
      tier3Max: Number(tier3Max),
    });
  };

  const handleSaveAndVerifyKeys = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifying(true);
    try {
      saveStoredCredentials(creds);
      await onRefreshStatus();
      onNotify('API keys saved and verified with backend proxy!', 'good');
    } catch {
      onNotify('Keys saved locally, but status check failed.', 'bad');
    } finally {
      setVerifying(false);
    }
  };

  const handleClearKeys = async () => {
    const empty = { ...DEFAULT_API_CREDENTIALS };
    setCreds(empty);
    saveStoredCredentials(empty);
    await onRefreshStatus();
    onNotify('Cleared custom UI API keys; reverting to server environment variables.', 'info');
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-5 sm:p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Settings className="w-5 h-5 text-slate-300" />
            <h2 className="text-lg sm:text-xl font-bold text-white">Engine Settings, API Keys &amp; CPM Benchmarks</h2>
          </div>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Add or edit your YouTube API key, Partner YouTube API key (2nd quota pool), Gemini, and Tavily credentials, or configure regional CPM rates.
          </p>
        </div>
      </div>

      {/* API Keys & Partner YouTube Quota Manager */}
      <form
        onSubmit={handleSaveAndVerifyKeys}
        className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <KeyRound className="w-5 h-5 text-blue-400" />
              <h3 className="text-base font-bold text-white">API Credentials &amp; Partner YouTube Key Failover</h3>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              Requests are proxied securely through <code className="text-slate-300">/api/*</code>. If your Primary YouTube key hits daily quota or isn&apos;t set in Vercel, searches automatically use your Partner YouTube API Key.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowSecrets(!showSecrets)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-300 hover:text-white shrink-0"
          >
            {showSecrets ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            <span>{showSecrets ? 'Hide Keys' : 'Reveal Keys'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Primary YouTube API Key */}
          <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-white uppercase tracking-wider">Primary YouTube Data API v3</label>
              <span
                className={`text-[11px] font-semibold flex items-center gap-1 ${
                  integrationStatus.youtube ? 'text-emerald-400' : 'text-amber-300'
                }`}
              >
                <CheckCircle className="w-3 h-3" />
                {integrationStatus.youtube ? `Active (${integrationStatus.youtubeSource || 'Ready'})` : 'Not Configured'}
              </span>
            </div>
            <input
              type={showSecrets ? 'text' : 'password'}
              value={creds.youtubeKey}
              onChange={(e) => setCreds((c) => ({ ...c, youtubeKey: e.target.value }))}
              placeholder="AIzaSy... (or leave blank to use Server Env)"
              className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
            />
          </div>

          {/* Partner YouTube API Key */}
          <div className="p-4 rounded-xl bg-slate-950/60 border border-emerald-500/30 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-emerald-300 uppercase tracking-wider">
                Partner YouTube Data API v3 (2nd Key)
              </label>
              <span
                className={`text-[11px] font-semibold flex items-center gap-1 ${
                  integrationStatus.youtubePartner ? 'text-emerald-400' : 'text-slate-400'
                }`}
              >
                <CheckCircle className="w-3 h-3" />
                {integrationStatus.youtubePartner
                  ? `Active (${integrationStatus.youtubePartnerSource || 'Ready'})`
                  : 'Optional Failover'}
              </span>
            </div>
            <input
              type={showSecrets ? 'text' : 'password'}
              value={creds.youtubePartnerKey}
              onChange={(e) => setCreds((c) => ({ ...c, youtubePartnerKey: e.target.value }))}
              placeholder="Partner AIzaSy... key for extra quota & failover"
              className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
            />
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer pt-0.5">
              <input
                type="checkbox"
                checked={creds.preferPartnerYoutube}
                onChange={(e) => setCreds((c) => ({ ...c, preferPartnerYoutube: e.target.checked }))}
                className="rounded border-slate-700 bg-slate-900 text-emerald-500 focus:ring-emerald-500"
              />
              <span>Prioritize Partner YouTube API Key before Primary Key</span>
            </label>
          </div>

          {/* Gemini AI Key */}
          <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-white uppercase tracking-wider">Gemini AI API Key</label>
              <span
                className={`text-[11px] font-semibold flex items-center gap-1 ${
                  integrationStatus.gemini ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                <CheckCircle className="w-3 h-3" />
                {integrationStatus.gemini ? `Active (${integrationStatus.geminiSource || 'Ready'})` : 'Not Configured'}
              </span>
            </div>
            <input
              type={showSecrets ? 'text' : 'password'}
              value={creds.geminiKey}
              onChange={(e) => setCreds((c) => ({ ...c, geminiKey: e.target.value }))}
              placeholder="AIza... (or leave blank if set in Server Secrets)"
              className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
            />
          </div>

          {/* Tavily OSINT Key */}
          <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-white uppercase tracking-wider">Tavily Search Key (Optional)</label>
              <span
                className={`text-[11px] font-semibold flex items-center gap-1 ${
                  integrationStatus.tavily ? 'text-emerald-400' : 'text-slate-400'
                }`}
              >
                <CheckCircle className="w-3 h-3" />
                {integrationStatus.tavily ? `Active (${integrationStatus.tavilySource || 'Ready'})` : 'Google Grounded Fallback'}
              </span>
            </div>
            <input
              type={showSecrets ? 'text' : 'password'}
              value={creds.tavilyKey}
              onChange={(e) => setCreds((c) => ({ ...c, tavilyKey: e.target.value }))}
              placeholder="tvly-... (optional email OSINT accelerator)"
              className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800/80">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>Saved locally in your browser &amp; forwarded safely via headers to your server routes.</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleClearKeys}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-xs font-semibold transition-all"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear Custom Keys</span>
            </button>

            <button
              type="submit"
              disabled={verifying}
              className="flex items-center gap-2 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-sm transition-all disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${verifying ? 'animate-spin' : ''}`} />
              <span>{verifying ? 'Verifying...' : 'Save & Verify Keys'}</span>
            </button>
          </div>
        </div>
      </form>

      {/* CPM Rate Benchmarks */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-5 sm:p-6 space-y-6">
        <div className="flex items-center gap-2">
          <Sliders className="w-5 h-5 text-blue-400" />
          <h3 className="text-base font-bold text-white">Regional CPM Valuation Benchmarks</h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="p-5 rounded-xl bg-slate-950/50 border border-slate-800 space-y-4">
            <div>
              <div className="font-bold text-white text-base">Tier 1 Markets</div>
              <div className="text-xs text-blue-400 mt-0.5">${tier1Min} – ${tier1Max} CPM</div>
              <div className="text-[11px] text-slate-400 mt-1">United States, United Kingdom, Canada, Australia</div>
            </div>
            <div className="space-y-2">
              <label className="text-xs text-slate-400 font-medium">Min / Max CPM ($)</label>
              <div className="flex gap-2">
                <input
                  type="number"
                  step="0.5"
                  value={tier1Min}
                  onChange={(e) => setTier1Min(Number(e.target.value))}
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                />
                <input
                  type="number"
                  step="0.5"
                  value={tier1Max}
                  onChange={(e) => setTier1Max(Number(e.target.value))}
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
          </div>

          <div className="p-5 rounded-xl bg-slate-950/50 border border-slate-800 space-y-4">
            <div>
              <div className="font-bold text-white text-base">Tier 2 Markets</div>
              <div className="text-xs text-purple-400 mt-0.5">${tier2Min} – ${tier2Max} CPM</div>
              <div className="text-[11px] text-slate-400 mt-1">European Union, Japan, South Korea, Singapore</div>
            </div>
            <div className="space-y-2">
              <label className="text-xs text-slate-400 font-medium">Min / Max CPM ($)</label>
              <div className="flex gap-2">
                <input
                  type="number"
                  step="0.5"
                  value={tier2Min}
                  onChange={(e) => setTier2Min(Number(e.target.value))}
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                />
                <input
                  type="number"
                  step="0.5"
                  value={tier2Max}
                  onChange={(e) => setTier2Max(Number(e.target.value))}
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
          </div>

          <div className="p-5 rounded-xl bg-slate-950/50 border border-slate-800 space-y-4">
            <div>
              <div className="font-bold text-white text-base">Tier 3 Markets</div>
              <div className="text-xs text-amber-400 mt-0.5">${tier3Min} – ${tier3Max} CPM</div>
              <div className="text-[11px] text-slate-400 mt-1">India, Bangladesh, Pakistan, Global Emerging</div>
            </div>
            <div className="space-y-2">
              <label className="text-xs text-slate-400 font-medium">Min / Max CPM ($)</label>
              <div className="flex gap-2">
                <input
                  type="number"
                  step="0.1"
                  value={tier3Min}
                  onChange={(e) => setTier3Min(Number(e.target.value))}
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                />
                <input
                  type="number"
                  step="0.1"
                  value={tier3Max}
                  onChange={(e) => setTier3Max(Number(e.target.value))}
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="button"
            onClick={handleSaveCpmClick}
            className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-sm transition-all"
          >
            <Save className="w-4 h-4" />
            <span>Save CPM Benchmarks</span>
          </button>
        </div>
      </div>
    </div>
  );
};
