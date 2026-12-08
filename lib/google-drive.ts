/**
 * Google Drive backup for archived reports.
 *
 * WHY THIS EXISTS
 * Reports are archived rather than deleted (see src/utils/persistence.ts), but
 * an archive that lives only in one browser's localStorage is still one cleared
 * cache away from being lost. This module uploads the archive to the user's own
 * Google Drive as a JSON file, using the same service account the Sheets
 * integration already uses.
 *
 * SCOPE
 * `drive.file` — the narrowest Drive scope that can create files. It grants
 * access only to files this app itself created, never to the rest of the
 * user's Drive. The Sheets module uses `spreadsheets`; the two scopes are
 * requested separately and cached separately, because a token minted for one
 * scope is not valid for the other.
 *
 * NO NEW DEPENDENCY
 * Same approach as lib/google-sheets.ts: sign an RS256 JWT with node:crypto and
 * call the REST API directly.
 */

import crypto from 'crypto';
import type { ServiceAccount } from './google-sheets';

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const DEFAULT_TOKEN_URI = 'https://oauth2.googleapis.com/token';
// Overridable so the upload path can be exercised against a local mock in
// tests without real Google credentials. Unset in production.
const DRIVE_UPLOAD_URL =
  (process.env.GOOGLE_DRIVE_UPLOAD_URL || '').trim() ||
  'https://www.googleapis.com/upload/drive/v3/files';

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
      aud: sa.token_uri || DEFAULT_TOKEN_URI,
      exp: nowSec + 3600,
      iat: nowSec,
    })
  );
  const signingInput = `${header}.${claimSet}`;

  let signature: string;
  try {
    signature = base64url(crypto.createSign('RSA-SHA256').update(signingInput).sign(sa.private_key));
  } catch (err: any) {
    throw new Error(`Service account private key is invalid: ${err?.message || 'signing failed'}`);
  }

  const res = await fetch(sa.token_uri || DEFAULT_TOKEN_URI, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${signingInput}.${signature}`,
    }).toString(),
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Google Drive token exchange failed (HTTP ${res.status}): ${text.slice(0, 300)}`);
  }
  const json: any = JSON.parse(text);
  if (!json?.access_token) {
    throw new Error('Google Drive token exchange returned no access_token.');
  }

  driveTokenCache.set(sa.client_email, {
    token: json.access_token,
    expiresAt: Date.now() + Number(json.expires_in || 3600) * 1000,
  });
  return json.access_token;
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
  folderId?: string
): Promise<DriveUploadResult> {
  const token = await getDriveAccessToken(sa);

  const metadata: Record<string, unknown> = {
    name: filename,
    mimeType: 'application/json',
  };
  if (folderId) metadata.parents = [folderId];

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
    const msg = json?.error?.message || text.slice(0, 300) || 'unknown error';
    throw new Error(`Drive upload failed (HTTP ${res.status}): ${msg}`);
  }
  if (!json?.id) {
    throw new Error('Drive upload returned no file id.');
  }

  return {
    fileId: String(json.id),
    name: String(json.name || filename),
    webViewLink: String(json.webViewLink || `https://drive.google.com/file/d/${json.id}/view`),
  };
}
