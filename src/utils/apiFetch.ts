import { ApiCredentialsConfig } from '../types';

const CREDENTIALS_STORAGE_KEY = 'evergreen_api_credentials_v1';

// Strictly in-memory Admin session token (never persisted to localStorage or sessionStorage)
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

export const DEFAULT_API_CREDENTIALS: ApiCredentialsConfig = {
  youtubeKey: '',
  youtubePartnerKey: '',
  geminiKey: '',
  tavilyKey: '',
  preferPartnerYoutube: false,
};

export function loadStoredCredentials(): ApiCredentialsConfig {
  try {
    const raw = localStorage.getItem(CREDENTIALS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_API_CREDENTIALS };
    const parsed = JSON.parse(raw);
    return {
      youtubeKey: typeof parsed.youtubeKey === 'string' ? parsed.youtubeKey : '',
      youtubePartnerKey: typeof parsed.youtubePartnerKey === 'string' ? parsed.youtubePartnerKey : '',
      geminiKey: typeof parsed.geminiKey === 'string' ? parsed.geminiKey : '',
      tavilyKey: typeof parsed.tavilyKey === 'string' ? parsed.tavilyKey : '',
      preferPartnerYoutube: Boolean(parsed.preferPartnerYoutube),
    };
  } catch {
    return { ...DEFAULT_API_CREDENTIALS };
  }
}

export function saveStoredCredentials(creds: ApiCredentialsConfig): void {
  localStorage.setItem(CREDENTIALS_STORAGE_KEY, JSON.stringify(creds));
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

export async function apiFetchJson<T = any>(url: string, init: RequestInit = {}): Promise<{ res: Response; data: T }> {
  const creds = loadStoredCredentials();
  const headers = new Headers(init.headers || {});
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (adminAuthToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${adminAuthToken}`);
  }
  if (creds.youtubeKey.trim()) headers.set('x-youtube-key', creds.youtubeKey.trim());
  if (creds.youtubePartnerKey.trim()) headers.set('x-youtube-partner-key', creds.youtubePartnerKey.trim());
  if (creds.geminiKey.trim()) headers.set('x-gemini-key', creds.geminiKey.trim());
  if (creds.tavilyKey.trim()) headers.set('x-tavily-key', creds.tavilyKey.trim());
  if (creds.preferPartnerYoutube) headers.set('x-prefer-partner-yt', 'true');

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

