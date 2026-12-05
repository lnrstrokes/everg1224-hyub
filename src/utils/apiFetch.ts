/**
 * API fetch helper.
 *
 * SECURITY: this file no longer stores or transmits API keys from the browser.
 * Keys live encrypted on the server (see lib/settings.ts) and are read there at
 * runtime. The only credential this module holds is the short-lived Admin
 * bearer token, kept strictly in memory — never localStorage, never
 * sessionStorage, so a shared device cannot leak it.
 */

// Strictly in-memory Admin session token (never persisted to storage)
let adminAuthToken = '';
let onAuthRequiredHandler: (() => void) | null = null;

export function setAdminAuthToken(token: string): void {
  adminAuthToken = typeof token === 'string' ? token.trim() : '';
}

export function clearAdminAuthToken(): void {
  adminAuthToken = '';
}

export function getAdminAuthToken(): string {
  return adminAuthToken;
}

export function setOnAuthRequiredHandler(handler: (() => void) | null): void {
  onAuthRequiredHandler = handler;
}

export async function safeParseResponseJson<T = any>(res: Response): Promise<T> {
  const text = await res.text();
  if (!text) {
    return { error: `Empty response (HTTP ${res.status})` } as unknown as T;
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    const preview = text.replace(/\s+/g, ' ').trim().slice(0, 180);
    return {
      success: false,
      error: `Server returned HTTP ${res.status} (non-JSON): ${preview}`,
    } as unknown as T;
  }
}

export async function apiFetchJson<T = any>(
  url: string,
  init: RequestInit = {}
): Promise<{ res: Response; data: T }> {
  const headers = new Headers(init.headers || {});
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (adminAuthToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${adminAuthToken}`);
  }

  const res = await fetch(url, { ...init, headers });
  const data = await safeParseResponseJson<T>(res);

  if (res.status === 401 && (data as any)?.authRequired) {
    clearAdminAuthToken();
    if (onAuthRequiredHandler) {
      onAuthRequiredHandler();
    }
  }

  return { res, data };
}
