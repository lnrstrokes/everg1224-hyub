/**
 * Google Drive archive: upload one report per file, list what is there, and
 * pull a report back down on demand.
 *
 * WHY THIS EXISTS
 * The archive in src/utils/persistence.ts keeps reports from being destroyed,
 * but it lives in the browser. "Archive to Drive, then delete the local copy to
 * free space, then recall it later" needs a real off-device copy with an
 * addressable id — that is what this module provides.
 *
 * SCOPE
 * `drive.file` — the narrowest Drive scope that can create files. It grants
 * access only to files this app itself created, never to the rest of the
 * user's Drive. That is also a real limitation worth stating plainly: files are
 * created by the SERVICE ACCOUNT, so they live in the service account's Drive
 * (or a folder explicitly shared with it), NOT in the end user's personal
 * Drive. See the route comments for how to surface that.
 *
 * ERROR TAXONOMY
 * Every function throws a DriveError with a machine-readable `code` so the API
 * can return a distinct HTTP status and the UI can show a specific message
 * instead of a generic failure:
 *   not_configured — no service account
 *   auth_revoked   — 401/403 from Google (scope removed, key revoked)
 *   not_found      — the file id does not exist or is not ours
 *   upstream       — Google returned 5xx
 *   upload_failed  — anything else during transfer
 */

import crypto from 'crypto';
import type { ServiceAccount } from './google-sheets.js';

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const DEFAULT_TOKEN_URI = 'https://oauth2.googleapis.com/token';
// Overridable so the whole archive flow can be exercised against a local mock
// in tests without real Google credentials. Unset in production.
const DRIVE_API_BASE =
  (process.env.GOOGLE_DRIVE_API_BASE || '').trim() || 'https://www.googleapis.com';
const DRIVE_UPLOAD_URL =
  (process.env.GOOGLE_DRIVE_UPLOAD_URL || '').trim() ||
  'https://www.googleapis.com/upload/drive/v3/files';
const DRIVE_TOKEN_URL =
  (process.env.GOOGLE_DRIVE_TOKEN_URL || '').trim() || DEFAULT_TOKEN_URI;

export type DriveErrorCode =
  | 'not_configured'
  | 'auth_revoked'
  | 'not_found'
  | 'upstream'
  | 'upload_failed';

export class DriveError extends Error {
  code: DriveErrorCode;
  status: number;
  constructor(code: DriveErrorCode, message: string, status = 500) {
    super(message);
    this.code = code;
    this.status = status;
    this.name = 'DriveError';
  }
}

interface CachedToken {
  token: string;
  expiresAt: number;
}

// Keyed by client_email so two different service accounts never share a token.
const driveTokenCache = new Map<string, CachedToken>();

