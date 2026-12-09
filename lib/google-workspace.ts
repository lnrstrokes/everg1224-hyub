/**
 * GMAIL SEND + SHEETS LOGGING over a user OAuth grant.
 *
 * Both functions take an access token minted from the user's own consent (see
 * google-oauth.ts). Nothing here holds a credential of its own, and nothing
 * here can read a mailbox: the grant is `gmail.send` only.
 */

const GMAIL_SEND_ENDPOINT = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';
const SHEETS_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

/* -------------------------------------------------------------------------- */
/* Gmail                                                                       */
/* -------------------------------------------------------------------------- */

export interface OutreachEmail {
  to: string;
  subject: string;
  body: string;
  replyTo?: string;
}

/**
 * RFC 2822 message, base64url encoded as the Gmail API requires.
 *
 * Header injection guard: a newline in `to` or `subject` would let a caller
 * append arbitrary headers (a Bcc, a different From). Both are stripped of CR/LF
 * before the message is assembled.
 */
function sanitizeHeader(value: string): string {
  return String(value || '').replace(/[\r\n]+/g, ' ').trim();
}

export function buildRawMessage(email: OutreachEmail): string {
  const to = sanitizeHeader(email.to);
  const subject = sanitizeHeader(email.subject);
  const replyTo = email.replyTo ? sanitizeHeader(email.replyTo) : '';

  const headers = [
    `To: ${to}`,
    `Subject: ${subject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
  ];
  if (replyTo) headers.push(`Reply-To: ${replyTo}`);

  const message = `${headers.join('\r\n')}\r\n\r\n${email.body || ''}`;
  return Buffer.from(message, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export async function sendGmailMessage(
  accessToken: string,
  email: OutreachEmail
): Promise<{ ok: true; id: string; threadId?: string } | { ok: false; error: string }> {
  if (!email.to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.to)) {
    return { ok: false, error: `"${email.to}" is not a valid recipient address.` };
  }
  if (!email.subject) return { ok: false, error: 'An outreach email needs a subject.' };

  try {
    const res = await fetch(GMAIL_SEND_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw: buildRawMessage(email) }),
    });
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        error: json?.error?.message || `Gmail send failed (${res.status}).`,
      };
    }
    return { ok: true, id: json.id, threadId: json.threadId };
  } catch (err: any) {
    return { ok: false, error: `Gmail send request failed: ${err?.message || err}` };
  }
}

/* -------------------------------------------------------------------------- */
/* Sheets                                                                      */
/* -------------------------------------------------------------------------- */

export async function createSpreadsheet(
  accessToken: string,
  title: string,
  tabName = 'Scan_Log'
): Promise<{ ok: true; spreadsheetId: string; url: string } | { ok: false; error: string }> {
  try {
    const res = await fetch(SHEETS_BASE, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        properties: { title },
        sheets: [{ properties: { title: tabName } }],
      }),
    });
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: json?.error?.message || `Sheet create failed (${res.status}).` };
    }
    return {
      ok: true,
      spreadsheetId: json.spreadsheetId,
      url: json.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${json.spreadsheetId}`,
    };
  } catch (err: any) {
    return { ok: false, error: `Sheet create request failed: ${err?.message || err}` };
  }
}

