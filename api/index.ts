import express, { Request, Response, NextFunction } from 'express';
import dotenv from 'dotenv';
import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';
import {
  clearAdminCredential,
  isMaskedValue,
  loadAdminCredential,
  loadSettings,
  maskedSettings,
  parseKeyLines,
  resolveSettings,
  saveAdminCredential,
  saveSettings,
  storageDiagnostics,
} from '../lib/settings.js';
import { KeyManager, httpError } from '../lib/key-manager.js';
import { getSpreadsheetMeta, parseServiceAccount } from '../lib/google-sheets.js';
import { uploadJsonToDrive, uploadReportFile, listArchiveFiles, downloadArchiveFile, DriveError } from '../lib/google-drive.js';
import { SCHEMA_PREVIEW, runChat, type ChatMessage, type ChatModel } from '../lib/ai-chat.js';
import { buildCanonicalFacts, runFactCheck } from '../lib/factcheck.js';
import { TABS, executeTool, type ToolContext } from '../lib/ai-tools.js';
import { readSheetObjects } from '../lib/google-sheets.js';
import { readQueue, removeFromQueue } from '../lib/outreach.js';
import { analyseComments } from '../src/utils/commentIntelligence.js';
import {
  buildCanonicalReport,
  assertCanonicalConsistency,
  renderReportMarkdown,
  classifyLead,
  resolveStoredSignal,
  canonicalToFacts,
} from '../src/report/canonical.js';
import {
  isAffiliateBrand,
  isKnownNoProgramBrand,
  brandKey,
  lookupBrand,
} from '../src/report/brand-registry.js';
import {
  buildAuthUrl,
  createPkcePair,
  exchangeCodeForTokens,
  fetchUserEmail,
  grantedCapabilities,
  refreshAccessToken,
  revokeToken,
  signState,
  verifyState,
  type GoogleCapability,
} from '../lib/google-oauth.js';
import {
  appendSheetRows,
  createSpreadsheet,
  ensureTab,
  readSheetValues,
  scanLogHeader,
  sendGmailMessage,
  toScanLogRow,
  type ScanLogRowInput,
} from '../lib/google-workspace.js';
import { buildScanNotification, sendSlack } from '../lib/slack.js';

try {
  dotenv.config();
} catch {
  // ignore if .env missing in serverless runtime
}

const app = express();
app.use(express.json({ limit: '6mb' }));

// --- Server-Side Admin Authentication & Password Lock ---
/**
 * Signing key for Admin bearer tokens.
 *
 * A random per-instance key made every token invalid on the next lambda
 * instance: the client got a 401, cleared the token and dropped the user back on
 * the lock screen mid-action ("pressed enter, was logged out"). The fallback is
 * therefore derived from deployment-stable values, so all instances agree.
 * Prefer setting ADMIN_SESSION_SECRET explicitly.
 */
function deriveAdminSessionSecret(): string {
  const stable = [
    (process.env.ADMIN_PASSWORD || '').trim(),
    (process.env.ADMIN_RESET_CODE || '').trim(),
    (process.env.VERCEL_PROJECT_ID || '').trim(),
    (process.env.VERCEL_GIT_REPO_SLUG || '').trim(),
    'evergreen-admin-session-v1',
  ].join('|');
  return crypto.createHash('sha256').update(stable, 'utf8').digest('hex');
}

const ADMIN_SESSION_SECRET =
  (process.env.ADMIN_SESSION_SECRET || '').trim() || deriveAdminSessionSecret();
const ADMIN_TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const AUTH_MAX_ATTEMPTS = 5;
const AUTH_WINDOW_MS = 5 * 60 * 1000;

let adminTokenEpoch = 1;
const revokedTokenNonces = new Set<string>();
const authFailureMap = new Map<string, { count: number; resetAt: number }>();

interface StoredAdminCredential {
  salt: string;
  hash: string;
  kind: 'claimed' | 'override';
}

let storedAdminCredential: StoredAdminCredential | null = null;

/** True once the persisted Admin credential has been read for this instance. */
let adminCredentialRestored = false;
let adminCredentialRestorePromise: Promise<void> | null = null;

/**
 * Loads the persisted Admin password hash on the first auth-related request.
 *
 * The credential used to live only in this process's memory, so every new lambda
 * instance believed no password had ever been set and asked for first-run setup
 * again. Storage failures fall through to the instance's own credential so a
 * flush outage never locks the user out.
 */
function ensureAdminCredentialRestored(): Promise<void> {
  // When ADMIN_PASSWORD is set in env, skip loading stored credentials entirely.
  const envPw = (process.env.ADMIN_PASSWORD || '').trim();
  if (envPw) {
    adminCredentialRestored = true;
    return Promise.resolve();
  }
  if (adminCredentialRestored) return Promise.resolve();
  if (!adminCredentialRestorePromise) {
    adminCredentialRestorePromise = (async () => {
      try {
        const record = await loadAdminCredential();
        if (record && !storedAdminCredential) {
          storedAdminCredential = { salt: record.salt, hash: record.hash, kind: record.kind };
        }
      } catch {
        // Keep whatever this instance already has.
      }
      adminCredentialRestored = true;
    })();
  }
  return adminCredentialRestorePromise;
}

function getClientIp(req: Request): string {
  const fwd = readHeaderString(req, 'x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return String(req.ip || req.socket?.remoteAddress || 'unknown');
}

function checkAuthRateLimit(ip: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const entry = authFailureMap.get(ip);
  if (!entry || now > entry.resetAt) {
    return { allowed: true };
  }
  if (entry.count >= AUTH_MAX_ATTEMPTS) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
  }
  return { allowed: true };
}