function base64url(input: string | Buffer): string {
  return Buffer.from(input as any)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

async function getDriveAccessToken(sa: ServiceAccount): Promise<string> {
  const cached = driveTokenCache.get(sa.client_email);
  if (cached && Date.now() < cached.expiresAt - 60_000) {
    return cached.token;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = base64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: DRIVE_SCOPE,
      aud: sa.token_uri || DRIVE_TOKEN_URL,
      exp: nowSec + 3600,
      iat: nowSec,
    })
  );
  const signingInput = `${header}.${claimSet}`;

  let signature: string;
  try {
    signature = base64url(crypto.createSign('RSA-SHA256').update(signingInput).sign(sa.private_key));
  } catch (err: any) {
    throw new DriveError(
      'not_configured',
      `Service account private key is invalid: ${err?.message || 'signing failed'}`,
      400
    );
  }

  const res = await fetch(sa.token_uri || DRIVE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${signingInput}.${signature}`,
    }).toString(),
  });

  const text = await res.text();
  if (!res.ok) {
    // A 400/401 here means the key was revoked or the scope was never granted.
    const code: DriveErrorCode = res.status === 401 || res.status === 403 || res.status === 400
      ? 'auth_revoked'
      : 'upstream';
    throw new DriveError(
      code,
      `Google Drive authorisation failed (HTTP ${res.status}). Re-connect the service account in Settings and confirm the drive.file scope is granted. ${text.slice(0, 200)}`,
      res.status === 401 || res.status === 403 ? 401 : 502
    );
  }
  const json: any = JSON.parse(text);
  if (!json?.access_token) {
    throw new DriveError('auth_revoked', 'Google Drive token exchange returned no access_token.', 401);
  }

  driveTokenCache.set(sa.client_email, {
    token: json.access_token,
    expiresAt: Date.now() + Number(json.expires_in || 3600) * 1000,
  });
  return json.access_token;
}

/** Drops the cached token. Called after a 401 so the next attempt re-mints. */
export function invalidateDriveToken(sa: ServiceAccount): void {
  driveTokenCache.delete(sa.client_email);
}

export interface DriveUploadResult {
  fileId: string;
  name: string;
  webViewLink: string;
}

/**
 * Uploads a JSON payload as a new Drive file.
 *
 * Uses multipart/related so metadata and body go in one request — one round
 * trip instead of two, which matters inside a 30s serverless budget.
 */
export async function uploadJsonToDrive(
  sa: ServiceAccount,
  filename: string,
  payload: unknown,
  folderId?: string,
  properties?: Record<string, string>
): Promise<DriveUploadResult> {
  const token = await getDriveAccessToken(sa);

  const metadata: Record<string, unknown> = {
    name: filename,
    mimeType: 'application/json',
  };
  if (folderId) metadata.parents = [folderId];
  // App properties are how a file is recognised as ours on the way back in,
  // without relying on the filename (which the user may rename in Drive).
  if (properties) metadata.appProperties = properties;

  const boundary = `evergreen_${crypto.randomBytes(12).toString('hex')}`;
  const body =
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    'Content-Type: application/json\r\n\r\n' +
    `${JSON.stringify(payload, null, 2)}\r\n` +
    `--${boundary}--`;

  const res = await fetch(`${DRIVE_UPLOAD_URL}?uploadType=multipart&fields=id,name,webViewLink`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });

  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }

  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      invalidateDriveToken(sa);
      throw new DriveError(
        'auth_revoked',
        `Drive upload rejected (HTTP ${res.status}). The service account token or its drive.file grant is no longer valid.`,
        401
      );
    }
    if (res.status >= 500) {
      throw new DriveError('upstream', `Google Drive is unavailable (HTTP ${res.status}). Try again shortly.`, 502);
    }
    const msg = json?.error?.message || text.slice(0, 300) || 'unknown error';
    throw new DriveError('upload_failed', `Drive upload failed (HTTP ${res.status}): ${msg}`, 502);
  }
  if (!json?.id) {
    throw new DriveError('upload_failed', 'Drive upload returned no file id.', 502);
  }

  return {
    fileId: String(json.id),
    name: String(json.name || filename),
    webViewLink: String(json.webViewLink || `https://drive.google.com/file/d/${json.id}/view`),
  };
}

/**
 * Uploads one archived report as its own Drive file.
 *
 * One file per report (not one giant blob) so a single report can be recalled
 * or discarded independently, and so an interrupted upload loses one report
 * rather than the whole archive.
 */
export async function uploadReportFile(
  sa: ServiceAccount,
  params: {
    reportId: string;
    title: string;
    payload: unknown;
    folderId?: string;
  }
): Promise<DriveUploadResult> {
  const safeTitle = params.title.replace(/[^a-zA-Z0-9 _-]/g, '_').slice(0, 80).trim() || 'report';
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `evergreen-report-${safeTitle}-${stamp}.json`;
  return uploadJsonToDrive(
    sa,
    filename,
    {
      exportedAt: new Date().toISOString(),
      reportId: params.reportId,
      report: params.payload,
    },
    params.folderId,
    { evergreenReportId: params.reportId, evergreenKind: 'report-archive' }
  );
}

export interface DriveArchiveFile {
  fileId: string;
  name: string;
  webViewLink: string;
  createdTime?: string;
  sizeBytes?: number;
  /** The app-side report id, recovered from appProperties when present. */
  reportId?: string;
}

/**
 * Lists report archive files this app created.
 *
 * Restricted to `appProperties has { key='evergreenKind' and value='report-archive' }`
 * so it can only ever see files this integration wrote — the drive.file scope
 * enforces the same boundary at the API level, and the query makes the intent
 * explicit rather than incidental.
 */
