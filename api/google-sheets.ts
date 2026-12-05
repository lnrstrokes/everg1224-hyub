/**
 * Google Sheets access via a Service Account, with zero new dependencies.
 *
 * We mint a JWT with node:crypto (RS256), exchange it for an access token at
 * oauth2.googleapis.com, then call the Sheets REST API directly. This mirrors
 * what googleapis does but keeps the serverless bundle small and avoids adding
 * a dependency the repo did not already have.
 */

import crypto from 'crypto';

export interface ServiceAccount {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

interface CachedToken {
  token: string;
  expiresAt: number;
}

let tokenCache: CachedToken | null = null;

const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
const DEFAULT_TOKEN_URI = 'https://oauth2.googleapis.com/token';

/** Parses and validates the service-account JSON pasted in Settings. */
export function parseServiceAccount(json: string): ServiceAccount | null {
  if (!json || !json.trim()) return null;
  try {
    const parsed = JSON.parse(json);
    if (typeof parsed?.client_email !== 'string' || typeof parsed?.private_key !== 'string') {
      return null;
    }
    // The private key is frequently pasted with literal \n escapes from a JSON
    // export that got double-encoded. Normalise once, here.
    const privateKey = parsed.private_key.includes('\\n')
      ? parsed.private_key.replace(/\\n/g, '\n')
      : parsed.private_key;
    if (!privateKey.includes('BEGIN PRIVATE KEY')) return null;
    return {
      client_email: parsed.client_email,
      private_key: privateKey,
      token_uri: typeof parsed.token_uri === 'string' ? parsed.token_uri : DEFAULT_TOKEN_URI,
    };
  } catch {
    return null;
  }
}

function base64url(input: string | Buffer): string {
  return Buffer.from(input as any)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/** Exchanges an RS256-signed JWT assertion for a short-lived access token. */
export async function getAccessToken(sa: ServiceAccount): Promise<string> {
  if (tokenCache && Date.now() < tokenCache.expiresAt - 60_000) {
    return tokenCache.token;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = base64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: SHEETS_SCOPE,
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

  const assertion = `${signingInput}.${signature}`;
  const res = await fetch(sa.token_uri || DEFAULT_TOKEN_URI, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }).toString(),
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Google token exchange failed (HTTP ${res.status}): ${text.slice(0, 300)}`);
  }
  const json: any = JSON.parse(text);
  if (!json?.access_token) {
    throw new Error('Google token exchange returned no access_token.');
  }

  tokenCache = { token: json.access_token, expiresAt: Date.now() + Number(json.expires_in || 3600) * 1000 };
  return tokenCache.token;
}

const SHEETS_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

async function sheetsFetch(sa: ServiceAccount, pathAndQuery: string, init: RequestInit = {}): Promise<any> {
  const token = await getAccessToken(sa);
  const res = await fetch(`${SHEETS_BASE}${pathAndQuery}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  let json: any = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  if (!res.ok) {
    const msg = json?.error?.message || text.slice(0, 300) || 'unknown error';
    const e = new Error(`Sheets API error (HTTP ${res.status}): ${msg}`) as Error & { status: number };
    e.status = res.status;
    throw e;
  }
  return json;
}

/** Escapes a tab name for use inside an A1 range. */
function quoteTab(tab: string): string {
  return `'${tab.replace(/'/g, "''")}'`;
}

export interface SheetMeta {
  title: string;
  sheetId: number;
  rowCount: number;
}

export async function getSpreadsheetMeta(sa: ServiceAccount, spreadsheetId: string): Promise<SheetMeta[]> {
  const json = await sheetsFetch(sa, `/${spreadsheetId}?fields=sheets.properties`);
  return (json?.sheets || []).map((s: any) => ({
    title: s?.properties?.title || '',
    sheetId: Number(s?.properties?.sheetId ?? 0),
    rowCount: Number(s?.properties?.gridProperties?.rowCount ?? 0),
  }));
}

/** Creates a tab if it does not exist. Returns the tab's numeric id. */
export async function ensureSheetTab(
  sa: ServiceAccount,
  spreadsheetId: string,
  tab: string,
  headers: string[]
): Promise<number> {
  const meta = await getSpreadsheetMeta(sa, spreadsheetId);
  const existing = meta.find((m) => m.title === tab);
  if (existing) return existing.sheetId;

  const json = await sheetsFetch(sa, `/${spreadsheetId}:batchUpdate`, {
    method: 'POST',
    body: JSON.stringify({
      requests: [{ addSheet: { properties: { title: tab } } }],
    }),
  });
  const newSheetId = Number(json?.replies?.[0]?.addSheet?.properties?.sheetId ?? 0);

  if (headers.length) {
    await updateRange(sa, spreadsheetId, `${quoteTab(tab)}!A1`, [headers]);
  }
  return newSheetId;
}

/** Overwrites a range starting at the given A1 anchor. */
export async function updateRange(
  sa: ServiceAccount,
  spreadsheetId: string,
  range: string,
  values: (string | number | boolean | null)[][]
): Promise<void> {
  await sheetsFetch(
    sa,
    `/${spreadsheetId}/values/${encodeURIComponent(range)}?valueInputOption=RAW`,
    { method: 'PUT', body: JSON.stringify({ range, majorDimension: 'ROWS', values }) }
  );
}

/** Appends rows to a tab, creating the tab + headers first if needed. */
export async function appendRows(
  sa: ServiceAccount,
  spreadsheetId: string,
  tab: string,
  headers: string[],
  rows: (string | number | boolean | null)[][]
): Promise<{ appended: number }> {
  await ensureSheetTab(sa, spreadsheetId, tab, headers);
  if (!rows.length) return { appended: 0 };

  const range = `${quoteTab(tab)}!A1`;
  await sheetsFetch(
    sa,
    `/${spreadsheetId}/values/${encodeURIComponent(range)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    { method: 'POST', body: JSON.stringify({ range, majorDimension: 'ROWS', values: rows }) }
  );
  return { appended: rows.length };
}

/** Reads a tab as objects keyed by its header row. */
export async function readSheetObjects(
  sa: ServiceAccount,
  spreadsheetId: string,
  tab: string
): Promise<Record<string, string>[]> {
  const range = quoteTab(tab);
  const json = await sheetsFetch(sa, `/${spreadsheetId}/values/${encodeURIComponent(range)}`);
  const values: string[][] = json?.values || [];
  if (values.length < 2) return [];

  const headers = values[0].map((h) => String(h || '').trim());
  return values.slice(1).map((row) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => {
      if (h) obj[h] = row[i] !== undefined ? String(row[i]) : '';
    });
    return obj;
  });
}

/** Clears all values in a tab but keeps the tab and its headers. */
export async function clearTab(sa: ServiceAccount, spreadsheetId: string, tab: string): Promise<void> {
  const range = quoteTab(tab);
  await sheetsFetch(sa, `/${spreadsheetId}/values/${encodeURIComponent(range)}:clear`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}