function recordAuthFailure(ip: string): void {
  const now = Date.now();
  const entry = authFailureMap.get(ip);
  if (!entry || now > entry.resetAt) {
    authFailureMap.set(ip, { count: 1, resetAt: now + AUTH_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

function clearAuthFailures(ip: string): void {
  authFailureMap.delete(ip);
}

function safeEqualText(a: string, b: string): boolean {
  const digestA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const digestB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

function hashPasswordScrypt(password: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPasswordScrypt(password: string, cred: { salt: string; hash: string }): boolean {
  try {
    const derived = crypto.scryptSync(password, cred.salt, 64);
    const stored = Buffer.from(cred.hash, 'hex');
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

function getEffectiveAuthConfig(): {
  configured: boolean;
  source: 'env' | 'claimed' | 'override' | 'unconfigured';
  hasResetCode: boolean;
} {
  const envPw = (process.env.ADMIN_PASSWORD || '').trim();
  const hasResetCode = Boolean((process.env.ADMIN_RESET_CODE || '').trim());

  // When ADMIN_PASSWORD is set in env, always use it — bypass first-run setup entirely.
  if (envPw) {
    return { configured: true, source: 'env', hasResetCode };
  }
  if (storedAdminCredential?.kind === 'override') {
    return { configured: true, source: 'override', hasResetCode };
  }
  if (storedAdminCredential) {
    return { configured: true, source: 'claimed', hasResetCode };
  }
  return { configured: false, source: 'unconfigured', hasResetCode };
}

function verifyCurrentAdminPassword(candidate: string): boolean {
  if (!candidate) return false;
  const envPw = (process.env.ADMIN_PASSWORD || '').trim();

  // When ADMIN_PASSWORD is set in env, always verify against it.
  if (envPw) {
    return safeEqualText(candidate, envPw);
  }
  if (storedAdminCredential?.kind === 'override') {
    return verifyPasswordScrypt(candidate, storedAdminCredential);
  }
  if (storedAdminCredential) {
    return verifyPasswordScrypt(candidate, storedAdminCredential);
  }
  return false;
}

function issueAdminBearerToken(): string {
  const expMs = Date.now() + ADMIN_TOKEN_TTL_MS;
  const nonce = crypto.randomBytes(12).toString('hex');
  const payload = `v1.${expMs}.${adminTokenEpoch}.${nonce}`;
  const sig = crypto.createHmac('sha256', ADMIN_SESSION_SECRET).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

function verifyAdminBearerToken(req: Request): { valid: boolean; nonce?: string } {
  const authHeader = readHeaderString(req, 'authorization');
  if (!authHeader.toLowerCase().startsWith('bearer ')) {
    return { valid: false };
  }
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 5) return { valid: false };

  const [version, expStr, epochStr, nonce, sigHex] = parts;
  if (version !== 'v1' || !nonce || !sigHex) return { valid: false };

  const expMs = Number(expStr);
  const epoch = Number(epochStr);
  if (!Number.isFinite(expMs) || !Number.isFinite(epoch)) return { valid: false };
  if (Date.now() > expMs || epoch !== adminTokenEpoch) return { valid: false };
  if (revokedTokenNonces.has(nonce)) return { valid: false };

  const payload = `${version}.${expStr}.${epochStr}.${nonce}`;
  const expectedSig = crypto.createHmac('sha256', ADMIN_SESSION_SECRET).update(payload).digest('hex');
  if (!safeEqualText(sigHex, expectedSig)) return { valid: false };

  return { valid: true, nonce };
}

async function requireAdminAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  await ensureAdminCredentialRestored();
  const { valid } = verifyAdminBearerToken(req);
  if (!valid) {
    res.status(401).json({
      success: false,
      authRequired: true,
      error: 'Admin unlock required. Please enter your Admin password.',
    });
    return;
  }
  next();
}


interface ResolvedKeys {
  youtubePrimary: string;
  youtubePartner: string;
  youtubeList: Array<{ label: string; key: string }>;
  geminiKey: string;
  tavilyKey: string;
  sources: {
    youtube: string;
    youtubePartner: string;
    gemini: string;
    tavily: string;
  };
}

function readHeaderString(req: Request, name: string): string {
  const val = req.headers[name.toLowerCase()];
  if (typeof val === 'string') return val.trim();
  if (Array.isArray(val) && typeof val[0] === 'string') return val[0].trim();
  return '';
}

async function resolveKeys(req: Request): Promise<ResolvedKeys> {
  const hdrYt = readHeaderString(req, 'x-youtube-key');
  const hdrPartner = readHeaderString(req, 'x-youtube-partner-key');
  const hdrGemini = readHeaderString(req, 'x-gemini-key');
  const hdrTavily = readHeaderString(req, 'x-tavily-key');
  const preferPartner = readHeaderString(req, 'x-prefer-partner-yt') === 'true';

  // Keys saved in Settings (env vars already win over stored values inside
  // resolveSettings). The browser stopped sending key headers when keys moved
  // server-side, so reading headers and env only made every YouTube and AI route
  // answer "no keys configured" even though Settings tested green.
  const saved = await resolveSettings();
  const savedYoutubeLines = parseKeyLines(saved.youtubeApiKey) || [];
  const savedGeminiLines = saved.geminiApiKeys || [];
  const savedYoutube = savedYoutubeLines.length ? savedYoutubeLines[0].trim() : '';
  const savedGemini = savedGeminiLines.length ? savedGeminiLines[0].trim() : '';

  const envPartner = (process.env.YOUTUBE_PARTNER_API_KEY || '').trim();
  const envTavily = (process.env.TAVILY_API_KEY || '').trim();

  const youtubePrimary = hdrYt || savedYoutube;
  const youtubePartner = hdrPartner || envPartner;
  const geminiKey = hdrGemini || savedGemini;
  const tavilyKey = hdrTavily || envTavily;

  const candidates: Array<{ label: string; key: string }> = [];
  if (preferPartner) {
    if (youtubePartner) candidates.push({ label: 'Partner YouTube Key', key: youtubePartner });
    if (youtubePrimary && youtubePrimary !== youtubePartner) {
      candidates.push({ label: 'Primary YouTube Key', key: youtubePrimary });
    }
  } else {
    if (youtubePrimary) candidates.push({ label: 'Primary YouTube Key', key: youtubePrimary });
    if (youtubePartner && youtubePartner !== youtubePrimary) {
      candidates.push({ label: 'Partner YouTube Key', key: youtubePartner });
    }
  }

  return {
    youtubePrimary,
    youtubePartner,
    youtubeList: candidates,
    geminiKey,
    tavilyKey,
    sources: {
      youtube: hdrYt ? 'Custom UI Key' : savedYoutube ? 'Settings or Env' : 'Not Set',
      youtubePartner: hdrPartner ? 'Partner UI Key' : envPartner ? 'Server Env' : 'Not Set',
      gemini: hdrGemini ? 'Custom UI Key' : savedGemini ? 'Settings or Env' : 'Not Set',
      tavily: hdrTavily ? 'Custom UI Key' : envTavily ? 'Server Env' : 'Optional',
    },
  };
}

function getGeminiClient(apiKey: string): GoogleGenAI | null {
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// API Rate limits & Queue state
const rateLimits = {
  youtube: { max: 10000, window: 'day', current: 0 },
  tavily: { max: 100, window: 'day', current: 0 },
  gemini: { max: 1500, window: 'minute', current: 0 },
};

interface QueueTask {
  id: string;
  requestType: 'youtube_scrape' | 'tavily_enrich' | 'gemini_query';
  status: 'pending' | 'processing' | 'complete' | 'failed';
  priority: 'high' | 'normal' | 'low';
  query?: string;
  scheduledAt: string;
  completedAt?: string;
  errorMessage?: string;
}

const apiQueueItems: QueueTask[] = [];

function pushQueueTask(
  requestType: QueueTask['requestType'],
  status: QueueTask['status'],
  priority: QueueTask['priority'],
  query?: string,
  errorMessage?: string
): QueueTask {
  const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
  const task: QueueTask = {
    id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    requestType,
    status,
    priority,
    query,
    scheduledAt: now,
    completedAt: status === 'complete' ? now : undefined,
    errorMessage,
  };
  apiQueueItems.unshift(task);
  if (apiQueueItems.length > 150) apiQueueItems.pop();
  return task;
}

async function fetchYouTubeWithFailover(
  endpointUrl: string,
  baseParams: URLSearchParams,
  keys: Array<{ label: string; key: string }>
): Promise<{ ok: boolean; status: number; data: any; usedKeyLabel: string }> {
  let lastStatus = 500;
  let lastData: any = { error: { message: 'No YouTube API keys available.' } };
  let lastLabel = 'None';

  for (let i = 0; i < keys.length; i++) {
    const candidate = keys[i];
    lastLabel = candidate.label;
    const params = new URLSearchParams(baseParams.toString());
    params.set('key', candidate.key);

    const res = await fetch(`${endpointUrl}?${params.toString()}`);
    const json = (await res.json()) as any;
    lastStatus = res.status;
    lastData = json;

    if (res.ok && !json.error) {
      return { ok: true, status: res.status, data: json, usedKeyLabel: candidate.label };
    }

    const errMsg = String(json?.error?.message || '').toLowerCase();
    const isKeyOrQuotaIssue =
      res.status === 403 ||
      res.status === 400 ||
      errMsg.includes('quota') ||
      errMsg.includes('limit') ||
      errMsg.includes('key') ||
      errMsg.includes('forbidden');

    if (!isKeyOrQuotaIssue || i === keys.length - 1) {
      break;
    }
  }

  return { ok: false, status: lastStatus, data: lastData, usedKeyLabel: lastLabel };
}

// Helper: parse timestamps from real YouTube video descriptions & top comments
function parseRealTimestamps(text: string): Array<{ seconds: number; formatted: string; label: string }> {
  const results: Array<{ seconds: number; formatted: string; label: string }> = [];
  const seenSeconds = new Set<number>();
  const regex = /(?:^|\n|\s|[\[(])(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:[\])])?\s*[-–—:|)]?\s*([^\n\r]{0,90})/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const hours = match[1] ? parseInt(match[1], 10) : 0;
    const mins = parseInt(match[2], 10);
    const secs = parseInt(match[3], 10);
    if (mins >= 60 || secs >= 60) continue;
    const totalSeconds = hours * 3600 + mins * 60 + secs;
    if (totalSeconds <= 0 || seenSeconds.has(totalSeconds)) continue;
    seenSeconds.add(totalSeconds);
    const formatted =
      hours > 0
        ? `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
        : `${mins}:${String(secs).padStart(2, '0')}`;
    const label = (match[4] || '').trim();
    results.push({ seconds: totalSeconds, formatted, label });
  }
  return results;
}

const PARSING_ARTIFACT_WORDS = new Set([
  'go', 'play', 'guide', 'click', 'watch', 'join', 'try', 'get', 'free', 'learn',
  'docs', 'blog', 'shop', 'store', 'tool', 'tools', 'app', 'course', 'courses',
  'start', 'here', 'this', 'more', 'check', 'best', 'top', 'new', 'news', 'code',
  'deal', 'link', 'links', 'video', 'channel', 'subscribe', 'follow', 'share',
  'download', 'sign', 'read', 'test', 'demo', 'live', 'home', 'info', 'page',
  'site', 'web', 'forms', 'drive', 'github', 'gist', 'medium', 'substack',
  'bit', 'linktr', 'geni', 'amzn', 'tinyurl', 'rebrand', 't', 'x', 'goo', 'lnkd',
  'antihost', 'shareasale', 'impact', 'partnerstack', 'cj', 'awin',
  'nas', 'help', 'support', 'buy', 'coffee', 'donate', 'tip', 'tips',
  'buymeacoffee', 'kofi', 'patreon',
]);

const KNOWN_SHORT_BRANDS = new Set([
  'ibm', 'hp', 'lg', 'aws', 'sap', 'wix', 'amd', 'arm', 'dji', 'obs', 'n8n', 'arc', 'hey',
]);

// Creator shops and gear-list networks. An Amazon/gear list in a description is a
// creator's camera kit, not a paid placement. Counting it as one is how common-word
// artifacts ("Open", "Fellow", "Developers") entered the brand table as sponsors.
const GEAR_AFFILIATE_DOMAINS = ['amzn.to', 'amazon.', 'geni.us', 'shareasale.com'];

// Brands with no affiliate/sponsorship program. Derived from the ONE brand
// registry (src/report/brand-registry.ts) so the classifier, the report table
// and the outreach list can never disagree about a brand's status.
const NO_AFFILIATE_PROGRAM_BRANDS = new Set(
  ['chatgpt', 'midjourney', 'notebooklm', 'notebooklm', 'notebook', 'runway', 'runwayml', 'dokkio']
    .filter((b) => isKnownNoProgramBrand(b))
);

// Creator-owned products (books, courses) that read like a third-party sponsor.
// Keyed by the alphanumeric-only form used by sanitizeDetectedBrand.
const CREATOR_OWNED_PRODUCT_BRANDS: Record<string, string> = {
  buybackyourtime: "Dan Martell's own book (buybackyourtime.com)",
};

const SERVER_BRAND_OWNED_CHANNELS = [
  /\bcluely\b/i,
  /\btestmu\b/i,
  /\bsynthesia\b/i,
  /\bopenai\b/i,
  /\banthropic\b/i,
  /\belevenlabs\b/i,
  /\brunway\b/i,
  /\bmidjourney\b/i,
  /\breplit\b/i,
  /\blovable\b/i,
  /\bhostinger\b/i,
  /\bhubspot\b/i,
  /\bhiggsfield\b/i,
  /\bperplexity\b/i,
  /\bjasper\s*ai\b/i,
  /\bnotion\b/i,
  /\bfigma\b/i,
];

function isServerBrandOwnedChannel(channelName = ''): boolean {
  const clean = channelName.trim();
  if (!clean) return false;
  return SERVER_BRAND_OWNED_CHANNELS.some((rx) => rx.test(clean));
}

const COMMON_SINGLE_WORDS = new Set([
  'walter', 'fellow', 'tracking', 'resea',
  'notion', 'gamma', 'jasper', 'clay', 'linear', 'pulse', 'spark', 'boost', 'flow',
  'scale', 'orbit', 'nova', 'atlas', 'peak', 'edge', 'core', 'prime', 'mint',
  'aura', 'leap', 'forge', 'wave', 'sync', 'beam', 'craft', 'frame', 'bridge',
  'vault', 'radar', 'pilot', 'shift', 'matrix', 'nexus', 'vision', 'echo', 'helix',
  'prism', 'beacon', 'compass', 'anchor', 'shield', 'crown', 'flame', 'bolt',
  'flash', 'swift', 'rapid', 'smart', 'bright', 'clear', 'open', 'deep', 'fast',
  'next', 'now', 'one', 'pro', 'plus', 'box', 'hub', 'lab', 'labs', 'studio',
  'cloud', 'space', 'stack', 'base', 'desk', 'grid', 'list', 'plan', 'track',
  'path', 'step', 'zone', 'spot', 'card', 'key', 'tag', 'mark', 'note', 'book',
  'cast', 'mail', 'send', 'chat', 'talk', 'meet', 'call', 'work', 'team', 'club',
  'camp', 'guild', 'pack', 'kit', 'art', 'snap', 'clip', 'zoom', 'loop', 'mind',
  'brain', 'logic', 'sense', 'form', 'type', 'font', 'icon', 'logo', 'post',
  'feed', 'port', 'gate', 'dock', 'node', 'mesh', 'root', 'seed', 'tree', 'leaf',
  'rock', 'gold', 'star', 'moon', 'sun', 'sky', 'air', 'sea', 'fire', 'ice',
  'snow', 'wind', 'rain', 'blue', 'red', 'green', 'black', 'white', 'silver',
  'alpha', 'beta', 'delta', 'omega', 'sigma', 'ultra', 'mega', 'meta', 'omni',
  'auto', 'flex', 'easy', 'simple', 'true', 'real', 'pure', 'solid', 'safe',
  'trust', 'fair', 'wise', 'bold', 'keen', 'fresh', 'clean', 'focus', 'grow',
  'rise', 'aim', 'win', 'ace', 'hero', 'champ', 'guru', 'sage', 'expert',
  'master', 'mentor', 'coach', 'tutor', 'buddy', 'ally', 'partner',
]);

const SERVER_BRAND_NORMALIZATION_MAP: Record<string, string> = {
  'get-ryze': 'Ryze',
  'getryze': 'Ryze',
  'clickhubspot': 'HubSpot',
  'click-hubspot': 'HubSpot',
  'hubspot': 'HubSpot',
  'hostinger': 'Hostinger',
  'higgsfield': 'Higgsfield',
  'nordvpn': 'NordVPN',
};

const DICTIONARY_PROMO_STOPWORDS = new Set([
  'FOR', 'AND', 'IMAGE', 'CHANGES', 'HEADS', 'PLATFORMS', 'NEEDS', 'SMARTER',
  'BELOW', 'HERE', 'THIS', 'THAT', 'WITH', 'FROM', 'YOUR', 'MORE', 'FREE',
  'BEST', 'SAVE', 'DEAL', 'OFFER', 'LINK', 'CODE', 'PROMO', 'COUPON', 'TRIAL',
  'CLICK', 'JOIN', 'START', 'WATCH', 'LEARN', 'TODAY', 'VIDEOS', 'TOOLS',
]);

function sanitizeServerPromoCode(rawCode?: string | null): string | null {
  const cleaned = (rawCode || '').trim().toUpperCase().replace(/^["']|["']$/g, '');
  if (!cleaned) return null;
  if (cleaned.includes('REF=') || cleaned.includes('AFF=') || cleaned.includes('UTM_') || cleaned.includes('?') || cleaned.includes('=')) {
    return null;
  }
  if (DICTIONARY_PROMO_STOPWORDS.has(cleaned)) return null;
  if (!/^[A-Z]{2,}[A-Z0-9_-]*\d{2,}$/.test(cleaned)) return null;
  return cleaned;
}

function normalizeServerBrandCandidate(rawBrand: string): { normalized: string; strippedPrefix: boolean } {
  const base = rawBrand.replace(/\s*\[Needs Manual Verification\]$/i, '').trim();
  const lower = base.toLowerCase();
  if (SERVER_BRAND_NORMALIZATION_MAP[lower]) {
    return {
      normalized: SERVER_BRAND_NORMALIZATION_MAP[lower],
      strippedPrefix: lower !== SERVER_BRAND_NORMALIZATION_MAP[lower].toLowerCase(),
    };
  }
  const prefixMatch = base.match(/^(?:get-|try-|use-|go-|click-|click)([a-zA-Z0-9]{3,})$/i);
  if (prefixMatch) {
    const rest = prefixMatch[1];
    const mapped = SERVER_BRAND_NORMALIZATION_MAP[rest.toLowerCase()] || rest.charAt(0).toUpperCase() + rest.slice(1);
    return { normalized: mapped, strippedPrefix: true };
  }
  return { normalized: base, strippedPrefix: false };
}

function sanitizeDetectedBrand(
  rawCandidate: string,
  channelName = '',
  channelHandle = '',
  options: { explicitSponsorClause?: boolean; isAffiliateUrl?: boolean } = {}
): { brand: string; isSelfPromotion: boolean; needsManualVerification: boolean; qaNote?: string } {
  const rawCleaned = (rawCandidate || '').replace(/\s*\[Needs Manual Verification\]$/i, '').replace(/[.,!?:;]+$/, '').trim();
  if (!rawCleaned) return { brand: '', isSelfPromotion: false, needsManualVerification: false };

  const { normalized: cleaned, strippedPrefix } = normalizeServerBrandCandidate(rawCleaned);
  const lower = cleaned.toLowerCase();
  const alphaOnly = lower.replace(/[^a-z0-9]/g, '');

  // Reject parsing artifacts & non-brands (e.g., Go, Play, Guide, Nas, Help, Support)
  if (PARSING_ARTIFACT_WORDS.has(lower) || alphaOnly.length <= 1) {
    return { brand: '', isSelfPromotion: false, needsManualVerification: false, qaNote: `Filtered parsing artifact "${rawCleaned}"` };
  }

  // Reject unverified 2-3 char parsing artifacts not in known short-brand registry
  if (!/\s/.test(cleaned) && alphaOnly.length <= 3 && !KNOWN_SHORT_BRANDS.has(lower)) {
    return {
      brand: '',
      isSelfPromotion: false,
      needsManualVerification: false,
      qaNote: `Filtered short parsing artifact "${rawCleaned}"`,
    };
  }

  const normChan = (channelName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const normHandle = (channelHandle || '').toLowerCase().replace(/[^a-z0-9]/g, '');

  if (lower === 'ibm' && (!normChan.includes('ibm') || options.isAffiliateUrl || !options.explicitSponsorClause)) {
    return {
      brand: '',
      isSelfPromotion: false,
      needsManualVerification: false,
      qaNote: 'Filtered false-positive "Ibm" (channel is not IBM Technology)',
    };
  }

  // A creator promoting their own book/course is self-promotion, never a sponsor.
  const ownedProduct = CREATOR_OWNED_PRODUCT_BRANDS[alphaOnly] || CREATOR_OWNED_PRODUCT_BRANDS[lower];
  if (ownedProduct) {
    return {
      brand: 'Self-Promotion (Excluded)',
      isSelfPromotion: true,
      needsManualVerification: false,
      qaNote: `Excluded self-promotion "${cleaned}" (${ownedProduct})`,
    };
  }

  // Brands with no affiliate program: a bare link/mention is not a paid placement.
  // Counting one is how a plain mention becomes a phantom "sponsor" in the headline.
  if (isKnownNoProgramBrand(cleaned) || NO_AFFILIATE_PROGRAM_BRANDS.has(lower)) {
    if (options.isAffiliateUrl) {
      return {
        brand: '',
        isSelfPromotion: false,
        needsManualVerification: false,
        qaNote: `Filtered "${cleaned}" from affiliate detections (no affiliate program)`,
      };
    }
    return {
      brand: `${cleaned} [Needs Manual Verification]`,
      isSelfPromotion: false,
      needsManualVerification: true,
      qaNote: `Flagged "${cleaned}" [Needs Manual Verification] (no affiliate program)`,
    };
  }

  // Exclude self-promotions (e.g., Intellipaat promoting Intellipaat)
  if (
    alphaOnly.length >= 3 &&
    ((normChan && (normChan.includes(alphaOnly) || alphaOnly.includes(normChan))) ||
      (normHandle && (normHandle.includes(alphaOnly) || alphaOnly.includes(normHandle))))
  ) {
    return {
      brand: 'Self-Promotion (Excluded)',
      isSelfPromotion: true,
      needsManualVerification: false,
      qaNote: `Excluded self-promotion "${cleaned}" matching channel "${channelName}"`,
    };
  }

  // A single common English word is a parsing artifact, not a brand. Filter it
  // outright: tagging it and still counting it let "Open" hold a twelfth of the
  // affiliate view pool as a sponsor that does not exist.
  //
  // BUT a word that is a real, registered brand is not an artifact. "Notion",
  // "Linear", "Figma" and "Clay" are in this list because they are also
  // ordinary English words — and the list was silently deleting genuine
  // sponsorships, reporting a Notion ad read as "Unattributed". The registry is
  // the authority on what is a brand, so it wins over the word list. This is the
  // same rule the client sanitizer applies, so the card and the report agree.
  const isSingleWord = !/\s/.test(cleaned);
  if (isSingleWord && COMMON_SINGLE_WORDS.has(lower) && !lookupBrand(cleaned)) {
    return {
      brand: '',
      isSelfPromotion: false,
      needsManualVerification: false,
      qaNote: `Filtered common-word detection "${cleaned}" (not a verifiable brand)`,
    };
  }

  return {
    brand: cleaned,
    isSelfPromotion: false,
    needsManualVerification: false,
    qaNote: strippedPrefix ? `Stripped domain prefix "${rawCleaned}" → "${cleaned}"` : undefined,
  };
}

// Helper: extract factual sponsor disclosures, monetization links, promo codes, and emails
function extractCommercialSignals(
  text: string,
  hasPaidPlacementApiFlag = false,
  channelName = '',
  channelHandle = ''
) {
  const emailMatch = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g);
  const cleanEmails = (emailMatch || []).filter(
    (e) => !e.endsWith('.png') && !e.endsWith('.jpg') && !e.includes('example.com')
  );

  const codeMatches = Array.from(
    text.matchAll(/(?:use\s+code|promo\s+code|coupon\s+code|discount\s+code|code[:\s]+)\s*["']?([A-Z0-9_-]{3,20})["']?/gi)
  );
  let promoCode: string | null = null;
  for (const cm of codeMatches) {
    const valid = sanitizeServerPromoCode(cm[1]);
    if (valid) {
      promoCode = valid;
      break;
    }
  }

  const urlRegex = /https?:\/\/[^\s)>\]"']+/gi;
  const allUrls = text.match(urlRegex) || [];
  const nonSocialUrls = allUrls.filter((u) => {
    const lower = u.toLowerCase();
    return (
      !lower.includes('youtube.com') &&
      !lower.includes('youtu.be') &&
      !lower.includes('twitter.com') &&
      !lower.includes('x.com') &&
      !lower.includes('instagram.com') &&
      !lower.includes('tiktok.com') &&
      !lower.includes('discord.gg') &&
      !lower.includes('discord.com') &&
      !lower.includes('linkedin.com') &&
      !lower.includes('facebook.com')
    );
  });

  const sponsorKeywords = [
    'sponsored by',
    'thanks to',
    'partnered with',
    'in partnership with',
    'brought to you by',
    'paid promotion',
    'affiliate',
    'commission',
    'discount',
    'free trial',
    'use code',
    'promo code',
    'coupon',
    'get started with',
    'sign up with',
  ];

  // Gear-affiliate domains are deliberately absent (see GEAR_AFFILIATE_DOMAINS):
  // a camera kit list is not a sponsorship signal and must not enter the brand table.
  const monetizationDomains = [
    'bit.ly',
    'linktr.ee',
    'gumroad.com',
    'stan.store',
    'shopify.com',
    'skl.sh',
    'nordvpn.com',
    'notion.so',
    'notion.site',
  ];

  const donationDomains = [
    'buymeacoffee.com',
    'ko-fi.com',
    'patreon.com',
    'paypal.me',
    'gofundme.com',
  ];

  const donationKeywords = [
    'buy me a coffee',
    'ko-fi',
    'support me on patreon',
    'patreon',
    'tip jar',
  ];

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const sponsorLines = lines.filter((line) => {
    const lower = line.toLowerCase();
    return (
      sponsorKeywords.some((kw) => lower.includes(kw)) ||
      monetizationDomains.some((dom) => lower.includes(dom)) ||
      (promoCode && line.toUpperCase().includes(promoCode))
    );
  });

  const donationLines = lines.filter((line) => {
    const lower = line.toLowerCase();
    return donationDomains.some((d) => lower.includes(d)) || donationKeywords.some((kw) => lower.includes(kw));
  });

  const commercialCandidateUrls = nonSocialUrls.filter((u) => {
    const lower = u.toLowerCase();
    return !donationDomains.some((d) => lower.includes(d));
  });

  // A link to a brand with no affiliate program (Midjourney, NotebookLM) is a
  // creator using the tool, not a paid placement. Dropping it here keeps the
  // phantom signal out of the counts and out of the brand table.
  const qualifyingCommercialUrls = commercialCandidateUrls.filter((u) => {
    try {
      const host = new URL(u).hostname.replace(/^www\./, '').toLowerCase();
      const label = host.split('.')[0];
      return (
        !isKnownNoProgramBrand(label) &&
        !isKnownNoProgramBrand(host.replace(/\.[a-z]{2,}$/, '')) &&
        !NO_AFFILIATE_PROGRAM_BRANDS.has(label) &&
        !NO_AFFILIATE_PROGRAM_BRANDS.has(host.replace(/\.[a-z]{2,}$/, ''))
      );
    } catch {
      return true;
    }
  });

  const hasMonetizationUrl = qualifyingCommercialUrls.some((u) => {
    const lower = u.toLowerCase();
    return (
      monetizationDomains.some((d) => lower.includes(d)) ||
      lower.includes('?ref=') ||
      lower.includes('&ref=') ||
      lower.includes('?aff=') ||
      lower.includes('&aff=') ||
      lower.includes('utm_') ||
      lower.includes('via=') ||
      lower.includes('/sponsor')
    );
  });

  const hasDonationSignal = donationLines.length > 0;
  const hasAdsOrMonetization =
    hasPaidPlacementApiFlag || sponsorLines.length > 0 || Boolean(promoCode) || hasMonetizationUrl;

  // Rule 4 + E2: Mutually exclusive classification (paid takes precedence over affiliate; donations kept separate)
  let integrationType: 'sponsored_video' | 'ad_read' | 'affiliate' | 'donation' | 'unsponsored' = 'unsponsored';

  if (hasAdsOrMonetization) {
    const lowerAll = text.toLowerCase();
    if (
      hasPaidPlacementApiFlag ||
      lowerAll.includes('sponsored by') ||
      lowerAll.includes('paid promotion') ||
      lowerAll.includes('in partnership with') ||
      lowerAll.includes('brought to you by')
    ) {
      integrationType = 'sponsored_video';
    } else if (lowerAll.includes('thanks to') || lowerAll.includes('partnered with')) {
      integrationType = 'ad_read';
    } else if (promoCode || hasMonetizationUrl || lowerAll.includes('affiliate') || commercialCandidateUrls.length > 0) {
      integrationType = 'affiliate';
    } else {
      integrationType = 'ad_read';
    }
  } else if (hasDonationSignal) {
    integrationType = 'donation';
  }

  let detectedBrand = '';
  const sponsorByMatch = text.match(
    /(?:sponsored by|partnered with|brought to you by|thanks to|in partnership with)\s+([A-Z][A-Za-z0-9.&-]{1,25})/
  );
  if (sponsorByMatch) {
    const sanitized = sanitizeDetectedBrand(sponsorByMatch[1], channelName, channelHandle, {
      explicitSponsorClause: true,
      isAffiliateUrl: integrationType === 'affiliate',
    });
    detectedBrand = sanitized.brand;
  } else if (hasAdsOrMonetization && qualifyingCommercialUrls.length > 0) {
    for (const candidateUrl of qualifyingCommercialUrls) {
      try {
        const host = new URL(candidateUrl).hostname.replace(/^www\./, '');
        const parts = host.split('.');
        if (parts[0] && !['bit', 'linktr', 'geni', 'amzn', 't', 'goo', 'shareasale', 'chatgpt'].includes(parts[0])) {
          const rawPart = parts[0].charAt(0).toUpperCase() + parts[0].slice(1);
          const sanitized = sanitizeDetectedBrand(rawPart, channelName, channelHandle, {
            explicitSponsorClause: false,
            isAffiliateUrl: integrationType === 'affiliate' || hasMonetizationUrl,
          });
          if (sanitized.brand && !sanitized.isSelfPromotion) {
            detectedBrand = sanitized.brand;
            break;
          } else if (sanitized.isSelfPromotion) {
            detectedBrand = sanitized.brand;
          }
        }
      } catch {
        // ignore invalid url
      }
    }
  }

  return {
    email: cleanEmails[0] || null,
    promoCode,
    urls: qualifyingCommercialUrls,
    snippet: hasAdsOrMonetization
      ? sponsorLines[0] || lines.slice(0, 2).join(' — ').slice(0, 220)
      : hasDonationSignal
      ? donationLines[0] || 'Creator donation/tip jar link detected (non-commercial support link).'
      : 'Clean Video: zero link-bearing commercial signals in the description, top comments or channel description. Residual gaps: unretrieved text, link-free verbal mentions, undisclosed placements.',
    detectedBrand: hasAdsOrMonetization
      ? detectedBrand || 'Unattributed Commercial Signal'
      : hasDonationSignal
      ? 'Creator Donation / Tip Link'
      : 'None (Clean Video)',
    hasAdsOrMonetization,
    integrationType,
  };
}

function mapCountryToTier(country?: string): number {
  const c = (country || '').toUpperCase();
  if (['US', 'CA', 'GB', 'UK', 'AU', 'NZ'].includes(c)) return 1;
  if (['DE', 'FR', 'NL', 'SG', 'JP', 'KR', 'SE', 'CH', 'IE', 'NO', 'DK', 'AE'].includes(c)) return 2;
  if (c) return 3;
  return 1;
}

function buildCommentDraft(
  channelName: string,
  videoTitle: string,
  detectedBrand: string,
  hasAdsOrMonetization: boolean
): string {
  const shortTitle = videoTitle.length > 55 ? `${videoTitle.slice(0, 52)}...` : videoTitle;
  if (!hasAdsOrMonetization) {
    return `Hey ${channelName} — really enjoyed "${shortTitle}"! Your audience engagement here stands out, and we didn't spot any commercial signals in the description. We're onboarding vetted creators for relevant AI/software placements—where is the best place to send partnership details?`;
  }
  const sponsorRef =
    detectedBrand && !detectedBrand.startsWith('None') && detectedBrand !== 'Self-Promotion (Excluded)'
      ? `Also noticed the ${detectedBrand} integration fits your audience cleanly.`
      : `Your audience engagement on topics like this is super clear.`;
  return `Hey ${channelName} — really appreciated the breakdown in "${shortTitle}". ${sponsorRef} We're onboarding select creators to our vetted sponsor roster for upcoming integrations—where is the best place to send a quick brief?`;
}

async function verifyYouTubeVideoOEmbed(videoId: string): Promise<{
  videoId: string;
  title: string;
  authorName: string;
  authorUrl: string;
  thumbnailUrl: string;
} | null> {
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return null;
  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${encodeURIComponent(
      videoId
    )}&format=json`;
    const res = await fetch(oembedUrl);
    if (!res.ok) return null;
    const data = (await res.json()) as any;
    if (!data?.title || !data?.author_name) return null;
    return {
      videoId,
      title: String(data.title),
      authorName: String(data.author_name),
      authorUrl: String(data.author_url || ''),
      thumbnailUrl: String(data.thumbnail_url || ''),
    };
  } catch {
    return null;
  }
}

function chunkArray<T>(arr: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}

// --- Last-three-uploads analysis -------------------------------------------
// Every scanned channel gets its three most recent uploads pulled and measured.
// This is a *signal*, never a filter: a channel with one viral video and two
// quiet ones still appears in the results, it just scores lower on consistency.
//
// Quota cost per channel: 1 unit (playlistItems.list) + 1 unit (videos.list).
// The channel's uploads playlist id comes from the channels.list call we
// already make, so no extra request is needed for discovery.

export interface LastThreeVideo {
  videoId: string;
  title: string;
  url: string;
  publishedAt: string | null;
  daysSincePublished: number | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  engagementRatePct: number | null;
  fetchedAtUtc: string;
  source: string;
}

export interface LastThreeUploads {
  status: 'ok' | 'insufficient' | 'unavailable';
  reason: string | null;
  requested: number;
  returned: number;
  videos: LastThreeVideo[];
  totalViews: number | null;
  medianViews: number | null;
  meanViews: number | null;
  /** Share of the 3-video view total held by the single biggest video (0-100). */
  topVideoSharePct: number | null;
  /** How many of the returned videos clear the "meaningful reach" bar. */
  videosAboveThreshold: number;
  thresholdViews: number | null;
  /** Advisory label. Never used to exclude a channel. */
  consistency: 'consistent' | 'mixed' | 'single_video_dependent' | 'insufficient_data';
  consistencyNote: string;
  /** Bounded score adjustment, -6 .. +6. */
  scoreAdjustment: number;
  fetchedAtUtc: string;
  source: string;
}

const LAST_THREE_COUNT = 3;
// A video "carries" the channel when it reaches at least 25% of the channel's
// MEAN view count across the sampled uploads. The mean (not the median) is used
// deliberately: with only three samples the median is the middle video, so a
// channel with one 1M-view video and two 500-view videos would have a median of
// 500 and every video would clear the bar. The mean is pulled up by the outlier,
// which is exactly the case this signal exists to catch.
const LAST_THREE_THRESHOLD_RATIO = 0.25;
// Independent guard: if one video holds more than this share of sampled views,
// the channel is single-video dependent regardless of the threshold count.
const LAST_THREE_TOP_SHARE_CEILING_PCT = 70;

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export function analyzeLastThreeUploads(
  videos: LastThreeVideo[],
  requested = LAST_THREE_COUNT
): LastThreeUploads {
  const fetchedAtUtc = new Date().toISOString();
  const source = 'YouTube Data API v3 · playlistItems.list + videos.list';

  const withViews = videos.filter((v) => typeof v.views === 'number' && v.views !== null);
  const viewValues = withViews.map((v) => v.views as number);

  if (videos.length === 0) {
    return {
      status: 'unavailable',
      reason: 'No public uploads returned for this channel (empty uploads playlist, or the channel hides its uploads).',
      requested,
      returned: 0,
      videos: [],
      totalViews: null,
      medianViews: null,
      meanViews: null,
      topVideoSharePct: null,
      videosAboveThreshold: 0,
      thresholdViews: null,
      consistency: 'insufficient_data',
      consistencyNote: 'No uploads available — consistency cannot be assessed. Channel is not penalised for this.',
      scoreAdjustment: 0,
      fetchedAtUtc,
      source,
    };
  }

  if (viewValues.length === 0) {
    return {
      status: 'insufficient',
      reason: 'Uploads were found but view counts were withheld by the API (hidden statistics).',
      requested,
      returned: videos.length,
      videos,
      totalViews: null,
      medianViews: null,
      meanViews: null,
      topVideoSharePct: null,
      videosAboveThreshold: 0,
      thresholdViews: null,
      consistency: 'insufficient_data',
      consistencyNote: 'View counts unavailable — consistency cannot be assessed. Channel is not penalised for this.',
      scoreAdjustment: 0,
      fetchedAtUtc,
      source,
    };
  }

  const totalViews = viewValues.reduce((s, v) => s + v, 0);
  const med = median(viewValues);
  const mean = Math.round(totalViews / viewValues.length);
  const maxViews = Math.max(...viewValues);
  const topVideoSharePct = totalViews > 0 ? Number(((maxViews / totalViews) * 100).toFixed(1)) : null;
  const thresholdViews = Math.round(mean * LAST_THREE_THRESHOLD_RATIO);
  const videosAboveThreshold = viewValues.filter((v) => v >= thresholdViews).length;
  const topShareTooHigh =
    topVideoSharePct !== null && topVideoSharePct > LAST_THREE_TOP_SHARE_CEILING_PCT;

  let consistency: LastThreeUploads['consistency'];
  let consistencyNote: string;
  let scoreAdjustment = 0;

  if (videos.length < requested) {
    consistency = 'insufficient_data';
    consistencyNote = `Only ${videos.length} of ${requested} recent uploads available — sample too small to judge consistency. No score adjustment applied.`;
    scoreAdjustment = 0;
  } else if (topShareTooHigh) {
    consistency = 'single_video_dependent';
    consistencyNote = `One video holds ${topVideoSharePct}% of the ${totalViews.toLocaleString()} views across the last ${videos.length} uploads (ceiling ${LAST_THREE_TOP_SHARE_CEILING_PCT}%). Visibility rests on a single video.`;
    scoreAdjustment = -6;
  } else if (videosAboveThreshold >= 3) {
    consistency = 'consistent';
    consistencyNote = `All ${videos.length} recent uploads cleared ${thresholdViews.toLocaleString()} views (25% of the ${mean.toLocaleString()}-view mean). Engagement is not resting on one video.`;
    scoreAdjustment = 6;
  } else if (videosAboveThreshold === 2) {
    consistency = 'mixed';
    consistencyNote = `2 of ${videos.length} recent uploads cleared ${thresholdViews.toLocaleString()} views. Reach is broad but uneven.`;
    scoreAdjustment = 2;
  } else {
    consistency = 'single_video_dependent';
    consistencyNote = `Only ${videosAboveThreshold} of ${videos.length} recent uploads cleared ${thresholdViews.toLocaleString()} views; the top video holds ${topVideoSharePct}% of sampled views. Visibility may rest on a single video.`;
    scoreAdjustment = -6;
  }

  return {
    status: videos.length < requested ? 'insufficient' : 'ok',
    reason:
      videos.length < requested
        ? `Channel has only ${videos.length} public upload(s); ${requested} were requested.`
        : null,
    requested,
    returned: videos.length,
    videos,
    totalViews,
    medianViews: med,
    meanViews: mean,
    topVideoSharePct,
    videosAboveThreshold,
    thresholdViews,
    consistency,
    consistencyNote,
    scoreAdjustment,
    fetchedAtUtc,
    source,
  };
}

async function fetchLastThreeUploadsForChannels(
  channelIds: string[],
  uploadsPlaylistByChannel: Map<string, string>,
  keys: Array<{ label: string; key: string }>,
  maxChannels = 25
): Promise<Map<string, LastThreeUploads>> {
  const result = new Map<string, LastThreeUploads>();
  const targets = channelIds.slice(0, maxChannels);

  for (const channelId of targets) {
    const playlistId = uploadsPlaylistByChannel.get(channelId);
    if (!playlistId) {
      result.set(
        channelId,
        analyzeLastThreeUploads([], LAST_THREE_COUNT)
      );
      continue;
    }

    try {
      const plParams = new URLSearchParams({
        part: 'snippet,contentDetails',
        playlistId,
        maxResults: String(LAST_THREE_COUNT),
      });
      const plRes = await fetchYouTubeWithFailover(
        'https://www.googleapis.com/youtube/v3/playlistItems',
        plParams,
        keys
      );
      rateLimits.youtube.current += 1;

      if (!plRes.ok) {
        result.set(channelId, {
          ...analyzeLastThreeUploads([], LAST_THREE_COUNT),
          reason: `Uploads playlist unavailable: ${plRes.data?.error?.message || `HTTP ${plRes.status}`}`,
        });
        continue;
      }

      const items = (plRes.data.items || []).filter(
        (it: any) => it?.contentDetails?.videoId && it?.snippet?.title !== 'Private video'
      );
      const videoIds = items.map((it: any) => it.contentDetails.videoId).slice(0, LAST_THREE_COUNT);

      if (videoIds.length === 0) {
        result.set(channelId, analyzeLastThreeUploads([], LAST_THREE_COUNT));
        continue;
      }

      const vidParams = new URLSearchParams({
        part: 'snippet,statistics',
        id: videoIds.join(','),
      });
      const vidRes = await fetchYouTubeWithFailover(
        'https://www.googleapis.com/youtube/v3/videos',
        vidParams,
        keys
      );
      rateLimits.youtube.current += 1;

      if (!vidRes.ok) {
        result.set(channelId, {
          ...analyzeLastThreeUploads([], LAST_THREE_COUNT),
          reason: `Video statistics unavailable: ${vidRes.data?.error?.message || `HTTP ${vidRes.status}`}`,
        });
        continue;
      }

      const statsById = new Map<string, any>();
      for (const v of vidRes.data.items || []) statsById.set(v.id, v);

      const fetchedAtUtc = new Date().toISOString();
      const videos: LastThreeVideo[] = videoIds.map((vid: string) => {
        const v = statsById.get(vid);
        const snippet = v?.snippet || {};
        const stats = v?.statistics || {};
        const publishedAt = snippet.publishedAt || null;
        const daysSincePublished = publishedAt
          ? Math.max(0, Math.floor((Date.now() - new Date(publishedAt).getTime()) / 86400000))
          : null;

        // YouTube hides like/comment counts on some videos. Absent means null,
        // never 0 — a zero would read as "no engagement" when it means "unknown".
        const views = stats.viewCount !== undefined ? Number(stats.viewCount) : null;
        const likes = stats.likeCount !== undefined ? Number(stats.likeCount) : null;
        const comments = stats.commentCount !== undefined ? Number(stats.commentCount) : null;
        const engagementRatePct =
          views && views > 0 && likes !== null && comments !== null
            ? Number((((likes + comments) / views) * 100).toFixed(2))
            : null;

        return {
          videoId: vid,
          title: snippet.title || '(title unavailable)',
          url: `https://www.youtube.com/watch?v=${vid}`,
          publishedAt,
          daysSincePublished,
          views,
          likes,
          comments,
          engagementRatePct,
          fetchedAtUtc,
          source: 'YouTube Data API v3 · videos.list (snippet,statistics)',
        };
      });

      result.set(channelId, analyzeLastThreeUploads(videos, LAST_THREE_COUNT));
    } catch (err: any) {
      result.set(channelId, {
        ...analyzeLastThreeUploads([], LAST_THREE_COUNT),
        reason: `Last-three-uploads fetch failed: ${err?.message || 'unknown error'}`,
      });
    }
  }

  return result;
}

// Health check
app.get('/api/health', (_req, res) => {
  // Ops visibility without secrets: which build is live and whether the
  // deployment can actually see the Redis store. Both are needed to tell a stale
  // deployment apart from a project without the Upstash variables.
  const diag = storageDiagnostics();
  res.json({
    ok: true,
    timestamp: new Date().toISOString(),
    commit: (process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 7) || 'unknown',
    storage: { backend: diag.backend, kvConfigured: diag.kvConfigured },
    // Which variables this deployment can see, by name only — never values.
    // Distinguishes "deployment predates the variables" from "the variables
    // belong to another project / are not attached to this one".
    envPresent: {
      KV_REST_API_URL: Boolean((process.env.KV_REST_API_URL || '').trim()),
      KV_REST_API_TOKEN: Boolean((process.env.KV_REST_API_TOKEN || '').trim()),
      UPSTASH_REDIS_REST_URL: Boolean((process.env.UPSTASH_REDIS_REST_URL || '').trim()),
      REDIS_URL: Boolean((process.env.REDIS_URL || '').trim()),
      ADMIN_PASSWORD: Boolean((process.env.ADMIN_PASSWORD || '').trim()),
      SETTINGS_ENCRYPTION_KEY: Boolean((process.env.SETTINGS_ENCRYPTION_KEY || '').trim()),
    },
  });
});

// Admin Lock & Auth Routes
app.get('/api/auth/status', async (req, res) => {
  await ensureAdminCredentialRestored();
  const cfg = getEffectiveAuthConfig();
  const { valid } = verifyAdminBearerToken(req);
  res.json({
    success: true,
    configured: cfg.configured,
    source: cfg.source,
    hasResetCode: cfg.hasResetCode,
    authenticated: valid,
  });
});

app.post('/api/auth/setup', async (req, res) => {
  // First-run setup is bypassed when ADMIN_PASSWORD is set in env.
  const envPw = (process.env.ADMIN_PASSWORD || '').trim();
  if (envPw) {
    return res.status(403).json({
      success: false,
      error: 'Admin password is configured via server environment. Unlock with the existing password.',
    });
  }
  await ensureAdminCredentialRestored();
  if (storedAdminCredential) {
    return res.status(403).json({
      success: false,
      error: 'Admin password is already configured. Unlock with the existing password or reset it.',
    });
  }

  const { password } = req.body || {};
  if (typeof password !== 'string' || password.length < 8) {
    return res.status(400).json({
      success: false,
      error: 'Admin password must be at least 8 characters long.',
    });
  }

  const hashed = hashPasswordScrypt(password);
  storedAdminCredential = { ...hashed, kind: 'claimed' };
  await saveAdminCredential({ ...hashed, kind: 'claimed' });
  adminTokenEpoch += 1;
  revokedTokenNonces.clear();
  const token = issueAdminBearerToken();

  return res.json({
    success: true,
    token,
    configured: true,
    source: 'claimed',
  });
});

app.post('/api/auth/unlock', async (req, res) => {
  await ensureAdminCredentialRestored();
  const ip = getClientIp(req);
  const limit = checkAuthRateLimit(ip);
  if (!limit.allowed) {
    return res.status(429).json({
      success: false,
      error: `Too many failed unlock attempts. Try again in ${limit.retryAfterSec}s.`,
    });
  }

  const cfg = getEffectiveAuthConfig();
  if (!cfg.configured) {
    return res.status(400).json({
      success: false,
      error: 'Admin password is not configured yet. Complete first-run setup.',
    });
  }

  const { password } = req.body || {};
  if (typeof password !== 'string' || !verifyCurrentAdminPassword(password)) {
    recordAuthFailure(ip);
    return res.status(401).json({
      success: false,
      error: 'Incorrect Admin password.',
    });
  }

  clearAuthFailures(ip);
  const token = issueAdminBearerToken();
  return res.json({
    success: true,
    token,
    configured: true,
    source: cfg.source,
  });
});

app.post('/api/auth/lock', (req, res) => {
  const { valid, nonce } = verifyAdminBearerToken(req);
  if (valid && nonce) {
    revokedTokenNonces.add(nonce);
    if (revokedTokenNonces.size > 1000) {
      revokedTokenNonces.clear();
      adminTokenEpoch += 1;
    }
  }
  return res.json({ success: true });
});

app.post('/api/auth/change-password', requireAdminAuth, async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (typeof currentPassword !== 'string' || !verifyCurrentAdminPassword(currentPassword)) {
    return res.status(401).json({
      success: false,
      error: 'Current Admin password is incorrect.',
    });
  }
  if (typeof newPassword !== 'string' || newPassword.length < 8) {
    return res.status(400).json({
      success: false,
      error: 'New Admin password must be at least 8 characters long.',
    });
  }

  const envPw = (process.env.ADMIN_PASSWORD || '').trim();
  const hashed = hashPasswordScrypt(newPassword);
  storedAdminCredential = { ...hashed, kind: envPw ? 'override' : 'claimed' };
  await saveAdminCredential({ ...hashed, kind: envPw ? 'override' : 'claimed' });
  adminTokenEpoch += 1;
  revokedTokenNonces.clear();

  const token = issueAdminBearerToken();
  return res.json({
    success: true,
    token,
    source: storedAdminCredential.kind,
    envOverrideWarning: Boolean(envPw),
  });
});

app.post('/api/auth/reset-password', async (req, res) => {
  await ensureAdminCredentialRestored();
  const ip = getClientIp(req);
  const limit = checkAuthRateLimit(ip);
  if (!limit.allowed) {
    return res.status(429).json({
      success: false,
      error: `Too many failed attempts. Try again in ${limit.retryAfterSec}s.`,
    });
  }

  const { currentPassword, recoveryCode, newPassword, mode } = req.body || {};
  const session = verifyAdminBearerToken(req);
  const envPw = (process.env.ADMIN_PASSWORD || '').trim();
  const envResetCode = (process.env.ADMIN_RESET_CODE || '').trim();

  let authorizedBy = '';
  if (typeof recoveryCode === 'string' && recoveryCode.trim() && envResetCode) {
    if (!safeEqualText(recoveryCode.trim(), envResetCode)) {
      recordAuthFailure(ip);
      return res.status(401).json({ success: false, error: 'Invalid recovery code.' });
    }
    authorizedBy = 'recovery_code';
  } else if (session.valid) {
    if (typeof currentPassword !== 'string' || !verifyCurrentAdminPassword(currentPassword)) {
      recordAuthFailure(ip);
      return res.status(401).json({
        success: false,
        error: 'Verify your current Admin password (or recovery code) to reset.',
      });
    }
    authorizedBy = 'session_and_password';
  } else {
    return res.status(401).json({
      success: false,
      authRequired: true,
      error: envResetCode
        ? 'Provide a valid recovery code or unlock first to reset the Admin password.'
        : 'Unlock first or update ADMIN_PASSWORD in your server Secrets to reset.',
    });
  }

  clearAuthFailures(ip);

  if (mode === 'clear_to_setup') {
    if (envPw) {
      return res.status(400).json({
        success: false,
        error: 'ADMIN_PASSWORD is set in server environment Secrets. Update it in Secrets or set a new runtime password directly.',
      });
    }
    storedAdminCredential = null;
    await clearAdminCredential();
    adminTokenEpoch += 1;
    revokedTokenNonces.clear();
    return res.json({
      success: true,
      resetToSetup: true,
      authorizedBy,
    });
  }

  if (typeof newPassword !== 'string' || newPassword.length < 8) {
    return res.status(400).json({
      success: false,
      error: 'New Admin password must be at least 8 characters long.',
    });
  }

  const hashed = hashPasswordScrypt(newPassword);
  storedAdminCredential = { ...hashed, kind: envPw ? 'override' : 'claimed' };
  await saveAdminCredential({ ...hashed, kind: envPw ? 'override' : 'claimed' });
  adminTokenEpoch += 1;
  revokedTokenNonces.clear();
  const token = issueAdminBearerToken();

  return res.json({
    success: true,
    token,
    source: storedAdminCredential.kind,
    envOverrideWarning: Boolean(envPw),
    authorizedBy,
  });
});

// Integration status route (booleans + source labels only, never exposes raw keys)
app.get('/api/status', requireAdminAuth, async (req, res) => {
  const keys = await resolveKeys(req);
  res.json({
    gemini: Boolean(keys.geminiKey),
    youtube: Boolean(keys.youtubePrimary),
    youtubePartner: Boolean(keys.youtubePartner),
    tavily: Boolean(keys.tavilyKey),
    youtubeSource: keys.sources.youtube,
    youtubePartnerSource: keys.sources.youtubePartner,
    geminiSource: keys.sources.gemini,
    tavilySource: keys.sources.tavily,
  });
});

// Queue & Rate Limits routes
app.get('/api/queue', requireAdminAuth, (_req, res) => {
  res.json({ success: true, queue: apiQueueItems, rateLimits });
});

app.post('/api/queue/add', requireAdminAuth, (req, res) => {
  const { requestType, priority, query } = req.body || {};
  const validTypes = ['youtube_scrape', 'tavily_enrich', 'gemini_query'];
  const type = validTypes.includes(requestType) ? requestType : 'youtube_scrape';
  const validPriorities = ['high', 'normal', 'low'];
  const prio = validPriorities.includes(priority) ? priority : 'normal';
  const task = pushQueueTask(type, 'pending', prio, typeof query === 'string' ? query.slice(0, 120) : undefined);
  res.json({ success: true, item: task, queue: apiQueueItems, rateLimits });
});

app.post('/api/queue/retry', requireAdminAuth, (req, res) => {
  const { id } = req.body || {};
  const idx = apiQueueItems.findIndex((t) => t.id === id);
  if (idx === -1) {
    return res.status(404).json({ error: 'Queue task not found' });
  }
  apiQueueItems[idx].status = 'pending';
  apiQueueItems[idx].errorMessage = undefined;
  res.json({ success: true, item: apiQueueItems[idx], queue: apiQueueItems });
});

// Factual YouTube Fresh Search Route (Primary + Partner Key Failover, 25-100 videos, dateWindow, pagination)
app.post('/api/youtube/search', requireAdminAuth, async (req, res) => {
  const {
    query,
    maxResults = 50,
    regionCode = '',
    order = 'relevance',
    niche = '',
    dateWindow = 'all',
    pageToken: initialPageToken = '',
  } = req.body || {};

  if (typeof query !== 'string' || !query.trim()) {
    return res.status(400).json({ error: 'Search query is required.' });
  }

  const keys = await resolveKeys(req);
  const cleanQuery = query.trim().slice(0, 200);
  const targetCount = Math.min(Math.max(Number(maxResults) || 50, 5), 100);

  if (rateLimits.youtube.current >= rateLimits.youtube.max && keys.youtubeList.length === 0) {
    const queuedTask = pushQueueTask('youtube_scrape', 'pending', 'high', cleanQuery, 'Daily YouTube API quota reached');
    return res.status(429).json({
      queued: true,
      task: queuedTask,
      error: 'YouTube API daily quota limit reached. Add a Partner YouTube Key in Settings or retry later.',
    });
  }

  const task = pushQueueTask(
    'youtube_scrape',
    'processing',
    'high',
    `${cleanQuery} (${targetCount} videos, ${dateWindow})`
  );

  // PRIMARY & PARTNER KEY PATH: Official YouTube Data API v3 with automatic failover
  if (keys.youtubeList.length > 0) {
    try {
      const searchItems: any[] = [];
      let pageToken = typeof initialPageToken === 'string' ? initialPageToken : '';
      let pagesFetched = 0;
      let activeKeyLabel = keys.youtubeList[0].label;

      let publishedAfter = '';
      let publishedBefore = '';
      if (dateWindow === '30d') {
        publishedAfter = new Date(Date.now() - 30 * 86400000).toISOString();
      } else if (dateWindow === '60d') {
        publishedAfter = new Date(Date.now() - 60 * 86400000).toISOString();
      } else if (dateWindow === '90d') {
        publishedAfter = new Date(Date.now() - 90 * 86400000).toISOString();
      } else if (dateWindow === 'older_90d') {
        publishedBefore = new Date(Date.now() - 90 * 86400000).toISOString();
      }

      while (searchItems.length < targetCount && pagesFetched < 2) {
        const batchSize = Math.min(50, targetCount - searchItems.length);
        const searchParams = new URLSearchParams({
          part: 'snippet',
          type: 'video',
          maxResults: String(batchSize),
          q: cleanQuery,
          order: ['relevance', 'viewCount', 'date', 'rating'].includes(order) ? order : 'relevance',
        });
        if (regionCode && /^[A-Z]{2}$/i.test(regionCode)) {
          searchParams.set('regionCode', regionCode.toUpperCase());
        }
        if (publishedAfter) searchParams.set('publishedAfter', publishedAfter);
        if (publishedBefore) searchParams.set('publishedBefore', publishedBefore);
        if (pageToken) searchParams.set('pageToken', pageToken);

        const searchResult = await fetchYouTubeWithFailover(
          'https://www.googleapis.com/youtube/v3/search',
          searchParams,
          keys.youtubeList
        );
        rateLimits.youtube.current += 100;
        activeKeyLabel = searchResult.usedKeyLabel;

        if (!searchResult.ok) {
          task.status = 'failed';
          task.errorMessage = searchResult.data?.error?.message || `YouTube API HTTP ${searchResult.status}`;
          return res.status(searchResult.status >= 400 ? searchResult.status : 500).json({
            error: task.errorMessage,
            queue: apiQueueItems,
            rateLimits,
          });
        }

        const pageItems = searchResult.data.items || [];
        searchItems.push(...pageItems);
        pageToken = searchResult.data.nextPageToken || '';
        pagesFetched += 1;
        if (!pageToken || pageItems.length === 0) break;
      }

      if (searchItems.length === 0) {
        task.status = 'complete';
        task.completedAt = new Date().toISOString().replace('T', ' ').substring(0, 19);
        return res.json({
          success: true,
          source: `YouTube Data API v3 · ${activeKeyLabel}`,
          query: cleanQuery,
          nextPageToken: '',
          leads: [],
          mentions: [],
          queue: apiQueueItems,
          rateLimits,
        });
      }

      const videoIds = Array.from(new Set(searchItems.map((i: any) => i.id?.videoId).filter(Boolean))) as string[];
      const channelIds = Array.from(
        new Set(searchItems.map((i: any) => i.snippet?.channelId).filter(Boolean))
      ) as string[];

      const activeKeyList = [
        ...keys.youtubeList.filter((k) => k.label === activeKeyLabel),
        ...keys.youtubeList.filter((k) => k.label !== activeKeyLabel),
      ];

      const videosById = new Map<string, any>();
      for (const vidChunk of chunkArray(videoIds, 50)) {
        const vidParams = new URLSearchParams({
          part: 'snippet,statistics,contentDetails,paidProductPlacementDetails',
          id: vidChunk.join(','),
        });
        const vidRes = await fetchYouTubeWithFailover(
          'https://www.googleapis.com/youtube/v3/videos',
          vidParams,
          activeKeyList
        );
        rateLimits.youtube.current += 1;
        if (vidRes.ok) {
          for (const v of vidRes.data.items || []) {
            videosById.set(v.id, v);
          }
        }
      }

      const channelsById = new Map<string, any>();
      for (const chanChunk of chunkArray(channelIds, 50)) {
        const chanParams = new URLSearchParams({
          // contentDetails gives us the uploads playlist id, so the last-three
          // uploads can be fetched without an extra discovery request.
          part: 'snippet,statistics,contentDetails',
          id: chanChunk.join(','),
        });
        const chanRes = await fetchYouTubeWithFailover(
          'https://www.googleapis.com/youtube/v3/channels',
          chanParams,
          activeKeyList
        );
        rateLimits.youtube.current += 1;
        if (chanRes.ok) {
          for (const c of chanRes.data.items || []) {
            channelsById.set(c.id, c);
          }
        }
      }

      const commentsByVideo = new Map<string, string[]>();
      await Promise.all(
        videoIds.slice(0, 20).map(async (vid: string) => {
          try {
            const cParams = new URLSearchParams({
              part: 'snippet',
              videoId: vid,
              order: 'relevance',
              maxResults: '5',
              textFormat: 'plainText',
            });
            const cRes = await fetchYouTubeWithFailover(
              'https://www.googleapis.com/youtube/v3/commentThreads',
              cParams,
              activeKeyList
            );
            rateLimits.youtube.current += 1;
            if (cRes.ok) {
              const texts = (cRes.data.items || [])
                .map((ct: any) => ct.snippet?.topLevelComment?.snippet?.textDisplay || '')
                .filter(Boolean);
              commentsByVideo.set(vid, texts);
            }
          } catch {
            // Comments may be disabled
          }
        })
      );

      const leadsMap = new Map<string, any>();
      const mentions: any[] = [];

      // Comment intelligence is computed here, once per scan, from comments the
      // pipeline has already fetched — no extra API call, no quota cost.
      // A classifier failure must never break a scan, so it is wrapped.
      let commentIntelByVideo = new Map<string, any>();
      try {
        for (const [vid, texts] of commentsByVideo.entries()) {
          commentIntelByVideo.set(vid, analyseComments(texts));
        }
      } catch (err: any) {
        console.warn('[comments] intelligence pass failed; continuing without it:', err?.message);
        commentIntelByVideo = new Map();
      }

      for (const item of searchItems) {
        const videoId = item.id?.videoId;
        if (!videoId || mentions.some((m) => m.videoId === videoId)) continue;

        const videoData = videosById.get(videoId);
        const snippet = videoData?.snippet || item.snippet;
        const stats = videoData?.statistics || {};
        const hasPaidPlacement = Boolean(videoData?.paidProductPlacementDetails?.hasPaidProductPlacement);
        const channelId = snippet.channelId;
        const channelData = channelsById.get(channelId);
        const chanSnippet = channelData?.snippet || {};
        const chanStats = channelData?.statistics || {};

        const description = snippet.description || '';
        const chanDescription = chanSnippet.description || '';
        const topComments = commentsByVideo.get(videoId) || [];
        const combinedText = `${description}\n${topComments.join('\n')}\n${chanDescription}`;

        const signals = extractCommercialSignals(
          combinedText,
          hasPaidPlacement,
          snippet.channelTitle || '',
          chanSnippet.customUrl || ''
        );
        const timestamps = parseRealTimestamps(`${description}\n${topComments.join('\n')}`);

        const sponsorChapter = timestamps.find((t) =>
          /sponsor|ad\b|ads\b|partner|promo|notion|vpn|skillshare|brilliant|offer|deal|thanks|hostinger|code/i.test(
            t.label
          )
        );
        const chosenTimestamp = sponsorChapter || timestamps[0] || null;
        const timestampSeconds = chosenTimestamp ? chosenTimestamp.seconds : 0;
        const timestampFormatted = chosenTimestamp ? chosenTimestamp.formatted : '0:00';

        const viewCount = Number(stats.viewCount || 0);
        const likeCount = Number(stats.likeCount || 0);
        const commentCount = Number(stats.commentCount || 0);
        const publishedDate = new Date(snippet.publishedAt || Date.now());
        const daysSincePublished = Math.max(1, Math.floor((Date.now() - publishedDate.getTime()) / (1000 * 60 * 60 * 24)));
        const dailyViews = Math.max(1, Math.round(viewCount / daysSincePublished));
        const engagementRate = viewCount > 0 ? Number((((likeCount + commentCount) / viewCount) * 100).toFixed(2)) : 0;

        const ageBonus = daysSincePublished >= 90 ? 30 : daysSincePublished >= 30 ? 20 : 8;
        const velocityBonus = Math.min(45, Math.round(Math.log10(Math.max(10, dailyViews)) * 10));
        const totalViewBonus = Math.min(25, Math.round(Math.log10(Math.max(100, viewCount)) * 4));
        const evergreenScore = Math.min(99, ageBonus + velocityBonus + totalViewBonus);
        const isUntappedEvergreen = !signals.hasAdsOrMonetization && (viewCount >= 5000 || dailyViews >= 150);

        const subscribers = Number(chanStats.subscriberCount || 0);
        const country = chanSnippet.country || 'US';
        const regionTier = mapCountryToTier(country);
        const handle = chanSnippet.customUrl || `@${snippet.channelTitle.replace(/\s+/g, '').toLowerCase()}`;

        const rawScore =
          45 +
          Math.min(20, Math.round(engagementRate * 3)) +
          Math.min(18, Math.round(Math.log10(Math.max(10, dailyViews)) * 3.5)) +
          (signals.email ? 10 : 0) +
          (signals.hasAdsOrMonetization ? 5 : 4);
        const fitScore = Math.min(99, Math.max(40, rawScore));

        const videoUrl =
          timestampSeconds > 0
            ? `https://www.youtube.com/watch?v=${videoId}&t=${timestampSeconds}s`
            : `https://www.youtube.com/watch?v=${videoId}`;

        const commentDraft = buildCommentDraft(
          snippet.channelTitle,
          snippet.title,
          signals.detectedBrand,
          signals.hasAdsOrMonetization
        );
        const publishedStr = (snippet.publishedAt || '').substring(0, 10);

        mentions.push({
          id: `yt_${videoId}`,
          brand: signals.detectedBrand,
          category: niche || cleanQuery,
          channelName: snippet.channelTitle,
          channelId,
          videoTitle: snippet.title,
          videoId,
          videoUrl,
          thumbnailUrl: snippet.thumbnails?.medium?.url || snippet.thumbnails?.default?.url || '',
          timestampSeconds,
          timestampFormatted,
          hasExplicitTimestamp: Boolean(chosenTimestamp),
          type: signals.integrationType,
          code: signals.promoCode,
          snippet: signals.snippet,
          location: signals.hasAdsOrMonetization
            ? topComments.some((c) => c.includes('http') || /code|sponsor/i.test(c))
              ? 'Description & Comments'
              : 'Video Description'
            : 'Clean Video (Text-only scan)',
          verifiedAt: publishedStr,
          viewCount,
          dailyViews,
          daysSincePublished,
          hasAdsOrMonetization: signals.hasAdsOrMonetization,
          isUntappedEvergreen,
          evergreenScore,
          commentDraft,
          // Comment-derived signals. Absent when no comments were retrievable,
          // which every consumer must treat as "unknown", not as "none".
          commentIntent: commentIntelByVideo.get(videoId)?.intent,
          commentSentiment: commentIntelByVideo.get(videoId)?.sentiment,
          // Whether there was any text at all to scan. `false` means this video
          // is UNKNOWN for detection purposes and must never be counted clean.
          textRetrieved: Boolean(description && description.trim()) || topComments.length > 0,
          source: `YouTube API (${activeKeyLabel})`,
        });

        if (!leadsMap.has(channelId)) {
          leadsMap.set(channelId, {
            id: channelId,
            channelName: snippet.channelTitle,
            handle,
            subscribers,
            dailyViews,
            monthlyViews: dailyViews * 30,
            engagementRate,
            regionTier,
            country,
            commercialIntent: signals.hasAdsOrMonetization
              ? `Monetized Channel (${signals.integrationType})`
              : 'Clean Video (Zero Text Signals)',
            accessibility: signals.email ? 'Email Found' : 'No Email',
            email: signals.email,
            emailConfidence: signals.email ? 'Verified from YouTube Description/About' : null,
            score: fitScore,
            niche: niche || cleanQuery,
            verifiedMentions: signals.hasAdsOrMonetization ? 1 : 0,
            activeSponsors:
              signals.hasAdsOrMonetization &&
              signals.detectedBrand !== 'None (Clean Video)' &&
              signals.detectedBrand !== 'None (No Commercial Links Detected)' &&
              signals.detectedBrand !== 'None (No Ads)' &&
              signals.detectedBrand !== 'Self-Promotion (Excluded)' &&
              signals.detectedBrand !== 'Unattributed Commercial Signal'
                ? [signals.detectedBrand]
                : [],
            primaryType: signals.integrationType,
            hasAdsOrMonetization: signals.hasAdsOrMonetization,
            isUntappedEvergreen,
            evergreenScore,
            topVideoId: videoId,
            topVideoTitle: snippet.title,
            topVideoUrl: videoUrl,
            publishedAt: publishedStr,
            daysSincePublished,
            commentDraft,
            source: `YouTube API (${activeKeyLabel})`,
          });
        } else {
          const existing = leadsMap.get(channelId);
          if (signals.hasAdsOrMonetization) {
            existing.verifiedMentions += 1;
            existing.hasAdsOrMonetization = true;
            existing.commercialIntent = `Monetized Channel (${signals.integrationType})`;
            if (
              !signals.detectedBrand.startsWith('None') &&
              signals.detectedBrand !== 'Self-Promotion (Excluded)' &&
              signals.detectedBrand !== 'Unattributed Commercial Signal' &&
              !existing.activeSponsors.includes(signals.detectedBrand)
            ) {
              existing.activeSponsors.push(signals.detectedBrand);
            }
          }
          if (dailyViews > existing.dailyViews) {
            existing.dailyViews = dailyViews;
            existing.monthlyViews = dailyViews * 30;
            existing.topVideoId = videoId;
            existing.topVideoTitle = snippet.title;
            existing.topVideoUrl = videoUrl;
            existing.publishedAt = publishedStr;
            existing.daysSincePublished = daysSincePublished;
          }
        }
      }

      task.status = 'complete';
      task.completedAt = new Date().toISOString().replace('T', ' ').substring(0, 19);

      // --- Last-three-uploads pass ---------------------------------------
      // Runs after the lead set is built so every scanned channel gets the same
      // treatment. Capped to keep the extra quota bounded (2 units per channel).
      const uploadsPlaylistByChannel = new Map<string, string>();
      for (const [chanId, chanData] of channelsById.entries()) {
        const uploadsId = chanData?.contentDetails?.relatedPlaylists?.uploads;
        if (uploadsId) uploadsPlaylistByChannel.set(chanId, uploadsId);
      }

      const lastThreeByChannel = await fetchLastThreeUploadsForChannels(
        Array.from(leadsMap.keys()),
        uploadsPlaylistByChannel,
        activeKeyList,
        // Raised from 25. Each channel costs 2 quota units, so 100 channels is
        // 200 units of the 10,000/day budget — affordable, and it lifts scan
        // coverage from ~2% of a 1,500-channel sample to a usable slice. The
        // cap still exists because an unbounded pass would exhaust the daily
        // quota on one search; the report now discloses the remainder instead
        // of presenting it as a quality verdict.
        100
      );

      for (const [chanId, lead] of leadsMap.entries()) {
        const analysis = lastThreeByChannel.get(chanId);
        if (!analysis) continue;
        lead.lastThree = analysis;
        // Bounded, additive, and never a filter: the channel stays in the result
        // set regardless of the adjustment.
        lead.score = Math.min(99, Math.max(1, Math.round((lead.score || 0) + analysis.scoreAdjustment)));
        lead.scoreBreakdown = {
          ...(lead.scoreBreakdown || {}),
          lastThreeAdjustment: analysis.scoreAdjustment,
          lastThreeConsistency: analysis.consistency,
        };
      }

      return res.json({
        success: true,
        source: `YouTube Data API v3 · ${activeKeyLabel} (${mentions.length} videos in batch)`,
        query: cleanQuery,
        nextPageToken: pageToken,
        leads: Array.from(leadsMap.values()),
        mentions,
        lastThreeCoverage: {
          channelsScanned: leadsMap.size,
          channelsAnalysed: lastThreeByChannel.size,
          requestedPerChannel: LAST_THREE_COUNT,
          note: 'Last-three-upload consistency is an advisory signal. It adjusts ranking by at most ±6 points and never removes a channel from the results.',
        },
        queue: apiQueueItems,
        rateLimits,
      });
    } catch (err: any) {
      task.status = 'failed';
      task.errorMessage = err.message || 'YouTube API request failed';
      return res.status(500).json({ error: task.errorMessage, queue: apiQueueItems, rateLimits });
    }
  }

  // SECONDARY PATH (when neither Primary nor Partner YOUTUBE_API_KEY is configured)
  const ai = getGeminiClient(keys.geminiKey);
  if (!ai) {
    task.status = 'failed';
    task.errorMessage = 'No YouTube or Gemini API keys configured.';
    return res.status(400).json({
      error:
        'No YouTube or Gemini API keys configured. Open Settings -> API Keys to enter your YouTube API Key, Partner YouTube Key, or Gemini Key.',
      queue: apiQueueItems,
      rateLimits,
    });
  }

  try {
    const subQueries = [
      `site:youtube.com/watch "${cleanQuery}"`,
      `site:youtube.com/watch "${cleanQuery}" tutorial OR review OR guide`,
      `site:youtube.com/watch "${cleanQuery}" comparison OR setup OR workflow`,
    ];

    const responses = await Promise.all(
      subQueries.map((sq) =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Find as many real, distinct YouTube video watch URLs (youtube.com/watch?v=...) as possible matching: ${sq}. List their direct youtube.com/watch?v= links.`,
          config: { tools: [{ googleSearch: {} }] },
        })
      )
    );
    rateLimits.gemini.current = Math.min(rateLimits.gemini.max, rateLimits.gemini.current + subQueries.length);

    const candidateIds = new Set<string>();
    for (const searchResponse of responses) {
      const chunks = searchResponse.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      for (const chunk of chunks) {
        const uri = (chunk as any)?.web?.uri || '';
        const match = uri.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
        if (match) candidateIds.add(match[1]);
      }
      const textMatches = (searchResponse.text || '').matchAll(
        /(?:youtube\.com\/watch\?v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/g
      );
      for (const m of textMatches) {
        candidateIds.add(m[1]);
      }
    }

    const verifiedVideos = (
      await Promise.all(
        Array.from(candidateIds)
          .slice(0, Math.min(targetCount, 40))
          .map((id) => verifyYouTubeVideoOEmbed(id))
      )
    ).filter((v): v is NonNullable<typeof v> => v !== null);

    if (verifiedVideos.length === 0) {
      task.status = 'failed';
      task.errorMessage = 'No verified YouTube video links found without YouTube API key.';
      return res.status(400).json({
        error:
          'No verified YouTube videos returned. Add your Primary or Partner YouTube API Key in Settings to fetch 50–100 videos per batch with view counts and ad scanning.',
        queue: apiQueueItems,
        rateLimits,
      });
    }

    const leads: any[] = [];
    const mentions: any[] = [];
    const seenAuthors = new Set<string>();
    const todayStr = new Date().toISOString().substring(0, 10);

    for (const v of verifiedVideos) {
      const videoUrl = `https://www.youtube.com/watch?v=${v.videoId}`;
      const commentDraft = buildCommentDraft(v.authorName, v.title, 'None (No Ads)', false);

      mentions.push({
        id: `oembed_${v.videoId}`,
        brand: 'Needs YouTube Key for Desc Scan',
        category: niche || cleanQuery,
        channelName: v.authorName,
        channelId: v.authorUrl || v.authorName,
        videoTitle: v.title,
        videoId: v.videoId,
        videoUrl,
        thumbnailUrl: v.thumbnailUrl,
        timestampSeconds: 0,
        timestampFormatted: '0:00',
        hasExplicitTimestamp: false,
        type: 'unsponsored',
        code: null,
        snippet: `Verified real YouTube video via oEmbed (${v.authorName}). Add a YouTube API Key (or Partner Key) in Settings for 50–100 video pagination, view counts, and No-Ads detection.`,
        location: 'YouTube oEmbed Verified',
        verifiedAt: todayStr,
        viewCount: 0,
        dailyViews: 0,
        daysSincePublished: 1,
        hasAdsOrMonetization: false,
        isUntappedEvergreen: false,
        evergreenScore: 0,
        commentDraft,
        source: 'YouTube oEmbed + Google Search',
      });

      if (!seenAuthors.has(v.authorName)) {
        seenAuthors.add(v.authorName);
        leads.push({
          id: `chan_${v.videoId}`,
          channelName: v.authorName,
          handle: v.authorUrl.replace('https://www.youtube.com/', '') || `@${v.authorName.replace(/\s+/g, '').toLowerCase()}`,
          subscribers: 0,
          dailyViews: 0,
          monthlyViews: 0,
          engagementRate: 0,
          regionTier: 1,
          country: 'Verified',
          commercialIntent: 'Add YouTube Key in Settings for metrics',
          accessibility: 'No Email',
          email: null,
          emailConfidence: null,
          score: 80,
          niche: niche || cleanQuery,
          verifiedMentions: 0,
          activeSponsors: [],
          primaryType: 'unsponsored',
          hasAdsOrMonetization: false,
          isUntappedEvergreen: false,
          evergreenScore: 0,
          topVideoId: v.videoId,
          topVideoTitle: v.title,
          topVideoUrl: videoUrl,
          publishedAt: todayStr,
          daysSincePublished: 1,
          commentDraft,
          source: 'YouTube oEmbed + Google Search',
        });
      }
    }

    task.status = 'complete';
    task.completedAt = new Date().toISOString().replace('T', ' ').substring(0, 19);

    return res.json({
      success: true,
      source: `YouTube oEmbed + Google Search (${mentions.length} verified videos)`,
      warning:
        'Running in Gemini oEmbed fallback mode. Enter your Primary or Partner YouTube API Key in Settings for 50–100 video batches, date range filtering, and view/sponsor metrics.',
      query: cleanQuery,
      nextPageToken: '',
      leads,
      mentions,
      queue: apiQueueItems,
      rateLimits,
    });
  } catch (err: any) {
    task.status = 'failed';
    task.errorMessage = err.message || 'Search grounding failed';
    return res.status(500).json({ error: task.errorMessage, queue: apiQueueItems, rateLimits });
  }
});

// Generate tailored Cold Outreach Comment Section Draft
app.post('/api/reports/repurpose', requireAdminAuth, async (req, res) => {
  const {
    reportTitle = 'YouTube Commercial Activity Intelligence Report',
    category = 'Creator Economy',
    channelsCount = 0,
    videosCount = 0,
    totalViews = 0,
    capturedAtUtc = new Date().toISOString().replace('T', ' ').substring(0, 16) + ' UTC',
    markdown = '',
    mentions = [],
    format = 'article',
    customAngle = '',
  } = req.body || {};

  const disclaimer = `Snapshot captured via YouTube API on ${capturedAtUtc}. Views and metadata are dynamic and will change.`;
  const topVideosText = Array.isArray(mentions)
    ? mentions
        .slice(0, 10)
        .map(
          (m: any) =>
            `- ${m.channelName}: "${m.videoTitle}" (${Number(m.viewCount || 0).toLocaleString()} Snapshot Views | Avg Daily Views (Lifetime): ${Number(
              m.dailyViews || 0
            ).toLocaleString()} | Signal: ${m.type} | Brand: ${m.brand} | URL: ${m.videoUrl})`
        )
        .join('\n')
    : '';

  const fallbackByFormat: Record<string, string> = {
    article: `# Cross-Niche & Commercial Signal Audit: What ${videosCount} Videos & ${Number(
      totalViews
    ).toLocaleString()} Snapshot Views Reveal About ${category}

*Data Source: ${reportTitle} (${channelsCount} audited channels · Scope: top ${videosCount} results in "${category}"; not representative of entire YouTube)*
*${disclaimer}*

## Commercial Activity vs. Clean Videos (Monetized & Untapped Channels)
This API snapshot audited **${channelsCount} YouTube channels** and **${videosCount} videos**, capturing **${Number(
      totalViews
    ).toLocaleString()} Snapshot Views**. ${
      customAngle ? `Examined through **${customAngle}**, ` : ''
    }videos separate cleanly into mutually exclusive **Commercial Signals**: \`sponsored_video\` (paid placement), \`ad_read\` (verbal mention), \`affiliate\` (affiliate URL), non-commercial \`donation\` links, and \`unsponsored\` (**Clean Video** — no link-bearing commercial signal in the description, top comments or channel description).

## Cross-Niche Arbitrage Value
AI brands can acquire attention across less saturated placement inventory than saturated AI-niche videos—targeting adjacent audience overlap rather than competing for the same saturated AI creator slots.

## Verified Signals From the API Snapshot
${topVideosText || markdown.slice(0, 900)}`,
    linkedin: `We audited a YouTube API snapshot of ${videosCount} videos (${Number(
      totalViews
    ).toLocaleString()} Snapshot Views across ${channelsCount} channels) in "${category}".

${customAngle ? `Focus — ${customAngle}:\n\n` : ''}Key findings from the mutually exclusive signal audit:
• Commercial Signals are partitioned into paid placements (sponsored_video), verbal mentions (ad_read), and affiliate URLs (affiliate)—with creator donation links kept separate and zero double-counting.
• Clean Videos (split between monetized and fully untapped channels) show zero text-based commercial signals (visual/verbal placements not detected).
• Cross-Niche Arbitrage: AI brands can acquire attention across less saturated placement inventory than saturated AI-niche videos.

Scope: covers "${category}", top ${videosCount} results (not representative of entire YouTube).
${disclaimer}`,
    x_thread: `1/ API Snapshot: Audited ${videosCount} YouTube videos in "${category}" (${Number(
      totalViews
    ).toLocaleString()} Snapshot Views across ${channelsCount} channels).

Mutually exclusive Commercial Signal breakdown—no double-counting, no speculative budget claims 🧵👇

2/ Every video carries ONE primary signal: sponsored_video > ad_read > affiliate > donation (non-commercial) > Clean Video (unsponsored).

3/ Clean Videos (split by monetized vs. unmonetized channels) show no link-bearing commercial signal in the description, top comments or channel description. Residual gaps: unretrieved text, link-free verbal mentions, undisclosed placements.

4/ Cross-niche arbitrage: AI brands can acquire attention across less saturated placement inventory than saturated AI-niche videos.

5/ Top snapshot records:
${mentions
  .slice(0, 3)
  .map((m: any) => `• ${m.channelName} (${Number(m.viewCount || 0).toLocaleString()} Snapshot Views · ${m.type})`)
  .join('\n')}

6/ Scope: top ${videosCount} results in "${category}" (not representative of entire YouTube).
${disclaimer}`,
  };

  const keys = await resolveKeys(req);
  const ai = getGeminiClient(keys.geminiKey);
  if (!ai) {
    return res.json({
      success: true,
      content: fallbackByFormat[format] || fallbackByFormat.article,
    });
  }

  const formatInstructions: Record<string, string> = {
    article:
      'Write an original, publication-ready analysis article (500–700 words) using the Intel Engine rules, citing verified channels and Snapshot Views.',
    linkedin:
      'Write a crisp LinkedIn post (180–260 words) highlighting mutually exclusive signal types, clean videos (monetized vs. untapped channels), and cross-niche arbitrage.',
    x_thread:
      'Write a 5–7 tweet X/Twitter thread numbered 1/, 2/, etc., unpacking the audited Commercial Signals and Clean Video arbitrage without financial claims.',
  };

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `You are Intel Engine v3, a YouTube Competitive Intelligence System. Generate 100% original content strictly from the audited report below.

Selected Report Title: ${reportTitle}
Vertical / Scope: ${category} (top ${videosCount} results; not representative of entire YouTube)
Channels Audited: ${channelsCount}
Videos Analyzed: ${videosCount}
Snapshot Views: ${Number(totalViews).toLocaleString()}
Target Format: ${format}
Custom Angle: ${customAngle || 'Cross-niche arbitrage & Commercial Signal Density'}

Task:
${formatInstructions[format] || formatInstructions.article}

Verified Video Records:
${topVideosText || 'None'}

Briefing Excerpt:
${String(markdown).slice(0, 2200)}

INTEL ENGINE v3 RULES (ZERO TOLERANCE):
1. ZERO FINANCIAL CLAIMS: Never say "spend", "budget", "CPM", or "paid $X". Use "Commercial Activity", "Monetization Effort", or "Signal Density".
2. MANDATORY API DISCLAIMER: Include verbatim: "${disclaimer}"
3. TERMINOLOGY PRECISION: Use "Commercial Signal" (not "commercial link"), "Snapshot Views", "Avg Daily Views (Lifetime)", and clearly separate clean videos in monetized vs. untapped channels (clean = no link-bearing commercial signal in description, top comments or channel description; state residual gaps \u2014 unretrieved text, link-free verbal mentions, undisclosed placements \u2014 rather than claiming visual/verbal detection). For videos <7 days old, note "Day-1 spike; sustained rate unknown (<7d old)".
4. MUTUALLY EXCLUSIVE SIGNALS: Never conflate sponsored_video, ad_read, affiliate, and donation/tip links.
5. CROSS-NICHE FRAMING: Never claim a non-AI video is "about AI"; explain audience overlap and note that AI brands can acquire attention across less saturated placement inventory than saturated AI-niche videos.
6. SANITIZATION: Exclude parsing artifacts and self-promotions; exclude AI brand-owned vendor channels from clean spotlights; keep [Needs Manual Verification] tags intact.`,
    });
    rateLimits.gemini.current = Math.min(rateLimits.gemini.max, rateLimits.gemini.current + 1);
    res.json({
      success: true,
      content: (response.text || '').trim() || fallbackByFormat[format] || fallbackByFormat.article,
    });
  } catch {
    res.json({
      success: true,
      content: fallbackByFormat[format] || fallbackByFormat.article,
    });
  }
});