export async function listArchiveFiles(
  sa: ServiceAccount,
  opts?: { pageSize?: number; pageToken?: string; folderId?: string }
): Promise<{ files: DriveArchiveFile[]; nextPageToken?: string }> {
  const token = await getDriveAccessToken(sa);
  const params = new URLSearchParams({
    pageSize: String(Math.min(Math.max(opts?.pageSize || 50, 1), 100)),
    fields: 'nextPageToken,files(id,name,webViewLink,createdTime,size,appProperties)',
    orderBy: 'createdTime desc',
    q: [
      "appProperties has { key='evergreenKind' and value='report-archive' }",
      'trashed = false',
      opts?.folderId ? `'${opts.folderId}' in parents` : '',
    ]
      .filter(Boolean)
      .join(' and '),
  });
  if (opts?.pageToken) params.set('pageToken', opts.pageToken);

  const res = await fetch(`${DRIVE_API_BASE}/drive/v3/files?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }

  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      invalidateDriveToken(sa);
      throw new DriveError(
        'auth_revoked',
        `Drive listing rejected (HTTP ${res.status}). Re-connect the service account.`,
        401
      );
    }
    throw new DriveError(
      res.status >= 500 ? 'upstream' : 'upload_failed',
      `Drive listing failed (HTTP ${res.status}): ${json?.error?.message || text.slice(0, 200)}`,
      res.status >= 500 ? 502 : 502
    );
  }

  const files: DriveArchiveFile[] = (json?.files || []).map((f: any) => ({
    fileId: String(f.id),
    name: String(f.name || ''),
    webViewLink: String(f.webViewLink || `https://drive.google.com/file/d/${f.id}/view`),
    createdTime: f.createdTime,
    sizeBytes: f.size ? Number(f.size) : undefined,
    reportId: f.appProperties?.evergreenReportId,
  }));

  return { files, nextPageToken: json?.nextPageToken };
}

/** Downloads and parses one archive file. */
export async function downloadArchiveFile(
  sa: ServiceAccount,
  fileId: string
): Promise<{ report: unknown; file: DriveArchiveFile; exportedAt?: string; reportId?: string }> {
  const token = await getDriveAccessToken(sa);

  // Metadata first, so a missing/foreign file id produces a clean 404 rather
  // than a confusing body-parse error.
  const metaRes = await fetch(
    `${DRIVE_API_BASE}/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,webViewLink,createdTime,size,appProperties`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  const metaText = await metaRes.text();
  let meta: any = null;
  try {
    meta = JSON.parse(metaText);
  } catch {
    meta = null;
  }
  if (!metaRes.ok) {
    if (metaRes.status === 401 || metaRes.status === 403) {
      invalidateDriveToken(sa);
      throw new DriveError('auth_revoked', 'Drive read rejected; re-connect the service account.', 401);
    }
    if (metaRes.status === 404) {
      throw new DriveError('not_found', 'That archived report is no longer in Drive.', 404);
    }
    throw new DriveError('upstream', `Drive metadata read failed (HTTP ${metaRes.status}).`, 502);
  }
  if (meta?.appProperties?.evergreenKind !== 'report-archive') {
    // Refuse to import arbitrary JSON from the service account's Drive.
    throw new DriveError('not_found', 'That file is not an Evergreen report archive.', 404);
  }

  const bodyRes = await fetch(
    `${DRIVE_API_BASE}/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  const bodyText = await bodyRes.text();
  if (!bodyRes.ok) {
    if (bodyRes.status === 401 || bodyRes.status === 403) {
      invalidateDriveToken(sa);
      throw new DriveError('auth_revoked', 'Drive download rejected; re-connect the service account.', 401);
    }
    if (bodyRes.status === 404) {
      throw new DriveError('not_found', 'That archived report is no longer in Drive.', 404);
    }
    throw new DriveError('upstream', `Drive download failed (HTTP ${bodyRes.status}).`, 502);
  }

  let parsed: any = null;
  try {
    parsed = JSON.parse(bodyText);
  } catch {
    throw new DriveError('upload_failed', 'The archived file is not valid JSON; it may be truncated.', 422);
  }

  return {
    report: parsed?.report ?? parsed,
    reportId: parsed?.reportId ?? meta?.appProperties?.evergreenReportId,
    exportedAt: parsed?.exportedAt,
    file: {
      fileId: String(meta.id),
      name: String(meta.name || ''),
      webViewLink: String(meta.webViewLink || `https://drive.google.com/file/d/${meta.id}/view`),
      createdTime: meta.createdTime,
      sizeBytes: meta.size ? Number(meta.size) : undefined,
      reportId: meta?.appProperties?.evergreenReportId,
    },
  };
}
