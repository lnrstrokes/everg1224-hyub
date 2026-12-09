import React, { useCallback, useEffect, useState } from 'react';
import { AdminAuthStatus, CpmSettings, IntegrationStatus } from '../types';
import { apiFetchJson, clearAdminAuthToken, setAdminAuthToken } from '../utils/apiFetch';
import {
  Settings,
  Save,
  CheckCircle,
  ShieldCheck,
  KeyRound,
  Eye,
  EyeOff,
  RefreshCw,
  Trash2,
  Lock,
  RotateCcw,
  AlertCircle,
  Loader2,
  Database,
  Mail,
  LogOut,
} from 'lucide-react';

interface SettingsViewProps {
  cpmSettings: CpmSettings;
  onSaveCpm: (settings: CpmSettings) => void;
  integrationStatus: IntegrationStatus;
  onRefreshStatus: () => Promise<void>;
  onNotify: (msg: string, type?: 'good' | 'bad' | 'info') => void;
  authStatus?: AdminAuthStatus | null;
  onAuthTokenUpdated?: (token: string, nextStatus: Partial<AdminAuthStatus>) => void;
  onLockApp?: () => void;
  onResetToSetup?: () => void;
}

/** Shape returned by GET /api/settings — masked only, never a usable secret. */
interface MaskedSettings {
  youtubeApiKey: string;
  geminiApiKeys: string;
  groqApiKeys: string;
  googleServiceAccountJson: string;
  googleSheetId: string;
  adminEmail: string;
  slackWebhook: string;
  slackBotToken: string;
  slackChannel: string;
  googleOAuthClientId: string;
  googleOAuthClientSecret: string;
  googleOAuthRefreshToken: string;
  googleOAuthAccount: string;
  googleOAuthScopes: string;
  scanLogSheetId: string;
  updatedAt: string | null;
  has: Record<string, boolean>;
  googleConnected: boolean;
  slackConnected: boolean;
  counts: { geminiKeys: number; groqKeys: number };
  sources: Record<string, 'env' | 'settings' | 'not-set'>;
  storage: 'vercel-kv' | 'local-file' | 'unavailable';
}

/** Presence-only storage wiring returned alongside the masked settings. */
interface StorageDiagnostics {
  backend: 'vercel-kv' | 'local-file' | 'unavailable';
  kvConfigured: boolean;
  kvHost: string;
  localFileWritable: boolean;
  encrypted: boolean;
  lastKvError: string;
  fix: string;
}

const MASK = '•••••';

const EMPTY_FORM = {
  youtubeApiKey: '',
  geminiApiKeys: '',
  groqApiKeys: '',
  googleServiceAccountJson: '',
  googleSheetId: '',
  adminEmail: '',
  slackWebhook: '',
  slackBotToken: '',
  slackChannel: '',
  googleOAuthClientId: '',
  googleOAuthClientSecret: '',
  scanLogSheetId: '',
};

type FormState = typeof EMPTY_FORM;