// Gemini AI Query Route (Grounded with Google Search)
app.post('/api/ai/query', requireAdminAuth, async (req, res) => {
  const { prompt, model: requestedModel } = req.body || {};
  if (typeof prompt !== 'string' || !prompt.trim()) {
    return res.status(400).json({ error: 'Prompt is required.' });
  }

  const keys = await resolveKeys(req);
  const ai = getGeminiClient(keys.geminiKey);
  if (!ai) {
    return res.status(400).json({
      error: 'GEMINI_API_KEY is not configured. Add your Gemini API key in Settings -> API Keys or server Secrets.',
    });
  }

  const allowedModels = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
  const modelName = allowedModels.includes(requestedModel) ? requestedModel : 'gemini-4-hydrogen';
  const task = pushQueueTask('gemini_query', 'processing', 'normal', prompt.slice(0, 100));

  try {
    const response = await ai.models.generateContent({
      model: modelName,
      contents: prompt.trim(),
      config: {
        systemInstruction:
          'You are Evergreen Intel Engine, an analyst specializing in factual YouTube creator sponsorships, CPM benchmarks, and outreach copywriting. Only cite factual information and verified sources.',
        tools: [{ googleSearch: {} }],
      },
    });

    rateLimits.gemini.current = Math.min(rateLimits.gemini.max, rateLimits.gemini.current + 1);
    task.status = 'complete';
    task.completedAt = new Date().toISOString().replace('T', ' ').substring(0, 19);

    const sources = (response.candidates?.[0]?.groundingMetadata?.groundingChunks || [])
      .map((c: any) => c?.web)
      .filter((w: any) => w?.uri && w?.title)
      .slice(0, 6);

    res.json({
      success: true,
      result: response.text || 'No response generated.',
      sources,
      queue: apiQueueItems,
      rateLimits,
    });
  } catch (err: any) {
    task.status = 'failed';
    task.errorMessage = err.message || 'Gemini query failed';
    res.status(500).json({ error: task.errorMessage, queue: apiQueueItems, rateLimits });
  }
});

