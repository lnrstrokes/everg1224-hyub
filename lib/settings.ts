/**
 * Secure settings store.
 *
 * Secrets entered in the Settings page are written here and NEVER returned to
 * the browser in plaintext. Two layers protect them:
 *
 *   1. At rest: AES-256-GCM, keyed off app secrets. The ciphertext lives in a
 *      Vercel KV/Upstash store when one is configured, otherwise on the local
 *      filesystem (dev / self-host). Nothing is ever committed to the repo.
 *   2. In transit to the client: only a masked projection (hasKey + last4) is
 *      ever serialised. There is no route that returns a raw key.
 *
 * Env vars always win over stored values, so a deploy can override anything
 * from the Vercel dashboard without touching the UI.
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export interface StoredSettings {
  youtubeApiKey: string;
  geminiApiKeys: string[];
  groqApiKeys: string[];
  googleServiceAccountJson: string;
  googleSheetId: string;
  adminEmail: string;
  slackWebhook: string;
  /** Slack bot token (xoxb-…). Optional; the webhook alone is enough to post. */
  slackBotToken: string;
  /** Slack channel for bot-token posts, e.g. #intel-alerts. */
  slackChannel: string;
  /** Google OAuth client id (public). Not a secret, but stored with the rest. */
  googleOAuthClientId: string;
  /** Google OAuth client secret. A secret — encrypted at rest like the rest. */
  googleOAuthClientSecret: string;
  /**
   * The user's Google refresh token, from their own consent. This is the
   * credential that lets the app send mail AS the user. It is encrypted at rest
   * and is never returned to the browser by any route.
   */
  googleOAuthRefreshToken: string;
  /** The Google account the refresh token belongs to (for display only). */
  googleOAuthAccount: string;
  /** Space-separated scopes actually granted, so the UI can show the truth. */
  googleOAuthScopes: string;
  /** The Sheet the user chose for scan logging (may differ from googleSheetId). */
  scanLogSheetId: string;
  /**
   * Transient PKCE verifier for an in-flight OAuth flow, stored as
   * "<nonce>:<verifier>". Cleared the moment the callback consumes it. It is a
   * secret for the life of the flow, so it lives in the encrypted store.
   */
  googleOAuthPkce: string;
  updatedAt: string | null;
}

const EMPTY: StoredSettings = {
  youtubeApiKey: '',
  geminiApiKeys: [],
  groqApiKeys: [],
  googleServiceAccountJson: '',
  googleSheetId: '',
  adminEmail: '',
  slackWebhook: '',
  slackBotToken: '',
  slackChannel: '',
  googleOAuthClientId: '',
  googleOAuthClientSecret: '',
  googleOAuthRefreshToken: '',
  googleOAuthAccount: '',
  googleOAuthScopes: '',
  scanLogSheetId: '',
  googleOAuthPkce: '',
  updatedAt: null,
};

const KV_KEY = 'evergreen:settings:v1';
const LOCAL_FILE = path.join(process.cwd(), '.data', 'settings.enc.json');

/* -------------------------------------------------------------------------- */
/* Crypto                                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Derives a stable 32-byte key. We accept either an explicit
 * SETTINGS_ENCRYPTION_KEY (recommended for prod) or fall back to a
 * deployment-stable secret. If neither exists we refuse to persist rather than
 * silently storing plaintext.
 */
function deriveEncryptionKey(): Buffer | null {
  const explicit = (process.env.SETTINGS_ENCRYPTION_KEY || '').trim();
  if (explicit.length >= 32) {
    return crypto.createHash('sha256').update(explicit, 'utf8').digest();
  }
  // NOTE: only deployment-STABLE values belong here. VERCEL_URL is the URL of
  // this specific deployment and changes on every push, so including it rotated
  // the key each deploy and made previously saved settings undecryptable.
  const fallback = [
    process.env.ADMIN_SESSION_SECRET,
    process.env.ADMIN_PASSWORD,
    process.env.VERCEL_PROJECT_ID,
    process.env.VERCEL_GIT_REPO_SLUG,
  ]
    .map((v) => (v || '').trim())
    .filter(Boolean)
    .join('|');

  if (fallback.length < 16) return null;
  return crypto.createHash('sha256').update(`evergreen-settings::${fallback}`, 'utf8').digest();
}