export async function ensureTab(
  accessToken: string,
  spreadsheetId: string,
  tabName: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const metaRes = await fetch(
      `${SHEETS_BASE}/${spreadsheetId}?fields=sheets.properties.title`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    const meta: any = await metaRes.json().catch(() => ({}));
    if (!metaRes.ok) {
      return { ok: false, error: meta?.error?.message || `Could not read sheet (${metaRes.status}).` };
    }
    const titles = (meta.sheets || []).map((s: any) => s?.properties?.title);
    if (titles.includes(tabName)) return { ok: true };

    const addRes = await fetch(`${SHEETS_BASE}/${spreadsheetId}:batchUpdate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ requests: [{ addSheet: { properties: { title: tabName } } }] }),
    });
    if (!addRes.ok) {
      const j: any = await addRes.json().catch(() => ({}));
      return { ok: false, error: j?.error?.message || `Could not add tab (${addRes.status}).` };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: `Tab check failed: ${err?.message || err}` };
  }
}

export async function appendSheetRows(
  accessToken: string,
  spreadsheetId: string,
  tabName: string,
  rows: (string | number | null)[][]
): Promise<{ ok: true; updated: number } | { ok: false; error: string }> {
  if (!rows.length) return { ok: true, updated: 0 };
  const range = `${tabName}!A1`;
  try {
    const res = await fetch(
      `${SHEETS_BASE}/${spreadsheetId}/values/${encodeURIComponent(
        range
      )}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ values: rows }),
      }
    );
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: json?.error?.message || `Sheet append failed (${res.status}).` };
    }
    return { ok: true, updated: Number(json?.updates?.updatedRows) || rows.length };
  } catch (err: any) {
    return { ok: false, error: `Sheet append request failed: ${err?.message || err}` };
  }
}

export async function readSheetValues(
  accessToken: string,
  spreadsheetId: string,
  range: string
): Promise<{ ok: true; values: string[][] } | { ok: false; error: string }> {
  try {
    const res = await fetch(
      `${SHEETS_BASE}/${spreadsheetId}/values/${encodeURIComponent(range)}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: json?.error?.message || `Sheet read failed (${res.status}).` };
    }
    return { ok: true, values: json.values || [] };
  } catch (err: any) {
    return { ok: false, error: `Sheet read request failed: ${err?.message || err}` };
  }
}

/* -------------------------------------------------------------------------- */
/* Scan-log schema                                                             */
/* -------------------------------------------------------------------------- */

/**
 * The exact columns written to the log sheet. Kept as a constant so the header
 * row and every data row are built from ONE definition and cannot drift — a
 * header that disagrees with its rows is the same class of defect as a report
 * figure that disagrees with its source.
 */
export const SCAN_LOG_COLUMNS = [
  'Logged_At_UTC',
  'Query',
  'Channel_Name',
  'Channel_ID',
  'Video_ID',
  'Video_Title',
  'Signal',
  'Brand',
  'Snapshot_Views',
  'Published_At',
  'Age_Days',
  'Last_3_Consistency',
  'Last_3_Videos_Above_Threshold',
  'Last_3_Threshold_Views',
  'Last_3_Top_Video_Share_Pct',
  'Last_3_Score_Adjustment',
  'Source_Endpoint',
] as const;

export function scanLogHeader(): string[] {
  return [...SCAN_LOG_COLUMNS];
}

export interface ScanLogRowInput {
  loggedAtUtc: string;
  query: string;
  channelName: string;
  channelId?: string;
  videoId: string;
  videoTitle?: string;
  signal: string;
  brand?: string;
  views: number | null;
  publishedAt?: string | null;
  ageDays?: number | null;
  lastThree?: {
    consistency: string;
    videosAboveThreshold: number;
    thresholdViews: number | null;
    topVideoSharePct: number | null;
    scoreAdjustment: number;
  } | null;
}

/**
 * One row per video, in SCAN_LOG_COLUMNS order.
 *
 * A missing value is written as an empty cell, never as 0. A 0 in a views
 * column is a claim that the video has zero views; an empty cell is the truth
 * that we do not know. The two must not be confused in a log a brand may read.
 */
export function toScanLogRow(input: ScanLogRowInput): (string | number | null)[] {
  const lt = input.lastThree;
  return [
    input.loggedAtUtc,
    input.query,
    input.channelName,
    input.channelId || '',
    input.videoId,
    input.videoTitle || '',
    input.signal,
    input.brand || '',
    input.views === null || input.views === undefined ? '' : input.views,
    input.publishedAt || '',
    input.ageDays === null || input.ageDays === undefined ? '' : input.ageDays,
    lt ? lt.consistency : '',
    lt ? lt.videosAboveThreshold : '',
    lt && lt.thresholdViews !== null ? lt.thresholdViews : '',
    lt && lt.topVideoSharePct !== null ? lt.topVideoSharePct : '',
    lt ? lt.scoreAdjustment : '',
    'YouTube Data API v3',
  ];
}