// Factual OSINT Email Enrichment Route
app.post('/api/reports/generate', requireAdminAuth, async (req, res) => {
  const { query, reportTitle, leads = [], mentions = [], capturedAtUtc, searchConfig = null } =
    req.body || {};
  if (!Array.isArray(leads) || leads.length === 0) {
    return res.status(400).json({ error: 'Select or search at least 1 channel/video to build a factual report.' });
  }

  const utcStamp =
    typeof capturedAtUtc === 'string' && capturedAtUtc.trim()
      ? capturedAtUtc.trim()
      : `${new Date().toISOString().replace('T', ' ').substring(0, 16)} UTC`;
  const disclaimer = `Snapshot captured via YouTube API on ${utcStamp}. Views and metadata are dynamic and will change.`;

  // A "top 50" slice is only reproducible with the search parameters that built
  // it. Without them the report states that it cannot be reproduced, rather than
  // implying this sample is the whole market.
  const searchConfigLine =
    searchConfig && typeof searchConfig === 'object'
      ? `Originating search: q="${String(searchConfig.query || query || '').slice(
          0,
          200
        )}", order=${String(searchConfig.order || 'relevance')}, regionCode=${
          searchConfig.regionCode ? String(searchConfig.regionCode).toUpperCase() : 'any'
        }, dateWindow=${String(searchConfig.dateWindow || 'all')}, maxResults=${
          searchConfig.maxResults ? Number(searchConfig.maxResults) : 'n/a'
        }.`
      : 'Originating search parameters (order, region, date window, max results) were not supplied with this report, so this slice is not reproducible as-is; re-run the search with pinned parameters before comparing two snapshots.';

  const keys = await resolveKeys(req);
  const ai = getGeminiClient(keys.geminiKey);

  let rawBrandCount = 0;
  let filteredOutCount = 0;
  let verifiedBrandCount = 0;
  let manualVerifyCount = 0;
  const filteredTokenCounts = new Map<string, number>();

  const sanitizedBase = mentions.map((m: any) => {
    const rawType = m.type || (m.hasAdsOrMonetization ? 'sponsored_video' : 'unsponsored');
    let signal =
      rawType === 'product_placement' || rawType === 'co_branding' ? 'sponsored_video' : rawType;

    const snippetText = String(m.snippet || '');
    const rawBrand = String(m.brand || '').trim();
    const isDonationText = /(?:buymeacoffee\.com|ko-fi\.com|patreon\.com|paypal\.me|gofundme\.com|buy me a coffee)/i.test(
      `${snippetText} ${rawBrand}`
    );
    const hasExplicitPaid = /\b(sponsored by|paid promotion|in partnership with|brought to you by|use code|promo code|affiliate)\b/i.test(
      snippetText
    );
    if (signal === 'donation' || (isDonationText && !hasExplicitPaid && signal !== 'ad_read')) {
      signal = 'donation';
    }

    const hasRawBrand =
      Boolean(rawBrand) &&
      !rawBrand.startsWith('None') &&
      rawBrand !== 'Unattributed Commercial Signal' &&
      rawBrand !== 'Sponsor / Affiliate Detected' &&
      rawBrand !== 'Creator Donation / Tip Link' &&
      !rawBrand.includes('Needs YouTube Key') &&
      !rawBrand.includes('Needs YOUTUBE_API_KEY');

    const checked = sanitizeDetectedBrand(rawBrand, m.channelName || '', '', {
      explicitSponsorClause: signal === 'sponsored_video' || signal === 'ad_read',
      isAffiliateUrl: signal === 'affiliate',
    });

    if (hasRawBrand && signal !== 'donation') {
      rawBrandCount += 1;
      if (checked.isSelfPromotion || !checked.brand) {
        filteredOutCount += 1;
        const tok = checked.isSelfPromotion ? `${rawBrand} (self-promo)` : rawBrand;
        filteredTokenCounts.set(tok, (filteredTokenCounts.get(tok) || 0) + 1);
      } else if (checked.needsManualVerification) {
        manualVerifyCount += 1;
      } else {
        verifiedBrandCount += 1;
      }
    }

    // A creator promoting their own book/course is not an external sponsor. The
    // report excludes self-promotions, so the video must stop counting as a
    // commercial signal here too — otherwise the rule is only cosmetic.
    const isSelfPromo =
      signal !== 'donation' &&
      (checked.isSelfPromotion || rawBrand === 'Self-Promotion (Excluded)');
    // Affiliate evidence built only from a rejected brand candidate (a common-word
    // artifact or a brand with no affiliate program) is not a placement either —
    // unless the video also carries a real promo code.
    //
    // It must NOT become 'unsponsored'. A video with a detected affiliate link is
    // not clean, untapped inventory: demoting it to clean inflated the clean count
    // and the untapped-channel count in the very report meant to prove them. It
    // becomes 'unverified_commercial' — commercial evidence exists, but no
    // documented program backs it — and the canonical builder discloses it in §3.
    const brandEvidenceRejected = !checked.brand && !sanitizeServerPromoCode(m.code);
    if (isSelfPromo) {
      signal = 'unsponsored';
    } else if (signal === 'affiliate' && brandEvidenceRejected) {
      signal = 'unverified_commercial';
    }

    // The signal is the authority on whether this row is commercial. Requiring
    // `hasAdsOrMonetization` as well erased real signals: a row whose type is
    // `sponsored_video` (or an evidence-backed `affiliate`) but which arrived
    // without that boolean was labelled `None (Clean Video)` — i.e. a detected
    // paid placement was reported as clean inventory, and the sponsor's name
    // was thrown away before §2 and §3 ever saw it.
    const isCommercial = Boolean(signal !== 'unsponsored' && signal !== 'donation');

    const cleanCode = sanitizeServerPromoCode(m.code);

    // When the brand was REJECTED by the sanitizer but the row still carries
    // commercial evidence (`unverified_commercial`), the real brand name must
    // survive. Replacing it with the placeholder `None (Clean Video)` made the
    // canonical builder classify the row as "Unattributed", so §3 could not say
    // WHICH brand had no documented program — the reader saw a silent zero
    // instead of the disclosure that bucket exists to provide. `checked.brand`
    // is empty here, so fall back to the raw name the scan actually found.
    const rejectedButCommercial =
      signal === 'unverified_commercial' && !checked.brand && hasRawBrand;

    return {
      ...m,
      // `type` is the only field the saved report and its cards read, so the
      // corrected signal must be written there too, not just in `signal`.
      type: signal,
      signal,
      code: cleanCode,
      sanitizedBrand:
        signal === 'donation'
          ? 'Creator Donation / Tip Link'
          : isSelfPromo
          ? 'Self-Promotion (Excluded)'
          : !isCommercial
          ? 'None (Clean Video)'
          : checked.brand || (rejectedButCommercial ? rawBrand : 'Unattributed Commercial Signal'),
      qaNote:
        checked.qaNote ||
        (isSelfPromo ? `Excluded self-promotion "${rawBrand}"` : undefined),
    };
  });

  // A stored daily average that disagrees with the row's own views ÷ days is a
  // defect that makes the report contradict itself (97,668 views over 182 days
  // cannot be 637/day). Recompute it from the row and log the correction.
  const velocityCorrections: string[] = [];
  const sanitizedMentions = sanitizedBase.map((m: any) => {
    const days = Number(m.daysSincePublished || 0);
    const views = Number(m.viewCount || 0);
    if (!(days > 0) || !(views > 0)) return m;
    const expected = Math.max(1, Math.round(views / days));
    const stored = Number(m.dailyViews || 0);
    if (stored > 0 && Math.abs(stored - expected) <= Math.max(1, Math.round(expected * 0.02))) {
      return m;
    }
    velocityCorrections.push(
      `Recomputed Avg Daily Views (Lifetime) for ${m.channelName} (${m.videoId}) from ${
        stored > 0 ? stored.toLocaleString() : 'n/a'
      } to ${expected.toLocaleString()}/day: ${views.toLocaleString()} Snapshot Views ÷ ${days} days.`
    );
    return { ...m, dailyViews: expected };
  });

  // One channel with two different uploads at the identical view count is not
  // one traceable row. Flag it rather than pick a winner.
  const duplicateViewRows: string[] = [];
  const channelViewIndex = new Map<string, Set<string>>();
  for (const m of sanitizedMentions) {
    const views = Number(m.viewCount || 0);
    if (!views || !m.videoId) continue;
    const key = `${String(m.channelName || '').trim().toLowerCase()}|${views}`;
    if (!channelViewIndex.has(key)) channelViewIndex.set(key, new Set());
    channelViewIndex.get(key)!.add(String(m.videoId));
  }
  for (const [key, ids] of channelViewIndex.entries()) {
    if (ids.size > 1) {
      const sep = key.lastIndexOf('|');
      duplicateViewRows.push(
        `Duplicate row: ${key.slice(0, sep)} has ${ids.size} video IDs (${Array.from(ids).join(
          ', '
        )}) at the same ${Number(key.slice(sep + 1)).toLocaleString()} Snapshot Views. Confirm which upload this row refers to before citing it.`
      );
    }
  }

  const filteredBreakdown = Array.from(filteredTokenCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([tok, cnt]) => `${tok}×${cnt}`)
    .join(', ');

  // E1: Exact reconciliation (raw = filtered + flagged + verified) and no self-graded precision %
  const reconciledAuditLine =
    rawBrandCount > 0
      ? `${rawBrandCount} raw detections → ${filteredOutCount} filtered${
          filteredBreakdown ? ` (${filteredBreakdown})` : ''
        } → ${manualVerifyCount} flagged [Needs Manual Verification] → ${verifiedBrandCount} auto-verified (audited across ${
          sanitizedMentions.length
        } videos). Precision: not yet manually audited (spot-check 20 detections before external send).`
      : `0 raw external brand detections audited across ${sanitizedMentions.length} videos. Precision: not yet manually audited.`;

  const qaNotes = Array.from(
    new Set([
      ...sanitizedMentions.map((m: any) => m.qaNote).filter(Boolean),
      ...velocityCorrections,
    ])
  );
  const sponsoredVideos = sanitizedMentions.filter((m: any) => m.signal === 'sponsored_video');
  const adReadVideos = sanitizedMentions.filter((m: any) => m.signal === 'ad_read');
  const affiliateVideos = sanitizedMentions.filter((m: any) => m.signal === 'affiliate');
  const donationVideos = sanitizedMentions.filter((m: any) => m.signal === 'donation');
  const cleanVideos = sanitizedMentions.filter((m: any) => m.signal === 'unsponsored');

  // E3: Channel-level split derived from the SAME sanitized mentions that the
  // report shows. The old lead-level fallback kept a channel "monetized" on
  // evidence that had already been filtered out of the report, so the split and
  // the brand table disagreed.
  const monetizedChannelKeys = new Set<string>();
  for (const m of sanitizedMentions) {
    if (m.signal === 'sponsored_video' || m.signal === 'ad_read' || m.signal === 'affiliate') {
      if (m.channelId) monetizedChannelKeys.add(`id:${m.channelId}`);
      if (m.channelName) monetizedChannelKeys.add(`name:${String(m.channelName).trim().toLowerCase()}`);
    }
  }
  const cleanInMonetized = cleanVideos.filter(
    (m: any) =>
      (m.channelId && monetizedChannelKeys.has(`id:${m.channelId}`)) ||
      (m.channelName && monetizedChannelKeys.has(`name:${String(m.channelName).trim().toLowerCase()}`))
  );
  const cleanInUntapped = cleanVideos.filter((m: any) => !cleanInMonetized.includes(m));

  const commercialCount = sponsoredVideos.length + adReadVideos.length + affiliateVideos.length;
  const totalViews = sanitizedMentions.reduce((s: number, m: any) => s + Number(m.viewCount || 0), 0);
  const sponsoredViews = sponsoredVideos.reduce((s: number, m: any) => s + Number(m.viewCount || 0), 0);
  const adReadViews = adReadVideos.reduce((s: number, m: any) => s + Number(m.viewCount || 0), 0);
  const affiliateViews = affiliateVideos.reduce((s: number, m: any) => s + Number(m.viewCount || 0), 0);
  const donationViews = donationVideos.reduce((s: number, m: any) => s + Number(m.viewCount || 0), 0);
  const cleanViews = cleanVideos.reduce((s: number, m: any) => s + Number(m.viewCount || 0), 0);
  const cleanInMonetizedViews = cleanInMonetized.reduce((s: number, m: any) => s + Number(m.viewCount || 0), 0);
  const cleanInUntappedViews = cleanInUntapped.reduce((s: number, m: any) => s + Number(m.viewCount || 0), 0);

  const channelViewTotals = new Map<string, number>();
  for (const m of sanitizedMentions) {
    const key = String(m.channelName || 'Unknown channel');
    channelViewTotals.set(key, (channelViewTotals.get(key) || 0) + Number(m.viewCount || 0));
  }
  const topChannelEntry = Array.from(channelViewTotals.entries()).sort((a, b) => b[1] - a[1])[0] || null;
  const topChannelPct = topChannelEntry && totalViews > 0 ? Math.round((topChannelEntry[1] / totalViews) * 100) : 0;

  const untappedChannelCount = new Set(
    cleanInUntapped.map((m: any) => String(m.channelId || m.channelName || '').trim().toLowerCase())
  ).size;
  const cleanChannelTotals = new Map<string, number>();
  for (const m of cleanVideos) {
    const key = String(m.channelName || 'Unknown channel');
    cleanChannelTotals.set(key, (cleanChannelTotals.get(key) || 0) + Number(m.viewCount || 0));
  }
  const topCleanEntry = Array.from(cleanChannelTotals.entries()).sort((a, b) => b[1] - a[1])[0] || null;
  const topCleanChannelPct = topCleanEntry && cleanViews > 0 ? Math.round((topCleanEntry[1] / cleanViews) * 100) : 0;

  // Concentration is disclosed up front: a 50-video slice dominated by one
  // channel is not 50 independent opportunities, and the report must say so.
  const concentrationLine = `${
    topChannelEntry ? `${topChannelEntry[0]} alone = ${topChannelPct}% of snapshot views` : 'No channel concentration available'
  }; the ${cleanVideos.length} clean videos sit on ${cleanChannelTotals.size} channel${
    cleanChannelTotals.size === 1 ? '' : 's'
  }${topCleanEntry ? `, and ${topCleanEntry[0]} holds ${topCleanChannelPct}% of clean-video views` : ''}. Count videos, not independent placements.`;

  const cleanConcentrationLine =
    cleanVideos.length > 0
      ? `${cleanInUntapped.length} clean videos on ${untappedChannelCount} untapped channel${
          untappedChannelCount === 1 ? '' : 's'
        }${topCleanEntry ? `; ${topCleanEntry[0]} holds ${topCleanChannelPct}% of clean-video views` : ''}. Videos published 180+ days ago are labelled evergreen/stale — they are not fresh inventory.`
      : 'No clean videos in this slice.';

  const scopeLine = `This report covers "${query || reportTitle || 'YouTube Search'}", top ${sanitizedMentions.length} results. Not representative of entire YouTube. ${searchConfigLine}`;

  const brandRowsMap = new Map<string, { count: number; views: number; types: Set<string> }>();
  const manualVerifyBrands = new Map<string, number>();
  for (const m of sanitizedMentions) {
    if (
      m.signal === 'unsponsored' ||
      m.signal === 'donation' ||
      m.sanitizedBrand === 'Self-Promotion (Excluded)' ||
      m.sanitizedBrand === 'Unattributed Commercial Signal' ||
      m.sanitizedBrand === 'Creator Donation / Tip Link' ||
      m.sanitizedBrand.startsWith('None')
    ) {
      continue;
    }
    // An unverified candidate is not a verified sponsor; it never enters the
    // brand table the report is pitched from.
    if (String(m.sanitizedBrand).includes('[Needs Manual Verification]')) {
      manualVerifyBrands.set(
        m.sanitizedBrand,
        (manualVerifyBrands.get(m.sanitizedBrand) || 0) + 1
      );
      continue;
    }
    const cur = brandRowsMap.get(m.sanitizedBrand) || { count: 0, views: 0, types: new Set<string>() };
    cur.count += 1;
    cur.views += Number(m.viewCount || 0);
    cur.types.add(m.signal);
    brandRowsMap.set(m.sanitizedBrand, cur);
  }

  const manualVerifyBrandLine = manualVerifyBrands.size
    ? `\n*Held for manual verification (never pitchable, not counted as sponsors): ${Array.from(
        manualVerifyBrands.entries()
      )
        .map(([b, n]) => `${b} — ${n} video${n === 1 ? '' : 's'}`)
        .join(', ')}.*`
    : '';
  const topBrandsText = Array.from(brandRowsMap.entries())
    .sort((a, b) => b[1].views - a[1].views)
    .slice(0, 15)
    .map(
      ([brand, b]) =>
        `- **${brand}**: ${b.count} signal(s) · ${b.views.toLocaleString()} Snapshot Views · Signal(s): ${Array.from(b.types).join(', ')}`
    )
    .join('\n');

  // E6: Exclude AI brand-owned vendor channels from clean spotlight & E4: enforce <7d velocity guardrail
  const cleanSpotlightText = [...cleanVideos]
    .filter((m: any) => !isServerBrandOwnedChannel(m.channelName || ''))
    .sort((a: any, b: any) => Number(b.viewCount || 0) - Number(a.viewCount || 0))
    .slice(0, 10)
    .map((m: any) => {
      const days = Number(m.daysSincePublished || 0);
      const earlyNote = days > 0 && days < 7 ? ' | Velocity Note: Day-1 spike; sustained rate unknown (<7d old)' : '';
      const ageNote =
        days >= 180
          ? ` | Age Note: published ${days >= 365 ? `${(days / 365).toFixed(1)}y` : `${Math.round(days / 30)}mo`} ago — evergreen/stale, not fresh inventory`
          : '';
      return `- **${m.channelName}** — "${m.videoTitle}" (${Number(m.viewCount || 0).toLocaleString()} Snapshot Views | Avg Daily Views (Lifetime): ${Number(
        m.dailyViews || 0
      ).toLocaleString()}${earlyNote}${ageNote} | Published ${m.verifiedAt || 'n/a'} | ${m.videoUrl})`;
    })
    .join('\n');

  const factualSummary = leads
    .slice(0, 30)
    .map(
      (l: any) =>
        `- Channel: ${l.channelName} (${l.handle}) | Country: ${l.country} | Subs: ${l.subscribers || 'N/A'} | Avg Daily Views (Lifetime): ${
          l.dailyViews || 'N/A'
        } | Commercial Signal: ${l.commercialIntent} | Video: ${l.topVideoTitle || ''} (${l.topVideoUrl || ''})`
    )
    .join('\n');

  const mentionSummary = sanitizedMentions
    .slice(0, 40)
    .map((m: any) => {
      const days = Number(m.daysSincePublished || 0);
      const ageFlag = days > 0 && days < 7 ? ' | Velocity: Early Launch (<7d) - Day-1 spike; sustained rate unknown (<7d old)' : '';
      return `- Brand: ${m.sanitizedBrand} | Signal: ${m.signal} | Snapshot Views: ${m.viewCount || 0} | Avg Daily Views (Lifetime): ${
        m.dailyViews || 0
      }${ageFlag} | Channel: ${m.channelName} | Video: ${m.videoTitle} (${m.videoUrl}) | Promo Code: ${m.code || 'None'}`;
    })
    .join('\n');

  // --- Deterministic, auditable report -------------------------------------
  // The report is generated from the records, not written by a model. Every
  // figure below is computed from the payload and carries its source. A model
  // is deliberately NOT used to restate numbers: a hallucinated figure in a
  // brand-facing report is the single worst failure mode this tool can have.

  const fmt = (n: number | null | undefined): string =>
    n === null || n === undefined || Number.isNaN(n) ? 'n/a' : n.toLocaleString();

  const pct = (n: number | null | undefined): string =>
    n === null || n === undefined || Number.isNaN(n) ? 'n/a' : `${n}%`;

  const sourceTag = (endpoint: string) => `[source: ${endpoint} @ ${utcStamp}]`;

  const channelsWithLastThree = leads.filter((l: any) => l?.lastThree);
  const consistentChannels = channelsWithLastThree.filter(
    (l: any) => l.lastThree.consistency === 'consistent'
  );
  const singleVideoChannels = channelsWithLastThree.filter(
    (l: any) => l.lastThree.consistency === 'single_video_dependent'
  );
  const insufficientChannels = channelsWithLastThree.filter(
    (l: any) => l.lastThree.consistency === 'insufficient_data'
  );

  // --- Data gaps: every missing value is named, never silently zeroed -------
  const dataGaps: string[] = [];
  const missingViews = sanitizedMentions.filter(
    (m: any) => m.viewCount === null || m.viewCount === undefined
  ).length;
  if (missingViews > 0) {
    dataGaps.push(
      `${missingViews} of ${sanitizedMentions.length} videos had no view count returned by the API. They are excluded from view totals, not counted as zero.`
    );
  }
  const missingSubs = leads.filter((l: any) => !l.subscribers || l.subscribers <= 0).length;
  if (missingSubs > 0) {
    dataGaps.push(
      `${missingSubs} of ${leads.length} channels had no subscriber count (hidden or unavailable). Subscriber-based ratios are marked n/a for those channels.`
    );
  }
  if (channelsWithLastThree.length < leads.length) {
    dataGaps.push(
      `${leads.length - channelsWithLastThree.length} of ${leads.length} channels were not analysed for last-three-upload consistency (scan cap or missing uploads playlist). They remain in the results and are not penalised.`
    );
  }
  if (insufficientChannels.length > 0) {
    dataGaps.push(
      `${insufficientChannels.length} channels had fewer than three public uploads or hidden statistics. Consistency is reported as "insufficient data" and no score adjustment was applied.`
    );
  }
  if (sanitizedMentions.length < 10) {
    dataGaps.push(
      `Thin sample: only ${sanitizedMentions.length} videos were analysed. Percentages and averages are indicative only and should not be extrapolated.`
    );
  }
  for (const dup of duplicateViewRows) dataGaps.push(dup);
  if (dataGaps.length === 0) {
    dataGaps.push('No material data gaps detected in this snapshot.');
  }

  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

  const sampleCaveat =
    sanitizedMentions.length >= 30
      ? `Sample size: ${plural(sanitizedMentions.length, 'video', 'videos')} across ${plural(
          leads.length,
          'channel',
          'channels'
        )}. Adequate for directional comparison, not for statistical significance testing.`
      : `Sample size: ${plural(sanitizedMentions.length, 'video', 'videos')} across ${plural(
          leads.length,
          'channel',
          'channels'
        )}. This is a small sample — treat every percentage as directional, not statistically significant.`;

  const provenanceRows = sanitizedMentions
    .map(
      (m: any) =>
        `| ${m.channelName} | ${m.videoId} | ${fmt(m.viewCount)} | ${m.verifiedAt || 'n/a'} | YouTube Data API v3 · videos.list |`
    )
    .join('\n');

  const lastThreeRows = channelsWithLastThree
    .slice(0, 30)
    .map((l: any) => {
      const lt = l.lastThree;
      return `| ${l.channelName} | ${lt.consistency} | ${lt.videosAboveThreshold}/${lt.returned} | ${fmt(
        lt.thresholdViews
      )} | ${pct(lt.topVideoSharePct)} | ${lt.scoreAdjustment > 0 ? '+' : ''}${lt.scoreAdjustment} |`;
    })
    .join('\n');

  // --- CANONICAL REPORT (single source of truth) ---------------------------
  // Everything below — card, executive summary, body, consistency table,
  // appendix, outreach list — is rendered from ONE object built here, once.
  // No layer recomputes a count, so the card and the body cannot diverge.
  const canonical = buildCanonicalReport({
    mentions: sanitizedMentions.map((m: any) => ({
      videoId: String(m.videoId || ''),
      channelId: m.channelId,
      channelName: String(m.channelName || 'Unknown channel'),
      videoTitle: m.videoTitle,
      viewCount: m.viewCount === null || m.viewCount === undefined ? null : Number(m.viewCount),
      daysSincePublished: m.daysSincePublished,
      publishedAt: m.publishedAt || m.verifiedAt || null,
      signal: (m.signal || 'unsponsored') as any,
      brand: m.sanitizedBrand,
      code: m.code,
      qaNote: m.qaNote,
      verifiedAt: m.verifiedAt,
    })),
    leads,
    query,
    reportTitle,
    capturedAtUtc: utcStamp,
    searchConfig,
    reportVersion: (req.body?.reportVersion || 'v1') as any,
    pinnedVideoIds: Array.isArray(req.body?.pinnedVideoIds) ? req.body.pinnedVideoIds : undefined,
    recapture: Boolean(req.body?.recapture),
  });

  // A report that fails these checks is never published.
  try {
    assertCanonicalConsistency(canonical);
  } catch (err: any) {
    return res.status(500).json({
      error: 'Report consistency check failed — the report was not published.',
      failures: err?.failures || [String(err?.message || err)],
    });
  }

  const fallbackMd = renderReportMarkdown(canonical);

  // The report is returned exactly as generated above. No model rewrite: a
  // model restating numbers is how a fabricated figure reaches a brand deck.
  return res.json({
    success: true,
    reportMarkdown: fallbackMd,
    // The canonical object is returned so the saved report, its cards, its
    // markdown and the outreach list all render from the SAME numbers.
    canonical,
    mentions: sanitizedMentions,
    generatedBy: 'deterministic',
    capturedAtUtc: utcStamp,
    dataGaps,
    sampleCaveat,
  });
});

