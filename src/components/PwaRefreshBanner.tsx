import React, { useEffect, useState } from 'react';
import { RefreshCw, X, Loader2, ArrowUpCircle } from 'lucide-react';

/**
 * In-place PWA update banner.
 *
 * WHY THIS EXISTS
 * The service worker already dispatches `pwa:update-available` when a new
 * build finishes installing (src/main.tsx), and the app already persists its
 * working state to localStorage (App.tsx: leads, mentions, saved reports). But
 * the only response to the event was a toast that said "reload to update" — and
 * a manual reload mid-scan loses nothing but also gives the user no way to tell
 * whether a new build is actually waiting.
 *
 * This banner turns the event into a one-click refresh, and states plainly what
 * survives it. It never triggers a scan: it only re-activates the waiting
 * service worker and reloads the page, so no paid API call is made.
 *
 * IMPORTANT — what a refresh does NOT do
 * A reload re-reads the app shell. It does not re-run the search, and it does
 * not re-fetch any report. Search results, approved leads and reports are
 * restored from localStorage on boot, which is why a refresh costs no tokens.
 */

interface PwaRefreshBannerProps {
  /** Called after the page is about to reload, for any last-moment flush. */
  onBeforeReload?: () => void;
}

export const PwaRefreshBanner: React.FC<PwaRefreshBannerProps> = ({ onBeforeReload }) => {
  const [updateReady, setUpdateReady] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;

    // The event may have fired before this component mounted (main.tsx
    // registers on window load), so also check for an already-waiting worker.
    const checkExisting = () => {
      navigator.serviceWorker
        .getRegistration()
        .then((reg) => {
          if (reg?.waiting) setUpdateReady(true);
        })
        .catch(() => {});
    };
    checkExisting();

    const onUpdate = () => setUpdateReady(true);
    window.addEventListener('pwa:update-available', onUpdate);
    return () => window.removeEventListener('pwa:update-available', onUpdate);
  }, []);

  const applyUpdate = async () => {
    if (reloading) return;
    setReloading(true);
    setFailed(false);

    // Give App a chance to flush state that is not already in localStorage.
    try {
      onBeforeReload?.();
    } catch {
      // A flush failure must not block the update.
    }

    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg?.waiting) {
        // Tell the waiting worker to take over, then reload once it has.
        await new Promise<void>((resolve) => {
          const timeout = setTimeout(resolve, 3000);
          navigator.serviceWorker.addEventListener('controllerchange', () => {
            clearTimeout(timeout);
            resolve();
          });
          reg.waiting?.postMessage({ type: 'SKIP_WAITING' });
        });
      }
      // reload() re-reads the shell; all working state is restored from
      // localStorage on boot, so nothing in progress is lost and no scan runs.
      window.location.reload();
    } catch {
      // If the SW handoff fails, a plain reload still picks up the new build on
      // the next navigation, so say that rather than leaving a dead button.
      setFailed(true);
      setReloading(false);
    }
  };

  if (!updateReady || dismissed) return null;

  return (
    <div className="fixed top-0 left-0 right-0 z-[60] bg-blue-950/95 backdrop-blur-md border-b border-blue-500/40 px-3 py-2.5">
      <div className="max-w-7xl mx-auto flex items-center gap-3">
        <ArrowUpCircle className="w-4 h-4 text-blue-400 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="text-xs font-bold text-white">A new version is ready</div>
          <div className="text-[11px] text-blue-200/80 mt-0.5">
            {failed
              ? 'Could not hand off to the new version automatically — reload the page to update.'
              : 'Refresh in place. Search results, approved leads and saved reports are kept; no new scan runs.'}
          </div>
        </div>
        <button
          type="button"
          onClick={applyUpdate}
          disabled={reloading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition-colors shrink-0 disabled:opacity-60"
        >
          {reloading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
          {reloading ? 'Updating…' : 'Refresh now'}
        </button>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Dismiss update notice"
          className="p-1 rounded text-blue-300/70 hover:text-white shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
