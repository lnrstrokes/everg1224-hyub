import React, { useState } from 'react';
import {
  Lock,
  ShieldCheck,
  KeyRound,
  Eye,
  EyeOff,
  ArrowRight,
  RotateCcw,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { AdminAuthStatus } from '../types';
import { apiFetchJson } from '../utils/apiFetch';

interface AdminLockScreenProps {
  authStatus: AdminAuthStatus | null;
  checkingAuth: boolean;
  onUnlockSuccess: (token: string, nextStatus: Partial<AdminAuthStatus>) => void;
  onRefreshAuthStatus: () => Promise<void>;
}

export const AdminLockScreen: React.FC<AdminLockScreenProps> = ({
  authStatus,
  checkingAuth,
  onUnlockSuccess,
  onRefreshAuthStatus,
}) => {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  const [showPassword, setShowPassword] = useState(false);
  const [showResetPanel, setShowResetPanel] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  const isConfigured = Boolean(authStatus?.configured);
  const hasResetCode = Boolean(authStatus?.hasResetCode);

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');

    if (password.length < 8) {
      setErrorMsg('Admin password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const { res, data } = await apiFetchJson('/api/auth/setup', {
        method: 'POST',
        body: JSON.stringify({ password }),
      });

      if (!res.ok || !data?.success || !data?.token) {
        setErrorMsg(data?.error || 'Failed to save initial Admin password.');
        await onRefreshAuthStatus();
        return;
      }

      setPassword('');
      setConfirmPassword('');
      onUnlockSuccess(data.token, {
        configured: true,
        source: data.source || 'claimed',
        authenticated: true,
      });
    } catch {
      setErrorMsg('Could not reach the server to save Admin password.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');

    if (!password) {
      setErrorMsg('Enter your Admin password to unlock.');
      return;
    }

    setSubmitting(true);
    try {
      const { res, data } = await apiFetchJson('/api/auth/unlock', {
        method: 'POST',
        body: JSON.stringify({ password }),
      });

      if (!res.ok || !data?.success || !data?.token) {
        setErrorMsg(data?.error || 'Incorrect Admin password.');
        return;
      }

      setPassword('');
      onUnlockSuccess(data.token, {
        configured: true,
        source: data.source || authStatus?.source || 'env',
        authenticated: true,
      });
    } catch {
      setErrorMsg('Unable to reach authentication server.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecoveryResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');

    if (!recoveryCode.trim()) {
      setErrorMsg('Enter the configured server recovery code.');
      return;
    }
    if (newPassword.length < 8) {
      setErrorMsg('New Admin password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setErrorMsg('New passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const { res, data } = await apiFetchJson('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          recoveryCode: recoveryCode.trim(),
          newPassword,
        }),
      });

      if (!res.ok || !data?.success || !data?.token) {
        setErrorMsg(data?.error || 'Recovery reset failed.');
        return;
      }

      setRecoveryCode('');
      setNewPassword('');
      setConfirmNewPassword('');
      onUnlockSuccess(data.token, {
        configured: true,
        source: data.source || 'override',
        authenticated: true,
      });
    } catch {
      setErrorMsg('Unable to reach server for password reset.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col justify-between px-4 py-8 selection:bg-blue-600 selection:text-white">
      <div className="flex-1 flex items-center justify-center">
        <div className="w-full max-w-md bg-slate-900/80 backdrop-blur-xl border border-slate-800 rounded-2xl shadow-2xl p-6 sm:p-8 space-y-6">
          {/* Brand Header */}
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-500 flex items-center justify-center shadow-lg shadow-blue-500/20 text-white font-black text-xl shrink-0">
              E
            </div>
            <div>
              <h1 className="text-lg font-bold text-white tracking-tight">Evergreen Intel Engine</h1>
              <p className="text-xs text-slate-400">Admin Access Gate · Protected Workspace</p>
            </div>
          </div>

          {checkingAuth ? (
            <div className="py-10 flex flex-col items-center justify-center gap-3 text-slate-400 text-sm">
              <Loader2 className="w-6 h-6 animate-spin text-blue-400" />
              <span>Verifying Admin lock status...</span>
            </div>
          ) : !isConfigured ? (
            /* First-Run Admin Setup Mode */
            <form onSubmit={handleSetupSubmit} className="space-y-4">
              <div className="p-3.5 rounded-xl bg-blue-500/10 border border-blue-500/30 space-y-1">
                <div className="flex items-center gap-2 text-xs font-bold text-blue-300 uppercase tracking-wider">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>First-Run Admin Setup</span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Set your initial Admin password below to lock this PWA instance (or configure{' '}
                  <code className="text-blue-300">ADMIN_PASSWORD</code> in server Secrets). You can change or reset it anytime in Settings.
                </p>
              </div>

              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-start gap-2 text-xs text-rose-300">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300 block">Initial Admin Password</label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    autoComplete="new-password"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-3.5 pr-10 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300 block">Confirm Admin Password</label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter initial password"
                  autoComplete="new-password"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold shadow-lg shadow-blue-600/20 transition-all disabled:opacity-50"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
                <span>{submitting ? 'Securing PWA...' : 'Set Admin Password & Unlock'}</span>
              </button>
            </form>
          ) : !showResetPanel ? (
            /* Standard Admin Unlock Form */
            <form onSubmit={handleUnlockSubmit} className="space-y-4">
              <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs text-slate-300">
                  <Lock className="w-4 h-4 text-blue-400 shrink-0" />
                  <span>PWA Locked · Enter Admin password</span>
                </div>
                <span className="text-[11px] font-semibold text-emerald-400">
                  {authStatus?.source === 'env' ? 'Env Secret' : 'Server Lock'}
                </span>
              </div>

              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-start gap-2 text-xs text-rose-300">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {infoMsg && (
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300">
                  {infoMsg}
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300 block">Admin Password</label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter Admin password"
                    autoComplete="current-password"
                    autoFocus
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-3.5 pr-10 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold shadow-lg shadow-blue-600/20 transition-all disabled:opacity-50"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />}
                <span>{submitting ? 'Unlocking...' : 'Unlock PWA'}</span>
              </button>

              <div className="pt-2 flex items-center justify-between text-xs border-t border-slate-800/80">
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setInfoMsg('');
                    setShowResetPanel(true);
                  }}
                  className="text-slate-400 hover:text-blue-400 inline-flex items-center gap-1.5 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Admin Password</span>
                </button>
                <span className="text-slate-500">Memory-only session</span>
              </div>
            </form>
          ) : (
            /* Reset Password Panel on Lock Screen */
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-bold text-white">
                  <KeyRound className="w-4 h-4 text-amber-400" />
                  <span>Reset Admin Password</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setShowResetPanel(false);
                  }}
                  className="text-xs text-slate-400 hover:text-white"
                >
                  Back to Unlock
                </button>
              </div>

              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-start gap-2 text-xs text-rose-300">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {hasResetCode ? (
                <form onSubmit={handleRecoveryResetSubmit} className="space-y-3.5">
                  <p className="text-xs text-slate-400">
                    Enter your server <code className="text-slate-300">ADMIN_RESET_CODE</code> and choose a new Admin password.
                  </p>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-300 block">Recovery Code</label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={recoveryCode}
                      onChange={(e) => setRecoveryCode(e.target.value)}
                      placeholder="Enter ADMIN_RESET_CODE"
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-300 block">New Admin Password</label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Minimum 8 characters"
                      autoComplete="new-password"
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-300 block">Confirm New Password</label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={confirmNewPassword}
                      onChange={(e) => setConfirmNewPassword(e.target.value)}
                      placeholder="Re-enter new password"
                      autoComplete="new-password"
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-500"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-sm font-bold transition-all disabled:opacity-50"
                  >
                    {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}
                    <span>{submitting ? 'Resetting...' : 'Reset Password & Unlock'}</span>
                  </button>
                </form>
              ) : (
                <div className="p-4 rounded-xl bg-slate-950/90 border border-slate-800 space-y-2.5 text-xs text-slate-300 leading-relaxed">
                  <p className="font-semibold text-white">How to reset when locked out:</p>
                  <p>
                    • While unlocked, open <strong>Settings → Admin Password &amp; Security Gate</strong> to change or reset your password immediately.
                  </p>
                  <p>
                    • If locked out, update <code className="text-blue-300">ADMIN_PASSWORD</code> (or set{' '}
                    <code className="text-blue-300">ADMIN_RESET_CODE</code> for in-screen recovery) in{' '}
                    <strong>Settings → Secrets</strong> or your hosting environment variables and restart/redeploy.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <footer className="text-center text-xs text-slate-500 pt-6">
        Evergreen Intel Engine · Created by <span className="text-slate-300 font-semibold">OLANREWAJU SODIQ</span>
      </footer>
    </div>
  );
};
