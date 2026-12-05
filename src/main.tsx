import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(<App />);

// --- PWA service worker registration -------------------------------------
// Registered only in production builds: in dev the Vite middleware serves
// modules that must never be cached, and a stale SW there is a debugging trap.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((registration) => {
        // Surface a waiting worker so the UI can offer a refresh.
        registration.addEventListener('updatefound', () => {
          const installing = registration.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              window.dispatchEvent(new CustomEvent('pwa:update-available'));
            }
          });
        });
      })
      .catch((err) => {
        // A failed registration must never break the app.
        console.warn('[PWA] Service worker registration failed:', err);
      });
  });
}