// Safe same-origin YouTube thumbnail proxy for CORS-clean Canvas PNG export (strict 11-char ID allowlist)
app.get('/api/proxy/thumbnail', async (req, res) => {
  const rawId = typeof req.query.videoId === 'string' ? req.query.videoId.trim() : '';
  if (!/^[a-zA-Z0-9_-]{11}$/.test(rawId)) {
    return res.status(400).json({ error: 'Invalid videoId parameter.' });
  }

  try {
    const targetUrl = `https://i.ytimg.com/vi/${rawId}/hqdefault.jpg`;
    const upstream = await fetch(targetUrl);
    if (!upstream.ok) {
      return res.status(404).json({ error: 'Thumbnail unavailable.' });
    }
    const contentType = upstream.headers.get('content-type') || 'image/jpeg';
    const buffer = Buffer.from(await upstream.arrayBuffer());
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.send(buffer);
  } catch {
    return res.status(502).json({ error: 'Failed to load video thumbnail.' });
  }
});

/* ========================================================================== */
/* Secure Settings                                                            */
/* ========================================================================== */

// Returns a MASKED projection only. There is deliberately no route that ever
// returns a raw secret to the browser.
app.get('/api/settings', requireAdminAuth, async (_req, res) => {
  try {
    const masked = await maskedSettings();
    // Presence-only storage wiring (backend, whether KV is configured, the last
    // KV transport error). No secret is ever included.
    res.json({ success: true, settings: masked, storage: storageDiagnostics() });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Could not read settings.' });
  }
});