export const SettingsView: React.FC<SettingsViewProps> = ({
  cpmSettings,
  onSaveCpm,
  onRefreshStatus,
  onNotify,
  authStatus,
  onAuthTokenUpdated,
  onLockApp,
  onResetToSetup,
}) => {
  const [tier1Min, setTier1Min] = useState(cpmSettings.tier1Min);
  const [tier1Max, setTier1Max] = useState(cpmSettings.tier1Max);
  const [tier2Min, setTier2Min] = useState(cpmSettings.tier2Min);
  const [tier2Max, setTier2Max] = useState(cpmSettings.tier2Max);
  const [tier3Min, setTier3Min] = useState(cpmSettings.tier3Min);
  const [tier3Max, setTier3Max] = useState(cpmSettings.tier3Max);

  const [form, setForm] = useState<FormState>({ ...EMPTY_FORM });
  const [masked, setMasked] = useState<MaskedSettings | null>(null);
  const [storageDetail, setStorageDetail] = useState<StorageDiagnostics | null>(null);
  const [loadingSettings, setLoadingSettings] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [showSecrets, setShowSecrets] = useState(false);
  const [testing, setTesting] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, { ok: boolean; detail: string }>>({});

  // Admin password state
  const [currentAdminPw, setCurrentAdminPw] = useState('');
  const [newAdminPw, setNewAdminPw] = useState('');
  const [confirmNewAdminPw, setConfirmNewAdminPw] = useState('');
  const [showAdminPasswords, setShowAdminPasswords] = useState(false);
  const [changingPw, setChangingPw] = useState(false);
  const [resetCurrentPw, setResetCurrentPw] = useState('');
  const [confirmClearReset, setConfirmClearReset] = useState(false);
  const [resettingPw, setResettingPw] = useState(false);

  const loadSettings = useCallback(async () => {
    setLoadingSettings(true);
    try {
      const { res, data } = await apiFetchJson('/api/settings');
      if (res.ok && data?.success && data.settings) {
        const s: MaskedSettings = data.settings;
        setMasked(s);
        if (data.storage) setStorageDetail(data.storage as StorageDiagnostics);
        // Populate the form with the MASKED values. The backend treats a mask
        // coming back as "unchanged", so an untouched field is never clobbered.
        setForm({
          youtubeApiKey: s.youtubeApiKey || '',
          geminiApiKeys: s.geminiApiKeys || '',
          groqApiKeys: s.groqApiKeys || '',
          googleServiceAccountJson: s.googleServiceAccountJson || '',
          googleSheetId: s.googleSheetId || '',
          adminEmail: s.adminEmail || '',
          slackWebhook: s.slackWebhook || '',
          slackBotToken: s.slackBotToken || '',
          slackChannel: s.slackChannel || '',
          googleOAuthClientId: s.googleOAuthClientId || '',
          googleOAuthClientSecret: s.googleOAuthClientSecret || '',
          scanLogSheetId: s.scanLogSheetId || '',
        });
      } else {
        onNotify(data?.error || 'Could not load settings.', 'bad');
      }
    } catch {
      onNotify('Could not reach the server to load settings.', 'bad');
    } finally {
      setLoadingSettings(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const { res, data } = await apiFetchJson('/api/settings', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      if (!res.ok || !data?.success) {
        onNotify(data?.error || 'Could not save settings.', 'bad');
        return;
      }
      setMasked(data.settings);
      if (data.storage) setStorageDetail(data.storage as StorageDiagnostics);
      setForm((f) => ({
        ...f,
        youtubeApiKey: data.settings.youtubeApiKey || '',
        geminiApiKeys: data.settings.geminiApiKeys || '',
        groqApiKeys: data.settings.groqApiKeys || '',
        googleServiceAccountJson: data.settings.googleServiceAccountJson || '',
        googleSheetId: data.settings.googleSheetId || '',
        slackWebhook: data.settings.slackWebhook || '',
        slackBotToken: data.settings.slackBotToken || '',
        slackChannel: data.settings.slackChannel || '',
        googleOAuthClientId: data.settings.googleOAuthClientId || '',
        googleOAuthClientSecret: data.settings.googleOAuthClientSecret || '',
        scanLogSheetId: data.settings.scanLogSheetId || '',
      }));
      onNotify('Settings saved securely on the server.', 'good');
      await onRefreshStatus();
    } catch {
      onNotify('Failed to reach server while saving settings.', 'bad');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleTest = async (target: string) => {
    setTesting(target);
    try {
      const { res, data } = await apiFetchJson('/api/settings/test', {
        method: 'POST',
        body: JSON.stringify({ target }),
      });
      if (res.ok && data?.results) {
        setTestResults((prev) => ({ ...prev, ...data.results }));
        const allOk = Object.values(data.results).every((r: any) => r.ok);
        onNotify(allOk ? 'Connection test passed.' : 'Connection test reported a problem.', allOk ? 'good' : 'bad');
      } else {
        onNotify(data?.error || 'Connection test failed.', 'bad');
      }
    } catch {
      onNotify('Could not run the connection test.', 'bad');
    } finally {
      setTesting(null);
    }
  };

  // --- Integrations: Google (Gmail + Sheets) and Slack ----------------------
  const [connectingGoogle, setConnectingGoogle] = useState(false);
  const [disconnectingGoogle, setDisconnectingGoogle] = useState(false);
  const [slackTesting, setSlackTesting] = useState(false);

  const handleConnectGoogle = async () => {
    setConnectingGoogle(true);
    try {
      const { res, data } = await apiFetchJson('/api/integrations/google/start');
      if (!res.ok || !data?.success || !data.url) {
        onNotify(data?.error || 'Could not start the Google connection.', 'bad');
        return;
      }
      // Full-page navigation: Google's consent screen cannot be framed.
      window.location.href = data.url;
    } catch {
      onNotify('Could not reach the server to start the Google connection.', 'bad');
    } finally {
      setConnectingGoogle(false);
    }
  };

  const handleDisconnectGoogle = async () => {
    setDisconnectingGoogle(true);
    try {
      const { res, data } = await apiFetchJson('/api/integrations/google/disconnect', {
        method: 'POST',
      });
      if (!res.ok || !data?.success) {
        onNotify(data?.error || 'Could not disconnect Google.', 'bad');
        return;
      }
      onNotify('Google disconnected and the grant revoked.', 'good');
      await loadSettings();
    } catch {
      onNotify('Could not reach the server to disconnect Google.', 'bad');
    } finally {
      setDisconnectingGoogle(false);
    }
  };

  const handleTestSlack = async () => {
    setSlackTesting(true);
    try {
      const { res, data } = await apiFetchJson('/api/integrations/slack/notify', {
        method: 'POST',
        body: JSON.stringify({ text: 'Evergreen Intel Engine — Slack connection test.' }),
      });
      if (!res.ok || !data?.success) {
        onNotify(data?.error || 'Slack test failed.', 'bad');
        return;
      }
      onNotify(`Slack test delivered via ${data.via}.`, 'good');
    } catch {
      onNotify('Could not reach the server to test Slack.', 'bad');
    } finally {
      setSlackTesting(false);
    }
  };

  const handleChangeAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentAdminPw) return onNotify('Enter your current Admin password.', 'bad');
    if (newAdminPw.length < 8) return onNotify('New Admin password must be at least 8 characters.', 'bad');
    if (newAdminPw !== confirmNewAdminPw) return onNotify('Password confirmation does not match.', 'bad');

    setChangingPw(true);
    try {
      const { res, data } = await apiFetchJson('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: currentAdminPw, newPassword: newAdminPw }),
      });
      if (!res.ok || !data?.success || !data?.token) {
        onNotify(data?.error || 'Could not update Admin password.', 'bad');
        return;
      }
      setAdminAuthToken(data.token);
      onAuthTokenUpdated?.(data.token, {
        configured: true,
        source: data.source || 'claimed',
        authenticated: true,
      });
      setCurrentAdminPw('');
      setNewAdminPw('');
      setConfirmNewAdminPw('');
      onNotify(
        data.envOverrideWarning
          ? 'Password updated for this session. Update ADMIN_PASSWORD in Vercel to persist across restarts.'
          : 'Admin password updated.',
        'good'
      );
    } catch {
      onNotify('Failed to reach server while updating password.', 'bad');
    } finally {
      setChangingPw(false);
    }
  };

  const handleResetToSetupClick = async () => {
    if (!resetCurrentPw) return onNotify('Enter your current Admin password to confirm reset.', 'bad');
    setResettingPw(true);
    try {
      const { res, data } = await apiFetchJson('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: resetCurrentPw, mode: 'clear_to_setup' }),
      });
      if (!res.ok || !data?.success) {
        onNotify(data?.error || 'Could not reset Admin password.', 'bad');
        return;
      }
      setResetCurrentPw('');
      setConfirmClearReset(false);
      clearAdminAuthToken();
      onNotify('Admin password cleared. Returning to first-run setup...', 'info');
      onResetToSetup?.();
    } catch {
      onNotify('Failed to reach server while resetting password.', 'bad');
    } finally {
      setResettingPw(false);
    }
  };

  /**
   * The lockout escape hatch. Clears the in-memory token, drops any legacy
   * browser-stored credentials from older builds, and reloads to a clean lock
   * screen. This is what breaks the "cookie lockout loop".
   */
  const handleClearSession = async () => {
    try {
      await apiFetchJson('/api/auth/lock', { method: 'POST' });
    } catch {
      /* offline is fine — we still clear locally */
    }
    clearAdminAuthToken();
    try {
      localStorage.removeItem('evergreen_api_credentials_v1');
      sessionStorage.clear();
    } catch {
      /* storage may be unavailable in private mode */
    }
    onNotify('Session cleared. Reloading to the lock screen...', 'info');
    setTimeout(() => window.location.reload(), 400);
  };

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

  const field = (
    key: keyof FormState,
    label: string,
    opts: { placeholder?: string; textarea?: boolean; rows?: number; hint?: string; type?: string } = {}
  ) => {
    const isMasked = typeof form[key] === 'string' && (form[key] as string).includes(MASK);
    const value = form[key] as string;
    return (
      <div>
        <label className="block text-xs font-semibold text-slate-300 mb-1.5">{label}</label>
        {opts.textarea ? (
          <textarea
            value={value}
            onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
            rows={opts.rows || 4}
            placeholder={opts.placeholder}
            spellCheck={false}
            className="w-full bg-slate-950/70 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/60 focus:border-blue-500"
          />
        ) : (
          <input
            type={opts.type || 'text'}
            value={value}
            onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
            placeholder={opts.placeholder}
            spellCheck={false}
            autoComplete="off"
            className="w-full bg-slate-950/70 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/60 focus:border-blue-500"
          />
        )}
        {isMasked && (
          <p className="mt-1 text-[11px] text-emerald-400 flex items-center gap-1">
            <CheckCircle className="w-3 h-3" /> Saved. Leave as-is to keep it, or type a new value to replace it.
          </p>
        )}
        {opts.hint && !isMasked && <p className="mt-1 text-[11px] text-slate-500">{opts.hint}</p>}
      </div>
    );
  };

  const sourceBadge = (key: string) => {
    const src = masked?.sources?.[key];
    if (!src || src === 'not-set') return null;
    return (
      <span
        className={`ml-2 px-1.5 py-0.5 rounded text-[10px] font-bold ${
          src === 'env' ? 'bg-indigo-500/20 text-indigo-300' : 'bg-emerald-500/20 text-emerald-300'
        }`}
      >
        {src === 'env' ? 'ENV' : 'SAVED'}
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <Settings className="w-5 h-5 text-slate-300 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <h2 className="text-lg sm:text-xl font-bold text-white">Settings &amp; Secure Credentials</h2>
            <p className="text-xs sm:text-sm text-slate-400 mt-1 leading-relaxed">
              Keys are encrypted on the server and never sent back to this browser. Saved values show as{' '}
              <span className="font-mono text-slate-300">{MASK}</span>.
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-slate-800/80 text-slate-300">
            <Database className="w-3 h-3" />
            Storage: {masked?.storage === 'vercel-kv' ? 'Vercel KV' : masked?.storage === 'local-file' ? 'Encrypted file' : 'Not configured'}
          </span>
          {masked?.updatedAt && (
            <span className="px-2 py-1 rounded-md bg-slate-800/80 text-slate-400">
              Updated {new Date(masked.updatedAt).toLocaleString()}
            </span>
          )}
          <button
            type="button"
            onClick={loadSettings}
            className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
          >
            <RefreshCw className={`w-3 h-3 ${loadingSettings ? 'animate-spin' : ''}`} /> Reload
          </button>
        </div>
      </div>

      {/* Storage warning: saving is impossible until a writable backend exists */}
      {masked?.storage === 'unavailable' && (
        <div className="bg-red-500/10 border border-red-500/30 text-red-300 rounded-2xl p-4 text-xs sm:text-sm leading-relaxed">
          <p className="font-bold">Saved keys cannot be stored on this deployment</p>
          <p className="mt-1">{storageDetail?.fix}</p>
          {storageDetail?.lastKvError && (
            <p className="mt-1 font-mono text-[11px] opacity-80">KV: {storageDetail.lastKvError}</p>
          )}
        </div>
      )}

      {/* Credentials form */}
      <form onSubmit={handleSaveSettings} className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-5 sm:p-6 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-blue-400" />
            <h3 className="text-sm sm:text-base font-bold text-white">API Keys &amp; Integrations</h3>
          </div>
          <button
            type="button"
            onClick={() => setShowSecrets((v) => !v)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 transition-colors"
          >
            {showSecrets ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            {showSecrets ? 'Hide' : 'Show'}
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              YouTube API Key {sourceBadge('youtubeApiKey')}
            </label>
            <input
              type={showSecrets ? 'text' : 'password'}
              value={form.youtubeApiKey}
              onChange={(e) => setForm((f) => ({ ...f, youtubeApiKey: e.target.value }))}
              placeholder="AIza..."
              autoComplete="off"
              spellCheck={false}
              className="w-full bg-slate-950/70 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/60"
            />
            <p className="mt-1 text-[11px] text-slate-500">YouTube Data API v3 — used for the last-3-uploads scan.</p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              Google Sheet ID {sourceBadge('googleSheetId')}
            </label>
            <input
              type="text"
              value={form.googleSheetId}
              onChange={(e) => setForm((f) => ({ ...f, googleSheetId: e.target.value }))}
              placeholder="1AbC... (from the sheet URL)"
              autoComplete="off"
              spellCheck={false}
              className="w-full bg-slate-950/70 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/60"
            />
            <p className="mt-1 text-[11px] text-slate-500">The long id between /d/ and /edit in the sheet URL.</p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              Gemini API Keys {sourceBadge('geminiApiKeys')}
              {masked?.counts?.geminiKeys ? (
                <span className="ml-2 text-[10px] text-slate-500">{masked.counts.geminiKeys} key(s)</span>
              ) : null}
            </label>
            <textarea
              value={form.geminiApiKeys}
              onChange={(e) => setForm((f) => ({ ...f, geminiApiKeys: e.target.value }))}
              rows={4}
              placeholder={'One key per line\nAIza...\nAIza...'}
              spellCheck={false}
              className="w-full bg-slate-950/70 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/60"
            />
            <p className="mt-1 text-[11px] text-slate-500">One per line. Rotated automatically on 429/500.</p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              Groq API Keys {sourceBadge('groqApiKeys')}
              {masked?.counts?.groqKeys ? (
                <span className="ml-2 text-[10px] text-slate-500">{masked.counts.groqKeys} key(s)</span>
              ) : null}
            </label>
            <textarea
              value={form.groqApiKeys}
              onChange={(e) => setForm((f) => ({ ...f, groqApiKeys: e.target.value }))}
              rows={4}
              placeholder={'One key per line\ngsk_...\ngsk_...'}
              spellCheck={false}
              className="w-full bg-slate-950/70 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/60"
            />
            <p className="mt-1 text-[11px] text-slate-500">One per line. Used by the Lead Auditor.</p>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-300 mb-1.5">
            Google Service Account JSON {sourceBadge('googleServiceAccountJson')}
          </label>
          <textarea
            value={form.googleServiceAccountJson}
            onChange={(e) => setForm((f) => ({ ...f, googleServiceAccountJson: e.target.value }))}
            rows={5}
            placeholder='{ "type": "service_account", "client_email": "...", "private_key": "-----BEGIN PRIVATE KEY-----\n..." }'
            spellCheck={false}
            className="w-full bg-slate-950/70 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/60"
          />
          <p className="mt-1 text-[11px] text-slate-500">
            Paste the whole JSON file. Share the Sheet with its <span className="font-mono">client_email</span> as Editor.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              <Mail className="w-3 h-3 inline mr-1" />
              Admin Email (digests)
            </label>
            <input
              type="email"
              value={form.adminEmail}
              onChange={(e) => setForm((f) => ({ ...f, adminEmail: e.target.value }))}
              placeholder="you@example.com"
              autoComplete="off"
              className="w-full bg-slate-950/70 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/60"
            />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-2">
          <button
            type="submit"
            disabled={savingSettings}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-semibold transition-colors"
          >
            {savingSettings ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            {savingSettings ? 'Saving...' : 'Save Settings'}
          </button>
          <button
            type="button"
            onClick={() => handleTest('all')}
            disabled={testing !== null}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 text-sm font-semibold transition-colors"
          >
            {testing === 'all' ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
            Test All Connections
          </button>
        </div>

        {Object.keys(testResults).length > 0 && (
          <div className="space-y-1.5 pt-2">
            {Object.entries(testResults).map(([k, v]) => (
              <div
                key={k}
                className={`flex items-start gap-2 text-xs px-3 py-2 rounded-lg border ${
                  v.ok
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                    : 'bg-red-500/10 border-red-500/30 text-red-300'
                }`}
              >
                {v.ok ? <CheckCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" /> : <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />}
                <span className="font-semibold capitalize">{k}:</span>
                <span className="break-words min-w-0">{v.detail}</span>
              </div>
            ))}
          </div>
        )}
      </form>

      {/* Integrations: Google (Gmail + Sheets) and Slack */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-5 sm:p-6 space-y-5">
        <div>
          <h3 className="text-sm sm:text-base font-bold text-white">Integrations</h3>
          <p className="text-xs text-slate-400 mt-1">
            Connect your own accounts. Credentials are stored encrypted on the server and are never
            returned to the browser.
          </p>
        </div>

        {/* Google */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-4 space-y-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-200">Google — Gmail &amp; Sheets</span>
              {masked?.googleConnected ? (
                <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
                  <CheckCircle className="w-3 h-3" /> Connected
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-slate-700/40 border border-slate-600/40 text-slate-300">
                  <AlertCircle className="w-3 h-3" /> Not connected
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleConnectGoogle}
                disabled={connectingGoogle}
                className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold transition-colors"
              >
                {connectingGoogle ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <KeyRound className="w-3.5 h-3.5" />}
                {masked?.googleConnected ? 'Reconnect Google' : 'Connect Google'}
              </button>
              {masked?.googleConnected && (
                <button
                  type="button"
                  onClick={handleDisconnectGoogle}
                  disabled={disconnectingGoogle}
                  className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 text-xs font-semibold transition-colors"
                >
                  {disconnectingGoogle ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  Disconnect
                </button>
              )}
            </div>
          </div>

          {masked?.googleConnected && (
            <p className="text-[11px] text-slate-400">
              Signed in as <span className="text-slate-200">{masked.googleOAuthAccount || 'unknown account'}</span>
              {masked.googleOAuthScopes ? ` · scopes: ${masked.googleOAuthScopes}` : ''}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">OAuth Client ID</label>
              <input
                type="text"
                value={form.googleOAuthClientId}
                onChange={(e) => setForm((f) => ({ ...f, googleOAuthClientId: e.target.value }))}
                placeholder="…apps.googleusercontent.com"
                autoComplete="off"
                spellCheck={false}
                className="w-full bg-slate-950/70 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/60"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">OAuth Client Secret</label>
              <input
                type={showSecrets ? 'text' : 'password'}
                value={form.googleOAuthClientSecret}
                onChange={(e) => setForm((f) => ({ ...f, googleOAuthClientSecret: e.target.value }))}
                placeholder="GOCSPX-…"
                autoComplete="off"
                spellCheck={false}
                className="w-full bg-slate-950/70 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/60"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Scan Log Sheet ID <span className="text-slate-500 font-normal">(optional — created on first log if empty)</span>
              </label>
              <input
                type="text"
                value={form.scanLogSheetId}
                onChange={(e) => setForm((f) => ({ ...f, scanLogSheetId: e.target.value }))}
                placeholder="1AbC…"
                autoComplete="off"
                spellCheck={false}
                className="w-full bg-slate-950/70 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/60"
              />
            </div>
          </div>
          <p className="text-[11px] text-slate-500">
            Add this exact redirect URI to your Google OAuth client:{' '}
            <code className="text-slate-300">{typeof window !== 'undefined' ? `${window.location.origin}/api/integrations/google/callback` : '/api/integrations/google/callback'}</code>
          </p>
        </div>

        {/* Slack */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-4 space-y-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-200">Slack</span>
              {masked?.slackConnected ? (
                <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
                  <CheckCircle className="w-3 h-3" /> Configured
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-slate-700/40 border border-slate-600/40 text-slate-300">
                  <AlertCircle className="w-3 h-3" /> Not configured
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={handleTestSlack}
              disabled={slackTesting}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 text-xs font-semibold transition-colors"
            >
              {slackTesting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              Send test message
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Incoming Webhook URL <span className="text-slate-500 font-normal">(simplest)</span>
              </label>
              <input
                type={showSecrets ? 'text' : 'password'}
                value={form.slackWebhook}
                onChange={(e) => setForm((f) => ({ ...f, slackWebhook: e.target.value }))}
                placeholder="https://hooks.slack.com/services/..."
                autoComplete="off"
                spellCheck={false}
                className="w-full bg-slate-950/70 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/60"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Bot Token <span className="text-slate-500 font-normal">(optional)</span>
              </label>
              <input
                type={showSecrets ? 'text' : 'password'}
                value={form.slackBotToken}
                onChange={(e) => setForm((f) => ({ ...f, slackBotToken: e.target.value }))}
                placeholder="xoxb-…"
                autoComplete="off"
                spellCheck={false}
                className="w-full bg-slate-950/70 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/60"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Channel <span className="text-slate-500 font-normal">(required with a bot token)</span>
              </label>
              <input
                type="text"
                value={form.slackChannel}
                onChange={(e) => setForm((f) => ({ ...f, slackChannel: e.target.value }))}
                placeholder="#intel-alerts"
                autoComplete="off"
                spellCheck={false}
                className="w-full bg-slate-950/70 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/60"
              />
            </div>
          </div>
        </div>
      </div>

      {/* CPM Benchmarks */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-5 sm:p-6 space-y-4">
        <h3 className="text-sm sm:text-base font-bold text-white">CPM Valuation Benchmarks</h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[
            { label: 'Tier 1', min: tier1Min, max: tier1Max, setMin: setTier1Min, setMax: setTier1Max },
            { label: 'Tier 2', min: tier2Min, max: tier2Max, setMin: setTier2Min, setMax: setTier2Max },
            { label: 'Tier 3', min: tier3Min, max: tier3Max, setMin: setTier3Min, setMax: setTier3Max },
          ].map((t) => (
            <div key={t.label}>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">{t.label} CPM (USD)</label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  value={t.min}
                  onChange={(e) => t.setMin(Number(e.target.value))}
                  className="w-full bg-slate-950/70 border border-slate-700 rounded-lg px-2 py-2 text-xs text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/60"
                />
                <span className="text-slate-500 text-xs">–</span>
                <input
                  type="number"
                  value={t.max}
                  onChange={(e) => t.setMax(Number(e.target.value))}
                  className="w-full bg-slate-950/70 border border-slate-700 rounded-lg px-2 py-2 text-xs text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/60"
                />
              </div>
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={handleSaveCpmClick}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition-colors"
        >
          <Save className="w-3.5 h-3.5" /> Save CPM Benchmarks
        </button>
      </div>

      {/* Session / Auth */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Lock className="w-4 h-4 text-amber-400" />
          <h3 className="text-sm sm:text-base font-bold text-white">Session &amp; Admin Access</h3>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <button
            type="button"
            onClick={handleClearSession}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-sm font-semibold transition-colors"
          >
            <LogOut className="w-4 h-4" /> Clear Session &amp; Relogin
          </button>
          {onLockApp && (
            <button
              type="button"
              onClick={onLockApp}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-semibold transition-colors"
            >
              <Lock className="w-4 h-4" /> Lock App
            </button>
          )}
        </div>
        <p className="text-[11px] text-slate-500">
          Use this if the app keeps returning you to the lock screen. It clears the local session and any
          credentials stored by older versions of this app.
        </p>

        <div className="pt-4 border-t border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-slate-300">Change Admin Password</h4>
            <button
              type="button"
              onClick={() => setShowAdminPasswords((v) => !v)}
              className="text-[11px] text-slate-400 hover:text-slate-200"
            >
              {showAdminPasswords ? 'Hide' : 'Show'}
            </button>
          </div>
          <form onSubmit={handleChangeAdminPassword} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type={showAdminPasswords ? 'text' : 'password'}
              value={currentAdminPw}
              onChange={(e) => setCurrentAdminPw(e.target.value)}
              placeholder="Current password"
              autoComplete="current-password"
              className="bg-slate-950/70 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/60"
            />
            <input
              type={showAdminPasswords ? 'text' : 'password'}
              value={newAdminPw}
              onChange={(e) => setNewAdminPw(e.target.value)}
              placeholder="New password (8+)"
              autoComplete="new-password"
              className="bg-slate-950/70 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/60"
            />
            <input
              type={showAdminPasswords ? 'text' : 'password'}
              value={confirmNewAdminPw}
              onChange={(e) => setConfirmNewAdminPw(e.target.value)}
              placeholder="Confirm new password"
              autoComplete="new-password"
              className="bg-slate-950/70 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/60"
            />
            <button
              type="submit"
              disabled={changingPw}
              className="sm:col-span-3 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 text-xs font-semibold transition-colors"
            >
              {changingPw ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <KeyRound className="w-3.5 h-3.5" />}
              Update Password
            </button>
          </form>
        </div>

        <div className="pt-4 border-t border-slate-800 space-y-3">
          <h4 className="text-xs font-bold text-slate-300">Reset to First-Run Setup</h4>
          <p className="text-[11px] text-slate-500">
            Only works when ADMIN_PASSWORD is not set in Vercel. Otherwise update it there.
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type={showAdminPasswords ? 'text' : 'password'}
              value={resetCurrentPw}
              onChange={(e) => setResetCurrentPw(e.target.value)}
              placeholder="Current password"
              autoComplete="current-password"
              className="flex-1 bg-slate-950/70 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/60"
            />
            <button
              type="button"
              onClick={handleResetToSetupClick}
              disabled={resettingPw || !confirmClearReset}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-red-600/80 hover:bg-red-600 disabled:opacity-40 text-white text-xs font-semibold transition-colors"
            >
              {resettingPw ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
              Reset
            </button>
          </div>
          <label className="flex items-center gap-2 text-[11px] text-slate-400">
            <input
              type="checkbox"
              checked={confirmClearReset}
              onChange={(e) => setConfirmClearReset(e.target.checked)}
              className="rounded border-slate-600 bg-slate-900"
            />
            I understand this clears the Admin password.
          </label>
        </div>
      </div>
    </div>
  );
};