function encrypt(plaintext: string): { ok: true; payload: string } | { ok: false; error: string } {
  const key = deriveEncryptionKey();
  if (!key) {
    return {
      ok: false,
      error:
        'No encryption key available. Set SETTINGS_ENCRYPTION_KEY (32+ chars) in your Vercel environment so saved settings can be encrypted.',
    };
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return { ok: true, payload: `v1.${iv.toString('base64')}.${tag.toString('base64')}.${ct.toString('base64')}` };
}

function decrypt(payload: string): string | null {
  try {
    const [version, ivB64, tagB64, ctB64] = payload.split('.');
    if (version !== 'v1' || !ivB64 || !tagB64 || !ctB64) return null;
    const key = deriveEncryptionKey();
    if (!key) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(ctB64, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    // Wrong key or tampered blob — treat as "no settings", never crash the API.
    return null;
  }
}

/* -------------------------------------------------------------------------- */
/* Persistence: Vercel KV / Upstash when present, else local file              */
/* -------------------------------------------------------------------------- */

function kvConfig(): { url: string; token: string } | null {
  const url = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').trim();
  const token = (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  if (!url || !token) return null;
  return { url: url.replace(/\/$/, ''), token };
}

/** Last transport-level failure talking to the KV store. Never holds a token. */
let lastKvError = '';

async function kvGet(key: string = KV_KEY): Promise<string | null> {
  const cfg = kvConfig();
  if (!cfg) return null;
  try {
    const res = await fetch(`${cfg.url}/get/${encodeURIComponent(key)}`, {
      headers: { Authorization: `Bearer ${cfg.token}` },
    });
    if (!res.ok) {
      lastKvError = `GET /get returned HTTP ${res.status}`;
      return null;
    }
    const json: any = await res.json();
    return typeof json?.result === 'string' ? json.result : null;
  } catch (err: any) {
    lastKvError = `GET /get failed: ${err?.message || 'network error'}`;
    return null;
  }
}

async function kvSet(value: string, key: string = KV_KEY): Promise<boolean> {
  const cfg = kvConfig();
  if (!cfg) return false;
  try {
    const res = await fetch(`${cfg.url}/set/${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'text/plain' },
      body: value,
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      lastKvError = `POST /set returned HTTP ${res.status}${
        body ? ` — ${body.slice(0, 160)}` : ''
      }`;
      return false;
    }
    lastKvError = '';
    return true;
  } catch (err: any) {
    lastKvError = `POST /set failed: ${err?.message || 'network error'}`;
    return false;
  }
}

function fileGet(file: string = LOCAL_FILE): string | null {
  try {
    if (!fs.existsSync(file)) return null;
    const raw = fs.readFileSync(file, 'utf8');
    const parsed = JSON.parse(raw);
    return typeof parsed?.blob === 'string' ? parsed.blob : null;
  } catch {
    return null;
  }
}

function fileSet(value: string, file: string = LOCAL_FILE): boolean {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ blob: value }), { mode: 0o600 });
    return true;
  } catch {
    return false;
  }
}

/* -------------------------------------------------------------------------- */
/* Admin credential persistence                                              */
/* -------------------------------------------------------------------------- */

/**
 * The Admin password, as a scrypt hash. It used to live only in the process
 * memory of a single lambda instance, so every new instance believed no password
 * had ever been set and asked for first-time setup again. The record is a
 * one-way scrypt hash plus salt — never the password — so it can be stored
 * unencrypted at rest the way /etc/shadow holds password hashes.
 */
export interface StoredAdminCredentialRecord {
  salt: string;
  hash: string;
  kind: 'claimed' | 'override';
  updatedAt: string;
}

const ADMIN_CREDENTIAL_KV_KEY = 'evergreen:admin-credential:v1';
const ADMIN_CREDENTIAL_LOCAL_FILE = path.join(process.cwd(), '.data', 'admin-credential.json');

export async function loadAdminCredential(): Promise<StoredAdminCredentialRecord | null> {
  const raw = (await kvGet(ADMIN_CREDENTIAL_KV_KEY)) ?? fileGet(ADMIN_CREDENTIAL_LOCAL_FILE);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed?.salt !== 'string' || !parsed.salt) return null;
    if (typeof parsed?.hash !== 'string' || !parsed.hash) return null;
    if (parsed.kind !== 'claimed' && parsed.kind !== 'override') return null;
    return {
      salt: parsed.salt,
      hash: parsed.hash,
      kind: parsed.kind,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
    };
  } catch {
    return null;
  }
}

export async function saveAdminCredential(
  record: Pick<StoredAdminCredentialRecord, 'salt' | 'hash' | 'kind'>
): Promise<boolean> {
  const payload = JSON.stringify({ ...record, updatedAt: new Date().toISOString() });
  if (kvConfig()) return kvSet(payload, ADMIN_CREDENTIAL_KV_KEY);
  return fileSet(payload, ADMIN_CREDENTIAL_LOCAL_FILE);
}

export async function clearAdminCredential(): Promise<void> {
  // An empty KV value makes the record unreadable (loadAdminCredential
  // rejects it), which is what "back to first-run setup" means.
  if (kvConfig()) {
    await kvSet('', ADMIN_CREDENTIAL_KV_KEY);
    return;
  }
  try {
    fs.rmSync(ADMIN_CREDENTIAL_LOCAL_FILE, { force: true });
  } catch {
    /* nothing to clear */
  }
}

/** True only when this runtime can actually write the local fallback file. */
function localFileWritable(): boolean {
  try {
    const dir = path.dirname(LOCAL_FILE);
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.W_OK);
    return true;
  } catch {
    // Serverless filesystems (Vercel mounts the bundle read-only) land here.
    return false;
  }
}

/**
 * Where the secrets actually live — surfaced in the UI so behaviour is never a
 * mystery. A derived encryption key is NOT enough to claim local storage is
 * usable: without a writable disk the save would be lost, which is exactly the
 * "Storage: Encrypted file" + "could not persist" contradiction this fixes.
 */
export function storageBackend(): 'vercel-kv' | 'local-file' | 'unavailable' {
  if (kvConfig()) return 'vercel-kv';
  if (localFileWritable()) return 'local-file';
  return 'unavailable';
}

/** Why a save cannot persist right now, and the concrete fix. */
export function persistenceError(): string {
  if (kvConfig()) {
    return `The KV store rejected the write (${
      lastKvError || 'no response'
    }). Check KV_REST_API_TOKEN in the deployment environment.`;
  }
  return (
    "No writable storage: this deployment's filesystem is read-only, so saved keys would be lost. " +
    'Add a Redis store (Vercel -> Storage -> Upstash Redis) and set KV_REST_API_URL + KV_REST_API_TOKEN ' +
    '(or UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN), then save again.'
  );
}

export interface StorageDiagnostics {
  backend: 'vercel-kv' | 'local-file' | 'unavailable';
  kvConfigured: boolean;
  /** Host of the configured KV endpoint — never the token. */
  kvHost: string;
  localFileWritable: boolean;
  encrypted: boolean;
  lastKvError: string;
  fix: string;
}

/** Presence-only view of the storage wiring, safe to return to the browser. */
export function storageDiagnostics(): StorageDiagnostics {
  const cfg = kvConfig();
  return {
    backend: storageBackend(),
    kvConfigured: Boolean(cfg),
    kvHost: cfg ? cfg.url.replace(/^https?:\/\//, '') : '',
    localFileWritable: localFileWritable(),
    encrypted: Boolean(deriveEncryptionKey()),
    lastKvError,
    fix: persistenceError(),
  };
}

/* -------------------------------------------------------------------------- */
/* Read / write                                                                */
/* -------------------------------------------------------------------------- */

function parseSettings(raw: string | null): StoredSettings {
  if (!raw) return { ...EMPTY };
  try {
    const parsed = JSON.parse(raw);
    return {
      ...EMPTY,
      ...parsed,
      geminiApiKeys: Array.isArray(parsed.geminiApiKeys) ? parsed.geminiApiKeys.filter(Boolean) : [],
      groqApiKeys: Array.isArray(parsed.groqApiKeys) ? parsed.groqApiKeys.filter(Boolean) : [],
    };
  } catch {
    return { ...EMPTY };
  }
}

export async function loadSettings(): Promise<StoredSettings> {
  // Always read the backend. A per-isolate cache made a save in one isolate
  // invisible to the next one, which surfaced as "No YouTube API key" right
  // after a successful save.
  // A configured KV store is the single source of truth: falling back to a
  // local file next to it would read back stale or divergent settings.
  const blob = kvConfig() ? await kvGet() : fileGet();
  if (!blob) return { ...EMPTY };
  return parseSettings(decrypt(blob));
}

export async function saveSettings(
  patch: Partial<StoredSettings>
): Promise<{ ok: true } | { ok: false; error: string }> {
  const current = await loadSettings();
  const next: StoredSettings = {
    ...current,
    ...patch,
    geminiApiKeys: patch.geminiApiKeys ?? current.geminiApiKeys,
    groqApiKeys: patch.groqApiKeys ?? current.groqApiKeys,
    updatedAt: new Date().toISOString(),
  };

  const enc = encrypt(JSON.stringify(next));
  if (!enc.ok) return { ok: false, error: enc.error };

  if (kvConfig()) {
    // Never mirror a configured store into the local file: a rejected KV write
    // must surface, not silently "succeed" somewhere the app never reads.
    if (!(await kvSet(enc.payload))) return { ok: false, error: persistenceError() };
  } else if (!localFileWritable() || !fileSet(enc.payload)) {
    return { ok: false, error: persistenceError() };
  }

  return { ok: true };
}

/**
 * Kept for callers that used to drop the in-process cache. Settings are read
 * from the backend on every request now, so there is nothing to invalidate.
 */
export function invalidateSettingsCache(): void {
  lastKvError = '';
}

/* -------------------------------------------------------------------------- */
/* Env precedence + masked projection                                          */
/* -------------------------------------------------------------------------- */

function envOr(envKey: string, stored: string): string {
  return (process.env[envKey] || '').trim() || stored;
}

function splitEnvList(envKey: string): string[] {
  return (process.env[envKey] || '')
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Final, resolved view of every secret — server-side only, never serialised. */
export interface ResolvedSettings {
  youtubeApiKey: string;
  geminiApiKeys: string[];
  groqApiKeys: string[];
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
  sources: Record<string, 'env' | 'settings' | 'not-set'>;
}

export async function resolveSettings(): Promise<ResolvedSettings> {
  const s = await loadSettings();

  const youtubeApiKey = envOr('YOUTUBE_API_KEY', s.youtubeApiKey);
  const envGemini = splitEnvList('GEMINI_API_KEYS');
  const geminiApiKeys = envGemini.length ? envGemini : s.geminiApiKeys;
  const envGroq = splitEnvList('GROQ_API_KEYS');
  const groqApiKeys = envGroq.length ? envGroq : s.groqApiKeys;

  return {
    youtubeApiKey,
    geminiApiKeys,
    groqApiKeys,
    googleServiceAccountJson: envOr('GOOGLE_SERVICE_ACCOUNT_JSON', s.googleServiceAccountJson),
    googleSheetId: envOr('GOOGLE_SHEET_ID', s.googleSheetId),
    adminEmail: envOr('ADMIN_EMAIL', s.adminEmail),
    slackWebhook: envOr('SLACK_WEBHOOK_URL', s.slackWebhook),
    slackBotToken: envOr('SLACK_BOT_TOKEN', s.slackBotToken),
    slackChannel: envOr('SLACK_CHANNEL', s.slackChannel),
    googleOAuthClientId: envOr('GOOGLE_OAUTH_CLIENT_ID', s.googleOAuthClientId),
    googleOAuthClientSecret: envOr('GOOGLE_OAUTH_CLIENT_SECRET', s.googleOAuthClientSecret),
    // The refresh token is NEVER env-overridable: it is minted by a user's own
    // consent and belongs to that consent. An env var here would let a deploy
    // silently impersonate a different account.
    googleOAuthRefreshToken: s.googleOAuthRefreshToken,
    googleOAuthAccount: s.googleOAuthAccount,
    googleOAuthScopes: s.googleOAuthScopes,
    scanLogSheetId: envOr('SCAN_LOG_SHEET_ID', s.scanLogSheetId) || envOr('GOOGLE_SHEET_ID', s.googleSheetId),
    sources: {
      youtubeApiKey: (process.env.YOUTUBE_API_KEY || '').trim() ? 'env' : s.youtubeApiKey ? 'settings' : 'not-set',
      geminiApiKeys: envGemini.length ? 'env' : s.geminiApiKeys.length ? 'settings' : 'not-set',
      groqApiKeys: envGroq.length ? 'env' : s.groqApiKeys.length ? 'settings' : 'not-set',
      googleServiceAccountJson: (process.env.GOOGLE_SERVICE_ACCOUNT_JSON || '').trim()
        ? 'env'
        : s.googleServiceAccountJson
          ? 'settings'
          : 'not-set',
      googleSheetId: (process.env.GOOGLE_SHEET_ID || '').trim()
        ? 'env'
        : s.googleSheetId
          ? 'settings'
          : 'not-set',
      adminEmail: (process.env.ADMIN_EMAIL || '').trim() ? 'env' : s.adminEmail ? 'settings' : 'not-set',
      slackWebhook: (process.env.SLACK_WEBHOOK_URL || '').trim()
        ? 'env'
        : s.slackWebhook
          ? 'settings'
          : 'not-set',
      slackBotToken: (process.env.SLACK_BOT_TOKEN || '').trim()
        ? 'env'
        : s.slackBotToken
          ? 'settings'
          : 'not-set',
      slackChannel: (process.env.SLACK_CHANNEL || '').trim()
        ? 'env'
        : s.slackChannel
          ? 'settings'
          : 'not-set',
      googleOAuthClientId: (process.env.GOOGLE_OAUTH_CLIENT_ID || '').trim()
        ? 'env'
        : s.googleOAuthClientId
          ? 'settings'
          : 'not-set',
      googleOAuthClientSecret: (process.env.GOOGLE_OAUTH_CLIENT_SECRET || '').trim()
        ? 'env'
        : s.googleOAuthClientSecret
          ? 'settings'
          : 'not-set',
      // Always 'settings': a refresh token can only come from a user's consent.
      googleOAuthRefreshToken: s.googleOAuthRefreshToken ? 'settings' : 'not-set',
      scanLogSheetId: (process.env.SCAN_LOG_SHEET_ID || '').trim()
        ? 'env'
        : s.scanLogSheetId
          ? 'settings'
          : 'not-set',
    },
  };
}

export const MASK = '•••••';

function maskValue(v: string): string {
  if (!v) return '';
  // Fixed-width mask; the last 4 help the user recognise which key is stored
  // without ever revealing enough to use it.
  return v.length > 8 ? `${MASK}${v.slice(-4)}` : MASK;
}

/** Safe-to-serialise projection of settings. Contains NO usable secret. */
export interface MaskedSettings {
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
  /** Never the token itself — only whether one is stored, plus the account. */
  googleOAuthRefreshToken: string;
  googleOAuthAccount: string;
  googleOAuthScopes: string;
  scanLogSheetId: string;
  updatedAt: string | null;
  has: {
    youtubeApiKey: boolean;
    geminiApiKeys: boolean;
    groqApiKeys: boolean;
    googleServiceAccountJson: boolean;
    googleSheetId: boolean;
    adminEmail: boolean;
    slackWebhook: boolean;
    slackBotToken: boolean;
    slackChannel: boolean;
    googleOAuthClientId: boolean;
    googleOAuthClientSecret: boolean;
    googleOAuthRefreshToken: boolean;
    scanLogSheetId: boolean;
  };
  /** True when a Google account has actually granted consent (refresh token present). */
  googleConnected: boolean;
  /** True when Slack can deliver by either transport. */
  slackConnected: boolean;
  counts: { geminiKeys: number; groqKeys: number };
  sources: Record<string, 'env' | 'settings' | 'not-set'>;
  storage: 'vercel-kv' | 'local-file' | 'unavailable';
}

/**
 * Builds the client-safe projection.
 *
 * The service-account JSON is a whole credential file: even its last 4 chars
 * would leak nothing useful, but a masked blob is meaningless anyway, so we
 * report only presence plus the client_email so the user can confirm WHICH
 * service account is loaded.
 */
export async function maskedSettings(): Promise<MaskedSettings> {
  const r = await resolveSettings();
  const stored = await loadSettings();

  let serviceAccountEmail = '';
  if (r.googleServiceAccountJson) {
    try {
      const parsed = JSON.parse(r.googleServiceAccountJson);
      if (typeof parsed?.client_email === 'string') serviceAccountEmail = parsed.client_email;
    } catch {
      serviceAccountEmail = 'invalid-json';
    }
  }

  return {
    youtubeApiKey: maskValue(r.youtubeApiKey),
    geminiApiKeys: r.geminiApiKeys.length ? r.geminiApiKeys.map(() => MASK).join('\n') : '',
    groqApiKeys: r.groqApiKeys.length ? r.groqApiKeys.map(() => MASK).join('\n') : '',
    googleServiceAccountJson: serviceAccountEmail ? `${MASK} (${serviceAccountEmail})` : '',
    googleSheetId: r.googleSheetId ? maskValue(r.googleSheetId) : '',
    adminEmail: r.adminEmail, // not a secret — shown so the user can verify digests land
    slackWebhook: r.slackWebhook ? maskValue(r.slackWebhook) : '',
    slackBotToken: r.slackBotToken ? maskValue(r.slackBotToken) : '',
    slackChannel: r.slackChannel, // a channel name is not a secret
    googleOAuthClientId: r.googleOAuthClientId, // public by design (it is in the consent URL)
    googleOAuthClientSecret: r.googleOAuthClientSecret ? maskValue(r.googleOAuthClientSecret) : '',
    // The refresh token is a bearer credential for the user's mailbox. We report
    // ONLY whether one exists — never a mask, never a fragment.
    googleOAuthRefreshToken: r.googleOAuthRefreshToken ? 'connected' : '',
    googleOAuthAccount: r.googleOAuthAccount,
    googleOAuthScopes: r.googleOAuthScopes,
    scanLogSheetId: r.scanLogSheetId ? maskValue(r.scanLogSheetId) : '',
    updatedAt: stored.updatedAt,
    has: {
      youtubeApiKey: Boolean(r.youtubeApiKey),
      geminiApiKeys: r.geminiApiKeys.length > 0,
      groqApiKeys: r.groqApiKeys.length > 0,
      googleServiceAccountJson: Boolean(r.googleServiceAccountJson),
      googleSheetId: Boolean(r.googleSheetId),
      adminEmail: Boolean(r.adminEmail),
      slackWebhook: Boolean(r.slackWebhook),
      slackBotToken: Boolean(r.slackBotToken),
      slackChannel: Boolean(r.slackChannel),
      googleOAuthClientId: Boolean(r.googleOAuthClientId),
      googleOAuthClientSecret: Boolean(r.googleOAuthClientSecret),
      googleOAuthRefreshToken: Boolean(r.googleOAuthRefreshToken),
      scanLogSheetId: Boolean(r.scanLogSheetId),
    },
    googleConnected: Boolean(r.googleOAuthRefreshToken),
    slackConnected: Boolean(r.slackWebhook || (r.slackBotToken && r.slackChannel)),
    counts: { geminiKeys: r.geminiApiKeys.length, groqKeys: r.groqApiKeys.length },
    sources: r.sources,
    storage: storageBackend(),
  };
}

/**
 * The UI shows masked values. If the user saves without editing a field we get
 * the mask back — that must be interpreted as "leave unchanged", not as "set
 * the literal string '•••••'".
 */
export function isMaskedValue(v: unknown): boolean {
  return typeof v === 'string' && v.includes(MASK);
}

/** Parses a textarea where each line is one key, de-duplicating. */
export function parseKeyLines(v: unknown): string[] | undefined {
  if (typeof v !== 'string') return undefined;
  if (isMaskedValue(v)) return undefined;
  const keys = v
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  return Array.from(new Set(keys));
}