app.post('/api/settings', requireAdminAuth, async (req, res) => {
  const body = req.body || {};

  // A masked value coming back means "unchanged" — never overwrite a real key
  // with the literal mask string.
  const patch: Record<string, unknown> = {};

  if (typeof body.youtubeApiKey === 'string' && !isMaskedValue(body.youtubeApiKey)) {
    patch.youtubeApiKey = body.youtubeApiKey.trim();
  }
  const gemini = parseKeyLines(body.geminiApiKeys);
  if (gemini !== undefined) patch.geminiApiKeys = gemini;
  const groq = parseKeyLines(body.groqApiKeys);
  if (groq !== undefined) patch.groqApiKeys = groq;

  if (typeof body.googleServiceAccountJson === 'string' && !isMaskedValue(body.googleServiceAccountJson)) {
    const raw = body.googleServiceAccountJson.trim();
    if (raw) {
      // Validate before storing: a broken JSON blob would fail silently at scan
      // time, which is exactly the class of bug this rebuild is fixing.
      const parsed = parseServiceAccount(raw);
      if (!parsed) {
        return res.status(400).json({
          success: false,
          error:
            'Service Account JSON is invalid. Paste the full JSON file including client_email and private_key.',
        });
      }
    }
    patch.googleServiceAccountJson = raw;
  }

  if (typeof body.googleSheetId === 'string' && !isMaskedValue(body.googleSheetId)) {
    patch.googleSheetId = body.googleSheetId.trim();
  }
  if (typeof body.adminEmail === 'string') patch.adminEmail = body.adminEmail.trim();
  if (typeof body.slackWebhook === 'string' && !isMaskedValue(body.slackWebhook)) {
    patch.slackWebhook = body.slackWebhook.trim();
  }
  if (typeof body.slackBotToken === 'string' && !isMaskedValue(body.slackBotToken)) {
    patch.slackBotToken = body.slackBotToken.trim();
  }
  if (typeof body.slackChannel === 'string') patch.slackChannel = body.slackChannel.trim();
  // OAuth client credentials. The client ID is public; the secret is masked on
  // the way back, so a masked value means "unchanged".
  if (typeof body.googleOAuthClientId === 'string') {
    patch.googleOAuthClientId = body.googleOAuthClientId.trim();
  }
  if (
    typeof body.googleOAuthClientSecret === 'string' &&
    !isMaskedValue(body.googleOAuthClientSecret)
  ) {
    patch.googleOAuthClientSecret = body.googleOAuthClientSecret.trim();
  }
  if (typeof body.scanLogSheetId === 'string' && !isMaskedValue(body.scanLogSheetId)) {
    patch.scanLogSheetId = body.scanLogSheetId.trim();
  }

  const saved = await saveSettings(patch as any);
  if (!saved.ok) {
    return res.status(500).json({ success: false, error: saved.error });
  }

  const masked = await maskedSettings();
  res.json({ success: true, settings: masked });
});

// Live connectivity test — proves the stored credentials actually work without
// ever echoing them back.
app.post('/api/settings/test', requireAdminAuth, async (req, res) => {
  const target = String(req.body?.target || '');
  const resolved = await resolveSettings();
  const results: Record<string, { ok: boolean; detail: string }> = {};

  if (target === 'youtube' || target === 'all') {
    if (!resolved.youtubeApiKey) {
      results.youtube = { ok: false, detail: 'No YouTube API key configured.' };
    } else {
      try {
        const r = await fetch(
          `https://www.googleapis.com/youtube/v3/videos?part=id&chart=mostPopular&maxResults=1&key=${encodeURIComponent(resolved.youtubeApiKey)}`
        );
        const j: any = await r.json().catch(() => ({}));
        results.youtube = r.ok
          ? { ok: true, detail: 'YouTube Data API responded successfully.' }
          : { ok: false, detail: j?.error?.message || `HTTP ${r.status}` };
      } catch (err: any) {
        results.youtube = { ok: false, detail: err?.message || 'network error' };
      }
    }
  }

  if (target === 'sheets' || target === 'all') {
    const sa = parseServiceAccount(resolved.googleServiceAccountJson);
    if (!sa) {
      results.sheets = { ok: false, detail: 'Service Account JSON missing or invalid.' };
    } else if (!resolved.googleSheetId) {
      results.sheets = { ok: false, detail: 'Google Sheet ID is not set.' };
    } else {
      try {
        const meta = await getSpreadsheetMeta(sa, resolved.googleSheetId);
        results.sheets = {
          ok: true,
          detail: `Connected as ${sa.client_email}. Tabs: ${meta.map((m) => m.title).join(', ') || '(none)'}.`,
        };
      } catch (err: any) {
        results.sheets = { ok: false, detail: err?.message || 'Sheets call failed' };
      }
    }
  }

  if (target === 'gemini' || target === 'all') {
    if (!resolved.geminiApiKeys.length) {
      results.gemini = { ok: false, detail: 'No Gemini keys configured.' };
    } else {
      const km = new KeyManager(resolved.geminiApiKeys, 'Gemini');
      const out = await km.run(async (key) => {
        const r = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`
        );
        if (!r.ok) throw httpError(r.status, `HTTP ${r.status}`);
        return true;
      });
      results.gemini = out.ok
        ? { ok: true, detail: `Key #${(out.keyIndex ?? 0) + 1} of ${km.size} responded.` }
        : { ok: false, detail: out.error || 'all keys failed' };
    }
  }

  if (target === 'groq' || target === 'all') {
    if (!resolved.groqApiKeys.length) {
      results.groq = { ok: false, detail: 'No Groq keys configured.' };
    } else {
      const km = new KeyManager(resolved.groqApiKeys, 'Groq');
      const out = await km.run(async (key) => {
        const r = await fetch('https://api.groq.com/openai/v1/models', {
          headers: { Authorization: `Bearer ${key}` },
        });
        if (!r.ok) throw httpError(r.status, `HTTP ${r.status}`);
        return true;
      });
      results.groq = out.ok
        ? { ok: true, detail: `Key #${(out.keyIndex ?? 0) + 1} of ${km.size} responded.` }
        : { ok: false, detail: out.error || 'all keys failed' };
    }
  }

  res.json({ success: true, results });
});

/* ========================================================================== */
/* Integrations: Google (Gmail + Sheets) and Slack                            */
/* ========================================================================== */

/**
 * Mints a short-lived Google access token from the stored refresh token.
 *
 * The refresh token is the only long-lived credential, and it is never sent to
 * the browser. Every integration route calls this, so there is exactly one place
 * that knows how to turn consent into an access token.
 */
async function googleAccessToken(): Promise<
  { ok: true; accessToken: string } | { ok: false; error: string }
> {
  const r = await resolveSettings();
  if (!r.googleOAuthRefreshToken) {
    return { ok: false, error: 'Google is not connected. Connect an account in Settings → Integrations.' };
  }
  if (!r.googleOAuthClientId || !r.googleOAuthClientSecret) {
    return { ok: false, error: 'Google OAuth client ID/secret are not configured.' };
  }
  const out = await refreshAccessToken({
    refreshToken: r.googleOAuthRefreshToken,
    clientId: r.googleOAuthClientId,
    clientSecret: r.googleOAuthClientSecret,
  });
  if (!out.ok) return { ok: false, error: out.error };
  return { ok: true, accessToken: out.accessToken };
}

/** The redirect URI Google must call back. Derived from the request, not hardcoded. */
function oauthRedirectUri(req: Request): string {
  const configured = (process.env.GOOGLE_OAUTH_REDIRECT_URI || '').trim();
  if (configured) return configured;
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host;
  return `${proto}://${host}/api/integrations/google/callback`;
}

/**
 * Starts the Google consent flow.
 *
 * PKCE + a signed, expiring state nonce. The verifier is stored server-side in
 * the settings store (encrypted) keyed by the nonce, so the callback can prove
 * the code it receives belongs to the request this server issued.
 */
app.get('/api/integrations/google/start', requireAdminAuth, async (req, res) => {
  const r = await resolveSettings();
  if (!r.googleOAuthClientId || !r.googleOAuthClientSecret) {
    return res.status(400).json({
      success: false,
      error:
        'Set the Google OAuth client ID and secret first (Settings → Integrations, or GOOGLE_OAUTH_CLIENT_ID / GOOGLE_OAUTH_CLIENT_SECRET).',
    });
  }

  const caps: GoogleCapability[] = ['gmail', 'sheets'];
  const { verifier, challenge } = createPkcePair();
  const nonce = crypto.randomBytes(16).toString('hex');
  const state = signState(
    { nonce, issuedAt: Date.now(), capabilities: caps, returnTo: '/?tab=settings' },
    ADMIN_SESSION_SECRET
  );

  // Persist the verifier against the nonce. It is a secret for the duration of
  // the flow, so it goes through the same encrypted store as everything else.
  const saved = await saveSettings({ googleOAuthPkce: `${nonce}:${verifier}` } as any);
  if (!saved.ok) return res.status(500).json({ success: false, error: saved.error });

  const url = buildAuthUrl({
    clientId: r.googleOAuthClientId,
    redirectUri: oauthRedirectUri(req),
    state,
    codeChallenge: challenge,
    capabilities: caps,
    loginHint: r.googleOAuthAccount || undefined,
  });
  res.json({ success: true, url });
});

/**
 * Google's callback. Deliberately NOT behind requireAdminAuth: Google redirects
 * the browser here without our bearer token. The signed state nonce is the
 * authentication — it can only have been minted by an authenticated /start call.
 */
app.get('/api/integrations/google/callback', async (req, res) => {
  const code = String(req.query.code || '');
  const stateToken = String(req.query.state || '');
  const oauthError = String(req.query.error || '');

  const fail = (msg: string) =>
    res
      .status(400)
      .type('html')
      .send(
        `<!doctype html><meta charset="utf-8"><title>Google connection failed</title><body style="font-family:system-ui;background:#020617;color:#e2e8f0;padding:2rem"><h1>Google connection failed</h1><p>${msg.replace(
          /[<>&]/g,
          ''
        )}</p><p><a style="color:#34d399" href="/?tab=settings">Back to Settings</a></p></body>`
      );

  if (oauthError) return fail(`Google returned: ${oauthError}`);
  if (!code) return fail('No authorization code was returned.');

  const verified = verifyState(stateToken, ADMIN_SESSION_SECRET);
  if (!verified.ok) return fail(verified.error);

  const r = await resolveSettings();
  const stored = await loadSettings();
  const pkce = String((stored as any).googleOAuthPkce || '');
  const [nonce, verifier] = pkce.split(':');
  if (!verifier || nonce !== verified.state.nonce) {
    return fail('The PKCE verifier for this flow is missing or does not match. Restart the connection.');
  }

  const exchanged = await exchangeCodeForTokens({
    code,
    clientId: r.googleOAuthClientId,
    clientSecret: r.googleOAuthClientSecret,
    redirectUri: oauthRedirectUri(req),
    codeVerifier: verifier,
  });
  if (!exchanged.ok) return fail(exchanged.error);

  const tokens = exchanged.tokens;
  if (!tokens.refresh_token) {
    return fail(
      'Google did not return a refresh token. Remove the app from your Google account permissions and connect again.'
    );
  }

  const email = await fetchUserEmail(tokens.access_token);
  const caps = grantedCapabilities(tokens.scope);

  const saved = await saveSettings({
    googleOAuthRefreshToken: tokens.refresh_token,
    googleOAuthAccount: email || '',
    googleOAuthScopes: tokens.scope || '',
    googleOAuthPkce: '',
  } as any);
  if (!saved.ok) return fail(saved.error);

  res
    .type('html')
    .send(
      `<!doctype html><meta charset="utf-8"><title>Google connected</title><body style="font-family:system-ui;background:#020617;color:#e2e8f0;padding:2rem"><h1>Google connected</h1><p>Signed in as <strong>${(
        email || 'unknown account'
      ).replace(/[<>&]/g, '')}</strong>.</p><p>Capabilities granted: ${caps.join(', ') || 'none'}.</p><p><a style="color:#34d399" href="/?tab=settings">Back to Settings</a></p></body>`
    );
});

/** Disconnects Google: revokes the grant at Google, then clears it locally. */
app.post('/api/integrations/google/disconnect', requireAdminAuth, async (_req, res) => {
  const r = await resolveSettings();
  if (r.googleOAuthRefreshToken) {
    await revokeToken(r.googleOAuthRefreshToken);
  }
  const saved = await saveSettings({
    googleOAuthRefreshToken: '',
    googleOAuthAccount: '',
    googleOAuthScopes: '',
    googleOAuthPkce: '',
  } as any);
  if (!saved.ok) return res.status(500).json({ success: false, error: saved.error });
  res.json({ success: true });
});

/**
 * Logs scanned rows into the user's Google Sheet.
 *
 * The rows are built by `toScanLogRow`, which writes a missing value as an empty
 * cell — never 0. The header is written once, from the same column definition,
 * so header and rows cannot drift.
 */
app.post('/api/integrations/sheets/log', requireAdminAuth, async (req, res) => {
  const rows: ScanLogRowInput[] = Array.isArray(req.body?.rows) ? req.body.rows : [];
  if (!rows.length) return res.status(400).json({ success: false, error: 'No rows to log.' });

  const tok = await googleAccessToken();
  if (!tok.ok) return res.status(400).json({ success: false, error: tok.error });

  const r = await resolveSettings();
  let sheetId = r.scanLogSheetId;
  const tab = 'Scan_Log';

  // No sheet chosen yet: create one, so the first scan has somewhere to land.
  if (!sheetId) {
    const created = await createSpreadsheet(tok.accessToken, 'Evergreen Intel — Scan Log', tab);
    if (!created.ok) return res.status(400).json({ success: false, error: created.error });
    sheetId = created.spreadsheetId;
    const saved = await saveSettings({ scanLogSheetId: sheetId } as any);
    if (!saved.ok) return res.status(500).json({ success: false, error: saved.error });
  }

  const tabOk = await ensureTab(tok.accessToken, sheetId, tab);
  if (!tabOk.ok) return res.status(400).json({ success: false, error: tabOk.error });

  // Write the header only when the sheet is empty, so a re-run never duplicates it.
  const existing = await readSheetValues(tok.accessToken, sheetId, `${tab}!A1:A1`);
  if (existing.ok && existing.values.length === 0) {
    const header = await appendSheetRows(tok.accessToken, sheetId, tab, [scanLogHeader()]);
    if (!header.ok) return res.status(400).json({ success: false, error: header.error });
  }

  const appended = await appendSheetRows(
    tok.accessToken,
    sheetId,
    tab,
    rows.map((row) => toScanLogRow(row))
  );
  if (!appended.ok) return res.status(400).json({ success: false, error: appended.error });

  res.json({
    success: true,
    spreadsheetId: sheetId,
    url: `https://docs.google.com/spreadsheets/d/${sheetId}`,
    updated: appended.updated,
  });
});

/** Sends one outreach email from the connected Gmail account. */
app.post('/api/integrations/gmail/send', requireAdminAuth, async (req, res) => {
  const to = String(req.body?.to || '').trim();
  const subject = String(req.body?.subject || '').trim();
  const body = String(req.body?.body || '');
  if (!to || !subject) {
    return res.status(400).json({ success: false, error: 'Both "to" and "subject" are required.' });
  }

  const tok = await googleAccessToken();
  if (!tok.ok) return res.status(400).json({ success: false, error: tok.error });

  const r = await resolveSettings();
  const sent = await sendGmailMessage(tok.accessToken, {
    to,
    subject,
    body,
    replyTo: r.googleOAuthAccount || undefined,
  });
  if (!sent.ok) return res.status(400).json({ success: false, error: sent.error });

  res.json({ success: true, id: sent.id, threadId: sent.threadId, from: r.googleOAuthAccount });
});

/** Posts a message to Slack using whichever transport is configured. */
app.post('/api/integrations/slack/notify', requireAdminAuth, async (req, res) => {
  const r = await resolveSettings();
  const text = String(req.body?.text || '').trim();

  // A scan notification is built from the caller's canonical figures — this
  // route formats, it never recomputes a number.
  const message = req.body?.scan
    ? buildScanNotification({
        query: String(req.body.scan.query || ''),
        videos: Number(req.body.scan.videos) || 0,
        channels: Number(req.body.scan.channels) || 0,
        views: Number(req.body.scan.views) || 0,
        cleanVideos: Number(req.body.scan.cleanVideos) || 0,
        commercialVideos: Number(req.body.scan.commercialVideos) || 0,
        reportUrl: req.body.scan.reportUrl ? String(req.body.scan.reportUrl) : undefined,
      })
    : { text: text || 'Evergreen Intel Engine test message.', channel: r.slackChannel || undefined };

  if (!message.channel && r.slackChannel) message.channel = r.slackChannel;

  const out = await sendSlack(
    { webhookUrl: r.slackWebhook, botToken: r.slackBotToken },
    message
  );
  if (!out.ok) return res.status(400).json({ success: false, error: out.error });
  res.json({ success: true, via: out.via });
});

/* ========================================================================== */
/* AI Chat with tool calling                                                  */
/* ========================================================================== */

app.post('/api/chat', requireAdminAuth, async (req, res) => {
  const { model, messages } = req.body || {};
  const chosen: ChatModel = model === 'groq' ? 'groq' : 'gemini';

  if (!Array.isArray(messages) || !messages.length) {
    return res.status(400).json({ success: false, error: 'messages array is required.' });
  }

  const clean: ChatMessage[] = messages
    .filter((m: any) => m && typeof m.content === 'string' && (m.role === 'user' || m.role === 'assistant'))
    .slice(-20)
    .map((m: any) => ({ role: m.role, content: m.content.slice(0, 8000) }));

  if (!clean.length) {
    return res.status(400).json({ success: false, error: 'No valid messages supplied.' });
  }

  const resolved = await resolveSettings();
  const ctx: ToolContext = {
    serviceAccount: parseServiceAccount(resolved.googleServiceAccountJson),
    sheetId: resolved.googleSheetId,
    youtubeApiKey: resolved.youtubeApiKey,
  };

  const result = await runChat(chosen, clean, ctx, resolved.geminiApiKeys, resolved.groqApiKeys);

  if (!result.ok) {
    return res.status(502).json({
      success: false,
      error: result.error || 'AI request failed.',
      toolTrace: result.toolTrace,
    });
  }

  res.json({
    success: true,
    reply: result.reply,
    model: result.model,
    toolTrace: result.toolTrace,
    keyIndex: result.keyIndex,
    // Figures the sheet never returned. The client shows them instead of
    // letting an invented view count pass as fact.
    unverifiedFigures: result.unverifiedFigures || [],
  });
});

/* ========================================================================== */
/* Deterministic fact-check for uploaded reports and generated images           */
/* ========================================================================== */

app.post('/api/factcheck', requireAdminAuth, async (req, res) => {
  const { text, image, imageMimeType, canonical } = req.body || {};
  const reportText = typeof text === 'string' ? text.slice(0, 200_000) : '';
  const imageData = typeof image === 'string' ? image.trim() : '';

  if (!reportText.trim() && !imageData) {
    return res.status(400).json({
      success: false,
      error: 'Send report text or an image to fact-check.',
    });
  }

  const resolved = await resolveSettings();
  const sa = parseServiceAccount(resolved.googleServiceAccountJson);
  if (!sa || !resolved.googleSheetId) {
    return res.status(400).json({
      success: false,
      error:
        'A Google service account and Sheet ID are required: the sheet is the only source of truth for this check.',
    });
  }

  try {
    // When the caller supplies the canonical object, the auditor checks the
    // report against the SAME numbers the report was built from. Only when it
    // is absent do we fall back to a fresh sheet read.
    let facts;
    if (canonical && typeof canonical === 'object' && Array.isArray(canonical.appendix)) {
      facts = canonicalToFacts(canonical as any, TABS.analytics);
    } else {
      const rows = await readSheetObjects(sa, resolved.googleSheetId, TABS.analytics);
      facts = buildCanonicalFacts(rows, TABS.analytics);
    }

    // Image text comes from OCR, so it is only a source of claims; the verdict
    // is decided by comparing those claims to the sheet, never by the model.
    let imageText = '';
    let imageNote = '';
    if (imageData) {
      const keys = await resolveKeys(req);
      const ai = getGeminiClient(keys.geminiKey);
      if (!ai) {
        imageNote =
          'The image was not read because no Gemini key is configured, so its figures are unverified.';
      } else {
        const raw = imageData.replace(/^data:[^;]+;base64,/, '');
        try {
          const response = await ai.models.generateContent({
            model: 'gemini-2.5-flash',
            contents: [
              {
                role: 'user',
                parts: [
                  { inlineData: { mimeType: imageMimeType || 'image/png', data: raw } },
                  {
                    text:
                      'Transcribe every visible character in this image verbatim. Do not summarise, explain, correct, round or infer anything: copy the numbers exactly as printed, one item per line. If a character is unreadable, write [unreadable] instead of guessing.',
                  },
                ],
              },
            ],
            config: { temperature: 0 },
          });
          imageText = (response.text || '').trim();
        } catch (err: any) {
          imageNote = `The image could not be read (${err?.message || 'vision request failed'}), so its figures are unverified.`;
        }
        if (!imageText && !imageNote) {
          imageNote = 'No text was found in the image, so its figures are unverified.';
        }
      }
    }

    const result = runFactCheck(facts, { text: reportText, imageText });
    if (imageNote) result.notes.push(imageNote);

    return res.json({
      success: true,
      result,
      transcription: imageText.slice(0, 4000),
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: err?.message || 'Fact-check failed.',
    });
  }
});

// Exposes the canonical schema so the UI can render it without duplicating it.
app.get('/api/schema', requireAdminAuth, (_req, res) => {
  res.json({ success: true, schema: SCHEMA_PREVIEW });
});

/* ========================================================================== */
/* Outreach engine                                                            */
/* ========================================================================== */

app.get('/api/outreach/queue', requireAdminAuth, async (_req, res) => {
  const resolved = await resolveSettings();
  const sa = parseServiceAccount(resolved.googleServiceAccountJson);
  if (!sa || !resolved.googleSheetId) {
    return res.json({
      success: true,
      configured: false,
      queue: [],
      error: 'Google Sheet is not configured yet.',
    });
  }
  try {
    const queue = await readQueue(sa, resolved.googleSheetId);
    res.json({ success: true, configured: true, queue });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Could not read outreach queue.' });
  }
});

// Lists clean, non-institutional creators from the Analytics tab, plus the
// current queue state. This is what the approval UI renders.
app.get('/api/outreach/leads', requireAdminAuth, async (_req, res) => {
  const resolved = await resolveSettings();
  const sa = parseServiceAccount(resolved.googleServiceAccountJson);
  if (!sa || !resolved.googleSheetId) {
    return res.json({ success: true, configured: false, leads: [], queue: [] });
  }
  try {
    const analytics = await readSheetObjects(sa, resolved.googleSheetId, TABS.analytics);
    const queue = await readQueue(sa, resolved.googleSheetId);
    const queuedIds = new Set(queue.map((q) => q.channelId));

    // Same classifier the report uses, so a creator cannot be "clean" in the
    // report and "monetized" in the outreach queue.
    const leads = analytics
      .filter(
        (r) =>
          classifyLead({
            channelName: r.Channel_Name || '',
            channelId: r.Channel_ID || '',
            // Resolve the stored signal against the SAME brand registry the
            // report uses. A sheet row that says "affiliate" for a brand with
            // no documented program is clean here too — otherwise a creator
            // could be clean in the report and monetized in the queue.
            signal: resolveStoredSignal(
              r.Signal || r.Primary_Signal || 'unsponsored',
              r.Brand || r.Detected_Brand || r.Sanitized_Brand
            ),
            isInstitutionalFlag: r.Is_Institutional,
          }) === 'clean_non_institutional'
      )
      .map((r) => ({
        channelId: r.Channel_ID || '',
        channelName: r.Channel_Name || '',
        channelUrl: r.Channel_URL || '',
        email: r.Email || '',
        phone: r.Phone || r.Phone_Number || '',
        subscribers: Number(r.Subscribers) || 0,
        lastThreeTotalViews: Number(r.Last_3_Total_Views) || 0,
        consistency: r.Consistency || '',
        videos: [
          { title: r.Last_3_Video_1_Title || '', views: Number(r.Last_3_Video_1_Views) || 0 },
          { title: r.Last_3_Video_2_Title || '', views: Number(r.Last_3_Video_2_Views) || 0 },
          { title: r.Last_3_Video_3_Title || '', views: Number(r.Last_3_Video_3_Views) || 0 },
        ].filter((v) => v.title),
        alreadyQueued: queuedIds.has(r.Channel_ID || ''),
      }));

    res.json({ success: true, configured: true, leads, queue });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Could not read leads.' });
  }
});

// Approve a single lead into the Outreach_Queue (the Approved Contacts list).
// Mirrors the AI tool so the UI button and the model take exactly the same path.
app.post('/api/outreach/approve', requireAdminAuth, async (req, res) => {
  const resolved = await resolveSettings();
  const sa = parseServiceAccount(resolved.googleServiceAccountJson);
  if (!sa || !resolved.googleSheetId) {
    return res.status(400).json({ success: false, error: 'Google Sheet is not configured yet.' });
  }
  const result = await executeTool(
    'approve_outreach_lead',
    {
      channelId: req.body?.channelId,
      channelName: req.body?.channelName,
      email: req.body?.email,
      phone: req.body?.phone,
      whatsappLink: req.body?.whatsappLink,
    },
    { serviceAccount: sa, sheetId: resolved.googleSheetId, youtubeApiKey: resolved.youtubeApiKey }
  );
  if (!result.ok) {
    return res.status(400).json({ success: false, error: (result.data as any)?.error || 'Approval failed.' });
  }
  res.json({ success: true, ...(result.data as any) });
});

// Bulk approve: one request queues many leads, so a phone does not have to
// round-trip per lead. Each lead still goes through the same approval tool
// (institutional guard included), and one bad lead never blocks the rest.
app.post('/api/outreach/bulk-approve', requireAdminAuth, async (req, res) => {
  const resolved = await resolveSettings();
  const sa = parseServiceAccount(resolved.googleServiceAccountJson);
  if (!sa || !resolved.googleSheetId) {
    return res.status(400).json({ success: false, error: 'Google Sheet is not configured yet.' });
  }

  const incoming = Array.isArray(req.body?.leads) ? req.body.leads.slice(0, 200) : [];
  if (!incoming.length) {
    return res.status(400).json({ success: false, error: 'No leads selected.' });
  }

  const approved: { channelId: string; channelName: string; leadId: string }[] = [];
  const failed: { channelId: string; channelName: string; error: string }[] = [];

  for (const lead of incoming) {
    try {
      const result = await executeTool(
        'approve_outreach_lead',
        {
          channelId: lead?.channelId,
          channelName: lead?.channelName,
          email: lead?.email,
          phone: lead?.phone,
          whatsappLink: lead?.whatsappLink,
        },
        { serviceAccount: sa, sheetId: resolved.googleSheetId, youtubeApiKey: resolved.youtubeApiKey }
      );
      if (result.ok) {
        const data = result.data as any;
        approved.push({
          channelId: String(lead?.channelId || ''),
          channelName: String(lead?.channelName || ''),
          leadId: String(data?.leadId || ''),
        });
      } else {
        failed.push({
          channelId: String(lead?.channelId || ''),
          channelName: String(lead?.channelName || ''),
          error: (result.data as any)?.error || 'Approval failed.',
        });
      }
    } catch (err: any) {
      failed.push({
        channelId: String(lead?.channelId || ''),
        channelName: String(lead?.channelName || ''),
        error: err?.message || 'Approval failed.',
      });
    }
  }

  res.json({ success: true, approved, failed });
});

// Backs up the archived reports to the user's own Google Drive.
//
// The archive lives in the browser's localStorage, which is durable across a
// reload but not across a cleared cache or a new device. This route is the
// off-device copy. It uploads a single JSON file per backup, named with a UTC
// timestamp so successive backups never overwrite each other.
//
// Requires the same service account the Sheets integration uses, plus the
// drive.file scope. If the account has not been granted that scope the Google
// token exchange fails with a clear message rather than a silent no-op.
app.post('/api/reports/backup-drive', requireAdminAuth, async (req, res) => {
  const resolved = await resolveSettings();
  const sa = parseServiceAccount(resolved.googleServiceAccountJson);
  if (!sa) {
    return res.status(400).json({
      success: false,
      error: 'Google service account is not configured yet. Add it in Settings first.',
    });
  }

  const reports = Array.isArray(req.body?.reports) ? req.body.reports : null;
  if (!reports) {
    return res.status(400).json({ success: false, error: 'reports must be an array.' });
  }
  if (reports.length === 0) {
    return res.status(400).json({ success: false, error: 'There are no archived reports to back up.' });
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `evergreen-archived-reports-${stamp}.json`;

  try {
    const result = await uploadJsonToDrive(
      sa,
      filename,
      {
        exportedAt: new Date().toISOString(),
        reportCount: reports.length,
        reports,
      },
      typeof req.body?.folderId === 'string' && req.body.folderId.trim()
        ? req.body.folderId.trim()
        : undefined
    );
    res.json({ success: true, ...result, reportCount: reports.length });
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: err?.message || 'Could not back up the archive to Google Drive.',
    });
  }
});

// --- Google Drive report archive: archive / list / recall --------------------
//
// These three routes back the "archive to Drive, delete locally, recall later"
// flow. Each archived report is its own Drive file, so one recall, one delete
// and one failure all affect a single report rather than the whole archive.
//
// IMPORTANT CAVEAT, stated in the response so the UI can relay it: the file is
// created by the SERVICE ACCOUNT, so it lands in the service account's Drive
// (or a folder explicitly shared with it), not in the admin's personal Drive
// unless GOOGLE_DRIVE_ARCHIVE_FOLDER_ID points at a folder shared to that
// account. The UI says so next to the button rather than implying otherwise.

/** Maps a DriveError to a stable HTTP status + machine-readable code. */
function sendDriveError(res: Response, err: any) {
  if (err instanceof DriveError) {
    return res.status(err.status).json({ success: false, code: err.code, error: err.message });
  }
  return res.status(500).json({
    success: false,
    code: 'upload_failed',
    error: err?.message || 'Could not complete the Google Drive operation.',
  });
}

// Archives ONE report to Drive as its own file. Returns the file id, which the
// client stores on the report so a later recall can address it directly.
app.post('/api/reports/archive-drive', requireAdminAuth, async (req, res) => {
  const resolved = await resolveSettings();
  const sa = parseServiceAccount(resolved.googleServiceAccountJson);
  if (!sa) {
    return res.status(400).json({
      success: false,
      code: 'not_configured',
      error: 'Google service account is not configured yet. Add it in Settings first.',
    });
  }

  const report = req.body?.report;
  const reportId = String(req.body?.reportId || report?.id || '').trim();
  if (!report || typeof report !== 'object') {
    return res.status(400).json({ success: false, code: 'upload_failed', error: 'report is required.' });
  }
  if (!reportId) {
    return res.status(400).json({ success: false, code: 'upload_failed', error: 'reportId is required.' });
  }

  try {
    const result = await uploadReportFile(sa, {
      reportId,
      title: String(report.title || reportId),
      payload: report,
      folderId:
        (typeof req.body?.folderId === 'string' && req.body.folderId.trim()) ||
        (process.env.GOOGLE_DRIVE_ARCHIVE_FOLDER_ID || '').trim() ||
        undefined,
    });
    res.json({
      success: true,
      ...result,
      reportId,
      // Surfaced so the UI can be honest about where the file actually lives.
      storageNote:
        'Saved by the configured Google service account. If you do not see it in your own Drive, share a folder with that service account and set it as the archive folder.',
    });
  } catch (err: any) {
    sendDriveError(res, err);
  }
});

// Lists the archived report files this app created.
app.get('/api/reports/drive-archive', requireAdminAuth, async (req, res) => {
  const resolved = await resolveSettings();
  const sa = parseServiceAccount(resolved.googleServiceAccountJson);
  if (!sa) {
    return res.status(400).json({
      success: false,
      code: 'not_configured',
      error: 'Google service account is not configured yet. Add it in Settings first.',
    });
  }

  try {
    const pageToken = typeof req.query.pageToken === 'string' ? req.query.pageToken : undefined;
    const pageSize = Number(req.query.pageSize) || 50;
    const result = await listArchiveFiles(sa, {
      pageToken,
      pageSize,
      folderId: (process.env.GOOGLE_DRIVE_ARCHIVE_FOLDER_ID || '').trim() || undefined,
    });
    res.json({ success: true, ...result });
  } catch (err: any) {
    sendDriveError(res, err);
  }
});

// Recalls one archived report by Drive file id.
app.get('/api/reports/drive-archive/:fileId', requireAdminAuth, async (req, res) => {
  const resolved = await resolveSettings();
  const sa = parseServiceAccount(resolved.googleServiceAccountJson);
  if (!sa) {
    return res.status(400).json({
      success: false,
      code: 'not_configured',
      error: 'Google service account is not configured yet. Add it in Settings first.',
    });
  }

  const fileId = String(req.params.fileId || '').trim();
  if (!fileId) {
    return res.status(400).json({ success: false, code: 'not_found', error: 'fileId is required.' });
  }

  try {
    const result = await downloadArchiveFile(sa, fileId);
    res.json({ success: true, ...result });
  } catch (err: any) {
    sendDriveError(res, err);
  }
});

// Removes one lead from the approved queue (does not send or unsend anything).
app.post('/api/outreach/remove', requireAdminAuth, async (req, res) => {
  const resolved = await resolveSettings();
  const sa = parseServiceAccount(resolved.googleServiceAccountJson);
  if (!sa || !resolved.googleSheetId) {
    return res.status(400).json({ success: false, error: 'Google Sheet is not configured yet.' });
  }
  const leadId = String(req.body?.leadId || '').trim();
  if (!leadId) {
    return res.status(400).json({ success: false, error: 'leadId is required.' });
  }
  try {
    const removed = await removeFromQueue(sa, resolved.googleSheetId, leadId);
    if (!removed) {
      return res.status(404).json({ success: false, error: 'That lead is no longer in the queue.' });
    }
    res.json({ success: true, removed: leadId });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Could not remove that lead.' });
  }
});

// Fallback JSON error middleware so Vercel never emits non-JSON plain text errors from Express
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  res.status(err?.status || 500).json({
    success: false,
    error: err?.message || 'Unexpected backend error occurred.',
  });
});

export default app;